// Connected V3 controls. Every command is authorised again on the server.
import {reviewerPick} from './staff-reviewer-pick.mjs';
import {familyOf} from './staff-legal-structure.mjs?v=20261110-taxrole-v3&subopt=20261130-v2';
import {applyFields} from './staff-drafts.mjs?v=20261119-drafts2-v1';
import {stockMethodChoices,stockCountChoices,stockPolicyStartDate,stockActivities,stockCategoriesFor,stockUseFor,stockCompareHtml} from './staff-stock-policy.mjs?v=20270101-saved-settings';
import {businessActivityChoices,businessActivityName,suggestedIndustryPack} from './staff-business-activities.mjs?v=20261121-coa-v1';
import {createClientMasterUI} from './staff-client-master.mjs?v=20261121-scope-v1';
import {createScopeUI} from './staff-engagement-scope.mjs?v=20261121-scope-v1';
import {createOnboardingAllocUI} from './staff-onboarding-alloc.mjs?v=20261209-onb-v1&screen=20261211-v1&names=20261127-v1';
import {createClientTeamUI} from './staff-client-team.mjs?v=20261212-team-v2';
import {createUnderstandingUI} from './staff-understanding.mjs?v=20261121-und-v1';
import {createGlanceUI} from './staff-client-glance.mjs?v=20261130-glance-v5&addr=1';
import {createItaxCheckUI} from './staff-itax-check.mjs?v=20261211-v1&area=1';
import {createReturnsStripUI} from './staff-returns-strip.mjs?v=20261211-v1';
import {createClientDetailsUI} from './staff-client-details.mjs';
import {createKycGridUI} from './staff-kyc-grid.mjs?v=20261122-loc-v1';
import {createComplianceUI} from './staff-compliance.mjs?v=20261121-comply-v1&groups=1&tp=1';
import {createAmlUI} from './staff-aml.mjs?v=20261121-fill-v1';
import {createServiceSetupUI} from './staff-service-setup.mjs?v=20261121-wiz-v1&assistant-routing=1&monthly-tax=1';
import {runHtml,runActions} from './staff-onboarding-run.mjs?v=20261128-v3&clientqueue=20261130-v1';
import {queueHtml as acceptQueueHtml,packHtml as acceptPackHtml} from './staff-acceptance.mjs?v=20261128-v1';
import {lettersHtml,linkHtml,linkDoneHtml} from './staff-engagement-letters.mjs?v=20261128-v1';
import {panelHtml,queueHtml,collectSubmit,collectDecisions,readyHtml,readyDoneHtml} from './staff-setup-review.mjs?v=20261116-setupreview-v1&rev=20261119-nav&all=20261126-v1&names=20261127-v1&ready=20261127-v1&approval-evidence=1';
import {evidenceRegisterHtml,evidencePreviewHtml,collectManualEvidence,readEvidenceFile,evidenceExportRows,EVIDENCE_HEADERS} from './staff-setup-evidence.mjs?v=1';
import {bulkSubmitHtml,collectBulk,bulkResultHtml,showScreen,tickShown,untickAll,BULK_MAX} from './staff-setup-bulk.mjs?v=20261126-v1&min=20261127-v1&screen=20261127-v1';
import {setupChecklistHtml} from './staff-setup-checklist.mjs?v=20261125-checklist-v1&intake=1&nostock=20261211';
import {queueHtml as tasksQueueHtml,queueBody as tasksQueueBody,configurationHtml,filterTasks,fullTaskDetail} from './staff-setup-tasks.mjs?v=20261116-choices-v1&details=1&groups=1&stock=1';
import {createReadinessQueue} from './staff-readiness-queue.mjs?v=1';
import {bindListTransfer,listTransferHtml} from './staff-list-transfer.mjs?v=2';
import {createClientChoicesUI} from './staff-client-choices.mjs?v=20261116-choices-v1';
import {createBulkSetupUI} from './staff-bulk-setup.mjs?v=20261116-dates-v1&rev=20261119-nav&charts=20261128-v1&ops=20261128-v1&run=20261128-v2&batch=20261128-v1&clientqueue=20261130-v1&rule-based-preparation=1&assistant-routing=1&self-approval=1&provisional=1&project-draft=1&track=1';
import {createOnboardingMatchUI} from './staff-onboarding-match.mjs?v=20261227-v1';
import {createServiceCategoriesUI} from './staff-service-categories.mjs?v=20261116-dates-v1&size=1';
import {nextSetupStep} from './staff-setup-order.mjs?v=20261119-stock-v1';
import {booksPackHtml,booksGapBanner,approvalModalHtml,bindReasonGate,missingItems,chartProvisionalHtml,BOOKS_PACK_CONFIRM} from './staff-books-pack.mjs?v=20261119-stock-v1&provisional=1&track=1';
import {SELF_APPROVAL_WARNING,SELF_APPROVAL_CONFIRM} from './staff-self-approval.mjs?v=20261215-v1';
import {createActivityDatesUI,stockDateHelp} from './staff-activity-dates.mjs?v=2';
import {windowPages} from './staff-tool-pages.mjs?v=1&tp=1';
export function createImprovementUI(ctx){
 const {$,esc,field,select,form,modal,request,notice,shortDate,today,projectName}=ctx,page=ctx.page||windowPages(modal),d=()=>ctx.data(),me=()=>d().me,leader=()=>['PARTNER','MANAGER'].includes(me().category_code),reviewer=()=>['PARTNER','MANAGER','SUPERVISOR'].includes(me().category_code);
 const money=v=>v==null?'Not supplied':new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(v)),button=(a,l,id='',extra='')=>`<button type="button" data-v3="${a}" data-id="${esc(id)}" ${extra}>${esc(l)}</button>`,area=(n,l,v='')=>`<label class="full">${esc(l)}<textarea name="${n}" maxlength="4000" required>${esc(v)}</textarea></label>`,table=(h,rows)=>`<div class="scroll"><table><thead><tr>${h.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${v??''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const day=v=>String(v||'').slice(0,10),close=()=>{if($('#editor').open)$('#editor').close();},show=(...a)=>{close();modal(...a);},send=(action,extra={})=>f=>request({action,...extra,...Object.fromEntries(f)}),docs=pid=>d().documents.filter(x=>x.project_id===pid).map(x=>[x.document_id,x.file_name]);
 const readinessQueue=createReadinessQueue({$,esc,request,show,notice});
 let clientData=null,projectData=null,stockData=null,bankData=null;
 const setup=createServiceSetupUI(ctx);
 const dates=createActivityDatesUI({esc,shortDate,form,request,show:(...a)=>show(...a),after:id=>{if(leader())return client(id);}});
 const choices=createClientChoicesUI({...ctx,show:(...a)=>show(...a)});
 const bulk=createBulkSetupUI({...ctx,show:(...a)=>show(...a)});
 const onboarding=createOnboardingMatchUI({...ctx,show:(...a)=>show(...a),openClient:id=>openFile(id,'setup')});
 const categories=createServiceCategoriesUI({...ctx,show:(...a)=>show(...a)});
 const scope=createScopeUI(ctx);
 const onboardingAlloc=createOnboardingAllocUI(ctx);
 const team=createClientTeamUI(ctx);
 const understanding=createUnderstandingUI(ctx);
 const glance=createGlanceUI(ctx);
 const itax=createItaxCheckUI(ctx);
 const returnsStrip=createReturnsStripUI(ctx);
 const master=createClientMasterUI(ctx,{show:(...a)=>show(...a),button,templateBlock:t=>setup.clientTypeBlock(t),scopeButton:id=>scope.button(id)});
 const details=createClientDetailsUI(ctx,{mountGrid:(host,id)=>grid.mount(host,id)});
 const grid=createKycGridUI(ctx,{show:(...a)=>show(...a),openList:id=>master.open(id)});
 const aml=createAmlUI(ctx,{show:(...a)=>show(...a)});
 const compliance=createComplianceUI({...ctx,button,area});

 // After a set-up sub-step is saved, open the next step that is not already done instead of going back to the checklist.
 const stepNav=(step,id)=>`<div class="actions full"><button type="button" data-v3="client" data-id="${esc(id)}">Back to setup checklist</button><button type="button" data-v3="skip-step" data-key="${esc(step)}" data-id="${esc(id)}">Skip to the next step</button></div>`;
 async function afterStep(id,step){
  const r=await request({action:'v3_client_read',client_id:id});clientData=r;
  const stockDone=await request({action:'v3_books_pack_read',client_id:id}).then(x=>!!x.stock_step_done,()=>false);
  const done={identity:()=>!!(r.client.legal_entity_type&&String(r.client.entity_evidence||'').trim().length>=10&&r.client.year_end_month&&r.client.year_end_day),activity:()=>(r.activities||[]).length>0,stock:()=>stockDone,chart:()=>false,'vat-cats':()=>(r.client.vat_categories_sold||[]).length>0};
  let next=nextSetupStep(step);while(next&&done[next]?.())next=nextSetupStep(next);
  if(!next){await client(id);return;}
  if(next==='identity')identity();else if(next==='activity')activity();else if(next==='stock')await stockStep(id);else if(next==='chart')await chart(id);else if(next==='vat-cats')vatCats();
 }
 // Set-up step: stock settings, asked before the chart so the approver sees them in the Books set-up pack (Decision 16).
 async function stockStep(id){
  await loadClient(id);const r=await request({action:'v3_books_pack_read',client_id:id}),pack=r.books_pack,lead=leader();
  show('Stock settings for the Books set-up pack',booksPackHtml(pack,{esc,shortDate})+(lead?'<p class="info">Set the stock update method, count frequency and stock categories now, so the chart approver sees them with the chart. Nothing is posted.</p>':'<p class="info">A Manager or Partner saves the stock settings. You can carry on with the chart; the approver will see what is still missing.</p>')+`<div class="actions full">${lead?button('stock-policy-step','Set up stock',id):''}<button type="button" data-v3="client" data-id="${esc(id)}">Back to setup checklist</button><button type="button" data-v3="skip-step" data-key="stock" data-id="${esc(id)}">Skip to the next step</button></div>`);
 }
 async function setupReview(id){
  const r=await request({action:'client_setup_review_read',client_id:id});
  const clock=r.onboarding;
  const labels=new Map((r.sections||[]).map(s=>[s.code,s.label]));
  labels.set('chart','Chart of Accounts');labels.set('opening','Opening Trial Balance');
  const clockCard=clock?`<section><h3>${esc(clock.status)}</h3><p>Onboarding due ${esc(shortDate(clock.due_on))} · ${clock.days_left} calendar days left</p>
   ${clock.hold_on?`<p class="warning">Project work paused from ${esc(shortDate(clock.hold_on))}. Payments and eligible invoices for earlier services remain available.</p>`:''}
   ${clock.extended_at?`<p>Original due date ${esc(shortDate(clock.original_due_on))}. A Partner granted the 30-day extension.</p>`:''}
   ${clock.missing?.length?`<p>Outstanding: ${clock.missing.map(key=>esc(labels.get(key)||key)).join(', ')}.</p>`:''}
   ${clock.can_extend?'<form id="setupOnboardingExtend"><label>Reason for extension <input name="reason" required minlength="10" maxlength="1000"></label><button type="submit">Extend once by 30 days</button></form>':''}</section>`:'';
  show('Setup review',clockCard+panelHtml(r,{esc,shortDate})+(leader()?'<div class="actions">'+button('setup-evidence','Approval evidence register',id)+'</div>':'')+`<div class="actions"><button type="button" data-v3="client" data-id="${esc(id)}">Back to setup checklist</button></div>`);
  const extension=$('#setupOnboardingExtend');
  if(extension)extension.onsubmit=async e=>{
   e.preventDefault();
   const submit=extension.querySelector('button[type="submit"]');submit.disabled=true;
   try{
    await request({action:'client_setup_onboarding_extend',client_id:id,reason:new FormData(extension).get('reason')});
    notice('Onboarding extended by 30 calendar days.');await setupReview(id);
   }catch(err){notice(err.message,true);submit.disabled=false;}
  };
  const f=$('#setupSectionsForm');if(f)f.onsubmit=async e=>{e.preventDefault();const sections=collectSubmit(f);if(!sections.length){notice('Tick at least one section to submit.',true);return;}
   try{await request({action:'client_setup_section_submit',client_id:id,sections});notice('Submitted for review. You can carry on.');await setupReview(id);}catch(err){notice(err.message,true);}};
 }
 async function setupAssignments(){
  const r=await request({action:'client_setup_assignments_read'});
  const formOpen=r.can_open?`<details><summary>Open setup assignments</summary><form id="setupAssignmentOpen" class="grid">
   <label class="full">Client IDs (from the queue export)<textarea name="clients" required rows="4" placeholder="Paste one Client ID per line"></textarea></label>
   <label>Preparer login ID<input name="preparer" required maxlength="40"></label>
   <label>Reviewer login ID<input name="reviewer" required maxlength="40"></label>
   <label class="full">Preparation instructions<textarea name="instructions" required rows="3" maxlength="1000"></textarea></label>
   <button type="submit" class="primary">Open assignments</button></form></details>`:'';
  const rows=r.rows.map(w=>{
   const prep=w.state==='Prepare'&&w.preparer_id===r.staff_id,review=w.state==='Review'&&w.reviewer_id===r.staff_id;
   const controls=prep||review?`<form data-setup-assignment="${esc(w.assignment_id)}" data-rev="${esc(w.revision)}">
    <label>${prep?'Preparation note':'Review note'}<textarea name="note" rows="2" required maxlength="1000"></textarea></label>
    ${prep?'<button type="submit" value="submit">Send to reviewer</button>':'<button type="submit" value="return">Return to preparer</button> <button type="submit" class="primary" value="complete">Complete review</button>'}</form>`:'';
   return `<tr><td><button type="button" data-v3="setup-review" data-id="${esc(w.client_id)}">${esc(w.company_name)}</button><small>${esc(w.instructions)}</small></td>
    <td>${esc(w.preparer_name)}<small>${esc(w.preparation_note||'')}</small></td>
    <td>${esc(w.reviewer_name)}<small>${esc(w.review_note||'')}</small></td><td>${esc(w.state)}${controls}</td></tr>`;
  }).join('');
  show('Client setup assignments',`<p>Prepare and review client setup before an engagement or Opening Trial Balance is ready. Section, KYC and chart approvals are recorded in their own workflows.</p>
   <button type="button" data-v3="setup-tasks">Set-up to-do list</button>${formOpen}
   ${rows?`<div class="scroll"><table><thead><tr><th>Client</th><th>Preparer</th><th>Reviewer</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p>No client setup assignments.</p>'}`);
  const host=$('#editorBody');
  host.querySelectorAll('#setupAssignmentOpen, [data-setup-assignment]').forEach(f=>{f.onsubmit=async e=>{
   e.preventDefault();
   const submit=e.submitter, values=new FormData(f);
   if(!submit)return;
   const buttons=[...f.querySelectorAll('button[type="submit"]')];buttons.forEach(b=>b.disabled=true);
   try{
    if(f.id==='setupAssignmentOpen'){
     const out=await request({action:'client_setup_assignments_open',client_ids:values.get('clients').trim().split(/[\s,]+/),preparer_login:values.get('preparer'),reviewer_login:values.get('reviewer'),instructions:values.get('instructions')});
     await setupAssignments();notice(`Opened ${out.opened.length} assignments. ${out.already.length} already existed.`);
    }else{
     await request({action:'client_setup_assignment_progress',assignment_id:f.dataset.setupAssignment,revision:f.dataset.rev,step:submit.value,note:values.get('note')});
     await setupAssignments();notice('Setup assignment updated.');
    }
   }catch(err){notice(err.message,true);buttons.forEach(b=>b.disabled=false);}
  };});
 }
 async function setupTasks(){
  if(!await page.open('setup-tasks'))return;
  const res=await request({action:'client_setup_tasks_read'});
  const title='Set-up to-do list',clientKey='Client ID';
  const host=page.draw('setup-tasks','',title,listTransferHtml({importLabel:'Import client selection (CSV)'})+tasksQueueHtml(res,{esc}),{moreHtml:'<button type="button" data-v3="setup-assignments">Client setup assignments</button><button type="button" data-v3="readiness-queue">Client readiness queue</button>'});
  if(!host)return;
  const filters=()=>({search:host.querySelector('#setupTaskSearch').value,who:host.querySelector('#setupTaskWho').value});
  const refresh=bindListTransfer(host,{title,headers:['Client','What is not finished','Details','Your part','Items',clientKey],
   rows:()=>filterTasks(res.tasks,filters()).map(t=>[t.company_name,t.title,fullTaskDetail(t),t.who==='Reviewer'?'Review':'Prepare',t.count||1,t.client_id]),
   importColumn:clientKey,onImport:ids=>setupBulk(ids),notice});
  const repaint=()=>{host.querySelector('#setupTaskList').innerHTML=tasksQueueBody(res,{esc,...filters()});refresh();};
  host.querySelector('#setupTaskSearch')?.addEventListener('input',repaint);host.querySelector('#setupTaskWho')?.addEventListener('change',repaint);
 }

 async function setupApproveReady(){
  const r=await request({action:'client_setup_section_approve_ready',dry_run:true});
  show('Approve all ready',readyHtml(r,{esc}));
  const host=$('#editorBody'),ok=host.querySelector('#readyConfirm'),go=host.querySelector('#readyApply'),note=host.querySelector('#readyNote');
  const sync=()=>{if(go)go.disabled=!(ok?.checked&&String(note?.value||'').trim().length>=10);};
  ok?.addEventListener('change',sync);note?.addEventListener('input',sync);
  if(go)go.onclick=async()=>{go.disabled=true;try{const out=await request({action:'client_setup_section_approve_ready',dry_run:false,note:note.value});show('Approve all ready',readyDoneHtml(out,{esc}));notice('Approved.');}catch(err){notice(err.message,true);go.disabled=false;}};
 }

 async function onboardingRun(){
  if(!await page.open('onboarding'))return;
  const r=await request({action:'client_setup_onboarding_run'});
  const title='Onboarding queue',clientKey='Client ID';
  const host=page.draw('onboarding','',title,runHtml(r,{esc})+listTransferHtml({importLabel:'Import client selection (CSV)'}),runActions(r));
  if(!host)return;
  const stages=new Map((r.stages||[]).map(s=>[s.key,s]));
  bindListTransfer(host,{title,headers:['Client','Next step','Details',clientKey],
   rows:()=> (r.rows||[]).filter(x=>x.stage!=='DONE').map(x=>[x.company_name,stages.get(x.stage)?.label||x.stage,stages.get(x.stage)?.help||'',x.client_id]),
   importColumn:clientKey,onImport:ids=>setupBulk(ids),notice});
  host.querySelectorAll('[data-run-client]').forEach(b=>b.onclick=()=>openFile(b.dataset.runClient,'glance'));
  (host.closest('#toolPage')||host).querySelectorAll('[data-run-go]').forEach(b=>b.onclick=async()=>{
   const go=b.dataset.runGo,op=b.dataset.runOp||'';
   if(go==='setup-bulk')await setupBulk();else if(go==='setup-approve-ready')await setupApproveReady();else if(go==='engagement-letters')await engagementLetters();else if(go==='bulk-setup'){
    const stage=b.dataset.runStage,rows=(r.rows||[]).filter(row=>stage?row.stage===stage:['SEND','CHART_PREPARE'].includes(row.stage));
    await bulk.open(op,rows.map(row=>row.client_id));
   }else if(go==='acceptance')await acceptanceQueue();
  });
 }

 async function acceptanceQueue(){
  const r=await request({action:'client_setup_acceptance_queue'});
  show('Client acceptance',acceptQueueHtml(r,{esc,shortDate}));
  const host=$('#editorBody');
  host.querySelectorAll('[data-accept-open]').forEach(b=>b.onclick=()=>acceptancePack(b.dataset.acceptOpen));
  host.querySelector('#acceptPickGo')?.addEventListener('click',()=>{const v=host.querySelector('#acceptPick')?.value;if(v)acceptancePack(v);else notice('Choose a client.',true);});
 }
 async function acceptancePack(clientId){
  const s=await request({action:'client_setup_acceptance_read',client_id:clientId});
  show('Client acceptance',acceptPackHtml(s,{esc,shortDate})+'<div class="actions"><button type="button" id="acceptBack">Back to the list</button></div>');
  const host=$('#editorBody');
  host.querySelector('#acceptBack')?.addEventListener('click',acceptanceQueue);
  host.querySelector('#acceptSubmit')?.addEventListener('click',async e=>{e.target.disabled=true;try{await request({action:'client_setup_acceptance_submit',client_id:clientId,note:host.querySelector('#acceptSubmitNote')?.value||''});notice('Submitted for the Manager.');await acceptancePack(clientId);}catch(err){notice(err.message,true);e.target.disabled=false;}});
  host.querySelector('#acceptDecide')?.addEventListener('click',async e=>{e.target.disabled=true;try{await request({action:'client_setup_acceptance_decide',pack_id:e.target.dataset.pack,decision:host.querySelector('#acceptDecision').value,note:host.querySelector('#acceptNote').value});notice('Recorded.');await acceptancePack(clientId);}catch(err){notice(err.message,true);e.target.disabled=false;}});
 }

 async function engagementLetters(state=''){
  const r=await request({action:'engagement_letters_list',state});
  show('Engagement letters',lettersHtml(r,{esc,state}));
  const host=$('#editorBody');
  host.querySelectorAll('[data-letter-state]').forEach(b=>b.onclick=()=>engagementLetters(b.dataset.letterState));
  host.querySelector('#letterShowAll')?.addEventListener('click',()=>engagementLetters(''));
  host.querySelector('#letterLinkReady')?.addEventListener('click',async()=>{
   const d=await request({action:'engagement_letters_link_ready',dry_run:true});
   show('Link uploaded letters',linkHtml(d,{esc})+'<div class="actions"><button type="button" id="letterBack">Back to the list</button></div>');
   const ok=host.querySelector('#letterConfirm'),go=host.querySelector('#letterApply'),note=host.querySelector('#letterNote');
   const sync=()=>{if(go)go.disabled=!(ok?.checked&&String(note?.value||'').trim().length>=10);};
   ok?.addEventListener('change',sync);note?.addEventListener('input',sync);
   host.querySelector('#letterBack')?.addEventListener('click',()=>engagementLetters(''));
   if(go)go.onclick=async()=>{go.disabled=true;try{const out=await request({action:'engagement_letters_link_ready',dry_run:false,note:note.value});show('Link uploaded letters',linkDoneHtml(out,{esc}));notice('Linked.');}catch(err){notice(err.message,true);go.disabled=false;}};
  });
 }

 async function setupBulk(importedIds=null){
  const list=(d().clients||[]).filter(c=>c.record_status!=='Archived').slice().sort((x,y)=>String(x.company_name).localeCompare(String(y.company_name)));
  const imported=new Set(importedIds||[]);
  if(importedIds){
   if(imported.size>BULK_MAX)throw new Error(`Keep at most ${BULK_MAX} distinct clients per import.`);
   if(list.filter(c=>imported.has(c.client_id)).length!==imported.size)throw new Error('Some client references are unavailable. Export a fresh list and try again.');
  }
  const shown=importedIds?list.filter(c=>imported.has(c.client_id)):list;
  show('Send set-up for approval',(importedIds?`<p class="info">${imported.size} clients selected from your CSV. Check the selection, then choose which sections to send for review.</p>`:'')+bulkSubmitHtml(shown,esc));
  const host=$('#editorBody'),f=host.querySelector('#setupBulkForm'),count=()=>{host.querySelector('#setupBulkCount').textContent=[...f.querySelectorAll('input[name="bulk_client"]')].filter(x=>x.checked).length+' ticked';};
  if(importedIds){
   for(const box of f.querySelectorAll('input[name="bulk_client"]'))box.checked=imported.has(box.value);
   for(const box of f.querySelectorAll('input[name="bulk_section"]'))box.checked=false;
   count();
  }
  const view={page:0},draw=()=>{const r=showScreen(host,{term:host.querySelector('#setupBulkSearch')?.value||'',size:host.querySelector('#setupBulkSize')?.value,page:view.page});view.page=r.page;host.querySelector('#setupBulkRange').textContent=r.total?`Showing ${r.from}-${r.to} of ${r.total}`:'No clients match';host.querySelector('#setupBulkPrev').disabled=r.page<=0;host.querySelector('#setupBulkNext').disabled=r.page>=r.pages-1;host.querySelector('#setupBulkAll').checked=false;};
  host.querySelector('#setupBulkSearch')?.addEventListener('input',()=>{view.page=0;draw();});
  host.querySelector('#setupBulkSize')?.addEventListener('change',()=>{view.page=0;draw();});
  host.querySelector('#setupBulkPrev')?.addEventListener('click',()=>{view.page--;draw();});
  host.querySelector('#setupBulkNext')?.addEventListener('click',()=>{view.page++;draw();});
  host.querySelector('#setupBulkAll')?.addEventListener('change',e=>{const skipped=tickShown(host,e.target.checked);count();if(skipped)notice(`Only ${BULK_MAX} clients can be sent at a time, so ${skipped} on this screen were left unticked.`,true);});
  host.querySelector('#setupBulkNone')?.addEventListener('click',()=>{untickAll(host);host.querySelector('#setupBulkAll').checked=false;count();});
  f?.addEventListener('change',e=>{if(e.target.name==='bulk_client')count();});
  draw();
  if(f)f.onsubmit=async e=>{e.preventDefault();const body=collectBulk(f);if(!body.client_ids.length){notice('Tick at least one client.',true);return;}if(body.client_ids.length>BULK_MAX){notice(`Choose at most ${BULK_MAX} clients at a time. ${body.client_ids.length} are ticked.`,true);return;}if(!body.sections.length){notice('Tick at least one section.',true);return;}
   try{const out=await request({action:'client_setup_section_submit_many',...body});show('Submitted for review',bulkResultHtml(out,esc));}catch(err){notice(err.message,true);}};
 }
 async function setupEvidenceRegister(clientId='',batchRef=''){
  if(!leader()){notice('Only a Manager or Partner can access approval evidence.',true);return;}
  const query={action:'client_setup_evidence_list',...(clientId?{client_id:clientId}:{}),...(batchRef?{batch_ref:batchRef}:{})};
  const r=await request(query),candidates=clientId?await request({action:'client_setup_evidence_candidates',client_id:clientId}):null;
  const title='Approval evidence register'+(candidates?' · '+candidates.client.company_name:'');
  const localDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  show(title,listTransferHtml()+evidenceRegisterHtml(r,{esc,shortDate,clientId,batch:batchRef,candidates,today:localDay}));
  const host=$('#editorBody');
  bindListTransfer(host,{title:'Onboarding approval evidence register',headers:EVIDENCE_HEADERS,rows:()=>evidenceExportRows(r.rows),notice});
  const filter=host.querySelector('#setupEvidenceFilter');
  if(filter)filter.onsubmit=async e=>{e.preventDefault();try{await setupEvidenceRegister(clientId,String(new FormData(filter).get('batch_ref')||'').trim());}catch(err){notice(err.message,true);}};
  const importForm=host.querySelector('#setupEvidenceImport');
  if(importForm)importForm.onsubmit=async e=>{e.preventDefault();const btn=importForm.querySelector('button[type=submit]');btn.disabled=true;
   try{const batch=await readEvidenceFile(importForm.elements.namedItem('file').files[0]);await setupEvidencePreview(batch,clientId,batchRef);}catch(err){notice(err.message,true);}finally{if(btn.isConnected)btn.disabled=false;}};
  const manual=host.querySelector('#setupEvidenceManual');
  if(manual){
   const select=manual.elements.namedItem('section_id'),basis=manual.querySelector('#setupEvidenceBasis');
   const update=()=>{const c=candidates.candidates.find(x=>x.section_id===select.value),excluded=c?.outcome==='edited_excluded';basis.hidden=c?.outcome!=='approval_documented';
    for(const b of manual.querySelectorAll('input[name=evidence]')){if(excluded)b.checked=false;b.disabled=excluded;}};
   select.onchange=update;update();
   manual.onsubmit=async e=>{e.preventDefault();const btn=manual.querySelector('button[type=submit]');btn.disabled=true;try{await setupEvidencePreview(collectManualEvidence(manual,candidates),clientId,batchRef);}catch(err){notice(err.message,true);}finally{if(btn.isConnected)btn.disabled=false;}};
  }
 }
 async function setupEvidencePreview(batch,clientId,batchRef){
  const pv=await request({action:'client_setup_evidence_preview',batch});
  show('Check approval evidence before recording',evidencePreviewHtml(pv,batch,{esc,shortDate}));
  const host=$('#editorBody'),confirm=host.querySelector('#setupEvidenceConfirm'),apply=host.querySelector('#setupEvidenceApply'),back=host.querySelector('#setupEvidenceBack');
  confirm.onchange=()=>{apply.disabled=!confirm.checked;};
  back.onclick=()=>setupEvidenceRegister(clientId,batchRef).catch(err=>notice(err.message,true));
  apply.onclick=async()=>{if(!confirm.checked)return;apply.disabled=true;confirm.disabled=true;back.disabled=true;
   try{const r=await request({action:'client_setup_evidence_record',batch,confirmed:true});
    notice('Recorded '+r.new_count+' evidence entries; '+r.existing_count+' already recorded. No approvals changed.');await setupEvidenceRegister(clientId,batch.batch_ref);}
   catch(err){notice(err.message,true);apply.disabled=false;confirm.disabled=false;back.disabled=false;}
  };
 }
 async function setupQueue(){
  const q=await request({action:'client_setup_review_queue'});
  const title='Review pending setup',reviewKey='Review reference';
  show(title,'<div class="actions">'+button('setup-evidence','Approval evidence register')+'</div>'+listTransferHtml({importLabel:'Import review selection (CSV)'})+queueHtml(q,{esc,shortDate}));
  const host=$('#editorBody');
  bindListTransfer(host,{title,headers:['Client','Section','Source','Submitted by','Submitted on','Review status',reviewKey],
   rows:()=>q.clients.flatMap(c=>c.sections.map(s=>[c.company_name,s.label,s.source_kind,s.submitted_by_name,shortDate(s.submitted_at),s.edited_since_submission?'Changed since submission':s.mine&&!q.sole_partner?'Needs a different reviewer':'Pending review',c.client_id+'|'+s.code])),
   importColumn:reviewKey,onImport:keys=>{
    const boxes=[...host.querySelectorAll('input[data-pick]:not(:disabled)')],wanted=new Set(keys);
    const available=boxes.filter(b=>wanted.has(b.dataset.pick));
    if(available.length!==wanted.size)throw new Error('Some sections are no longer available for you to review. Export a fresh list and retain only your review rows.');
    for(const box of boxes)box.checked=wanted.has(box.dataset.pick);
    host.querySelector('#setupPickAll').checked=boxes.every(b=>b.checked);
    notice(`${available.length} sections selected. Review them before recording a decision.`);
   },notice});
  const act=async outcome=>{const groups=collectDecisions(host,outcome);if(!groups.length){notice('Tick at least one section.',true);return;}
   try{for(const g of groups)await request({action:'client_setup_section_decide',client_id:g.client_id,decisions:g.decisions});notice(outcome==='Approved'?'Approved.':'Returned with your comments.');await setupQueue();}catch(err){notice(err.message,true);}};
  const all=$('#setupPickAll');if(all)all.onchange=()=>host.querySelectorAll('input[data-pick]:not(:disabled)').forEach(b=>{b.checked=all.checked;});
  const ok=$('#setupApprove'),back=$('#setupReturn');if(ok)ok.onclick=()=>act('Approved');if(back)back.onclick=()=>act('Returned');
 }
 async function loadClient(id){const r=await request({action:'v3_client_read',client_id:id});clientData=r;return r;}
 // Build 2848: client set-up lives in the client file (Set-up tab, Tax & returns tab). Every older entry point still calls client(id) and lands there.
 async function client(id,options={}){if(options.stockSetup){await loadClient(id);policy(options);return;}openFile(id,'setup');}
 function openFile(id,tab){if($('#editor').open)$('#editor').close();const b=document.createElement('button');b.type='button';b.dataset.clientOpen=id;b.dataset.clientTab=tab;b.hidden=true;document.body.appendChild(b);b.click();b.remove();}
 // The two parts of what used to be one long window. setup: activities, chart, VAT, periods, stock, pending changes. tax: the verified obligations.
 function clientParts(r,cfg,id){const c=r.client;
  const hasPolicy=r.policies.length>0,dependencyList=r.dependencies?.length?table(['Configured workflow','Enabled by','Sources'],r.dependencies.map(x=>[esc(x.label),esc((x.caused_by||[]).join(', ')),esc(x.source_count)])):'<p class="muted">No current dependency is configured by the dated activity/obligation map.</p>',pending=(r.setup_changes||[]).filter(x=>x.status==='Pending review'),obligationRows=(r.obligations||[]).filter(x=>x.profile_status==='Verified');
  return {setup:`${setupChecklistHtml({r,id,pending,isLeader:leader(),isReviewer:reviewer(),esc,button})}${configurationHtml(cfg,{esc})}${r.activities.length?'':'<p class="info">Add one or more dated business activities before configuring stock or contract work.</p>'}<details class="setup-advanced"><summary>Details and history</summary><h3>Activities</h3>${r.activities.length?`<div class="actions">${button('activity-dates','Correct a start date',id)}</div>`:''}${table(['Activity','Pack / income stream','Effective','Turnover share','Evidence'],r.activities.map(x=>[esc(x.activity_name),esc(x.pack_code+' / '+x.income_stream),shortDate(x.effective_from)+' – '+(x.effective_to?shortDate(x.effective_to):'Ongoing'),x.turnover_share==null?'Not allocated':esc(x.turnover_share)+'%',esc(x.evidence)]))}<h3>Current dependency map</h3><p class="muted">Map ${esc(r.dependency_map?.[0]?.version_label||'not released')} · ${esc(r.dependency_map?.[0]?.status||'unavailable')} · one workflow appears once even when multiple selections enable it.</p><p class="muted">Dependency links describe configured work. Filing tasks still require confirmed registration, applicability, client status, evidence and the linked firm.</p>${dependencyList}<h3>Setup changes waiting for review</h3>${pending.length?table(['Submitted','Requested impact','Action'],pending.map(x=>[shortDate(x.submitted_at),esc((x.preview?.activities_to_add||[]).map(y=>y.activity_name).join(', ')||'End activity')+(x.preview?.activities_to_end?.length?' · end '+x.preview.activities_to_end.map(y=>y.activity_name).join(', '):''),leader()&&x.submitted_by!==me().staff_id?button('activity-review','Review & apply',x.change_id):'Waiting for an independent Manager / Partner'])):'<p class="muted">No activity changes are waiting for review.</p>'}<h3>Verified reporting periods</h3>${table(['Period','Internal / return / payment deadline','Rule evidence'],r.periods.map(x=>[shortDate(x.starts_on)+' – '+shortDate(x.ends_on),[x.internal_due_date,x.return_due_date,x.payment_due_date].map(v=>v?shortDate(v):'Not set').join(' / '),esc(x.deadline_rule_reference)]))}<h3>Stock settings history</h3><p class="muted">Stock methods and count schedules are per activity. Purchase mapping uses the method in force on each invoice date.</p>${table(['Activity','Stock method','Count frequency','Effective from'],r.policies.map(x=>[esc(r.activities.find(a=>a.activity_id===x.activity_id)?.activity_name),esc(x.inventory_method),esc(x.count_frequency),shortDate(x.effective_from)]))}${r.policies.length?`<div class="actions">${button('stock-dates','Correct a stock start date',id)}</div>`:''}${r.partners.length?'<h3>Partner agreement windows</h3>'+table(['Partner / recipient','Share','Period','Agreement'],r.partners.map(x=>[esc(x.partner_name+' / '+x.recipient_type),esc(x.profit_percentage)+'%',shortDate(x.effective_from)+' – '+shortDate(x.effective_to),esc(x.agreement_reference)])):''}</details>`,tax:`<h3>Active tax obligations</h3>${obligationRows.length?table(['Obligation','Registered / applies / client status','Effective','Firm handles'],obligationRows.map(x=>[esc(x.obligation_code),esc(x.registered+' / '+x.applicable+' / '+x.client_status),shortDate(x.effective_from)+' – '+shortDate(x.effective_to),esc((x.handling_firm_ids||[]).map(fid=>d().firms.find(f=>f.firm_id===fid)?.firm_code||'Firm').join(', ')||'No linked firm selected')])):'<p class="muted">No verified dated obligations are active. Draft positions stay in the tax profile until an independent Manager or Partner verifies them.</p>'}`};
 }
 async function paintClientTab(tab,id){const host=$('#clientTabHost');if(host&&tab==='details'&&host.dataset.id===id){await details.paint(host,id);return;}if(host&&tab==='aml'&&host.dataset.id===id){await compliance.paintScope(host,id);return;}if(host&&tab==='understanding'&&host.dataset.id===id){await understanding.paint(host,id);return;}if(host&&tab==='glance'&&host.dataset.id===id){await glance.paint(host,id);return;}if(tab==='tax'){const ih=$('#clientItaxHost'),rh=$('#clientReturnsHost');await Promise.all([ih?.dataset.id===id?itax.paint(ih,id):null,rh?.dataset.id===id?returnsStrip.paint(rh,id):null]);}if(!host||!['setup','tax'].includes(tab))return;const r=await loadClient(id),cfg=tab==='setup'?await request({action:'client_setup_tasks_read',client_id:id}).catch(()=>null):null;
  const now=$('#clientTabHost');if(!now||now.dataset.tab!==tab||now.dataset.id!==id)return;now.innerHTML=clientParts(r,cfg,id)[tab];}
// Missing stock settings never block approval. Pressing Approve opens a modal that lists them and asks for a reason; Confirm Approval stays disabled until it is long enough.
function gateProvisional(r,id){
 const f=$('#editForm');if(!f||!missingItems(r.books_pack).length)return;
 const normal=f.onsubmit;
 f.onsubmit=e=>{
  const fd=new FormData(f);if(fd.get('status')!=='Approved')return normal.call(f,e);
  e.preventDefault();const note=String(fd.get('review_note')||'');
  if(note.trim().length<10){$('#editorNotice').textContent='Enter a review note of at least 10 characters.';return;}
  show('Approve with stock settings provisional',approvalModalHtml(r.books_pack,{esc}),g=>request({action:'v3_client_chart_review',version_id:r.draft.version_id,revision:r.draft.revision,status:'Approved',review_note:note,stock_gap_reason:g.get('stock_gap_reason')}),()=>client(id));
  bindReasonGate($('#editForm'));
 };
}
async function chart(id){const r=await request({action:'v3_client_chart_read',client_id:id}),c=r.client,mine=r.draft&&r.draft.prepared_by===me().staff_id,cat=me().category_code,canCheck=['PARTNER','MANAGER','SUPERVISOR'].includes(cat),canPropose=['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(cat),needsCheck=!!(r.draft&&r.draft.needs_check&&!r.draft.checked_by),checkedLine=r.draft&&r.draft.checked_by?`<p class="info">Checked by ${esc(r.draft.checked_by_name||'a colleague')} on ${shortDate(r.draft.checked_at)}: ${esc(r.draft.check_note||'')}</p>`:'';
  const layers=['Core','Entity','Industry','Statutory'].map(l=>[l,r.accounts.filter(x=>x.layer===l)]),badge=`<span class="pill">${esc(r.status)}</span>`;
  const bs=lead=>r.accounts.filter(x=>String(x.code)[0]===lead&&String(x.code)<'40000'),list=a=>a.length?'<ul class="plain">'+a.map(x=>`<li>${esc(x.code)} · ${esc(x.name)}</li>`).join('')+'</ul>':'<p class="muted">None</p>',
   tStructure=`<details open><summary>Opening T-structure · ${bs('1').length+bs('2').length+bs('3').length} balance-sheet accounts</summary><p class="info">This is the structure staff use for the opening trial balance, built from the legal structure and the approved activities. Assets (left) equal liabilities and equity (right). Nothing outside the approved chart can be used.</p><div class="scroll"><table><thead><tr><th>Assets · ${bs('1').length}</th><th>Liabilities · ${bs('2').length}</th><th>Equity · ${bs('3').length}</th></tr></thead><tbody><tr><td>${list(bs('1'))}</td><td>${list(bs('2'))}</td><td>${list(bs('3'))}</td></tr></tbody></table></div></details>`;
  const accountList=tStructure+layers.map(([l,list])=>`<details><summary>${esc(l)} · ${list.length} accounts</summary>${table(['Code','Account','Applies to','Why it is here'],list.map(x=>[esc(x.code),esc(x.name),esc([(x.entity_types||[]).join(', '),(x.industry_packs||[]).join(', ')].filter(Boolean).join(' · ')||'All clients'),esc((x.why||[]).join('; '))]))}</details>`).join('');
  const exceptions=r.exceptions.length?`<h3>Accounts already used outside the proposal</h3><p class="info full">Each one must be added as an extra account with a reason, or its mapping corrected, before the chart can be proposed.</p>${r.exceptions.map((x,i)=>`<label class="full">${esc(x.code+' · '+x.name)} <small>${esc(x.reason)} · used in ${esc(x.sources.join(', '))}</small><input name="exception_reason_${i}" data-code="${esc(x.code)}" minlength="10" maxlength="500" placeholder="Reason to keep this account (10+ characters)" required></label>`).join('')}`:'';
  const extra=`<label>Extra account (optional)<select name="extra_code"><option value="">None</option>${r.extra_choices.map(x=>`<option value="${esc(x.code)}">${esc(x.code+' · '+x.name)}</option>`).join('')}</select></label><label>Reason for the extra account<input name="extra_reason" maxlength="500" placeholder="Why this client needs it"></label>`;
  const waiting=r.awaiting_partner_approval.length?`<p class="muted full">${r.awaiting_partner_approval.length} industry account(s) for these activities are still Draft and will join a later version once a Partner approves them: ${esc(r.awaiting_partner_approval.slice(0,6).map(x=>x.code).join(', '))}${r.awaiting_partner_approval.length>6?'…':''}.</p>`:'';
  const history=r.versions.length?`<h3>Versions</h3>${table(['From','Status','Packs','Accounts','Prepared','Reviewed'],r.versions.map(v=>[shortDate(v.effective_from),esc(v.status),esc((v.packs||[]).join(', ')),esc(v.account_count),shortDate(v.prepared_at),v.reviewed_at?shortDate(v.reviewed_at)+(v.self_approval_override_id?` <span class="badge warn">Partner self-approval</span><small>Override reason: ${esc(v.self_approval_reason||'')}</small>`:'')+(v.review_note?`<small>${esc(v.review_note)}</small>`:''):'']))}`:'';
  const stText={yes:'applies',no:'not on the verified tax profile, so its accounts are left out',unconfirmed:'not confirmed yet, so its accounts are included'},statutoryLine=`<p>Statutory layer: ${Object.entries(r.statutory||{}).map(([k,v])=>`<b>${esc(k==='PAYE'?'Payroll (PAYE, NSSF, SHIF, Housing levy, NITA)':k)}</b> ${esc(stText[v]||v)}`).join(' · ')}${(r.stale_statutory||[]).length?` · <b>new since the approved chart:</b> ${esc(r.stale_statutory.slice(0,6).map(x=>x.code).join(', '))} – propose a new version`:''}</p>`;
  const dl=(label,list)=>list&&list.length?`<li><b>${esc(label)}</b> (${list.length}): ${esc(list.slice(0,8).map(x=>x.code+' '+x.name).join('; '))}${list.length>8?' and '+(list.length-8)+' more':''}</li>`:'',dr=r.drift,
   driftBox=dr&&dr.total?`<div class="info full chart-drift" role="status"><p><b>This chart no longer matches the current rules.</b> Propose a new version so new accounts, retired accounts and changed activities are reviewed.</p><ul class="plain">${dr.entity_changed?`<li><b>Legal entity type changed</b>: ${esc(dr.entity_changed.from)} → ${esc(dr.entity_changed.to)}</li>`:''}${dr.packs_added.length?`<li><b>New activities</b>: ${esc(dr.packs_added.join(', '))}</li>`:''}${dr.packs_ended.length?`<li><b>Activities ended</b>: ${esc(dr.packs_ended.join(', '))}</li>`:''}${dl('Accounts now proposed that are not in the chart',dr.added)}${dl('Accounts in the chart that are no longer active',dr.retired)}${dl('Accounts the rules no longer propose',dr.dropped)}</ul></div>`:'';
  const head=`${booksGapBanner(r.books_pack,{esc})}${chartProvisionalHtml(r.provisional,r.provisional_events,{esc,shortDate,leader:leader()})}<p><b>${esc(c.company_name)}</b> · ${esc(c.legal_entity_type||'Legal entity missing')} · ${badge}</p><p>Industry packs from activities: <b>${esc(r.packs.join(', ')||'none yet')}</b>${r.stale_packs.length?` · new since the approved chart: <b>${esc(r.stale_packs.join(', '))}</b> – propose a new version`:''}</p>${statutoryLine}${driftBox}${booksPackHtml(r.books_pack,{esc,shortDate,banner:false})}<p class="info">Proposed chart: ${r.accounts.length} accounts (core, the ${esc(c.legal_entity_type||'entity')} layer, the industry packs and the statutory layer). Once a version is approved, account choices and postings for this client are limited to it from its effective date.</p>${accountList}`;
  if(r.draft&&!mine&&needsCheck&&canCheck){show('Check client chart of accounts',head+`<p>Version from ${shortDate(r.draft.effective_from)} · ${esc(r.draft.account_count)} accounts${(r.draft.extra_accounts||[]).length?` · extra: ${esc(r.draft.extra_accounts.map(x=>x.code+' ('+x.reason+')').join('; '))}`:''}</p><p class="info">An Assistant prepared this chart. Check that it fits the entity and activities, then a different Manager or Partner approves it.</p>`+form(select('outcome','Check result',['Checked','Returned'],'Checked')+area('check_note','Check conclusion or return reason (10+ characters)'),'Record check'),f=>request({action:'v3_client_chart_check',version_id:r.draft.version_id,revision:r.draft.revision,outcome:f.get('outcome'),check_note:f.get('check_note')}),()=>client(id));return;}
  if(r.draft&&leader()&&!mine&&r.draft.checked_by===me().staff_id){show('Client chart of accounts',head+checkedLine+`<p class="info">You checked this chart. A different Manager or Partner approves it.</p>`+history);return;}
  if(r.draft&&leader()&&!mine){show('Review client chart of accounts',head+`<p>Version from ${shortDate(r.draft.effective_from)} · ${esc(r.draft.account_count)} accounts${(r.draft.extra_accounts||[]).length?` · extra: ${esc(r.draft.extra_accounts.map(x=>x.code+' ('+x.reason+')').join('; '))}`:''}</p>`+checkedLine+form(select('status','Decision',['Approved','Returned'],'Returned')+area('review_note','Review conclusion or return reason')+(missingItems(r.books_pack).length?'<p class="info full">Stock settings are missing (see the warning above). If you approve, you will be asked for a reason first.</p>':r.books_pack?.acknowledgement_required?`<label class="full"><input type="checkbox" name="books_pack_reviewed"> ${esc(BOOKS_PACK_CONFIRM)}</label>`:''),'Confirm decision')+history,f=>request({action:'v3_client_chart_review',version_id:r.draft.version_id,revision:r.draft.revision,status:f.get('status'),review_note:f.get('review_note'),books_pack_reviewed:f.has('books_pack_reviewed')}),()=>client(id));gateProvisional(r,id);return;}
  // Partner self-approval override: a Partner who prepared this chart may approve it as themselves, with a recorded reason, when no one else can review it.
  if(r.draft&&mine&&cat==='PARTNER'&&!needsCheck){show('Client chart of accounts',head+`<p class="info">Version from ${shortDate(r.draft.effective_from)} is waiting for ${r.draft.requested_reviewer_name?esc(r.draft.requested_reviewer_name):'a different Manager or Partner'} to review it. Ask them first.</p>`+`<details class="full self-approval"><summary>Partner override: approve this chart I prepared myself</summary><p class="info">${esc(SELF_APPROVAL_WARNING)}</p>`+form(area('review_note','Review conclusion (10+ characters) *')+area('self_approval_reason','Why no other Manager or Partner can review it (20+ characters) *')+(missingItems(r.books_pack).length?'<label class="full">Stock settings are missing: reason for approving with them provisional *<textarea name="stock_gap_reason" maxlength="2000" required></textarea></label>':r.books_pack?.acknowledgement_required?`<label class="full"><input type="checkbox" name="books_pack_reviewed" required> ${esc(BOOKS_PACK_CONFIRM)}</label>`:'')+`<label class="full"><input type="checkbox" name="self_approval_confirm" required> ${esc(SELF_APPROVAL_CONFIRM)}</label>`,'Approve as a Partner self-approval')+`</details>`+history,f=>request({action:'v3_client_chart_review',version_id:r.draft.version_id,revision:r.draft.revision,status:'Approved',review_note:f.get('review_note'),self_approval_reason:f.get('self_approval_reason'),books_pack_reviewed:f.has('books_pack_reviewed'),stock_gap_reason:f.get('stock_gap_reason')||undefined}),()=>client(id));return;}
  if(r.draft){show('Client chart of accounts',head+`<p class="info">Version from ${shortDate(r.draft.effective_from)} is waiting for ${needsCheck?'a Supervisor, Manager or Partner to check it, then a different Manager or Partner to approve it':`${r.draft.requested_reviewer_name?esc(r.draft.requested_reviewer_name):'a different Manager or Partner'} to review it`}.</p>${checkedLine}`+history);return;}
  if(!canPropose){show('Client chart of accounts',head+history);return;}
  show('Client chart of accounts',head+form(field('effective_from','Chart applies from *',day(r.effective_from),'date','required')+exceptions+extra+waiting+'<label class="full">Preparer note (optional)<textarea name="note" maxlength="2000"></textarea></label>'+reviewerPick(r.reviewers,esc),cat==='ASSISTANT'?'Submit chart for check and approval':'Submit chart for independent review')+history,f=>{const extras=[...document.querySelectorAll('#editForm [data-code]')].map(el=>({code:el.dataset.code,reason:el.value}));if(f.get('extra_code'))extras.push({code:f.get('extra_code'),reason:f.get('extra_reason')||''});return request({action:'v3_client_chart_propose',client_id:id,effective_from:f.get('effective_from'),extra_accounts:extras,note:f.get('note'),requested_reviewer_id:f.get('requested_reviewer_id')||null});},()=>afterStep(id,'chart'));
 }
function vatCats(){const c=clientData.client,have=new Set(c.vat_categories_sold||[]);show('VAT categories this client sells',form(`<p class="info full">Tick every VAT category the client sells. The ERP keeps one stock roll for each ticked category, flags sales or resale purchases in a category that is not ticked, and blocks the VAT month from locking until every ticked stock roll is approved.</p>`+['16%','8%','0%','Exempt'].map(x=>`<label class="check"><input type="checkbox" name="vat" value="${x}" ${have.has(x)?'checked':''}> ${x==='Exempt'?'Exempt supplies':x==='0%'?'Zero-rated (0%)':x+' VAT'}</label>`).join('')+stepNav('vat-cats',c.client_id),'Save VAT categories'),f=>request({action:'v3_vat_categories_save',client_id:c.client_id,revision:c.revision,vat_categories_sold:f.getAll('vat')}),()=>afterStep(c.client_id,'vat-cats'));}
 function identity(){const c=clientData.client;const linked=(d().suite.leads||[]).filter(x=>x.client_id===c.client_id);
  const lead=linked.length===1?linked[0]:null,month=c.year_end_month||lead?.expected_year_end;
  const day=c.year_end_day||(month===lead?.expected_year_end?lead?.intake?.year_end_day:null);
  show('Confirm legal identity',form(((fam)=>c.legal_structure&&fam?`<input type="hidden" name="legal_entity_type" value="${esc(fam)}"><p class="info full"><b>${esc(c.legal_structure)}${c.legal_subtype?' · '+esc(c.legal_subtype):''}</b> → accounting family <b>${esc(fam)}</b>. The family follows the Legal structure; change it in Edit client (Managers and Partners, with a reason).</p>`:select('legal_entity_type','Legal entity type',['Limited company','Partnership','Sole proprietor','Non-profit organisation','Foreign branch','Co-operative society','Other legal entity'],c.legal_entity_type,'Missing — complete later')+(c.legal_structure?'':'<p class="info full">Tip: set the Legal structure in Edit client; the entity type then follows it automatically.</p>'))(familyOf(d().legal_structure_types||[],c.legal_structure,c.legal_subtype))+area('entity_evidence','Identity verification / registration reference',c.entity_evidence)+select('year_end_month','Financial year-end month',Array.from({length:12},(_,i)=>[String(i+1),new Intl.DateTimeFormat('en',{month:'long'}).format(new Date(2000,i,1))]),String(month||''))+field('year_end_day','Financial year-end day',day||'','number','min="1" max="31"')+select('predecessor_client_id','Predecessor entity if this is a new legal entity',d().clients.filter(x=>x.client_id!==c.client_id).map(x=>[x.client_id,x.company_name]),c.predecessor_client_id)+(lead&&((!c.year_end_month&&month)||(!c.year_end_day&&day))?'<p class="info full">The year-end fields include details from the linked intake. Check them against the client record and enter the supporting reference before submitting.</p>':'')+`<p class="info full">Missing profiles can be saved. Verified identity and year-end are required for a new activation. A different legal entity needs a new client, without transferring old invoices, tax losses or unfinished filings.</p>${stepNav('identity',c.client_id)}`),send('v3_identity_save',{client_id:c.client_id,revision:c.revision}),()=>afterStep(c.client_id,'identity'));}
function activity(){const id=clientData.client.client_id,existing=(clientData.activities||[]).filter(x=>!x.effective_to||day(x.effective_to)>=today());
  const optionHtml=businessActivityChoices().map(([value,label])=>`<option value="${esc(value)}">${esc(label)}</option>`).join(''),packOptions=['Wholesale','Retail','Hospitality','Consultancy','Construction','Agriculture','Transport','Technology','Manufacturing','MSME','Fuel and gas','Other'].map(x=>`<option>${esc(x)}</option>`).join(''),streamOptions=['Business','Farming','Rental','Interest','Other'].map(x=>`<option>${esc(x)}</option>`).join('');
  const row=()=>`<fieldset data-new-activity class="full"><legend>New activity</legend><label>Activity *<select name="activity_code" required><option value="">Choose activity…</option>${optionHtml}</select></label><label class="activity-other" hidden>Describe other activity *<input name="activity_other" maxlength="160"></label><label>Industry pack *<select name="pack_code">${packOptions}</select></label><label>Income stream *<select name="income_stream">${streamOptions}</select></label><label>Effective from *<input name="effective_from" type="date" value="${esc(today())}" required></label><label>Effective to<input name="effective_to" type="date"></label><label>Turnover share % (optional)<input name="turnover_share" type="number" min="0" max="100" step="0.0001"></label><label>Evidence reference *<input name="evidence" maxlength="2000" required></label><button type="button" data-remove-activity>Remove this activity</button></fieldset>`;
  const ends=existing.length?`<fieldset class="full"><legend>End existing activities (optional)</legend>${existing.map(x=>`<label class="obligation-choice"><input name="end_activity_ids" type="checkbox" value="${esc(x.activity_id)}"><span>${esc(x.activity_name)} · ${shortDate(x.effective_from)}</span></label>`).join('')}<label>Effective through<input name="end_on" type="date" min="${esc(today())}"></label><label>Reason for ending<input name="end_reason" maxlength="2000"></label></fieldset>`:'<p class="muted full">No existing activity rows are available to end.</p>';
  const help='<p class="info full">Select several new activities in one change. Each row keeps its own dates, income stream and optional turnover share. All activities are equal: a client can run wholesale, retail, construction, hotel and others at the same time, each with its own dates. If any shares are entered, active shares must total 100%. Review impact before submitting; a different Manager or Partner applies it.</p>';
  show('Select dated business activities',form(`<div id="v3ActivityRows" class="full">${row()}</div><button type="button" id="v3AddActivity">+ Add another activity</button>${ends}${help}${stepNav('activity',id)}`,'Preview changes'),async f=>{const rows=[...document.querySelectorAll('[data-new-activity]')].map(el=>{const get=n=>el.querySelector(`[name="${n}"]`)?.value||'';return {activity_code:get('activity_code'),activity_name:get('activity_code')==='other'?get('activity_other'):'',pack_code:get('pack_code'),income_stream:get('income_stream'),effective_from:get('effective_from'),effective_to:get('effective_to'),turnover_share:get('turnover_share'),evidence:get('evidence')}});const end_activity_ids=f.getAll('end_activity_ids').map(String);return request({action:'v3_activities_preview',client_id:id,activities:rows,end_activity_ids,end_on:f.get('end_on'),end_reason:f.get('end_reason')});},preview=>confirmActivity(id,preview),{refreshWorkspace:false,draft:{kind:'client_activity',key:'client:'+id,title:()=>`Client activities · ${clientData.client.company_name}`,client_id:id,meta:{client_id:id}}});
  const rows=$('#v3ActivityRows');$('#v3AddActivity').onclick=()=>{rows.insertAdjacentHTML('beforeend',row());bindRows();};const bindRows=()=>{for(const el of rows.querySelectorAll('[data-new-activity]')){const code=el.querySelector('[name="activity_code"]'),other=el.querySelector('.activity-other'),remove=el.querySelector('[data-remove-activity]');code.onchange=()=>{other.hidden=code.value!=='other';other.querySelector('input').required=code.value==='other';el.querySelector('[name="pack_code"]').value=suggestedIndustryPack(code.value)||'Other';};remove.onclick=()=>{if(rows.querySelectorAll('[data-new-activity]').length>1)el.remove();};}};bindRows();
 }
// Build 2903: reopen the activities form with what the person had typed. Extra activity rows are added first; the pack choice is re-applied after each activity's own default is set.
 async function resumeActivityDraft(d){
  const id=d.client_id||d.payload?.meta?.client_id;if(!id)return;
  await loadClient(id);activity();
  const f=$('#editForm');if(!f)return;
  const saved=d.payload?.fields||{},n=Array.isArray(saved.activity_code)?saved.activity_code.length:1;
  for(let i=1;i<n;i++)$('#v3AddActivity')?.click();
  applyFields(f,saved);
  for(const sel of f.querySelectorAll('[name="activity_code"]'))sel.dispatchEvent(new Event('change'));
  applyFields(f,saved);
  ctx.drafts?.()?.current()?.markSaved(d.saved_at);
 }
function confirmActivity(id,x){const p=x.preview,items=(arr)=>arr?.length?`<ul>${arr.map(y=>`<li>${esc(y.activity_name||y.label||y.dependency_code)}${y.effective_to?' · ends '+shortDate(y.effective_to):''}</li>`).join('')}</ul>`:'<p class="muted">None</p>';show('Review activity impact',`<p><b>Dependency map:</b> ${esc(p.version_label||p.version_id)} · ${esc(p.version_status||'Testing')}</p><h3>Add activities</h3>${items(p.activities_to_add)}<h3>End activities</h3>${items(p.activities_to_end)}<h3>Newly enabled workflows</h3>${items(p.dependencies_to_add)}<h3>Workflows that remain enabled</h3>${items(p.dependencies_already_enabled)}<h3>Workflows no longer needed</h3>${items(p.dependencies_to_end)}<p class="info">This preview is saved for review. Nothing changes until a different Manager or Partner applies it.</p>`+form('<label><input type="checkbox" name="confirm_preview" required> I reviewed the dated changes and dependency impact</label>','Submit for independent review'),f=>request({action:'v3_activities_submit',client_id:id,change_id:x.change_id,revision:x.revision,confirm_preview:f.has('confirm_preview')}),()=>client(id));}
function reviewActivity(id){const x=(clientData.setup_changes||[]).find(y=>y.change_id===id);if(!x)return;const p=x.preview||{};show('Review client activity change',`<p><b>${esc(clientData.client.company_name)}</b> · Submitted ${shortDate(x.submitted_at)}</p><h3>Requested additions</h3>${(p.activities_to_add||[]).map(y=>`<p>${esc(y.activity_name)} · ${shortDate(y.effective_from)}${y.evidence?`<small>Source: ${esc(y.evidence)}</small>`:''}</p>`).join('')||'<p>None</p>'}<h3>Requested endings</h3>${(p.activities_to_end||[]).map(y=>`<p>${esc(y.activity_name)} through ${shortDate(y.effective_to)}</p>`).join('')||'<p>None</p>'}<h3>Dependency impact</h3><p>Enable: ${esc((p.dependencies_to_add||[]).map(y=>y.label).join(', ')||'none')}</p><p>Remain: ${esc((p.dependencies_already_enabled||[]).map(y=>y.label).join(', ')||'none')}</p><p>End: ${esc((p.dependencies_to_end||[]).map(y=>y.label).join(', ')||'none')}</p>`+form(select('status','Decision',['Approved','Returned'],'Returned')+area('review_note','Independent review conclusion or return reason')+'<label><input type="checkbox" name="confirm_apply"> I checked this preview and approve applying the dated change</label>','Confirm decision'),f=>request({action:'v3_activities_review',client_id:clientData.client.client_id,change_id:id,revision:x.revision,status:f.get('status'),review_note:f.get('review_note'),confirm_apply:f.has('confirm_apply')}),()=>client(clientData.client.client_id));}
function period(){const id=clientData.client.client_id;show('Add verified reporting period',form(field('starts_on','Period start *','','date','required')+field('ends_on','Period end *','','date','required')+field('internal_due_date','Internal preparation deadline','','date')+field('return_due_date','Verified return deadline','','date')+field('payment_due_date','Verified balance-tax payment deadline','','date')+area('deadline_rule_reference','Dated rule / evidence reference')+'<p class="muted full">Support the taxpayer type and actual year-end. Internal targets, return filing and tax payment are separate dates. This register does not change existing recurring schedules.</p>'),send('v3_period_add',{client_id:id}),()=>client(id));}
 function policy(options={}){
  const r=clientData,id=r.client.client_id,activities=stockActivities(r.activities||[]),preferred=activities.find(x=>x.activity_id===options.activityId)||null,single=activities.length===1?activities[0]:null,selectedActivity=single||preferred;
  if(!activities.length&&(r.activities||[]).length){notice('This client is a service business (Consultancy activity), so it holds no stock and needs no stock settings. If it also sells goods, add that business activity first.',true);return;}
  const latest=activityId=>(r.policies||[]).filter(x=>x.activity_id===activityId).sort((a,b)=>day(b.effective_from).localeCompare(day(a.effective_from)))[0],blockedEnd=activityId=>(r.stock_policy_block_dates||[]).find(x=>x.activity_id===activityId)?.last_control_end||'';
  const startFor=activity=>stockPolicyStartDate(activity,r.policies||[],[blockedEnd(activity?.activity_id)]),defaultStart=activity=>{const minimum=startFor(activity),current=latest(activity?.activity_id),currentDay=day(today());return current&&currentDay>minimum?currentDay:minimum;};
  const activityField=single?'<p class="full"><b>Business activity:</b> '+esc(single.activity_name)+'</p><input type="hidden" name="activity_id" value="'+esc(single.activity_id)+'">':select('activity_id','Business activity *',activities.map(x=>[x.activity_id,x.activity_name+' · '+shortDate(x.effective_from)+'–'+(x.effective_to?shortDate(x.effective_to):'ongoing')]),selectedActivity?.activity_id||'');
  const initialPolicy=selectedActivity?latest(selectedActivity.activity_id):null,initialStart=selectedActivity?defaultStart(selectedActivity):'';
  const summary=`<p id="stockCurrentHelp" class="info full"></p><div id="stockCompare" class="full" hidden></div>`;
  const reviewSetting=`<details class="full"><summary>Optional review threshold</summary><div class="form-grid"><p class="muted full">The default is KES 100. Change it only if the client has a different documented review limit.</p>${field('variance_threshold','Review differences above (KES)',initialPolicy?.variance_threshold??'100','number','min="0" step="0.01"')}</div></details>`;
  const datedForm=activityField+summary+select('inventory_method','Stock update method *',stockMethodChoices(),initialPolicy?.inventory_method||'')+field('effective_from','Stock settings start from *',initialStart,'date','required')+select('count_frequency','How often is stock counted? *',stockCountChoices(),initialPolicy?.count_frequency||'')+`<p id="stockStartHelp" class="muted full"></p><p id="stockDateFix" class="muted full" hidden>Is the recorded start date itself wrong? <button type="button" class="link" data-v3="stock-dates" data-id="${esc(id)}">Correct the stock start date</button>.</p><p id="stockActivityHelp" class="info full" hidden></p>`+reviewSetting+`<p id="stockSavedCategories" class="full" role="status"></p>`+area('stock_categories','Stock categories to add (one per line, for example Seed and fertiliser)')+select('inventory_use','The new categories are used for',['Goods for resale','Construction raw materials','Other inventory'],'')+`<p class="muted full">This only guides purchase mapping. It does not post journals. Future changes need Partner approval.</p>`;
  const returnButton=options.onReturn?'<button type="button" id="returnToPurchaseMapping" class="full">Return to purchase mapping</button>':options.step?stepNav('stock',id):'';
  show(initialPolicy?'Change stock settings':'Set up stock',form(datedForm+returnButton,initialPolicy?'Save stock change':'Save stock settings'),f=>{const values=Object.fromEntries(f);values.variance_threshold=values.variance_threshold||100;return request({action:'v3_stock_policy_add',client_id:id,...values});},()=>options.onReturn?options.onReturn(true):options.step?afterStep(id,'stock'):client(id));
  if(options.onReturn)$('#returnToPurchaseMapping').onclick=()=>options.onReturn(false);
  const f=$('#editForm'),date=f.elements.effective_from,activity=f.elements.activity_id,method=f.elements.inventory_method,count=f.elements.count_frequency,threshold=f.elements.variance_threshold,submit=f.querySelector('button[type="submit"]'),use=f.elements.inventory_use,newCategories=f.elements.stock_categories;let shown=false;if(activity)activity.required=true;method.required=true;count.required=true;
  const sync=(reset=false)=>{const selected=activities.find(x=>x.activity_id===(activity?.value||single?.activity_id)),current=latest(selected?.activity_id),minimum=startFor(selected),maximum=selected?.effective_to?day(selected.effective_to):'';if(reset){method.value=current?.inventory_method||'';count.value=current?.count_frequency||'';threshold.value=current?.variance_threshold??'100';date.value=defaultStart(selected);}
   if(reset||!shown){use.value=stockUseFor(r.stock_categories,selected);shown=true;}
   const saved=stockCategoriesFor(r.stock_categories,selected?.activity_id);$('#stockSavedCategories').innerHTML=!selected?'':saved.length?`<b>Saved categories:</b> ${saved.map(x=>`${esc(x.stock_class)} (${esc(x.inventory_use)})`).join(', ')}. They stay as they are; add new ones below only if needed.`:'No stock categories are saved for this activity yet. Add at least one.';newCategories.required=!!selected&&!saved.length;
   date.min=minimum||'';date.max=maximum; if(!date.value||minimum&&date.value<minimum||maximum&&date.value>maximum)date.value=minimum||'';
   const blocked=blockedEnd(selected?.activity_id),earliest=minimum?shortDate(minimum):'a valid date',currentHelp=$('#stockCurrentHelp');currentHelp.hidden=!current;currentHelp.textContent=current?`Current setting: ${current.inventory_method} from ${shortDate(current.effective_from)}. Saving a change creates a new dated version and keeps this history.`:'';
   $('#editorTitle').textContent=current?'Change stock settings':'Set up stock';submit.textContent=current?'Save stock change':'Save stock settings';
   const partnerNeeded=!!current&&me().category_code!=='PARTNER';$('#stockDateFix').hidden=!current;$('#stockStartHelp').textContent=partnerNeeded?'A Partner must save changes to existing stock settings.':minimum&&maximum&&minimum>maximum?'No stock settings date remains within this activity. Update the activity dates first.':current?`Choose ${earliest} or later.${blocked?` A submitted or approved stock period runs through ${shortDate(blocked)}.`:''}`:`Choose the date supported by client records${maximum?' (within the activity period ending '+shortDate(maximum)+')':''}.`;
   const dateHelp=$('#stockActivityHelp'),fromActivity=!!selected&&!current&&!blocked&&minimum===day(selected.effective_from);dateHelp.hidden=!fromActivity;dateHelp.innerHTML=fromActivity?stockDateHelp(selected,{esc,shortDate,clientId:id}):'';
   submit.disabled=partnerNeeded||!!(minimum&&maximum&&minimum>maximum);compare();
  };
  // The settings in force beside the ones about to be saved.
  const compare=()=>{const selected=activities.find(x=>x.activity_id===(activity?.value||single?.activity_id)),current=latest(selected?.activity_id),box=$('#stockCompare');box.hidden=!current;use.required=!!newCategories.value.trim();
   box.innerHTML=current?stockCompareHtml(current,{inventory_method:method.value,count_frequency:count.value,variance_threshold:threshold.value||100,effective_from:date.value},{esc,shortDate}):'';};
  f.addEventListener('input',compare);f.addEventListener('change',compare);
  if(activity)activity.onchange=()=>sync(true);sync();
 }
 function partners(){const id=clientData.client.client_id;show('Partner profit-sharing window',form(field('starts_on','Agreement effective from *','','date','required')+field('ends_on','Agreement effective to *','','date','required')+area('agreement_reference','Signed agreement reference')+'<div class="full" id="v3PartnerRows"></div><button type="button" id="v3AddPartner">+ Add partner</button><p class="info full">Shares must total 100% for this window. Company partners remain company recipients. Existing windows cannot overlap or be overwritten.</p>'),f=>request({action:'v3_partners_add',client_id:id,...Object.fromEntries(f),partners:[...document.querySelectorAll('[data-v3-partner]')].map(el=>Object.fromEntries([...el.querySelectorAll('[data-key]')].map(x=>[x.dataset.key,x.value])))}),()=>client(id));
  const add=()=>{const el=document.createElement('fieldset');el.dataset.v3Partner='';el.innerHTML='<legend>Partner</legend><label>Name<input data-key="partner_name" required></label><label>KRA PIN<input data-key="partner_pin" required maxlength="11"></label><label>Recipient type<select data-key="recipient_type"><option>Individual</option><option>Company</option><option>Other</option></select></label><label>Profit share %<input data-key="profit_percentage" type="number" step="0.0001" min="0.0001" max="100" required></label><button type="button">Remove partner</button>';el.querySelector('button').onclick=()=>el.remove();$('#v3PartnerRows').append(el);};$('#v3AddPartner').onclick=add;add();add();
 }
 function vatValuation(r){const rows=(r.controls||[]).filter(c=>c.vat_category).sort((a,b)=>String(a.starts_on).localeCompare(String(b.starts_on))||a.vat_category.localeCompare(b.vat_category));if(!rows.length)return '';return '<h3>Stock valuation by VAT category</h3>'+table(['Month','VAT category','Opening','Purchases + landed','Cost of sales','Closing','Count','Gross margin','Basis','Status'],rows.map(c=>{const v=c.result||{},m=v.net_sales?((v.net_sales-v.cost_of_sales)/v.net_sales*100).toFixed(1)+'%':'';return [shortDate(c.starts_on)+' – '+shortDate(c.ends_on),esc(c.vat_category),money(v.opening_value),money((v.resale_purchases||0)+(v.landed_costs||0)),money(v.cost_of_sales),money(v.closing_value),money(v.count_value),m,esc(v.provisional?'Provisional – '+c.vat_category+' margin estimate':'Supported'),esc(c.status)];}))+'<p class="muted">A month locks for VAT only when every VAT category the client sells has an approved stock roll with no negative closing balance.</p>';}
 async function project(id){const r=await request({action:'v3_project_read',project_id:id});projectData={id,...r};show('Stock, mapping requests & export readiness',`<p><b>${esc(projectName(id))}</b></p><div class="actions">${button('stock-new','+ Stock value control',id)}${r.vat_categories_sold?button('stock-vat','+ Stock rolls by VAT category',id):''}${button('readiness','Return export readiness',id)}</div><p class="muted">Aggregate value controls do not post the ledger or calculate a perpetual SKU cost. Estimates remain provisional.</p>${table(['Stock class / activity','Period','Status','Action'],r.controls.map(c=>[esc(c.stock_class)+'<small>'+esc(r.activities.find(a=>a.activity_id===c.activity_id)?.activity_name)+'</small>',shortDate(c.starts_on)+' – '+shortDate(c.ends_on),esc(c.status),button('stock-open','Open control',c.control_id,`data-project="${id}"`)]))}${vatValuation(r)}<h3>Category requests</h3>${table(['Requested category','Reason / evidence','Status','Action'],r.requests.map(x=>[esc(x.proposed_name),esc(x.reason)+'<small>'+esc(x.evidence)+'</small>',esc(x.status),leader()&&x.status==='Pending'&&x.requested_by!==me().staff_id?button('category-decide','Decide request',x.request_id):esc(x.decision_note||'Pending independent decision')]))}`);}
 function stockVat(){const r=projectData;show('Create stock rolls by VAT category',form(select('activity_id','Business activity *',r.activities.map(x=>[x.activity_id,x.activity_name]))+field('starts_on','Month start *','','date','required')+field('ends_on','Month end *','','date','required')+`<p class="info full">One stock roll is created for each VAT category the client sells (${esc((r.vat_categories_sold||[]).join(', '))}). Enter the opening stock for each category, then submit each for independent review. Net sales come from the confirmed sales import; resale purchases come from the mapped purchase lines.</p>`),send('v3_stock_create_vat',{project_id:r.id}),()=>project(r.id));}
 function stockNew(){const r=projectData;show('Create stock value control',form(select('activity_id','Business activity *',r.activities.map(x=>[x.activity_id,x.activity_name]))+field('stock_class','Stock class / product group *','','text','required maxlength="100"')+field('starts_on','Period start *','','date','required')+field('ends_on','Period end *','','date','required')+'<p class="info full">Use the same stock class on the mapped purchase rows. VAT rates remain a separate dated analysis.</p>'),send('v3_stock_create',{project_id:r.id}),x=>stockOpen(r.id,x.control_id));}
 async function stockOpen(pid,id){const r=await request({action:'v3_stock_read',project_id:pid,control_id:id});stockData={pid,...r};const c=r.record,v=r.result||{},s=r.source;show('Stock value workspace',`<p><b>${esc(c.stock_class)}</b> · ${shortDate(c.starts_on)} – ${shortDate(c.ends_on)} · ${esc(c.status)}</p><p class="info">${esc(v.label||'Draft: complete opening, cost and source evidence.')}</p>${table(['Control','Value'],[['Opening',money(v.opening_value)],['Mapped resale purchases incl. non-recoverable VAT',money(s.resale_purchases)],['Mapped landed costs',money(s.landed_costs)],['Cost of sales',money(v.cost_of_sales)],['Calculated closing',money(v.closing_value)],['Supported count value',money(v.count_value)],['Count variance',money(v.count_variance)]])}<p>Source rows: ${s.selected_count} · Unreviewed: ${s.unreviewed} · Unallocated project cost rows: ${s.unallocated}</p>${v.issues?.length?'<ul class="missing">'+v.issues.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':''}<p>${esc(c.inputs?.reconciliation_note||'')}</p><p>${esc(c.review_note||'')}</p><div class="actions">${['Draft','Returned'].includes(c.status)&&c.prepared_by===me().staff_id?button('stock-edit','Enter / reconcile values',id)+button('stock-submit','Submit for independent review',id):''}${c.status==='Submitted'&&reviewer()&&c.prepared_by!==me().staff_id?button('stock-review','Review / return',id):''}${button('project','Back to stock controls',pid)}</div>`);}
 function stockEdit(){const {pid,record:c,source}=stockData,p=c.inputs||{},num=(n,l,v='')=>field(n,l,v,'number','step="0.01"');show('Prepare stock values',form((p.carried_from?`<p class="info full">Opening carried from the approved stock roll ending ${esc(shortDate(p.carried_through))}: ${money(p.carried_opening_value)}. Change it only with a recorded reason.</p>`:'')+num('opening_value','Supported opening value KES (blank means missing)',p.opening_value??'')+(p.carried_from?area('opening_change_reason','Reason the opening differs from the last approved closing (needed only if you change it)',p.opening_change_reason||''):'')+num('net_sales','Net sales KES for provisional margin only',p.net_sales??'')+select('cost_basis','Cost-of-sales basis *',['Supported actual cost','Provisional margin estimate'],p.cost_basis||'Supported actual cost')+num('cost_of_sales','Supported actual cost of sales KES',p.cost_of_sales??'')+num('margin_percentage','Provisional gross margin %',p.margin_percentage??'')+num('returns_value','Other returns KES not already in source credits',p.returns_value??0)+num('adjustments','Supported signed stock adjustments KES',p.adjustments??0)+num('count_value','Verified count value KES (blank means missing)',p.count_value??'')+area('evidence_reference','Opening, actual cost / estimate and count evidence',p.evidence_reference||'')+area('reconciliation_note','Source tie-out / variance investigation',p.reconciliation_note||'')+`<p class="info full">Resale purchases ${money(source.resale_purchases)} and landed costs ${money(source.landed_costs)} are derived from this activity/class’s mapped rows. Do not re-enter source credit notes as additional returns. Purchase/expenditure/PPE classification is separate from VAT eligibility.</p>`),f=>request({action:'v3_stock_save',project_id:pid,control_id:c.control_id,revision:c.revision,inputs:Object.fromEntries(f)}),()=>stockOpen(pid,c.control_id));}
 async function categoryDecide(id){const r=projectData,x=r.requests.find(x=>x.request_id===id),catalog=await request({action:'accounting_catalog'});show('Decide category request',form(select('status','Decision *',['Approved','Rejected'])+select('account_code','Existing active account if approved',catalog.accounts.filter(a=>a.status==='Active'&&!a.is_legacy).map(a=>[a.code,a.code+' · '+a.name]))+area('decision_note','Decision and mapping rationale')+'<p class="info full">This does not remap the invoice automatically. A new master code still requires separate Partner activation.</p>'),send('v3_category_decide',{project_id:r.id,request_id:id,revision:x.revision}),()=>project(r.id));}
 async function bank(pid,id){const [r,c]=await Promise.all([request({action:'v3_bank_read',project_id:pid,reconciliation_id:id}),request({action:'sales_recon_read',project_id:pid,reconciliation_id:id})]);bankData={pid,id,...r,record:c.record};show('Bank pending & supplemental review',`<p>${esc(projectName(pid))} · ${shortDate(c.record.starts_on)} – ${shortDate(c.record.ends_on)}</p>${r.deferral?`<p class="info">Bank pending approved · expected ${shortDate(r.deferral.expected_on)}.</p><p>${esc(r.deferral.alternative_control)}</p>`:'<p>Without an approved deferral, the bank source remains required. Missing bank data is not zero.</p>'}<div class="actions">${!r.deferral&&leader()&&c.record.prepared_by!==me().staff_id&&['Draft','Returned'].includes(c.record.status)&&c.record.review_type==='Monthly'?button('bank-defer','Approve temporary bank deferral',id):''}${r.deferral&&c.record.status==='Locked'?button('bank-add','+ Late bank review supplement',id):''}</div><p class="muted">A supplement retains the locked figures. Document any needed return amendment separately. Annual completion needs bank-review clearance.</p>${table(['Statement / conclusion','Amendment','Status','Action'],r.supplements.map(s=>[esc(d().documents.find(x=>x.document_id===s.document_id)?.file_name||'Private statement')+'<small>'+esc(s.conclusion)+'</small>',s.amendment_required?'Required':'Not required',esc(s.status),reviewer()&&s.status==='Pending'&&s.prepared_by!==me().staff_id?button('bank-review','Review supplement',s.supplement_id):esc(s.review_note||'')]))}`);}
 function bankDefer(){const {pid,id,record:c}=bankData;show('Approve temporary bank deferral',form(field('expected_on','Statement expected by *',today(),'date','required')+select('owner_id','Responsible staff *',(d().candidates||[]).map(s=>[s.staff_id,s.full_name]))+select('evidence_id','Alternative sales-completeness evidence *',docs(pid))+area('reason','Why the statement is outstanding / risk conclusion')+area('alternative_control','Alternative sales-completeness controls reviewed')+'<p class="info full">You approve the deferral independently of the preparer. This is not annual clearance, a waiver or approval of the VAT computation.</p>'),send('v3_bank_defer',{project_id:pid,reconciliation_id:id}),()=>bank(pid,id));}
 function bankAdd(){const {pid,id}=bankData;show('Late bank statement review supplement',form(select('document_id','Statement / reconciliation evidence *',docs(pid))+area('conclusion','Completed statement tie-out, differences and conclusion')+select('amendment','Does a return correction need to be considered?',['Yes','No'],'Yes')),f=>request({action:'v3_bank_supplement',project_id:pid,reconciliation_id:id,...Object.fromEntries(f),amendment_required:f.get('amendment')==='Yes'}),()=>bank(pid,id));}
 function readiness(pid){show('KRA return export readiness',form(select('kind','Return type',['VAT3','IT1','IT2P','IT2C','P10'])+field('starts_on','Period start *','','date','required')+field('ends_on','Period end *','','date','required'),'Check readiness'),send('v3_export_readiness',{project_id:pid}),r=>show('Return export readiness',`<p class="info">${esc(r.label)}</p><ul>${r.issues.map(x=>`<li>${esc(x)}</li>`).join('')}</ul><p>No portal submission or KRA import file has been generated.</p>`));}
 document.addEventListener('click',async e=>{const b=e.target.closest('[data-v3]');if(!b)return;b.disabled=true;try{const a=b.dataset.v3,id=b.dataset.id;
  if(['identity','vat-cats','activity','period','partners','stock-policy','stock-policy-step'].includes(a)&&clientData?.client?.client_id!==id)await loadClient(id);
  if(a==='team'){await team.open(id,b.dataset.project||'');}if(a==='client')await client(id);if(a==='setup-review')await setupReview(id);if(a==='setup-queue')await setupQueue();if(a==='setup-evidence')await setupEvidenceRegister(id||'');if(a==='setup-approve-ready')await setupApproveReady();if(a==='setup-bulk')await setupBulk();if(a==='onboarding-run')await onboardingRun();if(a==='engagement-letters')await engagementLetters();if(a==='setup-tasks')await setupTasks();if(a==='setup-assignments')await setupAssignments();if(a==='bulk-setup')await bulk.open(b.dataset.op||'');if(a==='onboarding-match')await onboarding.open();if(a==='outstanding-items')await onboarding.register();if(a==='categories')await categories.open(id);if(a==='returns')await choices.returns(id);if(a==='exceptions')await choices.exceptions(id);if(a==='skip-step')await afterStep(id,b.dataset.key);if(a==='master')openFile(id,'details');if(a==='master-list')await master.open(id);if(a==='aml')await aml.open(id);if(a==='aml-queue')await aml.openOverview();if(a==='setup')await setup.open(id);if(master.isAction(a))await master.handle(a,id,b.dataset.key);if(a==='identity')identity();if(a==='vat-cats')vatCats();if(a==='chart')await chart(id);if(a==='activity')activity();if(a==='activity-dates')await dates.open(id,b.dataset.activity||'');if(a==='stock-dates')await dates.openStock(id);if(a==='activity-review')reviewActivity(id);if(a==='period')period();if(a==='partners')partners();if(a==='stock-policy')policy();if(a==='stock-method')await client(id,{stockSetup:true});if(a==='stock-policy-step')policy({step:true});if(a==='project')await project(id);if(a==='stock-vat')stockVat();if(a==='stock-new')stockNew();if(a==='stock-open')await stockOpen(b.dataset.project,id);if(a==='stock-edit')stockEdit();
  if(a==='stock-submit'){const {pid,record:c}=stockData;await request({action:'v3_stock_submit',project_id:pid,control_id:c.control_id,revision:c.revision});await stockOpen(pid,c.control_id);}
  if(a==='stock-review'){const {pid,record:c}=stockData;show('Independent stock review',form(select('status','Decision',['Approved','Returned'],'Returned')+area('review_note','Review conclusion and evidence')+select('variance_evidence_id','Independent variance evidence if applicable',docs(pid))+'<p class="info full">Approval retains the source snapshot. A margin estimate remains provisional after approval and cannot certify annual stock.</p>'),send('v3_stock_review',{project_id:pid,control_id:c.control_id,revision:c.revision}),()=>stockOpen(pid,c.control_id));}
  if(a==='category-decide')await categoryDecide(id);if(a==='bank')await bank(b.dataset.project,id);if(a==='bank-defer')bankDefer();if(a==='bank-add')bankAdd();
  if(a==='bank-review'){const {pid,id:rid,supplements}=bankData,s=supplements.find(x=>x.supplement_id===id);show('Review bank supplement',form(select('status','Decision',['Approved','Returned'],'Returned')+area('review_note','Independent review conclusion')),send('v3_bank_review',{project_id:pid,reconciliation_id:rid,supplement_id:id,revision:s.revision}),()=>bank(pid,rid));}
  if(a==='readiness')readiness(id);
  if(a==='readiness-queue')await readinessQueue.open();
 }catch(err){if($('#editor').open)$('#editorNotice').textContent=err.message;else notice(err.message,true);}finally{b.disabled=false;}});
 return {client,project,bank,chart,paintClientTab,resumeActivityDraft,mountAllocations:host=>onboardingAlloc.mount(host),openTeam:(id,projectId)=>team.open(id,projectId),openPage:action=>action==='setup-tasks'?setupTasks():onboardingRun()};
}
