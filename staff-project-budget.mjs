// Project budget: a line for each task with its hours and its share of the fee, sent for approval by a different Manager or Partner.
// Drawn on Finance & Billing > Budgets & WIP and opened from a project's activation checklist. The server repeats every rule.
const KINDS={Task:'Task','Contingency':'Contingency','Non-billable':'Not billed'};
const STATUS={Submitted:'Waiting for approval',Returned:'Returned for correction',Draft:'Draft'};
const two=n=>Math.round(Number(n||0)*100)/100;
export function position(lines,hours,fee){
 const sum=f=>two(lines.reduce((t,l)=>t+(Number(l[f])||0),0)),total=sum('hours'),share=sum('share'),expected=Number(fee)>0?100:0;
 const gaps=[];
 if(!lines.some(l=>l.kind==='Task'))gaps.push('Add at least one task.');
 if(lines.some(l=>String(l.label||'').trim().length<3||!(Number(l.hours)>0)))gaps.push('Every line needs a name and hours above zero.');
 const left=two(Number(hours||0)-total);if(left)gaps.push(left>0?`${left} hours of the budget are not on any line.`:`The lines are ${-left} hours more than the budget.`);
 if(share!==expected)gaps.push(expected?`The fee shares add up to ${share}%. They must total 100%.`:'A project with no fee has no fee shares.');
 return {hours:total,share,gaps};
}
export function createProjectBudgetUI({ctx,button,money,projectOptions}){
 const {$,esc,field,select,form,modal,request,shortDate,badge,empty}=ctx;
 let board=null;
 const area=(name,label,value='',required=true)=>`<label class="full">${esc(label)}<textarea name="${name}" ${required?'required minlength="10"':''} maxlength="1000">${esc(value)}</textarea></label>`;
 const table=(heads,rows)=>`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const small=t=>t?`<small>${esc(t)}</small>`:'';

 // ---- The list ----------------------------------------------------------------------------------------------------------------------
 const act=r=>r.status==='Submitted'?button('budget-open',r.own?'Open':'Check and decide',r.project_id):button('budget-open',r.status?'Continue':'Prepare budget',r.project_id);
 function draw(firm,message=''){
  const host=$('#projectBudgets');if(!host||!board)return;
  const rows=board.rows.filter(r=>!firm||r.firm_id===firm);
  host.dataset.state='ready';
  host.innerHTML=(message?`<p class="notice" role="status">${esc(message)}</p>`:'')+(rows.length?`<h3>Budgets to finish (${rows.length})</h3>`+table(['Project','Budget','Prepared by',''],rows.map(r=>[`${esc(r.project_name)}${small(r.firm_code)}`,
   r.status?`${badge(STATUS[r.status])}${small(`${money(r.agreed_fee)} · ${Number(r.budgeted_hours)} hours`)}`:badge('No budget yet')+small(r.project_status==='Draft'?'The project cannot start until its budget is approved.':'')+(r.waiver_reason?small('Started first: '+r.waiver_reason):''),esc(r.prepared_by_name||''),act(r)])):'<p class="muted">No project is waiting for a budget.</p>');
 }
 async function paint(firm,message=''){
  const host=$('#projectBudgets');if(!host)return;
  if(board&&!message&&host.dataset.state!=='stale'){draw(firm);return;}
  host.dataset.state='loading';
  try{board=await request({action:'budget_board'});draw(firm,message);}
  catch(error){host.dataset.state='failed';host.innerHTML=`<p class="error" role="alert">${esc(error.message)}</p>`;}
 }
 const refresh=message=>()=>{board=null;setTimeout(()=>paint(ctx.firm?.(),message),20);};

 // ---- One budget --------------------------------------------------------------------------------------------------------------------
 const linesTable=v=>table(['Line','Kind','Hours','Share of the fee'],[...v.lines.map(l=>[esc(l.label),esc(KINDS[l.kind]),Number(l.hours),l.kind==='Task'?`${Number(l.share)}%${Number(v.agreed_fee)>0?small(money(v.agreed_fee*l.share/100)):''}`:'']),['<b>Total</b>','',`<b>${position(v.lines,0,0).hours}</b>`,`<b>${position(v.lines,0,0).share}%</b>`]]);
 const facts=v=>`<p class="info full">Version ${v.version}, from ${esc(shortDate(v.effective_from))}. Fee ${money(v.agreed_fee)} before VAT, ${Number(v.budgeted_hours)} hours, internal cost ${money(v.budgeted_cost)}.<br>${esc(v.reason)}</p>`;
 const history=list=>list.length?`<details class="settings-fold full"><summary>Earlier versions (${list.length})</summary>${list.map(v=>`<h4>Version ${v.version} ${badge(v.status)}</h4>${facts(v)}${linesTable(v)}<p class="muted">Prepared by ${esc(v.prepared_by_name||'')}${v.decided_by_name?`, decided by ${esc(v.decided_by_name)}`:''}.${v.decision_note?' '+esc(v.decision_note):''}</p>`).join('')}</details>`:'';
 const rowHtml=l=>`<tr data-budget-line data-line-id="${esc(l.line_id||'')}" data-kind="${esc(l.kind)}"><td><input aria-label="Name of the line" data-f="label" value="${esc(l.label||'')}" required minlength="3" maxlength="200">${l.kind==='Task'?'':small(KINDS[l.kind])}</td><td><input aria-label="Hours" data-f="hours" type="number" min="0.25" step="0.25" required value="${l.hours??''}"></td><td>${l.kind==='Task'?`<input aria-label="Share of the fee in percent" data-f="share" type="number" min="0" max="100" step="0.01" required value="${l.share??''}">`:'None'}</td><td><button type="button" data-budget-remove aria-label="Remove this line">Remove</button></td></tr>`;
 const readLines=()=>[...document.querySelectorAll('#editForm [data-budget-line]')].map(r=>({...(r.dataset.lineId?{line_id:r.dataset.lineId}:{}),kind:r.dataset.kind,label:r.querySelector('[data-f=label]').value.trim(),hours:r.querySelector('[data-f=hours]').value,share:r.querySelector('[data-f=share]')?.value||0}));

 function edit(r,v){
  const approved=r.versions.find(x=>x.status==='Approved'),start=v||approved||(r.standard?{lines:r.standard.lines,budgeted_hours:r.standard.budgeted_hours}:null)||r.earlier||{};
  const fresh=!v,lines=(start.lines||[]).map(l=>({...l})),today=new Date(Date.now()+3*3600*1000).toISOString().slice(0,10),requestId=crypto.randomUUID();
  const note=v?.status==='Returned'?`<p class="info error full" role="status"><b>Returned by ${esc(v.decided_by_name||'')}:</b> ${esc(v.decision_note||'')}</p>`:fresh&&approved?'<p class="info full">The present budget stays in force until this new version is approved.</p>':fresh&&r.standard&&!approved?'<p class="info full">Filled in with the firm’s usual budget for this service. Change what is different for this client.</p>':'';
  modal('Project budget · '+r.project.project_name,form(note
   +field('agreed_fee','Agreed fee before VAT (KES) *',start.agreed_fee??'','number','required min="0" step="0.01"')+field('budgeted_hours','Budget hours *',start.budgeted_hours??'','number','required min="0.25" step="0.25"')
   +field('budgeted_cost','Internal cost (KES) *',start.budgeted_cost??'','number','required min="0" step="0.01"')+field('effective_from','Starts on *',fresh?today:v.effective_from,'date','required')
   +`<div class="full"><h3>What the hours and the fee are for</h3><p class="muted">One line for each task. The share is the value of the task, not its hours. Put time that is not billed on its own line.</p><div class="scroll"><table><thead><tr><th>Line</th><th>Hours</th><th>Share of the fee (%)</th><th></th></tr></thead><tbody id="budgetLines">${(lines.length?lines:[{kind:'Task'}]).map(rowHtml).join('')}</tbody></table></div><div class="actions"><button type="button" data-budget-add="Task">+ Task</button> <button type="button" data-budget-add="Contingency">+ 10% contingency</button> <button type="button" data-budget-add="Non-billable">+ Time not billed</button></div><p id="budgetPosition" role="status"></p></div>`
   +area('reason','Signed scope, or why it is changing *',v?v.reason:'')+'<input type="hidden" name="save_mode" value="submit"><div class="actions full"><button type="button" id="budgetDraft">Save draft only</button></div>'+history(r.versions.filter(x=>x!==v)),'Send for approval'),
   async f=>{const submit=f.get('save_mode')!=='draft';try{return await request({action:'budget_save',request_id:requestId,project_id:r.project.project_id,revision:v?.revision??null,agreed_fee:f.get('agreed_fee'),budgeted_hours:f.get('budgeted_hours'),budgeted_cost:f.get('budgeted_cost'),effective_from:f.get('effective_from'),reason:f.get('reason'),lines:readLines(),submit});}finally{const m=$('#editForm [name=save_mode]');if(m)m.value='submit';}},
   out=>refresh(out?.status==='Submitted'?'Budget sent. A different Manager or Partner approves it.':'Draft budget saved.')());
  const body=$('#budgetLines'),check=()=>{const q=position(readLines(),$('#editForm [name=budgeted_hours]').value,$('#editForm [name=agreed_fee]').value);if($('#editForm [name=agreed_fee]').value==='')q.gaps.splice(0,q.gaps.length,'Enter the agreed fee first. For work without a fee, enter 0.');$('#budgetPosition').innerHTML=q.gaps.length?`<span class="badge warn">Not balanced</span> ${q.gaps.map(esc).join(' ')}`:`<span class="badge good">Balanced</span> ${q.hours} hours and ${q.share}% of the fee.`;};
  $('#editForm').addEventListener('input',check);
  $('#editForm').addEventListener('click',e=>{
   const add=e.target.closest('[data-budget-add]')?.dataset.budgetAdd,gone=e.target.closest('[data-budget-remove]');
   if(add){const hours=add==='Contingency'?two(readLines().filter(l=>l.kind==='Task').reduce((t,l)=>t+Number(l.hours||0),0)*.1)||'':'';body.insertAdjacentHTML('beforeend',rowHtml({kind:add,label:add==='Task'?'':KINDS[add],hours}));}
   if(gone)gone.closest('tr').remove();
   if(add||gone)check();
  });
  $('#budgetDraft').onclick=()=>{$('#editForm [name=save_mode]').value='draft';$('#editForm').requestSubmit();};
  check();
 }
 function view(r,v){
  const own=v.prepared_by===r.me,others=history(r.versions.filter(x=>x!==v));
  if(own&&!r.project.sole_practice){
   modal('Project budget · '+r.project.project_name,form(facts(v)+linesTable(v)+'<p class="muted full">You prepared this budget. A different Manager or Partner approves it.</p>'+others,'Withdraw to change it'),()=>request({action:'budget_decide',plan_id:v.plan_id,revision:v.revision,decision:'Withdraw'}),refresh('Budget withdrawn. You can change it now.'));return;
  }
  const choices=own?[['Approve','Approve'],['Withdraw','Withdraw to change it']]:[['Approve','Approve'],['Return','Return for correction']];
  modal('Project budget · '+r.project.project_name,form(facts(v)+linesTable(v)+`<p class="muted full">Prepared by ${esc(v.prepared_by_name||'')}.</p>`+select('decision','Decision *',choices,'Approve')+area('note',own?'Note':'Note, or what to correct','',false)+(own?'<p class="muted full">You prepared this budget. As the sole practitioner you may approve it with a reason, which is kept on record.</p>'+area('override_reason','Why are you approving your own budget?','',false):'')+others,'Save decision'),
   f=>request({action:'budget_decide',plan_id:v.plan_id,revision:v.revision,decision:f.get('decision'),note:f.get('note')||'',override_reason:f.get('override_reason')||''}),out=>refresh({Approved:'Budget approved.',Returned:'Budget returned for correction.',Draft:'Budget withdrawn. You can change it now.'}[out?.status]||'Saved.')());
 }
 function approved(r,v){
  modal('Project budget · '+r.project.project_name,facts(v)+linesTable(v)+`<p class="muted">Prepared by ${esc(v.prepared_by_name||'')}, approved by ${esc(v.decided_by_name||'')}.</p><div class="actions">${button('budget-revise','Prepare a new version',r.project.project_id)}${r.can_set_standard?' '+button('budget-standard','Use as the usual budget for this service',v.plan_id):''}</div>`+history(r.versions.filter(x=>x!==v)));
 }
 async function open(projectId,fresh=false){
  const r=await request({action:'budget_read',project_id:projectId}),v=r.versions.find(x=>['Draft','Submitted','Returned'].includes(x.status)),last=r.versions.find(x=>x.status==='Approved');
  if(v)(v.status==='Submitted'?view:edit)(r,v);else if(last&&!fresh)approved(r,last);else edit(r,null);
 }
 async function handle(action,id){
  if(action==='budget'){modal('Project budget',form(select('project_id','Project *',projectOptions()),'Open'),async f=>f.get('project_id'),projectId=>setTimeout(()=>open(projectId).catch(e=>ctx.notice?.(e.message)),20),{refreshWorkspace:false,successMessage:''});return true;}
  if(action==='budget-open'||action==='budget-revise'){await open(id,action==='budget-revise');return true;}
  if(action==='budget-standard'){modal('Usual budget for this service',form('<p class="info full">New budgets for this service start with these lines. Budgets already prepared do not change.</p>','Use these lines'),()=>request({action:'budget_standard_set',plan_id:id}),refresh('Saved as the usual budget for this service.'));return true;}
  if(action==='budget-waive'){modal('Start before the budget is approved',form('<p class="info full">Only when a tax return is due. The project stays on the list of budgets to finish.</p>'+area('reason','Which return is due, and when? *'),'Allow the project to start'),f=>request({action:'budget_waive',project_id:id,reason:f.get('reason')}),refresh('The project may start. Finish its budget next.'));return true;}
  return false;
 }
 return {paint,handle,open,stale(){board=null;}};
}
