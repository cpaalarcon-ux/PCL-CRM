// The Work page: My work, Work Queue (Team and Unassigned), Approvals, Projects and Calendar in one place. Each card shows the client and PIN, service, period, status, who has it,
// who reviews it and when it is due, with one icon for what to know about the client and one for the task instructions.
// The lists, who may see them and every change are decided by the server and the database.
import {nameAndNumber} from './staff-numbers.mjs';
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
import {createListKit,workFromAddress,sendOnChoice} from './staff-list-controls.mjs?v=1';
import {loadViewMode,saveViewMode,listTable} from './staff-items-view.mjs?v=20261107-annualpack-v3';
const TABS=[['mine','My work'],['queue','Work Queue'],['approvals','Approvals'],['escalations','Escalations'],['projects','Projects'],['calendar','Calendar']];
const HELP={title:'How the Work page runs',steps:['My work lists what you hold or review, earliest due date first.','Work Queue holds the team\'s work and, under Unassigned, work nobody holds yet. An Assistant asks to take it, and a Supervisor, Manager or Partner approves.',
 'Supervisors, Managers and Partners reassign work or leave it unassigned with a reason, which stays in the task history.','Escalations lists every question somebody raised for a decision, with the time to answer by. The task itself never moves.','Under Approvals, each stage shows where reviewed work stands. The person who closes work neither prepared nor reviewed it.','Projects lists every engagement you may open, with its next step. Calendar shows open work by due day.'],note:'The client icon shows what to know before starting. The document icon shows the task instructions.'};
// These tabs load and draw their own lists.
const OWN=['projects','calendar','escalations'];
const LEADS=['PARTNER','MANAGER','SUPERVISOR'];
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
export const workTabs=role=>role==='INTERN'?TABS.filter(([k])=>k==='projects'):TABS.filter(([k])=>LEADS.includes(role)||k!=='approvals');
// The lists inside Work Queue. Each keeps its own address (tab=team, tab=unassigned), so earlier links still open the same list.
export const queueLists=role=>role==='INTERN'?[]:LEADS.includes(role)?[['team','Team'],['unassigned','Unassigned']]:[['unassigned','Unassigned']];
// The tab a role acts on first (2 Jan 2027). It opens when an address names no tab; what each role may see does not change.
export const firstTab=role=>({PARTNER:'approvals',MANAGER:'team',SUPERVISOR:'team',INTERN:'projects'})[role]||'mine';
const tabFor=list=>['team','unassigned'].includes(list)?'queue':list;
const iso=v=>v?String(v).slice(0,10):'';
export function periodText(from,to){
 const a=iso(from),b=iso(to);if(!a)return '';
 const day=v=>`${Number(v.slice(8))} ${MONTHS[Number(v.slice(5,7))-1].slice(0,3)}`;
 const last=new Date(Date.UTC(Number(a.slice(0,4)),Number(a.slice(5,7)),0)).toISOString().slice(0,10);
 return a.endsWith('-01')&&b===last?`${MONTHS[Number(a.slice(5,7))-1]} ${a.slice(0,4)}`:`${day(a)}${b&&b!==a?` to ${day(b)}`:''} ${(b||a).slice(0,4)}`;
}
// The stages under Approvals. The first list is everything waiting for this person, with the requests to take work.
export const STAGES=[['','All to review'],['check','To check'],['returned','Returned'],['client','With the client'],['closure','To close'],['closed','Closed, last 30 days']];
export const dueDay=v=>v?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',day:'numeric',month:'short',year:'numeric'}).format(new Date(v)):'No due date';
export function createWorkPageUI(ctx){
 const {esc,request,notice,modal,form,render,me,snapshot,openTask,firm=()=>'',firms=()=>[],escalations=null,readListLocation=()=>'',saveListLocation=()=>{},document:doc=globalThis.document}=ctx;
 const FIELDS=['search','firm_id','staff_id','service','period','due_before'],blank=()=>({...Object.fromEntries(FIELDS.map(k=>[k,''])),view:'all',sort:'due',size:50}),plainStage=()=>({search:'',view:'all',sort:'waiting',size:50});
 let st={tab:'mine',stage:'',staged:null,filters:{...blank(),...workFromAddress('tasks',readListLocation())},stageFilters:plainStage(),offset:0,read:null,key:'',busy:false,error:''},seen=null,ticket=0,topFirm=firm();
 // A table is the usual layout. On a narrow screen the same work is always shown as cards, so nothing is cut off.
 let storage=null;try{storage=globalThis.localStorage;}catch{/* the display choice is only a convenience */}
 let mode=loadViewMode(storage,'work')==='cards'?'cards':'list';
 const narrow=()=>!!globalThis.matchMedia?.('(max-width:768px)').matches,asTable=()=>mode==='list'&&!narrow();
 const switchBar=()=>narrow()?'':`<div class="list-show items-switch" role="group" aria-label="Show work as">${[['list','Table'],['cards','Cards']].map(([k,l])=>`<button type="button" data-wk-show="${k}" aria-pressed="${k===mode}"${k===mode?' class="active"':''}>${l}</button>`).join('')}</div>`;
 const who=(id,name)=>nameAndNumber((st.read?.staff||[]).find(s=>s.staff_id===id)||{full_name:name});
 const lead=()=>LEADS.includes(me().category_code);
 // The firm chosen at the top of the page wins over the one in the filters.
 const wanted=()=>({...st.filters,firm_id:firm()||st.filters.firm_id});
 const keyNow=()=>JSON.stringify([st.tab,wanted(),st.offset,st.stage,st.stage&&st.stageFilters]);
 const askTasks=more=>({action:'work_read',tab:st.tab,...wanted(),offset:st.offset,...more}),askStage=more=>({action:'work_review_stage',stage:st.stage,firm_id:firm(),...st.stageFilters,offset:st.offset,...more});
 const listKit=(list,key,ask)=>createListKit({list,esc,document:doc,person:()=>me().staff_id,modal,form,notice,get:()=>st[key],set:change=>{Object.assign(st[key],change);st.offset=0;render();},move:to=>{st.offset=to;render();},exportFile:()=>request(ask({export:true}))});
 const tasksKit=listKit('tasks','filters',askTasks),stageKit=listKit('stage','stageFilters',askStage);
 const btn=(act,id,label,cls='')=>`<button type="button"${cls?` class="${cls}"`:''} data-wk="${act}" data-id="${esc(id)}">${esc(label)}</button>`;
 async function load(){
  const mine=++ticket,key=keyNow();st.key=key;st.busy=true;st.error='';
  if(st.tab==='approvals'&&st.stage){
   try{const r=await request(askStage());if(mine!==ticket)return;st.staged=r;}catch(e){if(mine!==ticket)return;st.staged=null;st.error=e.message||'The review list could not be loaded.';}
   st.busy=false;return render();
  }
  try{const r=await request(askTasks());if(mine!==ticket)return;st.read=r;}
  catch(e){if(mine!==ticket)return;st.read=null;st.error=e.message||'The work list could not be loaded.';}
  st.busy=false;render();
 }
 const actions=(c,r)=>{
  if(r.tab==='unassigned'&&!r.lead)return c.my_request?`<span class="badge warn">Waiting for approval</span>${btn('withdraw',c.my_request,'Withdraw')}`:btn('ask',c.task_id,'Ask to take it','primary');
  const open=btn('open',c.task_id,r.tab==='approvals'?'Open and review':'Open',r.tab==='unassigned'?'':'primary');
  return (r.tab==='unassigned'?btn('assign',c.task_id,'Assign','primary'):'')+open+(c.can_reassign&&r.tab!=='unassigned'?`<details class="page-more"><summary aria-label="More actions for ${esc(c.task_name)}">More</summary><div class="page-more-body">${btn('assign',c.task_id,'Reassign')}${btn('release',c.task_id,'Leave unassigned')}</div></details>`:'');
 };
 const card=(c,r)=>`<li class="wk-card${c.overdue?' late':''}">
  <div class="wk-main"><h3>${esc(c.task_name)}</h3><p>${esc(c.client_name)}${c.kra_pin?` <span class="muted">${esc(c.kra_pin)}</span>`:''}</p></div>
  <div class="wk-icons"><button type="button" class="wk-icon" data-wk="client" data-id="${esc(c.task_id)}" title="What to know about the client" aria-label="What to know about ${esc(c.client_name)}"><span aria-hidden="true">i</span></button><button type="button" class="wk-icon" data-wk="how" data-id="${esc(c.task_id)}" title="Task instructions" aria-label="Instructions for ${esc(c.task_name)}"><span aria-hidden="true">≡</span></button></div>
  <dl><div><dt>Service</dt><dd>${esc(c.service_name||'')}</dd></div><div><dt>Period</dt><dd>${esc(periodText(c.period_start,c.period_end)||'Not set')}</dd></div><div><dt>Status</dt><dd>${esc(c.status==='Pending'?'Not started':c.status)}</dd></div>
   <div><dt>With</dt><dd>${esc(who(c.assigned_to,c.assignee_name)||'Nobody yet')}</dd></div><div><dt>Reviewer</dt><dd>${esc(who(c.reviewer_id,c.reviewer_name)||'Not named')}</dd></div><div><dt>Due</dt><dd>${esc(dueDay(c.due_at))}${c.overdue?' <strong class="wk-late">Overdue</strong>':''}</dd></div></dl>
  ${c.held_reason&&['Blocked','Paused','Waiting on client'].includes(c.status)?`<p class="page-alert ${c.status==='Blocked'?'bad':'wait'}" role="status">${esc(c.status)}: ${esc(c.held_reason)}</p>`:''}
  <div class="wk-actions">${actions(c,r)}</div></li>`;
 // The same facts and the same buttons as a card, one line for each task.
 const icons=c=>`<button type="button" class="wk-icon" data-wk="client" data-id="${esc(c.task_id)}" title="What to know about the client" aria-label="What to know about ${esc(c.client_name)}"><span aria-hidden="true">i</span></button><button type="button" class="wk-icon" data-wk="how" data-id="${esc(c.task_id)}" title="Task instructions" aria-label="Instructions for ${esc(c.task_name)}"><span aria-hidden="true">≡</span></button>`;
 const two=(a,b)=>`${a}${b?`<small>${b}</small>`:''}`,clientLine=c=>`${esc(c.client_name)}${c.kra_pin?` · ${esc(c.kra_pin)}`:''}`;
 const lateMark=c=>c.overdue?' <strong class="wk-late">Overdue</strong>':'';
 const taskTable=(cards,r)=>`<div class="wk-table" data-unfolded>${listTable(['Task and client','Service and period','With and reviewer','Status','Due','Next action'],cards.map(c=>[
  two(`<b>${esc(c.task_name)}</b>`,clientLine(c)),two(esc(c.service_name||''),esc(periodText(c.period_start,c.period_end)||'Period not set')),
  two(esc(who(c.assigned_to,c.assignee_name)||'Nobody yet'),`Reviewer: ${esc(who(c.reviewer_id,c.reviewer_name)||'not named')}`),
  two(esc(c.status==='Pending'?'Not started':c.status),c.held_reason&&['Blocked','Paused','Waiting on client'].includes(c.status)?esc(c.held_reason):''),
  `${esc(dueDay(c.due_at))}${lateMark(c)}`,`<div class="wk-row-actions">${actions(c,r)}${icons(c)}</div>`]))}</div>`;
 const stageNote=c=>['check','closure'].includes(c.stage_group)&&!c.can_act?c.stage_group==='closure'?'Another Manager or Partner closes this: someone who neither prepared nor reviewed it.':'Another reviewer checks this.':'';
 const stageTable=cards=>`<div class="wk-table" data-unfolded>${listTable(['Task and client','Service and period','Prepared by and reviewer','Waiting',cards[0]?.stage_group==='closed'?'Closed':'Due','Next action'],cards.map(c=>[
  two(`<b>${esc(c.task_name)}</b>`,clientLine(c)),two(esc(c.service_name||''),esc(periodText(c.period_start,c.period_end)||'Period not set')),
  two(esc(nameAndNumber(c.assignee_name)||'Nobody yet'),`Reviewer: ${esc(nameAndNumber(c.reviewer_name)||'not named')}`),
  c.stage_group==='closed'?'—':`${esc(Number(c.waiting_days||0))} working days${c.late?' <strong class="wk-late">Too long</strong>':''}`,
  `${esc(dueDay(c.stage_group==='closed'?c.since:c.due_at))}${lateMark(c)}`,
  two(`<div class="wk-row-actions">${btn('open',c.task_id,c.can_act?c.stage_group==='closure'?'Open and close':'Open and review':'Open',c.can_act?'primary':'')}</div>`,esc(stageNote(c)))]))}</div>`;
 const requestRow=q=>`<li class="wk-card"><div class="wk-main"><h3>${esc(who(q.requested_by,q.requester_name))} asks to take ${esc(q.task_name)}</h3><p>${esc(q.client_name)}${q.kra_pin?` <span class="muted">${esc(q.kra_pin)}</span>`:''}</p></div>
  <dl><div><dt>Due</dt><dd>${esc(dueDay(q.due_at))}</dd></div><div><dt>Asked on</dt><dd>${esc(dueDay(q.requested_at))}</dd></div><div><dt>Open tasks now</dt><dd>${esc(q.open_tasks)}</dd></div>${q.note?`<div><dt>Note</dt><dd>${esc(q.note)}</dd></div>`:''}</dl>
  ${q.on_leave?'<p class="page-alert wait" role="status">This person is on approved leave today.</p>':''}<div class="wk-actions">${btn('approve',q.request_id,'Approve','primary')}${btn('decline',q.request_id,'Decline')}</div></li>`;
 const EMPTY={mine:'You have no open work.',team:'No work matches these filters.',unassigned:'Every task has someone. New unassigned work appears here.',approvals:'Nothing is waiting for your approval.'};
 function filters(r){
  const f=st.filters,all=firms(),fixed=firm(),opt=(v,l,on)=>`<option value="${esc(v)}"${v===on?' selected':''}>${esc(l)}</option>`;
  return `<form class="wk-filters" data-wk-filters><label>Client, PIN or task<input type="search" id="wkSearch" name="search" maxlength="140" value="${esc(f.search)}"></label>
   ${all.length>1?`<label>Firm<select name="firm_id"${fixed?' disabled title="Set by the firm chosen at the top of the page"':''}>${opt('','All firms',fixed||f.firm_id)}${all.map(x=>opt(x.firm_id,x.legal_name||x.firm_code,fixed||f.firm_id)).join('')}</select></label>`:''}
   ${r?.lead&&st.tab==='team'?`<label>Held by<select name="staff_id">${opt('','Everyone',f.staff_id)}${r.people.map(p=>opt(p.staff_id,nameAndNumber(p),f.staff_id)).join('')}</select></label>`:''}
   <label>Service<select name="service">${opt('','All services',f.service)}${(r?.services||[]).map(s=>opt(s.service_code,s.service_name,f.service)).join('')}</select></label>
   <label>Period<input type="month" name="period" min="2020-01" max="2099-12" value="${esc(f.period)}"></label>
   <label>Due by<input type="date" name="due_before" value="${esc(f.due_before)}"></label><button type="submit">Filter</button>${FIELDS.some(k=>f[k])?btn('clear','','Clear'):''}</form>`;
 }
 const stageRow=c=>`<li class="wk-card${c.late||c.overdue?' late':''}"><div class="wk-main"><h3>${esc(c.task_name)}</h3><p>${esc(c.client_name)}${c.kra_pin?` <span class="muted">${esc(c.kra_pin)}</span>`:''}</p></div>
  <dl><div><dt>Service</dt><dd>${esc(c.service_name||'')}</dd></div><div><dt>Period</dt><dd>${esc(periodText(c.period_start,c.period_end)||'Not set')}</dd></div><div><dt>Prepared by</dt><dd>${esc(nameAndNumber(c.assignee_name)||'Nobody yet')}</dd></div><div><dt>Reviewer</dt><dd>${esc(nameAndNumber(c.reviewer_name)||'Not named')}</dd></div><div><dt>${c.stage_group==='closed'?'Closed':'Due'}</dt><dd>${esc(dueDay(c.stage_group==='closed'?c.since:c.due_at))}${c.overdue?' <strong class="wk-late">Overdue</strong>':''}</dd></div>${c.stage_group==='closed'?'':`<div><dt>Waiting</dt><dd>${esc(Number(c.waiting_days||0))} working days${c.late?' <strong class="wk-late">Too long</strong>':''}</dd></div>`}</dl>
  ${['check','closure'].includes(c.stage_group)&&!c.can_act?`<p class="page-alert wait">${c.stage_group==='closure'?'Another Manager or Partner closes this: someone who neither prepared nor reviewed it.':'Another reviewer checks this.'}</p>`:''}<div class="wk-actions">${btn('open',c.task_id,c.can_act?c.stage_group==='closure'?'Open and close':'Open and review':'Open',c.can_act?'primary':'')}</div></li>`;
 const stageBar=()=>`<div class="wk-switch" role="group" aria-label="Review stage">${STAGES.map(([k,l])=>`<button type="button" class="chip${k===st.stage?' on':''}" aria-pressed="${k===st.stage}" data-wk-stage="${k}">${esc(l)}${k&&k!=='closed'&&st.staged?.counts?.[k]?`<span class="n">${esc(st.staged.counts[k])}</span>`:''}</button>`).join('')}</div>`;
 function pane(){
  if(st.tab==='escalations')return escalations?escalations.pane():'';
  return (st.tab==='approvals'?stageBar():'')+list();
 }
 function list(){
  if(st.tab==='approvals'&&st.stage){
   const f=st.stageFilters,head=(st.staged?.stage===st.stage&&st.staged.cards.length?switchBar():'')+(st.stage==='closed'?'':stageKit.views(st.staged?.stage===st.stage?st.staged.views:null,st.stage==='check'?[]:['late']))+`<form class="wk-filters" data-wk-stage-search><label>Client, PIN or task<input type="search" name="search" maxlength="140" value="${esc(f.search)}"></label><button type="submit">Search</button>${f.search?btn('clear-stage','','Clear'):''}</form>`+stageKit.tools();
   if(st.error)return head+`<p class="page-alert bad" role="alert">${esc(st.error)}</p>${btn('retry','','Try again')}`;
   const s=st.staged?.stage===st.stage?st.staged:null;if(!s)return head+'<p class="muted" role="status">Loading work…</p>';
   return head+(s.cards.length?`${asTable()?stageTable(s.cards):`<ul class="wk-list">${s.cards.map(stageRow).join('')}</ul>`}${s.total===undefined?'':stageKit.pages({offset:s.offset,total:s.total,shown:s.cards.length})}`:`<p class="empty">${f.search||f.view!=='all'?'No work matches.':'Nothing is at this stage.'}</p>`);
  }
  const r=st.read&&st.read.tab===st.tab?st.read:null;
  if(st.error)return `<p class="page-alert bad" role="alert">${esc(st.error)}</p>${btn('retry','','Try again')}`;
  if(!r)return '<p class="muted" role="status">Loading work…</p>';
  const answered=r.tab==='unassigned'?(r.my_requests||[]).filter(q=>q.status==='Declined').slice(0,3):[];
  const reqs=r.tab==='approvals'?r.requests:[];
  const narrowed=FIELDS.some(k=>wanted()[k])||st.filters.view!=='all';
  return (r.cards.length?switchBar():'')+tasksKit.views(r.views,st.tab==='approvals'?['not_started','in_progress','waiting','blocked','in_review']:st.tab==='unassigned'?['in_review']:[])+filters(r)+tasksKit.tools()+answered.map(q=>`<p class="page-alert wait" role="status">Your request for ${esc(q.task_name)} was declined. ${esc(q.decision_note||'')}</p>`).join('')
   +(reqs.length?`<h2 class="wk-head">Requests to take work</h2><ul class="wk-list">${reqs.map(requestRow).join('')}</ul>${r.cards.length?'<h2 class="wk-head">Work to review</h2>':''}`:'')
   +(r.cards.length?asTable()?taskTable(r.cards,r):`<ul class="wk-list">${r.cards.map(c=>card(c,r)).join('')}</ul>`:reqs.length?'':`<p class="empty">${esc(narrowed?EMPTY.team:EMPTY[r.tab])}</p>`)
   +tasksKit.pages({offset:r.offset||0,total:r.total||0,shown:r.cards.length});
 }
 // Draws the page. `projects` is the engagement list and `calendar` the due days, each drawn only while its tab is open; `actions` gives the main button and the More menu of a list.
 function view({projects,calendar=()=>'',actions=null,title=''}){
  const role=me().category_code,tabs=workTabs(role),lists=queueLists(role);if(!tabs.some(([k])=>k===tabFor(st.tab))||tabFor(st.tab)==='queue'&&!lists.some(([k])=>k===st.tab))st.tab=tabs[0][0];
  const active=tabFor(st.tab);const {primary=null,more=[],moreHtml=''}=actions?.(st.tab)||{};
  if(topFirm!==firm()){topFirm=firm();st.offset=0;}
  if(st.tab!=='projects')saveListLocation(OWN.includes(st.tab)||st.stage?'':tasksKit.address());
  if(!OWN.includes(st.tab)&&(seen!==snapshot()||st.key!==keyNow())){seen=snapshot();void load();}
  const counts=st.read?.counts||{},late=st.read&&st.read.tab===st.tab?st.read.views?.overdue??st.read.cards.filter(c=>c.overdue).length:0;
  return `<section class="card" id="workPage">${pageFrame({title:st.tab==='projects'&&title||'Projects & Tasks',help:HELP,esc,primary,more,moreHtml,
    // The Overdue view shows the same number in red, so the message is only for a list without counts.
    alerts:late&&!st.read?.views&&['mine','team'].includes(st.tab)?[{tone:'bad',text:`${late} ${late===1?'task on this list is':'tasks on this list are'} overdue.`}]:[],
    tabs:{active,attribute:'data-wk-tab',panel:'workPane',tabs:tabs.map(([code,label])=>({code,label,count:code==='queue'?counts.unassigned||0:counts[code]||0}))}})}
   <div id="workPane" role="tabpanel" aria-label="${esc(tabs.find(([k])=>k===active)[1])}">${active==='queue'&&lists.length>1?`<div class="wk-switch" role="group" aria-label="Work Queue list">${lists.map(([k,l])=>`<button type="button" class="chip${k===st.tab?' on':''}" aria-pressed="${k===st.tab}" data-wk-list="${k}">${esc(l)}${counts[k]?`<span class="n">${counts[k]}</span>`:''}</button>`).join('')}</div>`:''}${st.tab==='projects'?projects():st.tab==='calendar'?calendar():pane()}</div></section>`;
 }
 const find=id=>st.read?.cards.find(c=>c.task_id===id);
 const run=async(payload,done)=>{try{await request(payload);notice(done);}catch(e){notice(e.message||'That could not be saved.',true);}await load();};
 const reason=(label,min=10)=>`<label class="full">${esc(label)}<textarea name="reason" rows="3" minlength="${min}" maxlength="500" required></textarea></label>`;
 async function assign(c){
  const {people}=await request({action:'work_people',task_id:c.task_id});
  if(!people.length){notice('No active Assistant in this firm can take the task.',true);return;}
  modal(c.assigned_to?'Reassign task':'Assign task',form(`<p class="full"><strong>${esc(c.task_name)}</strong><br>${esc(c.client_name)}</p><label class="full">Assistant<select name="staff_id" required><option value="">Choose an Assistant</option>${people.map(p=>`<option value="${esc(p.staff_id)}">${esc(nameAndNumber(p))} (${esc(p.open_tasks)} open${p.on_leave?', on leave':''})</option>`).join('')}</select></label>${people.some(p=>p.on_leave)?'<label class="full check"><input type="checkbox" name="confirm_leave"> Assign even if this person is on leave</label>':''}${reason('Reason')}`,c.assigned_to?'Reassign':'Assign'),
   f=>request({action:'work_reassign',task_id:c.task_id,revision:String(c.revision),staff_id:f.get('staff_id'),reason:f.get('reason'),confirm_leave:f.has('confirm_leave')}),()=>load(),{refreshWorkspace:false,successMessage:'The task was assigned.'});
 }
 async function client(c){
  const u=await request({action:'work_understanding',task_id:c.task_id}),end=u.year_end_month?`${u.year_end_day||''} ${MONTHS[u.year_end_month-1]}`.trim():'Not set';
  const row=(k,v)=>`<div><dt>${esc(k)}</dt><dd>${esc(v||'Not recorded')}</dd></div>`;
  modal(u.client_name,`<dl class="task-facts">${row('KRA PIN',u.kra_pin)}${row('Sector',u.sector)}${row('Financial year end',end)}${row('Opening balances',u.opening_balances)}${row('Activities',(u.activities||[]).join(', '))}${row('This work',[c.service_name,periodText(c.period_start,c.period_end)].filter(Boolean).join(', '))}</dl>${u.can_open_file?`<div class="actions"><button type="button" data-client-open="${esc(u.client_id)}">Open the client file</button></div>`:''}<p class="muted">Opening this is recorded.</p>`,null,null,{refreshWorkspace:false});
 }
 const how=c=>modal('Task instructions',`<h3>${esc(c.task_name)}</h3><p class="preserve-lines">${esc(c.description||'No instructions are written for this task. Ask the reviewer if anything is unclear.')}</p>`,null,null,{refreshWorkspace:false});
 async function act(name,id){
  if(name==='open')return openTask(id);
  if(name==='retry')return load();
  if(name==='clear'){for(const k of FIELDS)st.filters[k]='';st.offset=0;return render();}
  if(name==='clear-stage'){st.stageFilters.search='';st.offset=0;return render();}
  if(name==='withdraw')return run({action:'work_pull_withdraw',request_id:id},'Your request was withdrawn.');
  if(name==='approve')return run({action:'work_pull_decide',request_id:id,approve:true},'Approved. The task is now with them.');
  if(name==='decline')return modal('Decline the request',form(reason('Tell them why'),'Decline'),f=>request({action:'work_pull_decide',request_id:id,approve:false,note:f.get('reason')}),()=>load(),{refreshWorkspace:false,successMessage:'The request was declined.'});
  const c=find(id);if(!c)return;
  if(name==='client')return client(c);
  if(name==='how')return how(c);
  if(name==='assign')return assign(c);
  if(name==='ask')return modal('Ask to take this work',form(`<p class="full"><strong>${esc(c.task_name)}</strong><br>${esc(c.client_name)}. Due ${esc(dueDay(c.due_at))}.</p><label class="full">Note for the reviewer (optional)<textarea name="note" rows="2" maxlength="500"></textarea></label>`,'Send request'),
   f=>request({action:'work_pull_request',task_id:id,note:f.get('note')||''}),()=>load(),{refreshWorkspace:false,successMessage:'Request sent. You will be told when it is answered.'});
  if(name==='release')return modal('Leave task unassigned',form(`<p class="full"><strong>${esc(c.task_name)}</strong><br>It leaves ${esc(who(c.assigned_to,c.assignee_name)||'the current holder')} and goes to the Unassigned list.</p>${reason('Reason')}`,'Leave unassigned'),
   f=>request({action:'work_release',task_id:id,revision:String(c.revision),reason:f.get('reason')}),()=>load(),{refreshWorkspace:false,successMessage:'The task is on the Unassigned list.'});
 }
 // A link may carry the filters of the list it opens; a tab that is pressed starts plain.
 function setTab(tab,fromLink=false){
  const role=me().category_code,lists=queueLists(role).map(([k])=>k);
  if(tab==='queue'||tab==='team'&&!lists.includes('team'))tab=lists.includes(st.tab)?st.tab:lists[0];
  if(!tab||!workTabs(role).some(([k])=>k===tabFor(tab))||tab===st.tab)return false;st.tab=tab;st.stage='';st.filters={...blank(),...(fromLink?workFromAddress('tasks',readListLocation()):null)};st.offset=0;return true;}
 doc?.addEventListener('click',e=>{
  const t=e.target.closest?.('[data-wk-tab]');if(t){if(setTab(t.dataset.wkTab)){render();doc.querySelector(`[data-wk-tab="${tabFor(st.tab)}"]`)?.focus();}return;}
  const l=e.target.closest?.('[data-wk-list]');if(l){if(setTab(l.dataset.wkList)){render();doc.querySelector(`[data-wk-list="${st.tab}"]`)?.focus();}return;}
  const g=e.target.closest?.('[data-wk-stage]');if(g){st.stage=g.dataset.wkStage;st.stageFilters=plainStage();st.offset=0;render();doc.querySelector(`[data-wk-stage="${st.stage}"]`)?.focus();return;}
  const w=e.target.closest?.('[data-wk-show]');if(w){mode=w.dataset.wkShow==='cards'?'cards':'list';saveViewMode(storage,'work',mode);render();doc.querySelector(`[data-wk-show="${mode}"]`)?.focus();return;}
  const b=e.target.closest?.('#workPage [data-wk]');if(!b||b.disabled)return;
  b.disabled=true;Promise.resolve(act(b.dataset.wk,b.dataset.id)).catch(x=>notice(x.message||'That could not be opened.',true)).finally(()=>{b.disabled=false;});
 });
 sendOnChoice(doc,'[data-wk-filters]');
 doc?.addEventListener('submit',e=>{
  const s=e.target.closest?.('[data-wk-stage-search]');if(s){e.preventDefault();st.stageFilters.search=String(new FormData(s).get('search')||'').trim();st.offset=0;render();return;}
  const f=e.target.closest?.('[data-wk-filters]');if(!f)return;e.preventDefault();const v=new FormData(f);for(const k of FIELDS)st.filters[k]=String(v.get(k)||'').trim();st.offset=0;render();});
 return {view,setTab,tab:()=>st.tab,first:()=>firstTab(me().category_code),reload:load};
}
