// Monthly work (screen). Two tabs: Tasks, one card per client month with its four weeks and its month-end close; and Control centre, every section of one
// client month as not started, in progress, blocked or complete, worked out from the records. The server and the database hold every rule.
import {mailtoLink,whatsappLink,whatsappNumber} from './staff-finance-records.mjs?v=20261227-followup';
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
const STATE_TONE={Complete:'ok','In progress':'wait',Blocked:'bad','Not started':'none','Not applicable':'none'};
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
export const monthName=v=>`${MONTHS[Number(String(v).slice(5,7))-1]||''} ${String(v).slice(0,4)}`.trim();
export const dayName=v=>v?`${Number(String(v).slice(8,10))} ${String(MONTHS[Number(String(v).slice(5,7))-1]||'').slice(0,3)} ${String(v).slice(0,4)}`:'';
const HELP={title:'How monthly work runs',steps:['Each month opens by itself on the 1st with four week tasks and a month-end close. A new month never waits for the last one.',
 'Nexus ticks each item of a week when the records prove it and says what is missing. The Assistant finishes the work, or explains what is missing, and submits. A Supervisor or a Manager who did not prepare it clears it or returns it, and then the next week opens. A week with unmapped purchase lines or unconfirmed VAT cannot be cleared.',
 'Press eTIMS update to bring in the purchases of a week. Upload the whole export: Nexus leaves out what it already has, holds matches for your decision, and gives you a template with only the missing invoices.',
 'Press Journals and VAT to confirm the purchase VAT in batches, draft the journals of the month and approve them together.',
 'Clearing sends nothing to the client. Where the engagement needs the client to confirm each week, the Lead or a Manager presses Send to client.',
 'Data that comes in late is welcome until the return is filed: add a task for it. After filing it needs an amended return.',
 'After the month ends Nexus checks the close the same way, and the Assistant confirms the final figures. A Supervisor checks it and a Partner or Manager who did not prepare it approves it.'],note:'Work is due on the 15th of the next month, payroll on the 9th. Nothing here stops a return from being filed.'};
export function createMonthWorkUI(ctx){
 const {esc,modal,request,notice,assistants,form,field,select,projectName}=ctx;
 let st={read:null,projectId:null,tab:'tasks',control:null,controlKey:'',checks:{}};
 const mine=r=>r.me.staff_id,lead=r=>['PARTNER','MANAGER','SUPERVISOR'].includes(r.me.category_code),senior=r=>['PARTNER','MANAGER'].includes(r.me.category_code);
 // A Partner working alone prepares the work too, so they are offered when the practice has no Assistant.
 const preparers=r=>{const list=assistants();return list.length||r.me.category_code!=='PARTNER'?list:[{staff_id:r.me.staff_id,full_name:'Myself'}];};
 const btn=(attr,id,label,cls='')=>`<button type="button"${cls?` class="${cls}"`:''} data-mw-${attr}="${esc(id)}">${esc(label)}</button>`;
 // One line per item: ticked when the records prove it, otherwise what is missing, with the explanation or a box to write one.
 const proof=(items,facts,said,edit)=>`<ul class="mw-proof">${items.filter(([k])=>k!=='figures').map(([k,l])=>{const f=(facts||[]).find(x=>x.key===k),why=said?.[k]||'';
  if(!f)return `<li>${esc(l)}</li>`;
  return f.ok?`<li class="ok"><span aria-hidden="true">✓</span> ${esc(l)}<small>${esc(f.detail)}</small></li>`:`<li class="wait"><span aria-hidden="true">!</span> <strong>Missing:</strong> ${esc(f.detail)}${edit?`<label>Explain, if it cannot be finished<input data-mw-why="${esc(k)}" maxlength="1000" minlength="10" value="${esc(why)}"></label>`:why?`<small>Explained: ${esc(why)}</small>`:''}</li>`;}).join('')}</ul>`;
 // One note box per decision, opened only when a note is needed.
 const noteBox=(id,label,action,text)=>`<form class="mw-note" data-mw-note="${esc(id)}" data-mw-act="${esc(action)}" hidden><label>${esc(label)}<textarea name="note" rows="2" maxlength="1000" required></textarea></label><button class="primary" type="submit">${esc(text)}</button></form>`;
 const weekRow=(w,m,r)=>{
  const open=['Open','Returned'].includes(w.status)&&!w.locked&&w.assigned_to===mine(r),decide=w.status==='Submitted'&&(m.alone||['SUPERVISOR','MANAGER'].includes(r.me.category_code)&&w.submitted_by!==mine(r));
  const canSend=w.status==='Cleared'&&m.client_confirms&&!w.sent_at&&(m.alone||['SUPERVISOR','MANAGER'].includes(r.me.category_code));
  const check=st.checks?.[m.work_period_id],live=check?.weeks?.[w.task_id],facts=w.status==='Submitted'||w.status==='Cleared'?w.facts:live;
  // Unmapped lines or unconfirmed VAT hold the week. The server reads them again when the Lead presses Clear.
  const stops=w.status==='Submitted'?(w.facts||[]).filter(x=>x.stop):[],why=m.alone?'Why are you clearing the week yourself?':'';
  const act=open?!live?btn('check',m.work_period_id,'Check the records'):btn('submit',w.task_id,'Submit for clearance','primary'):decide?`${why?btn('ask-clear',w.task_id,'Clear','primary'):btn('clear',w.task_id,'Clear','primary')} ${btn('ask',w.task_id,'Return')}${noteBox(w.task_id,'What must be corrected?','week-return','Return to the Assistant')}${why?noteBox(w.task_id,why,'week-clear','Clear the week'):''}${stops.length?`<small>Cannot be cleared until resolved: ${esc(stops.map(x=>x.detail).join('; '))}</small>`:''}`:canSend?btn('send',w.task_id,'Send to client'):'';
  const etims=!w.locked&&!m.closed&&['Open','Returned'].includes(w.status)?btn('etims',w.task_id,'eTIMS update'):'';
  return `<tr data-mw-week="${esc(w.task_id)}"><td>Week ${esc(w.week_no)}<small>${esc(dayName(w.window_start))} to ${esc(dayName(w.window_end))}</small></td><td>${w.locked?`Opens after week ${Number(w.week_no)-1}`:esc(w.status)}${w.return_note&&w.status==='Returned'?`<small>${esc(w.return_note)}</small>`:''}${w.self_cleared?'<small>Cleared by the sole practitioner, with a recorded reason</small>':''}${w.sent_at?`<small>Sent to client by ${esc(w.sent_channel)}, ${esc(dayName(w.sent_at))}</small>`:''}</td><td>${w.locked?'':facts?proof(r.week_items,facts,w.explanations,open):w.status==='Cleared'?'Cleared before records were checked':'Not checked yet'}</td><td>${act}${etims?' '+etims:''}</td></tr>`;
 };
 const closeBlock=(m,r)=>{
  const c=m.close;if(!c)return '';
  const redo=['Open','Returned','Reopened','Changed after close'].includes(c.status)&&!m.closed,ended=String(m.month_end)<r.today,own=c.submitted_by===mine(r);
  const preparer=redo&&(c.assigned_to===mine(r)||r.sole_partner),gaps=c.outstanding||[],id=c.task_id;
  const checking=c.status==='Submitted'&&r.me.category_code==='SUPERVISOR'&&!own,approving=senior(r)&&(c.status==='Checked'||c.status==='Submitted')&&(!own||r.sole_partner);
  const needsReason=approving&&(own||c.status==='Submitted'&&c.needs_check);
  let act='';
  const live=st.checks?.[m.work_period_id]?.close,figures=r.close_items.find(([k])=>k==='figures')?.[1]||'';
  if(preparer&&ended&&!live)act=btn('check',m.work_period_id,'Check the records');
  else if(preparer&&ended)act=`<div data-mw-close="${esc(id)}">${proof(r.close_items,live,c.explanations,true)}<label class="check"><input type="checkbox" data-mw-figures> ${esc(figures)}</label><label>Note for the reviewer (optional)<textarea data-mw-close-note rows="2" maxlength="2000">${esc(c.prepared_note||'')}</textarea></label>${gaps.length?'':btn('close-submit',id,'Submit the close','primary')}</div>`;
  else if(checking)act=`${btn('approve',id,'Checked','primary')} ${btn('ask',id,'Return')}${noteBox(id,'What must be corrected?','close-return','Return to the Assistant')}`;
  else if(approving)act=`${needsReason?btn('ask-approve',id,'Approve the close','primary'):btn('approve',id,'Approve the close','primary')} ${btn('ask',id,'Return')}${noteBox(id,'What must be corrected?','close-return','Return to the Assistant')}${needsReason?noteBox(id,own?'Why are you approving your own work?':'Why approve without the Supervisor check?','close-approve','Approve'):''}`;
  const said=c.status==='Closed'?'Closed'+(c.self_approved?' by the sole practitioner, with a recorded reason':''):{Submitted:c.needs_check?'Waiting for the Supervisor check':'Waiting for approval',Checked:'Checked, waiting for a Partner or Manager',Returned:'Returned: '+(c.return_note||''),Reopened:c.reopened_reason||'Reopened for late work','Changed after close':'Data changed after the close. Close the month again.'}[c.status]||(ended?'Ready to prepare':`Opens after ${dayName(m.month_end)}`);
  return `<section class="mw-close"><h4>Month-end close</h4><p>${esc(said)}</p>${!m.closed&&gaps.length&&ended?`<p class="page-alert wait" role="status">Still open: ${esc(gaps.join('; '))}.</p>`:''}${!preparer&&c.facts&&c.status!=='Open'?proof(r.close_items,c.facts,c.explanations,false):''}${act}${redo?' '+btn('etims',id,'eTIMS update'):''}</section>`;
 };
 const taskForm=(m,r)=>`<form class="grid" data-mw-form="${esc(m.work_period_id)}" hidden><label>Task name<input name="task_name" maxlength="200" required></label><label>Due date<input name="due_date" type="date" value="${esc(m.due_on)}" required></label>${lead(r)?`<label>Assistant<select name="assigned_to" required><option value="">Choose an Assistant…</option>${preparers(r).map(a=>`<option value="${esc(a.staff_id)}"${a.staff_id===m.preparer_id?' selected':''}>${esc(a.full_name)}</option>`).join('')}</select></label>`:`<input type="hidden" name="assigned_to" value="${esc(mine(r))}">`}<div class="actions"><button class="primary" type="submit">Save task</button></div></form>`;
 const confirmForm=(m,r)=>!m.needs_confirmation||!lead(r)?'':`<form class="page-alert wait mw-confirm" data-mw-confirm="${esc(m.work_period_id)}"><span>This month opened automatically. Confirm the dates and the Assistant.</span><label>Assistant<select name="preparer_id" required>${preparers(r).map(a=>`<option value="${esc(a.staff_id)}"${a.staff_id===m.preparer_id?' selected':''}>${esc(a.full_name)}</option>`).join('')}</select></label><button type="submit">Confirm</button></form>`;
 const card=(m,r)=>{
  const canAdd=m.can_add_extra&&(lead(r)||r.me.category_code==='ASSISTANT');
  return `<section class="card" data-mw-month="${esc(m.work_period_id)}"><div class="section-head"><h3>${esc(m.client_name)}: ${esc(monthName(m.month_start))}</h3><span class="badge ${m.closed||m.flag==='On track'?'':'warn'}">${esc(m.closed?'Filed':m.flag)}</span></div>
   <p>${m.closed?'The return is filed, so this month is locked. More work needs an amendment started by a Manager.':`<strong>${esc(m.cleared)} of ${esc(m.required)}</strong> weeks cleared. Due ${esc(dayName(m.due_on))}.`}</p>${confirmForm(m,r)}
   <div class="scroll mw-weeks"><table><thead><tr><th>Week</th><th>Status</th><th>What the records show</th><th></th></tr></thead><tbody>${m.weeks.map(w=>weekRow(w,m,r)).join('')}</tbody></table></div>${closeBlock(m,r)}
   <div class="actions">${btn('control',m.client_id+'|'+String(m.month_start).slice(0,7),'Open the control centre')}${btn('journals',m.project_id+'|'+String(m.month_start).slice(0,7),'Journals and VAT')}${lead(r)&&!m.closed&&(m.weeks.length<4||!m.close)?btn('new',m.work_period_id,'Add the missing weeks and close'):''}${lead(r)&&!m.closed?btn('confirms',m.project_id+'|'+(m.client_confirms?'no':'yes'),m.client_confirms?'Stop weekly client confirmation':'Client confirms each week'):''}${canAdd?btn('add',m.work_period_id,m.extra_tasks?`Add a task (${m.extra_tasks} added)`:'Add a task'):''}</div>${canAdd?taskForm(m,r):''}</section>`;
 };
 const tasksPane=r=>r.months.length?r.months.map(m=>card(m,r)).join(''):'<p class="muted">No month has been opened yet.</p>';
 const controlPane=r=>{
  const options=r.months.map(m=>[m.client_id+'|'+String(m.month_start).slice(0,7),`${m.client_name}: ${monthName(m.month_start)}`]),c=st.control;
  if(!options.length)return '<p class="muted">Open a month first.</p>';
  const pick=`<label>Client and month<select data-mw-pick>${options.map(([v,l])=>`<option value="${esc(v)}"${v===st.controlKey?' selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
  if(!c)return pick+'<p class="muted" role="status">Loading…</p>';
  return `${pick}<p class="mw-progress"><strong>${esc(c.progress.done)} of ${esc(c.progress.total)}</strong> sections complete (${esc(c.progress.percent)}%)<progress max="${esc(c.progress.total)}" value="${esc(c.progress.done)}">${esc(c.progress.percent)}%</progress></p>
   <div class="scroll"><table class="mw-control"><thead><tr><th>Section</th><th>Status</th><th>What the records show</th></tr></thead><tbody>${c.sections.map(s=>`<tr><td>${esc(s.label)}</td><td><span class="mw-state ${STATE_TONE[s.state]||'none'}">${esc(s.state)}</span></td><td>${esc(s.detail)}</td></tr>`).join('')}</tbody></table></div><p class="muted">${esc(c.note)}</p>`;
 };
 function paint(){
  const r=st.read,alerts=[];
  if(r.exceptions.length)alerts.push({tone:'bad',text:'Late: '+r.exceptions.map(e=>`${e.client_name} ${monthName(e.month_start)} (${e.flag.toLowerCase()})`).join('; ')});
  if((r.not_opened||[]).length)alerts.push({tone:'wait',text:'Not opened this month: '+r.not_opened.map(g=>`${g.client_name}. ${g.reason}`).join(' ')});
  modal('Monthly work',pageFrame({title:st.projectId?projectName(st.projectId):'Monthly work',help:HELP,alerts,esc,primary:st.projectId&&lead(r)?{label:'Open a month',data:{'data-mw-open':'1'}}:null,
   tabs:{active:st.tab,attribute:'data-mw-tab',panel:'mwPane',tabs:[{code:'tasks',label:'Tasks',count:0},{code:'control',label:'Control centre',count:0}]}})+`<div id="mwPane" role="tabpanel">${st.tab==='control'?controlPane(r):tasksPane(r)}</div>`,null,null,{refreshWorkspace:false});wire();
 }
 async function load(){st.read=await request({action:'month_work_read',project_id:st.projectId});st.checks={};if(st.tab==='control')await loadControl();else{paint();const first=st.projectId&&st.read.months.find(m=>!m.closed);if(first)await loadCheck(first.work_period_id);}}
 async function loadCheck(id){
  try{const c=await request({action:'month_work_check',work_period_id:id});st.checks={...st.checks,[id]:c};if(st.tab==='tasks')paint();}catch(e){notice(e.message||'The records could not be checked.',true);}
 }
 async function loadControl(key=st.controlKey){
  const months=st.read.months,known=k=>months.some(m=>m.client_id+'|'+String(m.month_start).slice(0,7)===k);
  st.tab='control';st.controlKey=known(key)?key:months.length?months[0].client_id+'|'+String(months[0].month_start).slice(0,7):'';st.control=null;paint();if(!st.controlKey)return;
  const asked=st.controlKey,[client_id,month]=asked.split('|');
  try{const c=await request({action:'month_work_control',client_id,month});if(st.controlKey===asked&&st.tab==='control'){st.control=c;paint();}}catch(e){notice(e.message||'The control centre could not be loaded.');}
 }
 const root=()=>document.querySelector('#editorBody');
 const run=async(body,msg)=>{try{await request(body);notice(msg);await load();}catch(e){notice(e.message||'That could not be saved.');}};
 const reasons=el=>{const out={};el.querySelectorAll('[data-mw-why]').forEach(i=>{const v=i.value.trim();if(v)out[i.dataset.mwWhy]=v;});return out;};
 // The person reads and sends the message from their own email or WhatsApp, then records it. Nothing is recorded until they say it went.
 async function sendWeek(id){
  try{const d=await request({action:'month_work_message',task_id:id}),people=[...d.contacts.filter(c=>c.email_address).map(c=>['Email|'+c.email_address,`${c.full_name}, email ${c.email_address}`]),...d.contacts.filter(c=>whatsappNumber(c.phone_number)).map(c=>['WhatsApp|'+c.phone_number,`${c.full_name}, WhatsApp ${c.phone_number}`])];
   if(!people.length)return void notice('Add an email or phone number to a contact of this client first.',true);
   modal('Send the week to the client',form(select('to','Send to *',people)+`<label class="full">Message<textarea name="message" rows="12" maxlength="4000" required>${esc(d.message)}</textarea></label><p class="full"><a id="mwSendLink" class="button" target="_blank" rel="noopener">Open the message to send</a></p><label class="full"><input type="checkbox" name="went" required>I have sent this message to the client.</label>`,'Record as sent'),
    async f=>{if(!f.has('went'))throw Error('Send the message first, then confirm that it went.');const [channel,...to]=String(f.get('to')).split('|');return request({action:'month_work_sent',task_id:id,channel,sent_to:to.join('|'),message:f.get('message')});},load,{refreshWorkspace:false,successMessage:'Recorded as sent to the client.'});
   const e=document.querySelector('#editForm').elements,link=document.querySelector('#mwSendLink'),set=()=>{const [channel,...to]=e.namedItem('to').value.split('|'),text=e.namedItem('message').value;link.href=channel==='Email'?mailtoLink(to.join('|'),d.subject,text):whatsappLink(to.join('|'),text);};
   e.namedItem('to').onchange=set;e.namedItem('message').oninput=set;set();
  }catch(e){notice(e.message||'The message could not be prepared.',true);}
 }
 function wire(){
  const el=root();if(!el)return;
  const each=(sel,fn)=>el.querySelectorAll(sel).forEach(fn),click=(attr,fn)=>each(`[data-mw-${attr}]`,b=>b.onclick=()=>fn(b.getAttribute('data-mw-'+attr),b));
  click('open',()=>{const project_id=st.projectId;
   modal('Open a month · '+projectName(project_id),form(field('month','Month *','','month','required')+select('preparer_id','Assistant *',preparers(st.read).map(a=>[a.staff_id,a.full_name])),'Open month'),
    async f=>request({action:'month_work_open',project_id,month:f.get('month'),preparer_id:f.get('preparer_id')}),load,{refreshWorkspace:false,successMessage:'The month is open.'});});
  click('tab',code=>{if(code==='control')return void loadControl();st.tab='tasks';paint();});
  click('etims',id=>void ctx.openEtims(id));
  click('journals',key=>{const [project,month]=key.split('|');void ctx.openJournals(project,month);});
  click('control',key=>void loadControl(key));
  each('[data-mw-pick]',s=>s.onchange=()=>void loadControl(s.value));
  click('new',id=>run({action:'month_work_new_week',work_period_id:id},'The missing tasks were added.'));
  click('submit',(id,b)=>run({action:'month_work_submit',task_id:id,explanations:reasons(b.closest('[data-mw-week]'))},'Submitted for clearance.'));
  click('check',id=>void loadCheck(id));click('send',id=>void sendWeek(id));
  click('confirms',v=>{const [project_id,yes]=v.split('|');void run({action:'month_work_client_confirms',project_id,required:yes==='yes'},yes==='yes'?'Each cleared week can now be sent to the client for confirmation.':'Weekly client confirmation is off.');});
  click('clear',id=>run({action:'month_work_clear',task_id:id,clear:true},'Week cleared. The next week is open.'));
  click('close-submit',(id,b)=>{const box=b.closest('[data-mw-close]');void run({action:'month_work_close_submit',task_id:id,explanations:reasons(box),figures:!!box.querySelector('[data-mw-figures]')?.checked,note:box.querySelector('[data-mw-close-note]').value},'The close was submitted.');});
  click('approve',id=>run({action:'month_work_close_decide',task_id:id,approve:true},'Saved.'));
  const show=(id,acts)=>each(`[data-mw-note="${id}"]`,f=>{f.hidden=!acts.includes(f.dataset.mwAct)||!f.hidden;if(!f.hidden)f.querySelector('textarea').focus();});
  click('ask',id=>show(id,['week-return','close-return']));click('ask-approve',id=>show(id,['close-approve']));click('ask-clear',id=>show(id,['week-clear']));
  each('[data-mw-note]',f=>f.onsubmit=e=>{e.preventDefault();const task_id=f.dataset.mwNote,note=new FormData(f).get('note'),act=f.dataset.mwAct;
   void run(act.startsWith('week-')?{action:'month_work_clear',task_id,clear:act==='week-clear',note}:{action:'month_work_close_decide',task_id,approve:act==='close-approve',note},act==='close-approve'?'The month is closed.':act==='week-clear'?'Week cleared. The next week is open.':'Returned to the Assistant.');});
  click('add',id=>each(`[data-mw-form="${id}"]`,f=>{f.hidden=!f.hidden;if(!f.hidden)f.querySelector('input').focus();}));
  each('[data-mw-form]',f=>f.onsubmit=e=>{e.preventDefault();const v=Object.fromEntries(new FormData(f));void run({action:'month_work_add_task',work_period_id:f.dataset.mwForm,task_name:v.task_name,due_date:v.due_date,assigned_to:v.assigned_to},'Task added.');});
  each('[data-mw-confirm]',f=>f.onsubmit=e=>{e.preventDefault();void run({action:'month_work_confirm',work_period_id:f.dataset.mwConfirm,preparer_id:new FormData(f).get('preparer_id')},'The month is confirmed.');});
 }
 return {open:(projectId=null)=>{st={...st,projectId,tab:'tasks',control:null,controlKey:'',checks:{}};return load();},_test:{card,controlPane,set:x=>{st={...st,...x};}}};
}
