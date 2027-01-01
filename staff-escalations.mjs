// Escalations: asking a Manager or Partner to decide, and the one list where every escalation is followed until the decision has been carried out.
// The work stays with its preparer and its due date does not move. Who sees a case and who may take each step is decided by the server and the database.
import {nameAndNumber} from './staff-numbers.mjs';
import {createListKit} from './staff-list-controls.mjs?v=1';
import {CATEGORIES,SEVERITIES,SEVERITY_LABELS} from './staff-escalation-rules.mjs';
const when=v=>v?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(v)):'';
const day=v=>v?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',day:'numeric',month:'short',year:'numeric'}).format(new Date(v)):'';
export const statusText=c=>({Raised:'Waiting for an answer',Acknowledged:'Seen, decision needed','Decision recorded':'Decision recorded','Action assigned':'Action under way',Resolved:'Closed',Reopened:c.acknowledged_at?'Reopened, decision needed':'Reopened, waiting for an answer',Duplicate:'Duplicate'}[c.status]||c.status);
// The steps this person can take next on a case. The database checks each one again.
export function caseSteps(c,me){
 const s=[],raised=c.raised_by===me.staff_id;
 if(['Raised','Reopened'].includes(c.status)&&c.can_decide&&!c.acknowledged_at)s.push(['acknowledge','I am on it']);
 if(['Raised','Acknowledged','Reopened'].includes(c.status)&&c.can_decide)s.unshift(['decide','Record the decision']);
 if(['Decision recorded','Action assigned'].includes(c.status)&&c.can_decide)s.push(['assign',c.status==='Action assigned'?'Change the action':'Give someone an action']);
 if(c.can_close)s.unshift(['resolve','Confirm it is done']);
 if(['Decision recorded','Action assigned','Resolved'].includes(c.status)&&(c.can_decide||raised))s.push(['reopen','Reopen']);
 if(['Raised','Acknowledged'].includes(c.status)&&c.can_decide)s.push(['duplicate','Mark as a duplicate']);
 return s;
}
export function caseCard(c,{esc,me}){
 const steps=caseSteps(c,me),waiting=['Raised','Acknowledged','Reopened'].includes(c.status),row=(k,v)=>v?`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`:'';
 const [first,...rest]=steps,b=([step,label],cls='')=>`<button type="button"${cls?` class="${cls}"`:''} data-esc-step="${step}" data-id="${esc(c.case_id)}">${esc(label)}</button>`;
 return `<li class="wk-card${c.late?' late':''}"><div class="wk-main"><h3>${esc(c.case_no)}. ${esc(c.task_name||c.project_name)}</h3><p>${esc(c.client_name)}${c.task_name?` <span class="muted">${esc(c.project_name)}</span>`:''}</p></div>
  <div class="wk-icons"><span class="badge ${c.severity==='Urgent'?'bad':c.severity==='High'?'warn':''}">${esc(c.severity)}</span></div>
  <dl>${row('Status',statusText(c))}${row('Reason',c.category)}${row('Raised by',`${nameAndNumber(c.raiser_name)}, ${when(c.created_at)}`)}${row('Asked',nameAndNumber(c.sent_to_name)||(c.route==='Partner'?'Any other Partner':'Any Manager or Partner'))}${waiting?`<div><dt>Answer by</dt><dd>${esc(when(c.answer_by))}${c.late?' <strong class="wk-late">Late</strong>':''}</dd></div>`:''}${row('Task due',day(c.original_due_at))}${row('Open for',`${Number(c.working_hours||0)} working hours`)}</dl>
  <p class="page-alert wait preserve-lines">${esc(c.reason)}</p>
  ${c.decision?`<p class="page-alert"><b>${esc(nameAndNumber(c.decided_name))}</b>, ${esc(when(c.decided_at))}: <span class="preserve-lines">${esc(c.decision)}</span></p>`:''}
  ${c.action_text?`<p class="page-alert"><b>Action for ${esc(nameAndNumber(c.action_owner_name))}</b> by ${esc(day(c.action_due))}: <span class="preserve-lines">${esc(c.action_text)}</span></p>`:''}
  ${c.closing_note?`<p class="page-alert"><b>${esc(nameAndNumber(c.closed_name))}</b>${c.duplicate_no?` marked this the same as escalation ${esc(c.duplicate_no)}`:' confirmed the result'}: <span class="preserve-lines">${esc(c.closing_note)}</span></p>`:''}
  <div class="wk-actions">${first?b(first,'primary'):''}${c.task_id?`<button type="button" data-esc-task="${esc(c.task_id)}">Open the task</button>`:''}<details class="page-more"><summary aria-label="More actions for escalation ${esc(c.case_no)}">More</summary><div class="page-more-body">${rest.map(x=>b(x)).join('')}<button type="button" data-esc-step="history" data-id="${esc(c.case_id)}">History</button></div></details></div></li>`;
}
export function createEscalationsUI(ctx){
 const {esc,request,notice,modal,form,render,me,snapshot,openTask,today,firm=()=>'',document:doc=globalThis.document}=ctx;
 const blank=()=>({search:'',view:'all',sort:'answer',size:50});
 let st={closed:false,offset:0,filters:blank(),read:null,error:''},seen=null,ticket=0,wanted='';
 const note=(label,hint='')=>`<label class="full">${esc(label)} *<textarea name="note" rows="3" minlength="10" maxlength="1000" required placeholder="${esc(hint)}"></textarea></label>`;
 // The firm chosen at the top of the page narrows the register too.
 const keyNow=()=>JSON.stringify([st.closed,firm(),st.filters,st.offset]);
 const ask=more=>({action:'task_case_list',closed:st.closed,firm_id:firm(),...st.filters,offset:st.offset,...more});
 const kit=createListKit({list:'escalations',esc,document:doc,person:()=>me().staff_id,modal,form,notice,get:()=>st.filters,set:change=>{Object.assign(st.filters,change);st.offset=0;render();},move:to=>{st.offset=to;render();},exportFile:()=>request(ask({export:true}))});
 async function load(){
  const mine=++ticket;wanted=keyNow();st.error='';
  try{const r=await request(ask());if(mine!==ticket)return;st.read=r;}catch(e){if(mine!==ticket)return;st.read=null;st.error=e.message||'The escalations could not be loaded.';}
  render();
 }
 function pane(){
  if(seen!==snapshot()||wanted!==keyNow()){seen=snapshot();void load();}
  const sw=`<div class="wk-switch" role="group" aria-label="Escalations shown">${[[false,'Open'],[true,'Closed']].map(([v,l])=>`<button type="button" class="chip${st.closed===v?' on':''}" aria-pressed="${st.closed===v}" data-esc-show="${v?'closed':'open'}">${l}</button>`).join('')}</div>`;
  const search=`<form class="wk-filters" data-esc-search><label>Client, project, task or reason<input type="search" name="search" maxlength="140" value="${esc(st.filters.search)}"></label><button type="submit">Search</button>${st.filters.search?'<button type="button" data-esc-show="clear">Clear</button>':''}</form>`,head=sw+(st.closed?'':kit.views(st.read&&!st.read.closed?st.read.views:null))+search+kit.tools();
  if(st.error)return head+`<p class="page-alert bad" role="alert">${esc(st.error)}</p><button type="button" data-esc-show="retry">Try again</button>`;
  const r=st.read&&st.read.closed===st.closed?st.read:null;if(!r)return head+'<p class="muted" role="status">Loading escalations…</p>';
  const late=r.views?r.views.late:r.cases.filter(c=>c.late).length;
  return head+(late?`<p class="page-alert bad" role="status">${late} ${late===1?'escalation was':'escalations were'} not answered in time.</p>`:'')+(r.cases.length?`<ul class="wk-list">${r.cases.map(c=>caseCard(c,{esc,me:me()})).join('')}</ul>`:`<p class="empty">${st.filters.search||st.filters.view!=='all'?'No escalations match.':st.closed?'No closed escalations yet.':'No open escalations. Raise one from a task or a project, under More, Escalate for a decision.'}</p>`)+(r.total===undefined?'':kit.pages({offset:r.offset,total:r.total,shown:r.cases.length}));
 }
 // Raise a new escalation from a task or a project.
 async function raise({task=null,project,clientName}){
  const role=me().category_code,r=await request({action:'task_case_people',project_id:project.project_id});
  const toPartner=['SUPERVISOR','MANAGER','PARTNER'].includes(role)&&!(role==='PARTNER'&&r.sole_partner),toManager=['SUPERVISOR','ASSISTANT'].includes(role)||role==='PARTNER'&&r.sole_partner;
  const routes=[...toManager?[['Manager',role==='PARTNER'?'A Manager, for an independent view':'A Manager or Partner']]:[],...toPartner?[['Partner',role==='PARTNER'?'Another Partner':'The Partners']]:[]];
  const opt=(v,l,on)=>`<option value="${esc(v)}"${on?' selected':''}>${esc(l)}</option>`;
  modal('Escalate for a decision',form(`<p class="full"><b>${esc(task?.task_name||project.project_name)}</b><br>${esc(clientName)}</p>
   <label>Who decides *<select name="route" required>${routes.map(([v,l])=>opt(v,l)).join('')}</select></label>
   <label data-send-to>Send to<select name="send_to">${opt('','Anyone who can decide')}${r.people.map(x=>opt(x.staff_id,`${nameAndNumber(x)}${x.on_leave?' (on leave)':''}`)).join('')}</select></label>
   <label>What it is about *<select name="category" required>${opt('','Choose')}${CATEGORIES.map(c=>opt(c,c)).join('')}</select></label>
   <label>How urgent *<select name="severity" required>${SEVERITIES.map(s=>opt(s,SEVERITY_LABELS[s])).join('')}</select></label>
   <label class="full">What needs a decision, and why *<textarea name="reason" required minlength="10" maxlength="1000" placeholder="For example: the client disputes this invoice. Do we record it now or wait for the credit note?"></textarea></label>
   <p class="info full">${task?'The task stays with the person doing it and its due date does not change.':'Nothing on the project changes.'} You are told when it is answered.</p>`,'Escalate'),
   f=>request({action:'task_case_open',project_id:project.project_id,task_id:task?.task_id||null,route:f.get('route'),send_to:f.get('route')==='Manager'?f.get('send_to')||null:null,category:f.get('category'),severity:f.get('severity'),reason:f.get('reason')}),()=>load(),{refreshWorkspace:false,successMessage:'Escalated. Follow it under Projects & Tasks, Escalations.'});
  const f=doc?.querySelector('#editForm'),sync=()=>{const box=f.querySelector('[data-send-to]');if(box)box.hidden=f.elements.route.value!=='Manager';};if(f){f.elements.route.addEventListener('change',sync);sync();}
 }
 const send=(c,step,extra={})=>request({action:'task_case_act',case_id:c.case_id,revision:String(c.revision),step,...extra});
 async function step(name,id){
  const c=st.read?.cases.find(x=>x.case_id===id);if(!c)return;
  const head=`<p class="full"><b>Escalation ${esc(c.case_no)}</b>, ${esc(c.client_name)}</p>`,opts=m=>({refreshWorkspace:false,successMessage:m});
  if(name==='acknowledge'){try{await send(c,'acknowledge');notice('Recorded. The person who raised it can see you are on it.');}catch(e){notice(e.message,true);}return load();}
  if(name==='history'){const {events}=await request({action:'task_case_events',case_id:id});return modal(`Escalation ${c.case_no}: history`,events.map(e=>`<p><b>${esc(e.step)}</b> by ${esc(nameAndNumber(e.actor)||'Nexus')}, ${esc(when(e.created_at))}${e.note?`<br><span class="preserve-lines">${esc(e.note)}</span>`:''}</p>`).join('')||'<p>No history.</p>',null,null,{refreshWorkspace:false});}
  if(name==='decide')return modal('Record the decision',form(head+`<p class="info full preserve-lines">${esc(c.reason)}</p>`+note('Your decision or instruction','What to do, and why.'),'Save the decision'),f=>send(c,'decide',{note:f.get('note')}),()=>load(),opts('Saved. The person who raised it has been told.'));
  if(name==='assign'){const {people:list}=await request({action:'task_case_owners',project_id:c.project_id});return modal('Give someone an action',form(head+`<label>Who carries it out *<select name="owner_id" required><option value="">Choose</option>${list.map(p=>`<option value="${esc(p.staff_id)}"${p.staff_id===c.action_owner_id?' selected':''}>${esc(nameAndNumber(p))}</option>`).join('')}</select></label><label>By *<input type="date" name="due_on" required min="${esc(today())}" value="${esc(String(c.action_due||'').slice(0,10))}"></label>`+note('What must be done')+'<p class="info full">The task itself does not move. Someone other than the person doing the action confirms the result.</p>','Save the action'),f=>send(c,'assign',{owner_id:f.get('owner_id'),due_on:f.get('due_on'),note:f.get('note')}),()=>load(),opts('Saved. They have been told.'));}
  if(name==='resolve')return modal('Confirm it is done',form(head+note('What was done, and where the proof is'),'Close the escalation'),f=>send(c,'resolve',{note:f.get('note')}),()=>load(),opts('The escalation is closed.'));
  if(name==='reopen')return modal('Reopen the escalation',form(head+note('Why it must be decided again'),'Reopen'),f=>send(c,'reopen',{note:f.get('note')}),()=>load(),opts('Reopened. The person who decided it has been told.'));
  if(name==='duplicate')return modal('Mark as a duplicate',form(head+'<label>Number of the other escalation *<input type="number" name="same_as" min="1" step="1" required></label>'+note('Why it is the same matter'),'Mark as a duplicate'),f=>send(c,'duplicate',{same_as:f.get('same_as'),note:f.get('note')}),()=>load(),opts('Marked as a duplicate.'));
 }
 doc?.addEventListener('submit',e=>{const f=e.target.closest?.('[data-esc-search]');if(!f)return;e.preventDefault();st.filters.search=String(new FormData(f).get('search')||'').trim();st.offset=0;render();});
 doc?.addEventListener('click',e=>{
  const s=e.target.closest?.('[data-esc-show]');if(s){const to=s.dataset.escShow;if(to==='retry')wanted='';else if(to==='clear'){st.filters.search='';st.offset=0;}else{st.closed=to==='closed';st.filters=blank();st.offset=0;}render();return;}
  const t=e.target.closest?.('[data-esc-task]');if(t){openTask(t.dataset.escTask);return;}
  const b=e.target.closest?.('[data-esc-step]');if(!b||b.disabled)return;
  b.disabled=true;Promise.resolve(step(b.dataset.escStep,b.dataset.id)).catch(x=>notice(x.message||'That could not be opened.',true)).finally(()=>{b.disabled=false;});
 });
 return {pane,raise,reload:load};
}
