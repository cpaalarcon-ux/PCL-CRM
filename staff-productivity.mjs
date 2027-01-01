// Finance & Billing > Productivity: accepted work, hours and the fees shared by task. Managers and Partners only; management information, not pay.
// Every figure comes from the server. The rules are in migration 20270425100000_fees_by_task.sql.
const today=()=>new Date(Date.now()+3*3600*1000).toISOString().slice(0,10);
const last=(y,m)=>new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
export function periods(t=today()){
 const y=Number(t.slice(0,4)),m=Number(t.slice(5,7)),first=(yy,mm)=>`${yy}-${String(mm).padStart(2,'0')}-01`,py=m===1?y-1:y,pm=m===1?12:m-1,q=m-((m-1)%3);
 const week=new Date(t+'T00:00:00Z');week.setUTCDate(week.getUTCDate()-((week.getUTCDay()+6)%7));
 return {week:['This week',week.toISOString().slice(0,10),t],month:['This month',first(y,m),t],previous:['Last month',first(py,pm),last(py,pm)],quarter:['This quarter',first(y,q),t],year:['This year',first(y,1),t],before:['Last year',`${y-1}-01-01`,`${y-1}-12-31`]};
}
const SUMS=['tasks','invoiced','collected','accepted_value','credited','waiting','hours','cost','no_rate'];
// Projects added up by client or firm. A project without an approved budget has no shares, so it only adds to the invoiced side.
export function groupProjects(rows,key,name){
 const out=new Map();
 for(const r of rows){const g=out.get(r[key])||{name:r[name],unplanned:0,...Object.fromEntries(SUMS.map(k=>[k,0]))};for(const k of SUMS)g[k]=Math.round((g[k]+Number(r[k]||0))*100)/100;if(!r.planned)g.unplanned++;out.set(r[key],g);}
 return [...out.values()].sort((a,b)=>String(a.name).localeCompare(String(b.name)));
}
const percent=(part,whole)=>Number(whole)>0?Math.round(Number(part)/Number(whole)*100)+'%':'';
export function createProductivityUI({ctx,button,money}){
 const {$,esc,select,form,modal,request,shortDate,badge}=ctx;
 let period=null,view='Staff',state={key:'',data:null},turn=0;
 const small=t=>t?`<small>${esc(t)}</small>`:'',hrs=n=>n==null?'':String(Math.round(Number(n)*100)/100);
 const table=(heads,rows,none)=>rows.length?`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:`<p class="muted">${esc(none)}</p>`;
 const VIEWS=['Staff','Clients','Projects','Firms','Months'];
 const html=()=>'<div id="productivityPage" data-unfolded><p role="status">Loading productivity…</p></div>';
 // ---- Lists -------------------------------------------------------------------------------------------------------------------------
 const need=r=>r.need==='Which part of the fee?'?badge('Choose its part of the fee'):r.state==='Sent back'?badge('Sent back for rework'):badge('Waiting for acceptance');
 function todo(d){
  if(!d.todo.length&&!d.no_task.length)return '';
  return `<section class="section-space"><h3>To settle (${Number(d.todo_count)+d.no_task.length})</h3><p class="muted">The fee of these tasks is not shared until a Manager or Partner settles them.</p>`
   +(d.todo.length?table(['Task','Project','Done by','What is needed','Collected, waiting',''],d.todo.map(r=>[esc(r.task_name),`${esc(r.client)}${small(r.project_name)}`,esc(r.who_name||'Nobody'),need(r),Number(r.collected)?money(r.collected):'',button('fee-task','Open',r.task_id)]),''):'')
   +(d.todo.length<Number(d.todo_count)?`<p class="muted">The first ${d.todo.length} are shown.</p>`:'')
   +(d.no_task.length?`<h4>Collected, with no task to credit</h4>`+table(['Client and project','Part of the fee','Reason','Collected'],d.no_task.map(r=>[`${esc(r.client)}${small(r.project_name)}`,esc(r.label),esc(r.state==='No task'?'The project has no task for it in the invoice’s period':'Nobody is assigned to the task'),money(r.collected)]),''):'')+'</section>';
 }
 function staffTable(d){
  return table(['Staff','Accepted tasks','On time','Accepted first time','Hours: logged, approved, expected','Billable and not','Attendance without a task','Leave','Fee credited','Collected, waiting',...(d.partner?['Cost of time']:[])],d.people.map(r=>[esc(r.name),`${r.accepted}${r.sent_back?small(r.sent_back+' sent back'):''}`,percent(r.on_time,r.dated),percent(r.first_pass,r.accepted),
   `${hrs(r.hours)} · ${hrs(r.approved)} · ${r.expected==null?'none set':hrs(r.expected)}${Number(r.rework)?small(hrs(r.rework)+' on rework'):''}`,`${hrs(r.billable)} · ${hrs(r.non_billable)}`,r.attended==null?'':hrs(Math.max(0,Number(r.attended)-Number(r.all_hours)))+small(`of ${hrs(r.attended)} attended`),r.leave_days==null?'':`${r.leave_days} day${Number(r.leave_days)===1?'':'s'}`,money(r.credited),Number(r.waiting)?money(r.waiting):'',...(d.partner?[money(r.cost)]:[])]),'No finished tasks or hours in this period.');
 }
 const moneyRow=r=>[String(r.tasks),money(r.invoiced),money(r.collected),money(r.accepted_value),money(r.credited),money(r.waiting),hrs(r.hours),money(r.cost)+(Number(r.no_rate)?small(hrs(r.no_rate)+' hours have no rate'):''),money(r.invoiced-r.cost)];
 const HEADS=['Accepted tasks','Invoiced','Collected','On accepted work','Credited to staff','Collected, waiting','Hours','Cost of time','Margin'];
 const grouped=(d,key,name,label)=>table([label,...HEADS],groupProjects(d.projects,key,name).map(r=>[esc(r.name)+(r.unplanned?small(`${r.unplanned} project${r.unplanned===1?'':'s'} without an approved budget`):''),...moneyRow(r)]),'Nothing was invoiced or worked on in this period.');
 function body(d){
  if(view==='Clients')return grouped(d,'client_id','client','Client');
  if(view==='Firms')return grouped(d,'firm_id','firm_code','Firm');
  if(view==='Projects')return table(['Project',...HEADS],d.projects.map(r=>{const c=moneyRow(r);if(!r.planned)c[3]=c[4]=c[5]='';return [esc(r.project_name)+small(r.client)+(r.planned?'':small('No approved budget, so the fee is not shared')),...c];}),'Nothing was invoiced or worked on in this period.');
  if(view==='Months')return table(['Month','Accepted tasks','Hours','Fee credited'],d.months.map(r=>[esc(r.month),String(r.tasks),hrs(r.hours),money(r.credited)]),'No months in this period.');
  return staffTable(d);
 }
 const explain=`<details class="settings-fold section-space"><summary>How these figures are worked out</summary><ul>
  <li>A fee is shared only when the client has paid and the work is accepted. VAT, costs recovered from the client and tax withheld are left out.</li>
  <li>Each task gets the share set in the approved project budget. When a line has several tasks in the invoice’s period, they share it equally. Hours never change a share.</li>
  <li>An invoice line that names a task pays that task first. Put the service period on an invoice, so that the right tasks share it.</li>
  <li>A refund or a credit note takes the credit back with a new entry. Nothing is removed.</li>
  <li>Client, project and firm lists follow invoices dated in the period. The staff list shows what was credited in the period, and everything still waiting.</li>
  <li>Margin is the fee invoiced less the approved hours at cost rate. Attendance without a task is attended time that is not on a timesheet.</li></ul></details>`;
 function draw(message=''){
  const host=$('#productivityPage'),d=state.data;if(!host||!d)return;const list=periods(),on=period||'month';
  host.innerHTML=(message?`<p class="notice" role="status">${esc(message)}</p>`:'')+`<p class="info"><b>For management only.</b> These figures are not pay, and no pay is worked out from them.</p>
   <form class="filters" id="productivityFilter"><label>Period<select name="period">${Object.entries(list).map(([k,[label]])=>`<option value="${k}"${k===on?' selected':''}>${esc(label)}</option>`).join('')}</select></label><label>Show by<select name="view">${VIEWS.map(v=>`<option${v===view?' selected':''}>${v}</option>`).join('')}</select></label></form>
   <p class="muted">${esc(shortDate(d.from))} to ${esc(shortDate(d.to))}. ${d.partner?'':'Only the clients you oversee.'}</p>${body(d)}${todo(d)}${explain}`;
  $('#productivityFilter').onchange=e=>{if(e.target.name==='view'){view=e.target.value;draw();}else{period=e.target.value;void paint();}};
 }
 async function paint(message=''){
  const host=$('#productivityPage');if(!host)return;
  const [,from,to]=periods()[period||'month'],firm=ctx.firm?.()||'',key=[from,to,firm].join('|'),mine=++turn;
  if(state.data&&state.key===key&&!message&&Date.now()-state.at<60000){draw();return;}
  host.innerHTML='<p role="status">Loading productivity…</p>';
  try{const data=await request({action:'productivity_read',period_from:from,period_to:to,firm_id:firm||null});if(mine!==turn)return;state={key,data,at:Date.now()};draw(message);}
  catch(error){if(mine===turn&&$('#productivityPage'))$('#productivityPage').innerHTML=`<p class="error" role="alert">${esc(error.message)}</p>`;}
 }
 const refresh=message=>()=>setTimeout(()=>{state.data=null;void paint(message);},20);
 // ---- One task ----------------------------------------------------------------------------------------------------------------------
 const note=(name,label,required)=>`<label class="full">${esc(label)}<textarea name="${name}" maxlength="1000"${required?' required minlength="10"':''}></textarea></label>`;
 const STATES={'Not finished':'The task is not finished yet.','Waiting for acceptance':'The task is finished and waits for acceptance.','Sent back':'The task was sent back. Its share waits until the rework is accepted.',Accepted:'The work is accepted.'};
 async function open(id){
  const t=await request({action:'fee_task_read',task_id:id}),line=t.lines.find(l=>l.line_id===t.line_id);
  const facts=`<p class="info full"><b>${esc(t.task_name)}</b><br>${esc(t.project_name)}<br>${esc(STATES[t.state]||t.state)}<br>Part of the fee: ${line?`${esc(line.label)}, ${Number(line.share)}%`:t.line_chosen?'none':'not chosen yet'}.<br>Shared by: ${t.people.map(p=>`${esc(p.name)} ${Number(p.share)}%`).join(', ')||'nobody yet'}.</p>`
   +(t.amounts.length?'<div class="full">'+table(['Invoice','Staff','Invoiced','Collected','Credited'],t.amounts.map(r=>[esc(r.invoice||''),esc(r.name||''),money(r.invoiced),money(r.collected),money(r.credited)]),'')+'</div>':'');
  const history=t.history.length?`<details class="settings-fold full"><summary>History (${t.history.length})</summary><ul>${t.history.map(h=>`<li>${esc(shortDate(h.at))}, ${esc(h.who||'')}: ${esc(h.text)}</li>`).join('')}</ul></details>`:'';
  if(t.mine){modal('Fee of this task',facts+'<p class="muted">You have a share in this task, so a different Manager or Partner records this.</p>'+history);return;}
  const steps=[...(t.state==='Waiting for acceptance'?[['Accepted','Accept the work']]:[]),...(t.state==='Sent back'?[['Cleared','Accept the rework']]:[]),...(['Waiting for acceptance','Accepted'].includes(t.state)?[['Rework','Send back for rework']]:[]),['line','Choose its part of the fee'],['people','Record who shared the work']];
  const start=!line&&!t.line_chosen?'line':steps[0][0];
  modal('Fee of this task',form(facts+select('step','What do you want to record? *',steps,start)
   +`<div class="full" data-step="Accepted Cleared Rework">${note('note','Note, or what must be redone',false)}</div>`
   +`<div class="full" data-step="line">${select('line_id','Part of the fee *',[...t.lines.map(l=>[l.line_id,`${l.label} (${Number(l.share)}%)`]),['','No part of the fee']],t.line_id||'')}</div>`
   +`<div class="full" data-step="people"><p class="muted">In percent, 100 in total. Leave the others empty.</p>${t.team.map(p=>`<label>${esc(p.name)}<input type="number" min="0" max="100" step="0.01" data-share="${esc(p.staff_id)}" value="${Number(t.people.find(x=>x.staff_id===p.staff_id)?.share)||''}"></label>`).join('')}<p id="shareTotal" role="status"></p>${note('reason','What did each person do? *',false)}</div>`+history,'Save'),
   f=>{const step=f.get('step'),all={task_id:t.task_id};
    if(step==='line')return request({action:'fee_task_line',...all,line_id:f.get('line_id')});
    if(step==='people')return request({action:'fee_task_people',...all,shares:shares(),reason:f.get('reason')});
    return request({action:'fee_task_check',...all,result:step,note:f.get('note')||''});},refresh('Saved. The shares are up to date.'));
  const root=$('#editForm'),shares=()=>[...root.querySelectorAll('[data-share]')].filter(x=>Number(x.value)>0).map(x=>({staff_id:x.dataset.share,share:Number(x.value)}));
  const show=()=>{const step=root.querySelector('[name=step]').value;for(const part of root.querySelectorAll('[data-step]'))part.hidden=!part.dataset.step.split(' ').includes(step);
   const total=Math.round(shares().reduce((n,s)=>n+s.share,0)*100)/100;root.querySelector('#shareTotal').textContent=total===100?'The shares total 100%.':`The shares add up to ${total}%. They must total 100%.`;};
  root.addEventListener('input',show);root.addEventListener('change',show);show();
 }
 async function handle(action,id){if(action!=='fee-task')return false;await open(id);return true;}
 return {html,paint,handle,stale(){state.data=null;}};
}
