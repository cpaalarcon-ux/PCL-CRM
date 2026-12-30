// Periods with no transactions, for many clients at once (screen). One person ticks the clients, what had no transactions and the weeks, months or year, and gives one
// reason. Nexus leaves out every period that has data. Another person approves the list. The database holds every rule.
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
import {monthName,dayName} from './staff-month-work.mjs?v=20270410-month-v13&pf=1';
const HELP={title:'How to record periods with no transactions',steps:['Tick the clients and what they did not have: sales, purchases, a bank statement or payroll.',
 'Choose weeks of one month, whole months, or a whole financial year of each client. Payroll goes by months.',
 'Write why there was nothing and who confirmed it, then press Check the list. Nexus leaves out each period that has data and tells you why.',
 'Send the list for approval. A Supervisor, Manager or Partner who did not prepare it approves or returns it.'],note:'This does not file anything. A nil return is still prepared and filed as its own step.'};
const count=(n,one,many=one+'s')=>`${n} ${n===1?one:many}`;
export function createNoActivityUI(ctx){
 const {esc,modal,request,notice,openMonth}=ctx;
 let st=null;
 const span=l=>l.grain==='Month'?monthName(l.from||l.starts_on):`${dayName(l.from||l.starts_on)} to ${dayName(l.to||l.ends_on)}`;
 const label=k=>(st.read.sources.find(([s])=>s===k)||[k,k])[1];
 const start=()=>{const t=st.read.today;st.form={period:'weeks',month:t.slice(0,7),weeks:new Set(),from:t.slice(0,7),to:t.slice(0,7),year:t.slice(0,4),sources:new Set(['sales']),clients:new Set(),reason:'',confirmed_by:'',confirmed_on:t};};
 const radio=(v,l)=>`<label class="check"><input type="radio" name="naPeriod" value="${v}"${st.form.period===v?' checked':''}> ${esc(l)}</label>`;
 const newPane=()=>{
  const r=st.read,f=st.form,c=st.checked;
  if(!r.clients.length)return '<p class="muted">No active accounting or tax engagement is available to you.</p>';
  if(c){
   const good=c.filter(l=>!l.refusal),bad=c.filter(l=>l.refusal),by=[...new Set(good.map(l=>l.client_name))];
   return `<h3>${esc(count(good.length,'period'))} to record, ${esc(count(bad.length,'period'))} left out</h3>${good.length?`<div class="scroll"><table><thead><tr><th>Client</th><th>No transactions in</th></tr></thead><tbody>${by.map(n=>`<tr><td>${esc(n)}</td><td>${r.sources.map(([s,l])=>[l,good.filter(x=>x.client_name===n&&x.source===s)]).filter(([,x])=>x.length).map(([l,x])=>`${esc(l)}: ${esc(x.map(span).join(', '))}`).join('<br>')}</td></tr>`).join('')}</tbody></table></div>`:''}
    ${bad.length?`<details${good.length?'':' open'}><summary>Left out (${bad.length})</summary><div class="scroll"><table><thead><tr><th>Client</th><th>Record</th><th>Period</th><th>Why</th></tr></thead><tbody>${bad.map(l=>`<tr><td>${esc(l.client_name)}</td><td>${esc(label(l.source))}</td><td>${esc(span(l))}</td><td>${esc(l.refusal)}</td></tr>`).join('')}</tbody></table></div></details>`:''}
    <p>${esc(f.reason)}<small>Confirmed by ${esc(f.confirmed_by)} on ${esc(dayName(f.confirmed_on))}</small></p><div class="actions">${good.length?'<button type="button" class="primary" data-na-send>Send for approval</button>':''}<button type="button" data-na-edit>Change the list</button></div>`;
  }
  const weeks=[1,2,3,4].map(n=>`<label class="check"><input type="checkbox" data-na-week="${n}"${f.weeks.has(n)?' checked':''}> Week ${n} (${n*7-6} to ${n*7})</label>`).join('');
  const when=f.period==='weeks'?`<label>Month<input type="month" data-na-set="month" value="${esc(f.month)}" max="${esc(r.today.slice(0,7))}"></label><fieldset><legend>Weeks</legend>${weeks}</fieldset>`:f.period==='months'?`<label>First month<input type="month" data-na-set="from" value="${esc(f.from)}" max="${esc(r.today.slice(0,7))}"></label><label>Last month<input type="month" data-na-set="to" value="${esc(f.to)}" max="${esc(r.today.slice(0,7))}"></label>`:`<label>Financial year that ends in<input type="number" data-na-set="year" min="2025" max="${Number(r.today.slice(0,4))+1}" value="${esc(f.year)}"></label>`;
  return `<fieldset><legend>Period</legend>${radio('weeks','Weeks')}${radio('months','Months')}${radio('year','A financial year')}</fieldset><div class="grid">${when}</div>
   <fieldset><legend>What had no transactions?</legend>${r.sources.map(([s,l])=>`<label class="check"><input type="checkbox" data-na-source="${s}"${f.sources.has(s)?' checked':''}${s==='payroll'&&f.period==='weeks'?' disabled':''}> ${esc(l)}</label>`).join('')}</fieldset>
   <fieldset><legend>Clients (<span data-na-count>${f.clients.size}</span> ticked)</legend><div class="grid"><label>Find a client<input type="search" data-na-find></label></div><div class="actions"><button type="button" data-na-all="yes">Tick all shown</button><button type="button" data-na-all="no">Untick all</button></div><div class="na-clients">${r.clients.map(c=>`<label class="check" data-na-name="${esc(c.client_name.toLowerCase())}"><input type="checkbox" data-na-client="${esc(c.project_id)}"${f.clients.has(c.project_id)?' checked':''}> ${esc(c.client_name)}</label>`).join('')}</div></fieldset>
   <label>Why were there no transactions?<textarea data-na-set="reason" rows="2" maxlength="1000" placeholder="For example: the client did not trade and has no eTIMS records for these weeks">${esc(f.reason)}</textarea></label>
   <div class="grid"><label>Who confirmed it?<input data-na-set="confirmed_by" maxlength="200" value="${esc(f.confirmed_by)}" placeholder="Name and role at the client, or the staff who checked"></label><label>Confirmed on<input type="date" data-na-set="confirmed_on" value="${esc(f.confirmed_on)}" max="${esc(r.today)}"></label></div>
   <div class="actions"><button type="button" class="primary" data-na-check>Check the list</button></div>`;
 };
 const card=b=>{
  const n=s=>b.lines.filter(l=>l.state===s).length,clients=new Set(b.lines.filter(l=>l.state!=='Left out').map(l=>l.client_name)).size;
  return `<section class="card" data-na-batch="${esc(b.batch_id)}"><div class="section-head"><h3>${esc(count(b.lines.length-n('Left out'),'period'))} of ${esc(count(clients,'client'))}</h3><span class="badge ${b.status==='Approved'?'':'warn'}">${esc(b.status==='Waiting'?'Waiting for approval':b.status)}</span></div>
   <p>${esc(b.reason)}<small>Confirmed by ${esc(b.confirmed_by_name)} on ${esc(dayName(b.confirmed_on))}. Prepared by ${esc(b.prepared_by_name||'')}.</small>${b.decided_by_name&&b.status!=='Withdrawn'?`<small>${esc(b.status)} by ${esc(b.decided_by_name)}${b.decision_note?': '+esc(b.decision_note):''}</small>`:''}</p>
   <details><summary>Show the periods</summary><div class="scroll"><table><thead><tr><th>Client</th><th>Record</th><th>Period</th><th>Status</th><th></th></tr></thead><tbody>${b.lines.map(l=>`<tr><td>${esc(l.client_name)}</td><td>${esc(label(l.source_key))}</td><td>${esc(span(l))}</td><td>${esc(l.state)}${l.left_out_reason||l.ended_reason?`<small>${esc(l.left_out_reason||l.ended_reason)}</small>`:''}</td><td>${l.state==='Recorded'&&b.can_end?`<button type="button" data-na-end="${esc(l.line_id)}">End</button>`:''}</td></tr>`).join('')}</tbody></table></div></details>
   ${b.can_decide||b.can_withdraw?`<label>Note${b.alone?' (needed, because you prepared the list yourself)':b.can_decide?' (needed to return the list)':' (optional)'}<input data-na-note maxlength="1000"></label><div class="actions">${b.can_decide?'<button type="button" class="primary" data-na-decide="Approved">Approve</button><button type="button" data-na-decide="Returned">Return</button>':''}${b.can_withdraw?'<button type="button" data-na-decide="Withdrawn">Withdraw</button>':''}</div>`:b.status==='Waiting'?'<p class="muted">A Supervisor, Manager or Partner approves it.</p>':''}</section>`;
 };
 const listPane=()=>st.read.batches.length?st.read.batches.map(card).join(''):'<p class="muted">No list was prepared yet.</p>';
 const html=()=>pageFrame({title:'No transactions',summary:'Record weeks, months or a year in which clients had nothing',help:HELP,esc,more:[{label:'Back to Monthly work',data:{'data-na-back':'1'}}],tabs:{active:st.tab,attribute:'data-na-tab',panel:'naPane',tabs:[{code:'new',label:'New list',count:0},{code:'lists',label:'Lists',count:st.read.batches.filter(b=>b.status==='Waiting').length}]}})+`<div id="naPane" role="tabpanel">${st.tab==='lists'?listPane():newPane()}</div>`;
 function paint(){modal('No transactions',html(),null,null,{refreshWorkspace:false});wire();}
 async function load(){const mine=st,r=await request({action:'no_activity_read'});if(st!==mine)return;st.read=r;if(!st.form)start();if(!st.tab)st.tab=r.batches.some(b=>b.can_decide)?'lists':'new';paint();}
 async function busy(button,text,fn){if(st.busy)return;st.busy=true;const mine=st,was=button.textContent;button.disabled=true;button.textContent=text;try{await fn();}catch(e){if(st===mine)notice(e.message||'That could not be done.',true);}finally{mine.busy=false;if(button.isConnected){button.disabled=false;button.textContent=was;}}}
 const payload=()=>{const f=st.form;return {project_ids:[...f.clients],sources:[...f.sources].filter(s=>s!=='payroll'||f.period!=='weeks'),period:{period:f.period,month:f.month,weeks:[...f.weeks],from:f.from,to:f.to,year:f.year}};};
 function wire(){
  const el=document.querySelector('#editorBody');if(!el)return;const f=st.form,on=(s,fn)=>el.querySelectorAll(s).forEach(fn),tick=(set,v,yes)=>set[yes?'add':'delete'](v);
  on('[data-na-tab]',b=>b.onclick=()=>{st.tab=b.dataset.naTab;paint();});on('[data-na-back]',b=>b.onclick=()=>void openMonth(null));
  on('[name="naPeriod"]',i=>i.onchange=()=>{f.period=i.value;paint();});on('[data-na-set]',i=>i.oninput=()=>{f[i.dataset.naSet]=i.value;});
  on('[data-na-week]',c=>c.onchange=()=>tick(f.weeks,Number(c.dataset.naWeek),c.checked));on('[data-na-source]',c=>c.onchange=()=>tick(f.sources,c.dataset.naSource,c.checked));
  const counted=()=>on('[data-na-count]',t=>{t.textContent=f.clients.size;});on('[data-na-client]',c=>c.onchange=()=>{tick(f.clients,c.dataset.naClient,c.checked);counted();});
  on('[data-na-find]',i=>i.oninput=()=>{const q=i.value.trim().toLowerCase();on('[data-na-name]',l=>{l.hidden=!l.dataset.naName.includes(q);});});
  on('[data-na-all]',b=>b.onclick=()=>{const yes=b.dataset.naAll==='yes';on('[data-na-name]',l=>{if(yes&&l.hidden)return;const c=l.querySelector('input');c.checked=yes;tick(f.clients,c.dataset.naClient,yes);});counted();});
  on('[data-na-check]',b=>b.onclick=()=>void busy(b,'Checking…',async()=>{
   if(f.reason.trim().length<15)throw Error('Say why there were no transactions, in at least 15 characters.');if(f.confirmed_by.trim().length<3)throw Error('Give the name of the person who confirmed it.');if(!f.confirmed_on)throw Error('Give the date of the confirmation.');
   st.checked=(await request({action:'no_activity_check',...payload()})).lines;paint();}));
  on('[data-na-edit]',b=>b.onclick=()=>{st.checked=null;paint();});
  on('[data-na-send]',b=>b.onclick=()=>void busy(b,'Sending…',async()=>{const x=await request({action:'no_activity_prepare',...payload(),reason:f.reason.trim(),confirmed_by:f.confirmed_by.trim(),confirmed_on:f.confirmed_on});notice(`${count(x.waiting,'period')} sent for approval${x.left_out?`, ${x.left_out} left out`:''}.`);st.checked=null;st.form=null;st.tab='lists';await load();}));
  on('[data-na-decide]',b=>b.onclick=()=>{const box=b.closest('[data-na-batch]'),note=box.querySelector('[data-na-note]').value.trim(),d=b.dataset.naDecide,batch_id=box.dataset.naBatch;void busy(b,'Saving…',async()=>{
   if(d==='Returned'&&note.length<10)throw Error('Say what must be corrected (at least 10 characters).');
   const x=await request(d==='Withdrawn'?{action:'no_activity_withdraw',batch_id,note}:{action:'no_activity_decide',batch_id,decision:d,note});notice(d==='Approved'?`${count(x.recorded,'period')} recorded${x.left_out?`. ${count(x.left_out,'period')} left out: see the reason on each line`:''}.`:d==='Returned'?'The list was returned.':'The list was withdrawn.');await load();});});
  on('[data-na-end]',b=>b.onclick=()=>{const id=b.dataset.naEnd;modal('End this record',`<form id="naEnd"><label>Why does it no longer hold?<textarea name="reason" rows="3" minlength="5" maxlength="1000" required></textarea></label><div class="actions"><button type="submit" class="primary">End the record</button><button type="button" id="naBack">Back</button></div></form>`,null,null,{refreshWorkspace:false});
   document.querySelector('#naBack').onclick=()=>paint();document.querySelector('#naEnd').onsubmit=e=>{e.preventDefault();const reason=String(new FormData(e.target).get('reason'));void busy(e.submitter,'Saving…',async()=>{await request({action:'no_activity_end',line_id:id,reason});notice('The record was ended.');await load();});};});
 }
 return {open:()=>{st={read:null,form:null,tab:'',checked:null,busy:false};return load();},_test:{html,payload,set:x=>{st={form:null,tab:'new',checked:null,...x};if(!st.form)start();return st;}}};
}
