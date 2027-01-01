// People & Time, Weekly timesheets: my week beside my attendance, the weeks of the people I answer for, and, for Partners, when weeks start to apply.
// A difference is shown and explained. It is never corrected by itself and never read as misconduct.
import {windowPages} from './staff-tool-pages.mjs?v=1&tp=1';
import {pageTabs} from './staff-page-frame.mjs?v=20261227-r3';
const DAY=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'}),clock=v=>v?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(v)):'';
const iso=v=>String(v||'').slice(0,10),at=v=>new Date(iso(v)+'T00:00:00Z'),plus=(d,n)=>new Date(at(d).getTime()+n*86400000).toISOString().slice(0,10);
export const mondayOf=d=>plus(d,-((at(d).getUTCDay()+6)%7));
export const hm=m=>m==null?'':`${Math.floor(Math.abs(m)/60)}:${String(Math.abs(Math.round(m))%60).padStart(2,'0')}`;
export const weekLabel=w=>`${DAY.format(at(w))} to ${DAY.format(at(plus(w,6)))}`;
const TONE={Approved:'ok',Submitted:'warn',Checked:'warn',Returned:'bad'},WORDS={Draft:'Not sent',Submitted:'Sent',Checked:'Checked by the Supervisor'};
const badge=s=>`<span class="badge ${TONE[s]||''}">${WORDS[s]||s}</span>`;
export function weekView(w,{esc,button,explain=false}){
 const rows=w.days.map(d=>{const used=d.tasks+d.internal,left=d.attended==null?null:d.attended-used;
  return `<tr><td>${DAY.format(at(d.day))}${d.working?'':`<small>${esc(d.why||'')}</small>`}</td><td>${d.attendance==='On leave'?'On leave':d.clock_in?`${clock(d.clock_in)} to ${clock(d.clock_out)||'open'}`:'—'}${d.to_review?'<small class="missing">Waiting for a decision</small>':''}</td><td class="num">${hm(d.attended)}</td><td class="num">${d.tasks?hm(d.tasks):''}</td><td class="num">${d.internal?hm(d.internal):''}</td><td class="num">${left==null?'':left<0?'over by '+hm(left):hm(left)}</td><td>${d.flag?`<b>${esc(d.flag)}</b>`:''}${explain&&d.flag&&d.flag!=='Not finished'?`<input type="text" data-week-reason="${iso(d.day)}" aria-label="Reason for ${DAY.format(at(d.day))}" maxlength="500" placeholder="Why?" value="${esc(d.reason||'')}">`:d.reason?`<small>${esc(d.reason)}</small>`:''}</td></tr>`;}).join('');
 const sum=k=>w.days.reduce((n,d)=>n+(d[k]||0),0),entries=[...w.entries.map(e=>({day:e.work_date,what:`${esc(e.client?e.client+' · ':'')}${esc(e.project)}<small>${esc([e.task,e.description].filter(Boolean).join(': '))}</small>`,hours:e.hours,kind:e.billable?'Billable':'Not billable',state:badge(e.status==='Submitted'?'Submitted':e.status)})),
  ...w.internal.map(e=>({day:e.work_date,what:`${esc(e.code)}<small>${esc(e.description)}</small>`,hours:e.hours,kind:`Internal, ${esc(e.firm)}`,state:explain?button('week-internal','Change',e.entry_id)+button('week-internal-remove','Remove',e.entry_id):''}))].sort((a,b)=>iso(a.day).localeCompare(iso(b.day)));
 return `<div class="scroll"><table class="week-compare"><thead><tr><th>Day</th><th>At work</th><th class="num">Attendance</th><th class="num">On tasks</th><th class="num">Internal</th><th class="num">Not on any work</th><th>To explain</th></tr></thead><tbody>${rows}<tr><th scope="row">Week</th><td></td><th class="num">${hm(sum('attended'))}</th><th class="num">${hm(sum('tasks'))}</th><th class="num">${hm(sum('internal'))}</th><td></td><td></td></tr></tbody></table></div>
 <p class="muted">Hours and minutes. A difference of up to ${Number(w.tolerance)} minutes a day needs no reason.</p>
 <h3 class="section-space">Entries</h3>${entries.length?`<div class="scroll"><table><thead><tr><th>Day</th><th>Work</th><th class="num">Hours</th><th>Kind</th><th>State</th></tr></thead><tbody>${entries.map(e=>`<tr><td>${DAY.format(at(e.day))}</td><td>${e.what}</td><td class="num">${Number(e.hours).toFixed(2)}</td><td>${e.kind}</td><td>${e.state}</td></tr>`).join('')}</tbody></table></div>`:'<p class="empty">No time entered for this week.</p>'}
 ${w.history.length?`<details class="settings-fold"><summary>History (${w.history.length})</summary><ul>${w.history.map(h=>`<li>${esc(h.action)}, version ${Number(h.version)}, ${esc(h.by)}, ${DAY.format(new Date(h.at))} ${clock(h.at)}${h.note?`. ${esc(h.note)}`:''}</li>`).join('')}</ul></details>`:''}`;
}
const VIEWS=[['waiting','Waiting for a decision',r=>['Submitted','Checked'].includes(r.status)],['missing','Late',r=>r.late],['returned','Sent back',r=>r.status==='Returned'],['approved','Approved',r=>r.status==='Approved'],['all','All',()=>true]];
export function teamView(rows,view,{esc,button}){
 const test=VIEWS.find(v=>v[0]===view)?.[2]||VIEWS[0][2],shown=rows.filter(test);
 return `<div class="actions subnav">${VIEWS.map(([k,l,f])=>button('weeks-view',`${l} (${rows.filter(f).length})`,k,k===view?'class="primary" aria-pressed="true"':'aria-pressed="false"')).join('')}</div>${shown.length?`<div class="scroll"><table><thead><tr><th>Staff</th><th>Week</th><th class="num">Attendance</th><th class="num">On tasks</th><th class="num">Internal</th><th class="num">Days explained</th><th>State</th><th>Action</th></tr></thead><tbody>${shown.map(r=>`<tr><td>${esc(r.staff)}</td><td>${weekLabel(r.week_start)}</td>${['attended','tasks','internal'].map(k=>`<td class="num">${r.totals?hm(r.totals[k]):''}</td>`).join('')}<td class="num">${r.totals?Number(r.totals.flags):''}</td><td>${badge(r.status)}${r.decided_by?`<small>${esc(r.decided_by)}</small>`:r.checked_by?`<small>${esc(r.checked_by)}</small>`:''}</td><td>${button('weeks-person','Open',`${r.staff_id}|${iso(r.week_start)}`)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="empty">Nothing here.</p>'}`;
}
export function rulesView(rules,{esc,button,shortDate,table,canSet}){
 const now=rules.find(r=>r.started);
 return `<p>${now?.active?`Weeks are sent for approval since ${shortDate(now.starts_on)}.${now.supervisor_check?' The Supervisor checks first.':''}`:'Weekly timesheets do not apply yet. Time is submitted and approved entry by entry, as before.'}</p>${rules.length?table(['From','Applies','Supervisor checks first','Minutes without a reason','Why',''],rules.map(r=>[shortDate(r.starts_on),r.active?'Yes':'No',r.supervisor_check?'Yes':'No',Number(r.tolerance_minutes),`${esc(r.reason)}<small>${esc(r.set_by)}</small>`,canSet&&!r.started?button('weeks-rule-withdraw','Withdraw',r.rule_id):''])):''}${canSet?`<div class="actions">${button('weeks-rule','Set when weeks apply','','class="primary"')}</div>`:''}`;
}
const OT={Waiting:['warn','Waiting'],Approved:['ok','Approved'],Declined:['bad','Declined'],Withdrawn:['','Withdrawn'],Cancelled:['','Cancelled']};
export function overtimeView(rows,{esc,button,team=false}){
 if(!rows.length)return `<p class="empty">${team?'Nobody has asked for overtime.':'You have not asked for overtime.'}</p>`;
 return `<div class="scroll"><table><thead><tr>${team?'<th>Staff</th>':''}<th>Day</th><th class="num">Hours asked</th><th>For</th>${team?'<th class="num">At work that day</th>':''}<th>State</th><th>Action</th></tr></thead><tbody>${rows.map(r=>`<tr>${team?`<td>${esc(r.staff)}<small>${esc(r.firm)}</small></td>`:''}<td>${DAY.format(at(r.work_date))}<small>${r.off_day?esc(r.why||'Not a working day'):r.asked_before?'':'Asked after the day'}</small></td><td class="num">${Number(r.hours).toFixed(2)}</td><td>${esc(r.reason)}</td>${team?`<td class="num">${r.recorded==null?'':hm(r.recorded)}<small>${r.off_day?'':`usual hours ${hm(r.usual)}`}</small></td>`:''}<td><span class="badge ${OT[r.status][0]}">${OT[r.status][1]}</span>${r.status==='Approved'?`<small>${Number(r.approved_hours).toFixed(2)} hours, ${r.outcome==='Pay'?'for payroll to review':'as time off'}</small>`:''}${r.decided_by?`<small>${esc(r.decided_by)}: ${esc(r.decision_note||'')}</small>`:''}</td><td>${r.status==='Waiting'?team?button('weeks-ot-decide','Decide',r.overtime_id):button('weeks-ot-withdraw','Withdraw',r.overtime_id):team&&r.status==='Approved'?button('weeks-ot-cancel','Cancel',r.overtime_id):''}</td></tr>`).join('')}</tbody></table></div>`;
}
export function createTimeWeeksUI({ctx,button,table,area}){
 const {esc,request,modal,form,field,select,shortDate}=ctx,page=ctx.page||windowPages(modal),me=()=>ctx.data().me,leads=()=>['PARTNER','MANAGER','SUPERVISOR'].includes(me().category_code),today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
 let tab='mine',week='',person='',view='waiting',data=null,codes=[],rows=null,rules=null,overtime=null,kept={};
 const tabs=()=>[['mine','My week'],...(leads()?[['team','Other people']]:[]),['overtime','Overtime'],...(['PARTNER','MANAGER'].includes(me().category_code)?[['rules','When weeks apply']]:[])];
 const other=()=>tab==='team'&&person;
 function steps(w){
  const open=['Draft','Returned'].includes(w.status),out=[];
  if(w.mine){if(open&&w.required)out.push(button('week-send','Send this week','','class="primary"'));if(w.status==='Submitted')out.push(button('week-back','Take it back'));if(open)out.push(button('week-internal','+ Internal work'));return out.join('');}
  if(['Submitted','Checked'].includes(w.status)){if(w.may_check&&w.status==='Submitted')out.push(button('week-decide','Mark as checked','Checked','class="primary"'));if(w.may_review)out.push(button('week-decide','Approve the week','Approved','class="primary"'));out.push(button('week-decide','Send back','Returned'));}
  if(w.status==='Approved'&&w.may_review)out.push(button('week-decide','Reopen','Reopened'));return out.join('');
 }
 function paint(){
  let html='<p role="status" class="muted">Loading…</p>';
  if(tab==='rules'&&rules)html=rulesView(rules.rules,{esc,button,shortDate,table,canSet:rules.can_set});
  else if(tab==='overtime'&&overtime)html=`<p>Extra hours count as overtime only after a Manager or Partner approves them. Approved hours go to payroll for review. They never change pay by themselves.</p><div class="actions">${button('weeks-ot-new','+ Ask for overtime','','class="primary"')}</div>${overtime.team?`<h3>Other people</h3>${overtimeView(overtime.team,{esc,button,team:true})}<h3 class="section-space">Mine</h3>`:''}${overtimeView(overtime.rows,{esc,button})}`;
  else if(tab==='team'&&!person&&rows)html=`<p class="muted">The last eight weeks of the people you answer for.</p>${teamView(rows,view,{esc,button})}`;
  else if(data){const w=data,mineOpen=w.mine&&['Draft','Returned'].includes(w.status);
   html=`<div class="actions">${other()?button('weeks-back','Back to the list'):''}${button('week-go','Earlier week','-7')}${plus(w.week_start,7)<=w.today?button('week-go','Later week','7'):''}</div><h2>${other()?esc(w.staff)+': ':''}${weekLabel(w.week_start)} ${badge(w.status)}</h2>
   ${w.status==='Returned'&&w.decision_note?`<p class="missing" role="status">${esc(w.decided_by||'')}: ${esc(w.decision_note)}</p>`:''}${w.status==='Approved'?`<p class="ok">Approved by ${esc(w.decided_by||'')}. The week and its attendance are locked.</p>`:''}${w.needs_check&&w.status==='Submitted'?'<p class="info">The Supervisor checks this week first.</p>':''}${!w.required&&w.mine?'<p class="info">Weeks are not sent for approval yet. Use this page to compare your time with your attendance.</p>':''}
   <div class="actions">${steps(w)}</div>${weekView({...w,days:w.days.map(d=>({...d,reason:kept[iso(d.day)]??d.reason}))},{esc,button,explain:mineOpen})}`;}
  page.draw('weeks','','Weekly timesheets',`${tabs().length>1?pageTabs({label:'Weekly timesheets',tabs:tabs().map(([code,label])=>({code,label})),active:tab,attribute:'data-week-tab',panel:'weekPane',esc}):''}<div id="weekPane">${html}</div>`,{help:{steps:['Enter time on tasks under My time, and internal work here.','Explain the days that differ from your attendance, then send the week on its last working day.','A Manager or Partner approves it. An approved week is locked.'],note:'A difference is not misconduct. It only asks for an explanation.'}});
 }
 async function show(){
  data=rows&&tab==='team'&&!person?data:null;paint();
  if(tab==='rules')rules=await request({action:'timesheet_week_rules'});
  else if(tab==='overtime')overtime=await request({action:'timesheet_overtime_list'});
  else if(tab==='team'&&!person)rows=(await request({action:'timesheet_week_list'})).rows;
  else{const r=await request({action:'timesheet_week_read',week_start:week,...(other()?{staff_id:person}:{})});data=r.week;codes=r.codes;}
  paint();
 }
 const again=()=>show(),ask=(title,body,label,send,done)=>modal(title,form(body,label),send,again,{refreshWorkspace:false,successMessage:done,backLabel:'Close'});
 const keep=()=>document.querySelectorAll('[data-week-reason]').forEach(i=>{kept[i.dataset.weekReason]=i.value;});
 document.addEventListener('click',e=>{const t=e.target.closest?.('[data-week-tab]');if(!t||!ctx.data())return;tab=t.dataset.weekTab;person='';kept={};data=null;if(tab==='mine')week=mondayOf(today());void show().catch(x=>ctx.notice(x.message,true));});
 const myFirms=()=>{const mine=new Set((ctx.data().staff_firms||[]).filter(x=>x.staff_id===me().staff_id).map(x=>x.firm_id));return ctx.data().firms.filter(f=>!mine.size||mine.has(f.firm_id));};
 function internal(id){
  const e=data.internal.find(x=>x.entry_id===id),request_id=crypto.randomUUID(),last=data.today<data.week_end?data.today:data.week_end,firms=myFirms();
  ask(e?'Change internal work':'Internal work',field('work_date','Day *',iso(e?.work_date)||iso(last),'date',`required min="${iso(data.week_start)}" max="${iso(last)}"`)+select('code','Kind of work *',codes,e?.code||codes[0])+select('firm_id','Firm *',firms.map(f=>[f.firm_id,f.firm_code]),e?.firm_id||firms[0]?.firm_id)+field('hours','Hours *',e?.hours||'','number','required min="0.01" max="24" step="0.01"')+area('description','What you did *',e?.description||'',true),'Save',
   f=>request({action:'timesheet_week_entry',...Object.fromEntries(f),...(e?{entry_id:id,revision:e.revision}:{request_id})}),'Saved.');
 }
 async function handle(action,id){
  if(action==='weeks-open'){if(!await page.open('weeks'))return;if(!tabs().some(t=>t[0]===tab))tab='mine';week||=mondayOf(today());await show();return;}
  if(action==='weeks-view'){view=id;paint();return;}
  if(action==='weeks-person'){[person,week]=id.split('|');await show();return;}
  if(action==='weeks-back'){person='';rows=null;await show();return;}
  if(action==='weeks-ot-new'){const request_id=crypto.randomUUID(),firms=myFirms();ask('Ask for overtime',field('work_date','Day *',today(),'date',`required min="${plus(today(),-31)}" max="${plus(today(),31)}"`)+field('hours','Extra hours *','','number','required min="0.25" max="12" step="0.25"')+select('firm_id','For the firm *',firms.map(f=>[f.firm_id,f.firm_code]),firms[0]?.firm_id)+area('reason','What the extra time is for *','',true),'Send',f=>request({action:'timesheet_overtime_request',request_id,...Object.fromEntries(f)}),'Sent. You are told when it is decided.');return;}
  if(action==='weeks-ot-withdraw'){ask('Withdraw this request?','<p class="full">You can ask again.</p>','Withdraw',()=>request({action:'timesheet_overtime_withdraw',overtime_id:id}),'Withdrawn.');return;}
  if(action==='weeks-ot-decide'||action==='weeks-ot-cancel'){const o=overtime?.team?.find(x=>x.overtime_id===id);if(!o)throw Error('Open Weekly timesheets again.');const what=`<p class="full">${esc(o.staff)}, ${DAY.format(at(o.work_date))}, ${Number(o.hours).toFixed(2)} hours. ${esc(o.reason)}</p>`;
   if(action==='weeks-ot-cancel')ask('Cancel this approval?',what+area('note','Reason *','',true),'Cancel the approval',f=>request({action:'timesheet_overtime_decide',overtime_id:id,decision:'Cancelled',...Object.fromEntries(f)}),'Cancelled.');
   else ask('Decide on overtime',what+select('decision','Your decision *',[['Approved','Approve'],['Declined','Decline']],'Approved')+field('hours','Hours approved *',o.hours,'number',`required min="0.25" max="${Number(o.hours)}" step="0.25"`)+select('outcome','Settled as *',[['Pay','Pay: payroll reviews it'],['Time off','Time off']],'Pay')+area('note','How you decided *','',true),'Save',f=>request({action:'timesheet_overtime_decide',overtime_id:id,...Object.fromEntries(f)}),'Saved.');return;}
  if(action==='weeks-rule'){const request_id=crypto.randomUUID(),next=plus(mondayOf(today()),7);ask('When weeks apply',field('starts_on','From the week that starts on *',next,'date',`required min="${next}" step="7"`)+select('active','Weeks are sent for approval *',['Yes','No'],'Yes')+select('supervisor_check','The Supervisor checks first *',['No','Yes'],'No')+field('tolerance_minutes','Minutes a day that need no reason *','60','number','required min="0" max="480" step="5"')+area('reason','Why *','',true),'Save',f=>request({action:'timesheet_week_rule_save',request_id,...Object.fromEntries(f)}),'Saved. Tell staff before the first week.');return;}
  if(action==='weeks-rule-withdraw'){ask('Withdraw before it starts?','<p class="full">What applied before stays in force.</p>','Withdraw',()=>request({action:'timesheet_week_rule_withdraw',rule_id:id}),'Withdrawn.');return;}
  if(!data)throw Error('Open Weekly timesheets again.');
  if(action==='week-go'){week=plus(data.week_start,Number(id));kept={};await show();return;}
  if(action==='week-internal'){keep();internal(id);return;}
  if(action==='week-internal-remove'){const e=data.internal.find(x=>x.entry_id===id);ask('Remove this entry?',`<p class="full">${esc(e.code)}, ${Number(e.hours).toFixed(2)} hours. The history keeps it.</p>`,'Remove',()=>request({action:'timesheet_week_entry',remove:true,entry_id:id,revision:e.revision}),'Removed.');return;}
  if(action==='week-send'){keep();const w=data,reasons={...kept},left=w.days.filter(d=>d.flag&&d.flag!=='Not finished'&&String(reasons[iso(d.day)]??d.reason??'').trim().length<5);if(left.length)throw Error(`Explain ${left.map(d=>DAY.format(at(d.day))).join(', ')} first.`);
   ask('Send this week?',`<p class="full">${weekLabel(w.week_start)}. Your draft entries of this week are submitted with it. You can take it back until someone has checked it.</p>`,'Send',()=>request({action:'timesheet_week_submit',week_start:iso(w.week_start),reasons}),'Sent.');return;}
  if(action==='week-back'){ask('Take this week back?','<p class="full">You can change it and send it again.</p>','Take it back',()=>request({action:'timesheet_week_take_back',week_start:iso(data.week_start)}),'The week is yours again.');return;}
  if(action==='week-decide'){const w=data,text={Checked:['Mark as checked?','A Manager or Partner then approves it.','Mark as checked'],Approved:['Approve this week?','Its entries are approved and the week is locked with its attendance. This never changes pay by itself.','Approve'],Returned:['Send this week back?','Say what to correct.','Send back'],Reopened:['Reopen this week?','The approved version stays in the history. The person corrects the week and sends it again.','Reopen']}[id],must=['Returned','Reopened'].includes(id);
   ask(text[0],`<p class="full">${text[1]}</p>`+area('note',must?'Reason *':'Note','',must),text[2],f=>request({action:'timesheet_week_decide',week_id:w.week_id,version:w.version,decision:id,...Object.fromEntries(f)}),'Saved.');}
 }
 return {handle};
}
