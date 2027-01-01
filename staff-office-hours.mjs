// Settings, Firm: "Working hours by office". Partners set the days, hours and grace of an office or of one person, always from tomorrow or later.
// The start question, late reasons, leave days and expected hours follow these. Nothing here changes pay.
const DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],OFFICES=['Nairobi','Bungoma','Kisii','Other'];
export const daysText=days=>{const d=[...days].map(Number).sort((a,b)=>a-b);return d.length>2&&d.every((x,i)=>!i||x===d[i-1]+1)?`${DAYS[d[0]-1]} to ${DAYS[d.at(-1)-1]}`:d.map(x=>DAYS[x-1]).join(', ');};
const late=(s,g)=>{const [h,m]=s.split(':').map(Number),t=h*60+m+Number(g);return `${String(Math.floor(t/60)%24).padStart(2,'0')}:${String(t%60).padStart(2,'0')}`;};
export const hoursText=w=>w.kind==='Follow the office'?'Same as the office':w.kind==='Own hours'?`${daysText(w.days)}, own hours. Never late`:`${daysText(w.days)}, ${w.starts} to ${w.ends}. Late after ${late(w.starts,w.grace_minutes)}`;
export function officeHoursView(r,{esc,shortDate,button,table}){
 const now=r.schedules.filter(w=>w.state==='In use'),next=r.schedules.filter(w=>w.state==='Starts later'),old=r.schedules.filter(w=>['Ended','Withdrawn'].includes(w.state)),tone={'In use':'ok','Starts later':'warn'};
 const who=w=>w.office==='One person'?esc(w.staff):esc(w.office),row=w=>[`<b>${who(w)}</b>`,esc(hoursText(w)),shortDate(w.effective_from),`<span class="badge ${tone[w.state]||''}">${esc(w.state)}</span>`,`${esc(w.reason)}${w.set_by?`<small>${esc(w.set_by)}</small>`:''}`,w.state==='Starts later'?button('hours-withdraw','Withdraw',w.schedule_id):''];
 const heads=['For','Hours','From','State','Why','Action'],missing=OFFICES.slice(0,3).filter(o=>!now.some(w=>w.office===o));
 return `<section class="card" id="officeHours"><div class="section-head"><div><h2>Working hours by office</h2><p class="muted">A person’s own hours come first, then their office, then all offices. A start after the limit asks for a reason. It never changes pay.</p></div><div class="actions">${button('hours-new','+ Set hours','','class="primary"')}${button('hours-day','+ Close or open one day')}</div></div>
 ${missing.length?`<p class="info">${esc(missing.join(', '))}: no hours of ${missing.length===1?'its':'their'} own, so the hours for all offices apply.</p>`:''}${r.no_office.length?`<p class="info">No branch on the staff record: ${esc(r.no_office.join(', '))}. The hours for all offices apply to them.</p>`:''}
 ${table(heads,[...now,...next].map(row))}
 <h3 class="section-space">Days that differ in one office</h3>${r.office_days.length?table(['Office','Day','','Why','Action'],r.office_days.map(d=>[esc(d.office),shortDate(d.work_date),d.works?'Open':'Closed',`${esc(d.reason)}<small>${esc(d.set_by||'')}</small>`,String(d.work_date)>String(r.today)?button('hours-withdraw','Withdraw',d.day_id):''])):'<p class="empty">None. Holidays for the whole firm are under Public holidays.</p>'}
 ${old.length?`<details class="settings-fold"><summary>Earlier hours (${old.length})</summary>${table(heads,old.map(row))}</details>`:''}</section>`;
}
export function createOfficeHoursUI(ctx){
 const {esc,request,modal,form,field,select,button,table,area}=ctx;let data=null,failed='',loading=false;
 const redraw=()=>{data=null;failed='';ctx.render();},tomorrow=()=>new Date(Date.parse(data.today+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 async function load(){if(loading)return;loading=true;try{const r=await request({action:'firm_hours_list'});if(!Array.isArray(r?.schedules))throw Error('The answer was not in the expected form.');data=r;}catch(e){failed=e.message||'This page could not be loaded.';}finally{loading=false;ctx.render();}}
 function page(){
  if(failed)return `<section class="card"><h2>Working hours by office</h2><p class="error" role="alert">${esc(failed)}</p>${button('hours-retry','Try again')}</section>`;
  if(!data){queueMicrotask(load);return '<section class="card"><h2>Working hours by office</h2><p class="muted" role="status">Loading…</p></section>';}
  return officeHoursView(data,ctx);
 }
 const save=(title,body,send,done)=>modal(title,form(body,'Save'),send,redraw,{refreshWorkspace:false,successMessage:done});
 function edit(){
  const id=crypto.randomUUID(),staff=(ctx.data().staff||[]).filter(s=>s.access_status!=='Disabled'&&s.category_code!=='ADMIN').map(s=>[s.staff_id,ctx.staffName(s.staff_id)]);
  save('Set working hours',select('office','For *',['All offices',...OFFICES,'One person'],'Nairobi')+select('staff_id','Person (only for One person)',staff)+select('kind','Kind *',[['Fixed hours','Fixed hours: a late start asks for a reason'],['Own hours','Own hours: never late'],['Follow the office','Go back to the office hours']],'Fixed hours')
   +`<fieldset class="full"><legend>Working days *</legend>${DAYS.map((d,i)=>`<label><input type="checkbox" name="days" value="${i+1}"${i<5?' checked':''}>${d}</label>`).join('')}</fieldset>`
   +field('starts','Start of the day *','08:00','time','required')+field('ends','End of the day *','17:00','time','required')+field('grace_minutes','Minutes of grace *','15','number','required min="0" max="120" step="1"')+field('effective_from','From *',tomorrow(),'date',`required min="${tomorrow()}"`)+area('reason','Why *','',true),
   f=>request({action:'firm_hours_save',request_id:id,...Object.fromEntries(f),days:f.getAll('days')}),'Saved. The hours apply from the date you chose.');
 }
 function oneDay(){
  save('Close or open one office for a day',select('office','Office *',OFFICES,'Nairobi')+field('work_date','Day *',tomorrow(),'date',`required min="${tomorrow()}"`)+select('works','On this day the office is *',['Closed','Open'],'Closed')+area('reason','Why *','',true)+'<p class="info full">Use Public holidays for a day that applies to the whole firm.</p>',
   f=>request({action:'firm_hours_day',...Object.fromEntries(f)}),'Saved.');
 }
 async function handle(action,id){
  if(!String(action).startsWith('hours-'))return false;
  if(action==='hours-retry')redraw();
  else if(action==='hours-new')edit();else if(action==='hours-day')oneDay();
  else if(action==='hours-withdraw')save('Withdraw before it starts?','<p class="full">The earlier hours stay in force. This stays in the history as withdrawn.</p>',()=>request({action:'firm_hours_withdraw',id}),'Withdrawn.');
  return true;
 }
 return {page,handle,reset:()=>{data=null;failed='';}};
}
