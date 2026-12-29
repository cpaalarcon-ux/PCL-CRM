import {withdrawButton,canWithdraw,bindWithdraw} from './staff-withdraw.mjs?v=20261107-annualpack-v3';
import {applyFields,shortHash,compareRows,changedNote} from './staff-drafts.mjs?v=20261119-drafts2-v1';
import {guideBanner,GUIDE} from './staff-guide-text.mjs?v=20261107-annualpack-v3&rev=20261119-usability&pf=1';
import {createNonEtimsUI} from './staff-non-etims.mjs?v=20261119-fixes-v1&rev=20261119-legal&pf=1';
import {mappingRunsView} from './staff-mapping-runs.mjs?v=20270225-v1';
import {createRoutingMapUI} from './staff-routing-map.mjs?v=20261119-alias-v1&exact-pair=1&firm=20270225';
import {itemCodeSearch,searchNote,routingCodeOf} from './staff-item-code-search.mjs?v=20261214-v1';
import {mappingDates,inventoryMethod,inventoryAccountAllowed,stockChoices,mappingPeriod,mappingPeriods,solePurchaseActivity,purchaseActivityDefault,purchaseInventoryDefault,purchaseJobRequired} from './staff-inventory-options.mjs?v=activity-defaults&rev=20270225';
function stockCategorySuggestions(activity,use){
 const name=String(activity||'').toLowerCase();
 if(use==='Construction raw materials')return ['Cement and concrete','Steel and reinforcement','Timber and boards','Electrical and plumbing materials'];
 if(use!=='Goods for resale')return [];
 if(/restaurant|catering|caterer/.test(name))return ['Food ingredients and beverages','Packaging and takeaway materials'];
 if(/retail|wholesale|shop|trading/.test(name))return ['Merchandise held for resale','Goods in transit'];
 if(/health|medical|pharmacy|clinic/.test(name))return ['Medicines held for resale','Medical supplies held for resale'];
 if(/manufactur|factory|production/.test(name))return ['Finished goods held for resale','Packaging materials'];
 return [];
}
export function createAccountingUI(ctx){
 const nonEtims=createNonEtimsUI(ctx),routingMap=createRoutingMapUI(ctx);
 const {$,esc,field,select,form,modal,request,notice,shortDate,today,projectName,openClientSettings,openClientAccounts}=ctx,d=()=>ctx.data(),me=()=>d().me,leader=()=>['PARTNER','MANAGER'].includes(me().category_code),reviewer=()=>['PARTNER','MANAGER','SUPERVISOR'].includes(me().category_code),priorEligible=row=>leader()&&row.dataset==='Purchases'&&!row.parent_row_id&&!row.is_split_parent&&!row.account_code&&!!row.normalized?.original_invoice&&!!row.normalized?.original_invoice_date&&!row.prior_period_status;
 const money=n=>new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(n||0)),btn=(action,label,id='',extra='')=>`<button type="button" data-accounting="${action}" data-id="${esc(id)}" ${extra}>${esc(label)}</button>`,area=(n,label,v='')=>`<label class="full">${esc(label)}<textarea name="${n}" maxlength="10000">${esc(v)}</textarea></label>`,table=(heads,rows)=>`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${v??''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const opts=(items,value='',blank='Choose…')=>`<option value="">${esc(blank)}</option>`+items.map(([k,v])=>`<option value="${esc(k)}" ${String(k)===String(value)?'selected':''}>${esc(v)}</option>`).join('');
 const confirmUploaded=(name,required=false)=>`<label class="full"><input type="checkbox" name="${name}" value="yes" ${required?'required':''}> I confirm the uploaded routing and TB codes for the selected rows.</label>`;
 const isCost=r=>['Purchases','Expenditure','Non-eTIMS'].includes(r.dataset),routeName=n=>({1:'Inventory',2:'Expenditure',3:'PPE / capital asset'}[n]||'Unmapped');
 let allSelection=null;
 let last={project:'',offset:0,search:'',mapping:'Unmapped',dataset:'Costs',vat_category:'All'},rowsData=null,reconData=null;
 let priorItems=[];
 let etimsQueue={project:'',before:null,next:null,items:[]};
 const etimsAmounts=f=>`<p>${esc(f.period)} · ${esc(f.date)} · Net ${money(f.net_cents/100)} · VAT ${f.vat_cents==null?'Missing':money(f.vat_cents/100)}
  ${f.original_invoice?`<br>Original invoice ${esc(f.original_invoice)} · ${esc(f.original_invoice_date||'')}`:''}</p>`;
 async function etimsDifferences(pid,before=null){
  const r=await request({action:'workbook_etims_differences',project_id:pid,before});
  etimsQueue={project:pid,before,next:r.next_before,items:r.items};
  modal('eTIMS purchase differences',`<p>${esc(projectName(pid))}. Review the differences against the source export and any filed return.</p>`+
   table(['Review ref','Source','Existing purchase','Incoming purchase','Decision',''],r.items.map(i=>[
    esc(i.reference),`${esc(i.supplier_pin)} · ${esc(i.invoice_ref)}<br>${esc(i.doc_ref||'Source document')} · ${esc(i.sheet_name)} · row ${Number(i.source_row)}`,
    i.previous_rows.map(etimsAmounts).join('')||'No matching purchase',etimsAmounts(i.incoming),
    esc(i.decision||'Pending')+(i.filed_reference?`<br>${esc(i.filed_reference)}`:'')+(i.review_note?`<br>${esc(i.review_note)}`:''),
    !i.decision&&leader()&&i.prepared_by!==me().staff_id?btn('etims-review','Review',i.difference_id):''
   ]))+(before?btn('etims-differences','First page',pid):'')+(r.next_before?btn('etims-next','Next page',pid):''));
 }

 let creditNotes={project:'',before:null,next:null,search:'',items:[]};
 async function creditNoteList(pid,before=null,search=''){
  const result=await request({action:'workbook_credit_note_list',project_id:pid,before,search});
  creditNotes={project:pid,before,search,next:result.next_before,items:result.items};
  if($('#editor').open)$('#editor').close();
  modal('Credit Note Review',`<p>${esc(projectName(pid))}. Confirm evidence before submitting a net credit for review. Approval records the decision for draft accounting.</p>`+
   field('credit_note_search','Credit note, original invoice or review reference',search,'search','id="creditNoteSearch" maxlength="200"')+
   btn('credit-note-search','Search',pid)+
   (result.items.length?table(['Review ref','Credit note','Net and VAT','Filed VAT','Status',''],result.items.map(i=>[
    esc(i.reference),
    `${esc(i.dataset)} · ${esc(i.normalized.invoice||'Reference missing')}<br>${esc(i.doc_ref||'Source')} · row ${Number(i.source_row)}`,
    `${money(i.normalized.amount)}<br>VAT ${i.normalized.vat==null?'Missing':money(i.normalized.vat)}`,
    i.filed_reference?`Already in filed return<br>${esc(i.filed_reference)}<br>${esc(i.etims_reference)}`:'Review VAT evidence',
    esc(i.stage),btn('credit-note-open','Open review',i.row_id)
   ])):'<p>No staged sales or purchase credits found.</p>')+
   (before?btn('credit-note-first','First page',pid):'')+(result.next_before?btn('credit-note-next','Next page',pid):''));
 }
 function openCreditNote(i){
  const {project,before,search}=creditNotes,ev=i.evidence||{},back=()=>creditNoteList(project,before,search),role=me().category_code;
  const accountFacts=`<p class="full">${esc(i.reference)}<br>Original invoice ${esc(i.normalized.original_invoice||ev.original_invoice||'Missing')} · ${esc(i.normalized.original_invoice_date||'Date unconfirmed')}<br>
   Credit note ${esc(i.normalized.invoice||'Missing')} · ${esc(i.normalized.date||'Date unconfirmed')}<br>
   Opening TB ${esc(i.opening_reference||'Unavailable')}${i.filed_reference?`<br>Already in filed return ${esc(i.filed_reference)} (${esc(i.etims_reference)})`:''}</p>`;
  const editable=['Draft','Returned'].includes(i.stage);
  const save=(f,stage)=>request({action:'workbook_credit_note_record',row_id:i.row_id,
   source_revision:i.revision,event_id:i.event_id,...Object.fromEntries(f),stage});
  const reviewFields=field('entitlement_date','Entitlement date',ev.entitlement_date,'date')+
   field('entitlement_reference','Dated entitlement evidence',ev.entitlement_reference,'text','maxlength="500"')+
   field('ledger_reference','Ledger entry or reconciliation showing the net treatment',ev.ledger_reference,'text','maxlength="500"')+
   select('net_treatment','Net treatment',[['Already in Opening TB','Already in Opening TB'],['Current-year credit','Current-year credit'],['Prior-year adjustment for review','Prior-year adjustment for review']],ev.net_treatment)+
   (i.filed_reference?'':field('filed_vat_reference','Filed VAT return and line, if applicable',ev.filed_vat_reference,'text','maxlength="500"'))+
   area('vat_basis','VAT basis, including claim and reporting period',ev.vat_basis||(i.filed_reference?'Already in filed return. No additional VAT adjustment.':''));
  const canCheck=i.stage==='Submitted'&&role==='SUPERVISOR'&&me().staff_id!==i.actor_id&&me().staff_id!==i.uploaded_by;
  const canDecide=i.stage==='Checked'&&leader()&&me().staff_id!==i.actor_id&&me().staff_id!==i.uploaded_by;
  if($('#editor').open)$('#editor').close();
  if(editable){
   modal('Prepare credit note review',form(accountFacts+
    (!i.normalized.original_invoice?field('original_invoice','Original invoice reference',ev.original_invoice,'text','maxlength="200"'):'')+
    reviewFields+select('next_stage','Action',[['Draft','Save draft'],['Submitted','Send to Supervisor']],'Draft')+
    (i.stage==='Returned'?`<p class="full">Returned with this note. ${esc(i.note)}</p>`:''),'Save'),
    f=>save(f,f.get('next_stage')),back,{refreshWorkspace:false,onBack:back});
   return;
  }
  const summary=`<p class="full">Status ${esc(i.stage)}<br>Entitlement ${esc(ev.entitlement_date||'')} · ${esc(ev.entitlement_reference||'')}<br>
   Ledger ${esc(ev.ledger_reference||'')}<br>Net treatment ${esc(ev.net_treatment||'')}<br>
   VAT basis ${esc(ev.vat_basis||'')}<br>Review note ${esc(i.note||'')}</p>`;
  if(canCheck||canDecide){
   const stage=canCheck?'Checked':'Approved';
   modal('Review credit note',form(accountFacts+summary+
    select('next_stage','Decision',[[stage,canCheck?'Check':'Approve'],['Returned','Return to preparer']],'')+
    area('note','Review basis'),'Save review'),f=>save(f,f.get('next_stage')),back,{refreshWorkspace:false,onBack:back});
  }else modal('Credit note review',accountFacts+summary+btn('credit-note-list','Return to Credit Note Review',project));
 }

 function replacementDetails(item){
  if(!item.replaces_adjustment_id)return '';
  const entitlement=String(item.entitlement_date).slice(0,10),opening=String(item.opening_date).slice(0,10);
  const net=item.net_in_opening_tb?'Net credit traced to Opening TB':entitlement<opening?'Prior-year net adjustment to review':'Current-year net credit to review';
  return `<p>${esc(net)} · Entitlement ${esc(entitlement)}</p>
   <p>Entitlement evidence ${esc(item.entitlement_reference)}<br>Closing ledger ${esc(item.closing_ledger_reference)}
   <br>Filed VAT ${esc(item.filed_vat_reference)}</p>`;
 }
 async function priorPeriodList(pid){
  const [r,c]=await Promise.all([request({action:'workbook_prior_period_list',project_id:pid}),request({action:'workbook_prior_period_candidates',project_id:pid})]);
  priorItems=r.items;
  if($('#editor').open)$('#editor').close();
  const treatments={ADJUST_OPENING_VAT:'Adjust opening VAT',ALREADY_IN_OPENING_TB:'Already in Opening TB',RECONCILED_FILED_VAT:'Reconciled to filed VAT'};
  modal('Prior-period adjustments',
   `<p>Approved changes to opening VAT brought forward total ${money(r.opening_vat_bf_adjustment)}.</p>`+
   (leader()&&c.count?`<p>${c.count} credits (net ${money(c.net)}) refer to invoices dated before the opening date and have no matching invoice. ${btn('pp-bulk','Record all as prior-period',pid)}</p>`:'')+
   (leader()&&c.awaiting_my_decision?`<p>${c.awaiting_my_decision} original proposals await your decision. ${btn('pp-bulk-approve','Approve all',pid)}${btn('pp-bulk-reject','Reject all',pid)}</p>`:'')+
   table(['Voucher','Original invoice','Treatment','VAT effect','Status',''],priorItems.map(i=>{
    const label=esc(treatments[i.treatment]||i.treatment);
    const status=esc(i.status)+(i.status==='APPROVED'&&i.replacement_pending?'<br>Replacement pending':'');
    let action='';
    if(leader()&&i.status==='PROPOSED'&&i.proposed_by!==me().staff_id)action=btn('pp-approve','Approve',i.adjustment_id)+btn('pp-reject','Reject',i.adjustment_id);
    if(leader()&&i.status==='APPROVED'&&!i.replacement_pending&&i.treatment!=='ADJUST_OPENING_VAT')action=btn('pp-replace','Propose replacement',i.adjustment_id);
    return [esc(i.voucher_ref),esc(i.original_invoice)+' · '+esc(String(i.original_invoice_date).slice(0,10)),
     label+replacementDetails(i),i.vat_effect==null?(i.replaces_adjustment_id?'No change':''):money(i.vat_effect),status,action];
   })));
 }
 function openReplacement(pid,item,draft){
  if(!leader()||!item||item.status!=='APPROVED'||item.replacement_pending||item.treatment==='ADJUST_OPENING_VAT')
   throw Error('The original decision is no longer available for replacement.');
  const id=item.adjustment_id,saved=draft?.payload?.fields||{};
  if($('#editor').open)$('#editor').close();
  modal('Propose a replacement',form(
   `<p class="full">Voucher ${esc(item.voucher_ref)} · Original invoice ${esc(item.original_invoice)}</p>
   <p class="full">Save the references as a draft while checking the entitlement date and ledger entry. Submit the completed form for independent review.</p>`+
   field('filed_vat_reference','Filed VAT return reference and line *',saved.filed_vat_reference,'text','required maxlength="500"')+
   field('opening_tb_reference','Opening TB reviewed *',saved.opening_tb_reference,'text','required maxlength="150"')+
   field('entitlement_date','Date the right to the credit arose *',saved.entitlement_date,'date','required')+
   field('entitlement_reference','Dated evidence reference *',saved.entitlement_reference,'text','required maxlength="500"')+
   field('closing_ledger_reference','Confirmed ledger entry or reconciliation line *',saved.closing_ledger_reference,'text','required maxlength="300"')+
   select('net_in_opening_tb','Net credit included in the Opening TB? *',[['yes','Yes'],['no','No']],saved.net_in_opening_tb)+
   area('reason','Reason for replacing the decision *',saved.reason),'Send for independent review'),f=>{
    const net=f.get('net_in_opening_tb');
    if(!net)throw Error('Confirm whether the net credit is in the Opening TB.');
    return request({action:'workbook_prior_period_replace',adjustment_id:id,...Object.fromEntries(f),net_in_opening_tb:net==='yes'});
   },()=>priorPeriodList(pid),{
    refreshWorkspace:false,successMessage:'Replacement sent for independent review.',onBack:()=>priorPeriodList(pid),
    draft:{kind:'prior_period_replacement',key:id,title:`Credit ending ${String(item.voucher_ref).slice(-6)}`,project_id:pid,savedAt:draft?.saved_at}
   });
 }
 async function resumePriorPeriodDraft(draft){
  const {items}=await request({action:'workbook_prior_period_list',project_id:draft.project_id,adjustment_id:draft.subject_key});
  openReplacement(draft.project_id,items[0],draft);
 }
 function applyApprovedPurchaseMappings(pid){
  modal('Apply approved purchase mappings',form(
   `<p class="full"><b>${esc(projectName(pid))}</b></p><p class="full">Map existing unmapped purchases in open periods: standard pairs from the approved charts, and pairs a Partner approved. The chart, activity and supplier checks still apply. No journals are posted and VAT is unchanged.</p>`,
   'Apply mappings'),async ()=>{
    const totals={checked:0,mapped:0,left:0},reasons=new Map();
    let cursor=null,run=null;
    do{
     let result;
     try{result=await request({action:'workbook_auto_map_purchases',project_id:pid,after_row_id:cursor,run_id:run});}
     catch(error){throw Error(`${error.message} ${totals.mapped} rows were mapped in completed batches. Retry to check rows that are still unmapped.`);}
     totals.checked+=result.checked;
     totals.mapped+=result.mapped;
     totals.left+=result.left_for_staff;
     for(const [code,count] of Object.entries(result.reasons||{})){
      const prior=reasons.get(code),example=result.exceptions?.find(row=>row.code===code);
      reasons.set(code,{count:(prior?.count||0)+count,label:prior?.label||example?.reason||code});
     }
     cursor=result.next_cursor;run=result.run_id;totals.pending=(totals.pending||0)+(result.valuation_pending||0);
     const message=$('#editorNotice');if(message)message.textContent=`${totals.checked} rows checked. ${totals.mapped} mapped for review.`;
    }while(cursor);
    return {totals,reasons};
   },({totals,reasons})=>modal('Purchase mapping result',
    `<p>${totals.checked} rows checked. <b>${totals.mapped} mapped for review.</b> ${totals.left} still need attention.</p>`+(totals.pending?`<p>${totals.pending} stock lines are valuation pending. They are posted after a Manager sets the stock method.</p>`:'')+
    (reasons.size?`<ul>${[...reasons.values()].map(({count,label})=>`<li>${count} · ${esc(label)}</li>`).join('')}</ul>`:'')+
    '<p>Nothing was posted.</p>'),
   {refreshWorkspace:false,pendingLabel:'Mapping…',pendingMessage:'Checking existing purchase rows in batches.',successMessage:'Mapping run finished.'});
 }
 const accountChoices=(r,route,category='',dates=[])=>r.accounts.filter(a=>a.status==='Active'&&!a.is_legacy&&a.in_client_chart!==false&&a.route===Number(route)&&(!category||a.category_code===category)&&dates.length>0&&dates.every(at=>(r.client_account_mappings||[]).some(m=>m.erp_account_code===a.code&&String(m.effective_from).slice(0,10)<=at&&(!m.effective_to||String(m.effective_to).slice(0,10)>=at)))&&(Number(route)!==1||(r.policy?.inventory_method==='Perpetual'?a.statement==='Statement of financial position':r.policy?.inventory_method==='Periodic'?a.statement==='Profit or loss':false))&&!(Number(route)===1&&['50100','50110','50120','50130','50140','50150'].includes(a.code)));
 async function imported(pid,settings={}){
  if(last.project!==pid)last={project:pid,offset:0,search:'',mapping:'Unmapped',dataset:'Costs',vat_category:'All'};last={...last,...settings};
  const loadStarted=performance.now(),r=await request({action:'workbook_rows',project_id:pid,...last}),loadSeconds=((performance.now()-loadStarted)/1000).toFixed(2),baselineSeconds=10.24,deltaSeconds=baselineSeconds-Number(loadSeconds),baselineNote=Math.abs(deltaSeconds)<0.005?'about the 10.24s baseline':`${Math.abs(deltaSeconds).toFixed(2)}s ${deltaSeconds>0?'faster':'slower'} than the 10.24s baseline`;rowsData=r;allSelection=null;
  const selected=new Set(),selectable=r.rows.filter(isCost).filter(x=>!x.is_split_parent),routeClass=n=>n===1?'inventory':n===2?'expenditure':'capital';
  const pending=r.pending_information,hasMore=typeof r.has_more==='boolean'?r.has_more:Number(r.total||0)>last.offset+r.rows.length,matchLabel=r.total==null?`At least ${last.offset+r.rows.length+1} matching rows`:`${r.total} matching rows`,rangeLabel=r.rows.length?`${last.offset+1}–${last.offset+r.rows.length}${hasMore?' · more rows follow':` of ${r.total??last.offset+r.rows.length}`}`:'0 rows';
  const accountForHint=hint=>(r.accounts||[]).find(a=>a.code===String(hint?.account_code||''));
  const hintGroupsByKey=new Map();
  for(const row of r.rows.filter(x=>isCost(x)&&!x.is_split_parent&&!x.parent_row_id&&!x.account_code&&x.normalized?.mapping_suggestion)){
   const hint=row.normalized.mapping_suggestion,account=accountForHint(hint);if(!account||account.status!=='Active'||account.is_legacy||account.route!==Number(hint.route)||account.category_code!==hint.category_code)continue;
   const key=[hint.route,hint.category_code,hint.account_code].join('|');if(!hintGroupsByKey.has(key))hintGroupsByKey.set(key,{hint:{route:Number(hint.route),category_code:hint.category_code,account_code:String(hint.account_code)},account_name:account.name,rows:[]});hintGroupsByKey.get(key).rows.push(row);
  }
  const hintGroups=[...hintGroupsByKey.values()].map(group=>({...group,net:group.rows.reduce((sum,x)=>sum+Number(x.normalized.amount||0),0),vat:group.rows.reduce((sum,x)=>sum+Number(x.normalized.vat||0),0)}));
  const codePairIssues=r.rows.filter(x=>isCost(x)&&!x.account_code&&x.normalized?.mapping_suggestion_issue&&!/not approved for the client/i.test(x.normalized.mapping_suggestion_issue));
  const accountApprovalIssues=r.rows.filter(x=>isCost(x)&&!x.account_code&&/not approved for the client/i.test(x.normalized?.mapping_suggestion_issue||''));
  const staleHints=[];
  const hintButton=(g,i)=>`<button type="button" data-map-hint="${i}">Review matching code · ${esc(g.hint.category_code)} / ${esc(g.hint.account_code)}</button>`;
  const mappingHintPanel=hintGroups.length||codePairIssues.length||accountApprovalIssues.length?`<section class="info section-space"><h3>Uploaded account codes</h3><p>Valid routing and TB code pairs are checked against the active ERP account list. Choose a group to review the dates and totals, then confirm once to map every matching row. This records who confirmed the mapping; it does not post a journal or approve VAT.</p>${hintGroups.length?`<div class="actions">${hintGroups.slice(0,6).map(hintButton).join('')}</div>${hintGroups.length>6?`<details><summary>More valid code groups · ${hintGroups.length-6}</summary><div class="actions">${hintGroups.slice(6).map((g,i)=>hintButton(g,i+6)).join('')}</div></details>`:''}`:''}${codePairIssues.length?`<p class="missing">${codePairIssues.length} row${codePairIssues.length===1?' has':'s have'} a missing, inactive or mismatched routing/TB code. Correct columns M and N in the source or map the row manually. An approved supplier alias can map an exact match without overriding a conflicting code.</p>`:''}${accountApprovalIssues.length?`<p class="info">Some older uploads were checked under the previous client-approval rule. Re-upload the source to re-check its codes, or map those rows manually. Re-uploading does not replace or duplicate unchanged rows.</p>`:''}</section>`:'';
  const stockSettingsLabel=row=>{
   if(row.account_code||Number(row.normalized?.mapping_suggestion?.route)!==1)return '';
   const activityId=row.review_details?.activity_id||((r.activities||[]).length===1?r.activities[0].activity_id:'');
   const method=inventoryMethod(r,activityId,mappingDates([row]));
   return method.error||!(r.stock_categories||[]).length?'<small class="missing">Stock settings pending</small>':'';
  };
  const rowHintLabel=x=>{const hint=x.normalized?.mapping_suggestion;if(!hint)return '';const account=accountForHint(hint);return `<small>Uploaded codes: ${esc(hint.category_code)} / ${esc(hint.account_code)}${account?` · ${esc(account.name)}`:''}</small>`;};
  const rowWithholdingLabel=x=>{const w=r.withholding?.[x.row_id];return w?`<small class="auto-map">Withholding ${esc(w.label)} · ${w.rate}% · ${money(w.tax_withheld)}${w.in_journal?' · in journal':''}</small>`:'';};
  const historyGroups=r.history_groups||[];
  const rowReasonLabel=x=>{const n=x.review_details?.auto_map_note;if(x.account_code||!n?.reason)return '';return n.code==='SUGGESTED_AWAITING_APPROVAL'?`<small class="auto-note suggested" data-reason="${esc(n.code)}">${esc(n.reason)}</small>`:`<small class="auto-note" data-reason="${esc(n.code||'')}">Not mapped automatically: ${esc(n.reason)}</small>`;};
  const rowHistoryLabel=x=>{const s=r.history_suggestions?.[x.row_id];if(!s||x.account_code)return '';return `<small class="suggested">Suggested from history: ${esc(s.account_code)} · ${esc(s.account_name)} (${s.count} of ${s.total} earlier ${s.basis==='supplier'?'invoices from this supplier':s.basis==='similar'?`rows with a similar description, ${esc(s.similarity)}% match. A suggestion only`:'rows with this description'})</small>`;};
  const historyPanel=historyGroups.length?`<section class="info section-space suggestion-panel"><h3>Suggested from this client’s history · ${historyGroups.reduce((s,g)=>s+g.rows,0)} rows</h3><p>Yellow means a suggestion only. Nothing is mapped until you confirm a group. The suggestion comes from the same supplier or description in the last 12 months; mixed history gives no suggestion. Input VAT, deductibility and posting are still reviewed separately. Stock and fixed-asset rows always need their own details.</p><div class="scroll"><table><thead><tr><th>Suggested account</th><th>Rows</th><th>Net / VAT KES</th><th>Based on</th><th></th></tr></thead><tbody>${historyGroups.slice(0,10).map((g,i)=>`<tr><td><b>${esc(g.account_code)}</b> ${esc(g.account_name)}<small>${esc(g.parties.join(', '))}</small></td><td>${g.rows}${g.strong===g.rows?'<small>All strong matches</small>':'<small>Likely matches</small>'}</td><td>${money(g.net)}<small>${money(g.vat)}</small></td><td>${g.basis.map(b=>b==='supplier'?'Supplier':b==='similar'?'Similar description':'Description').join(' + ')}</td><td><button type="button" data-history-map="${i}">Review and map</button></td></tr>`).join('')}</tbody></table></div>${historyGroups.length>10?`<p class="muted">Showing the 10 largest of ${historyGroups.length} groups. Map these, then refresh for the rest.</p>`:''}<p class="actions">${btn('map-suggested','Map every suggested group on this page in one save',pid)}</p></section>`:'';
  const pendingPanel=pending?.total?`<section class="info section-space"><h3>Pending information · ${pending.total} credit notes</h3><p>These credits are excluded from mapping, posting and the purchase totals below. Net ${money(pending.net)} · VAT ${money(pending.vat)} · gross ${money(pending.gross)}. Final totals remain incomplete.</p><p><button type="button" data-credit-age="open" data-id="${esc(pid)}">Ageing & client request</button></p><p>Download the source, complete K (Original invoice number) and L (Original invoice date), then upload the revised file. Previously imported complete rows are skipped. Leave other optional cells blank.</p><div class="scroll"><table><thead><tr><th>Source / row</th><th>Date / credit note</th><th>Supplier</th><th>Net / VAT / gross KES</th><th>Missing information</th></tr></thead><tbody>${pending.rows.map(x=>`<tr><td>${esc(x.file_name)} · row ${x.source_row}<button type="button" data-download="${x.document_id}">Download source</button></td><td>${shortDate(x.normalized.date)}<small>${esc(x.normalized.invoice)}</small></td><td>${esc(x.normalized.party)}</td><td>${money(x.normalized.amount)}<small>${money(x.normalized.vat)} / ${money(x.normalized.gross)}</small></td><td>${esc(x.reason)}</td></tr>`).join('')}</tbody></table></div>${pending.total>pending.rows.length?`<p>Showing the first ${pending.rows.length} of ${pending.total} pending credits.</p>`:''}</section>`:'';
  const uploads=(d().documents||[]).filter(x=>x.project_id===pid&&!x.archived_at&&(x.is_import_source||x.category==='Import Sources')),
   uploadsPanel=uploads.length&&d().me.category_code!=='INTERN'?`<details class="info section-space"><summary>Uploaded files · remove a wrong upload</summary><p class="muted">Wrong file? Remove it before you map. It leaves active mapping and stays in Archived sources. Rows the system mapped automatically do not block this. If a person has already mapped or confirmed rows from it, a Partner or Manager must remove it.</p><ul>${uploads.map(u=>`<li>${esc(u.file_name)}${u.uploaded_at?' · '+esc(shortDate(u.uploaded_at)):''} <button type="button" data-archive-source="${esc(u.document_id)}">Remove</button></li>`).join('')}</ul></details>`:'';
  modal('Purchases & expenditure',guideBanner('How purchases are uploaded and mapped',GUIDE.purchases,esc,{open:false})+`<p><b>${esc(projectName(pid))}</b> · ${matchLabel}</p><p>${btn('upload-summary','Summary of this upload',pid)}${leader()?' '+btn('setup-upload','Set up the accounts this upload uses',pid):''} ${btn('non-etims-bases','Non-eTIMS legal bases',pid)}</p><p class="muted" id="neBasesNote">${r.rows.some(x=>x.dataset==='Non-eTIMS')?'Some of the rows below are non-eTIMS purchases. Each needs an approved legal basis and evidence before it can stay in the working, and VAT is nil. ':''}${leader()?'Open the list of legal bases to add one for approval; a Partner approves it.':'You can read the approved legal bases here. A Manager or Partner adds one and a Partner approves it.'}</p><p class="muted">Mapper request: ${loadSeconds}s · ${baselineNote} · 100 rows per page. Classify the purchase, then obtain independent tax review. Tick individual rows or select all matching cost rows. Confirm the count and KES totals before mapping. Source amounts stay unchanged.</p>${pendingPanel}${historyPanel}${uploadsPanel}<div class="actions">${leader()?btn('client-policy','Client stock settings',pid)+' '+btn('stock-category-new','Add stock category',pid):''}<button type="button" data-purchase-ledger="${pid}">Open purchase ledgers</button><button type="button" data-wht="open" data-id="${pid}">Withholding schedule</button>${btn('routing-map','Routing map',pid)}${btn('mapping-runs','Mapping runs',pid)}${btn('preview','Accounting preview',pid)}${btn('reconciliations','Sales & bank reviews',pid)}<button type="button" data-v3="project" data-id="${pid}">Stock / requests / exports</button></div><p class="muted">Set the client’s business activity and stock settings once. Mapping uses the setting that covers each invoice date. The method guides account selection; it does not calculate item costs or post journals.</p>${mappingHintPanel}<div class="filters section-space">${field('purchaseSearch','Supplier, PIN, invoice or description',last.search)}${select('purchaseMapping','Mapping',['All','Unmapped','Inventory','Expenditure','PPE'],last.mapping)}${select('purchaseRate','VAT category',['All','16%','8%','0%','Exempt','Non-eTIMS','Unconfirmed'],last.vat_category)}${select('purchaseDataset','Source',['Costs','All','Purchases','Expenditure','Non-eTIMS','Sales','POS','Bank'],last.dataset)}<button type="button" id="purchaseFilter">Apply filters</button></div><div class="scroll purchase-grid"><table><thead><tr><th><input id="purchaseAll" type="checkbox" aria-label="Select all selectable rows on this page"></th><th>Invoice date / VAT month</th><th>Reference / party</th><th>Net / VAT / gross KES</th><th>Mapping / tax review</th><th>Action</th></tr></thead><tbody>${r.rows.map(x=>`<tr><td>${isCost(x)&&!x.is_split_parent?`<input type="checkbox" data-purchase-row="${x.row_id}" aria-label="Select ${esc(x.normalized.invoice||x.source_row)}">`:''}</td><td>${shortDate(x.normalized.date)}${x.normalized.return_month?`<small>Client VAT month · ${shortDate(x.normalized.return_month)}</small>`:''}<small>${esc(x.dataset)} · Excel ${x.source_row}</small>${x.parent_row_id?'<small>Allocation line</small>':''}</td><td>${esc(x.normalized.invoice||x.normalized.reference||'')}<small>${esc(x.normalized.party||'')}</small><small>${esc(x.normalized.party_pin||'PIN not supplied')}</small></td><td>${x.dataset==='Bank'?`Receipt ${money(x.normalized.credit)}<small>Payment ${money(x.normalized.debit)}</small><small>Bank control — no VAT posting</small>`:x.dataset==='Non-eTIMS'?`${money(x.normalized.amount)}<small>No VAT · non-eTIMS</small><small>Gross ${money(x.normalized.amount)}</small>`:`${money(x.normalized.amount)}<small>VAT ${x.normalized.vat==null?'amount missing from source':money(x.normalized.vat)} · ${esc(x.normalized.vat_category||'Unconfirmed')}</small><small>Gross ${x.normalized.vat==null?'Missing':money(Number(x.normalized.amount||0)+Number(x.normalized.vat))}</small>`}</td><td><span class="mapping-badge ${x.account_code?routeClass(x.route):'unmapped'}">${x.is_split_parent?'Split source control':x.account_code?esc(routeName(x.route)):'Unmapped'}</span><small>${esc(x.account_code||'')} ${esc(x.account_name||'')}</small>${rowHintLabel(x)}${stockSettingsLabel(x)}${rowReasonLabel(x)}${rowHistoryLabel(x)}${rowWithholdingLabel(x)}${x.review_details?.mapping_confirmation?.via==='alias'?'<small class="auto-map">Mapped by approved supplier alias · for review</small>':x.review_details?.mapping_confirmation?.method==='Auto-mapped — chart verified'?'<small class="auto-map">✓ Auto-mapped — chart verified</small>':x.review_details?.mapping_confirmation?.method==='Auto-mapped — supplier history'?'<small class="auto-map">✓ Auto-mapped — supplier history (3 or more earlier invoices, same account)</small>':x.review_details?.mapping_confirmation?'<small>Mapping: confirmed from uploaded codes</small>':''}${x.review_details?.auto_map_blocked&&!x.account_code?'<small>Automatic mapping removed by a Manager</small>':''}<small>Tax: ${x.decision&&x.source_revision===x.revision?esc(x.decision):'Unreviewed'}</small>${(x.warnings||[]).map(w=>`<small class="missing">${esc(w)}</small>`).join('')}</td><td>${btn('source','Workbook values',x.row_id)}${isCost(x)&&!x.is_split_parent?btn('map','Map / edit',x.row_id):''}${isCost(x)&&x.account_code&&!x.parent_row_id?btn('undo','Undo my last mapping',x.row_id):''}${isCost(x)&&!x.parent_row_id&&!x.is_split_parent?btn('split','Split invoice line',x.row_id):''}</td></tr>`).join('')}</tbody></table></div><div class="actions section-space">${btn('rows-prev','Previous',pid,last.offset===0?'disabled':'')}<span>${rangeLabel}</span>${btn('rows-next','Next',pid,!hasMore?'disabled':'')}</div>${['Costs','Purchases','Expenditure','Non-eTIMS'].includes(last.dataset)?btn('select-matching','Select all matching cost rows',pid):''}<div id="purchaseBar" class="bulk-bar import-bulk-actions" hidden><b id="purchaseSelection"></b><div class="actions">${btn('bulk-1','Map as Inventory',pid)}${btn('bulk-2','Map as Expenditure',pid)}${btn('bulk-3','Map as PPE',pid)}${btn('bulk-codes','Confirm uploaded codes',pid)}${btn('bulk-wht','Withhold tax',pid)}${reviewer()?btn('bulk-decision','Confirm decision',pid):''}${leader()?btn('bulk-unmap','Remove automatic mapping',pid):''}</div></div>${leader()?`<p>${btn('supplier-rules','Supplier mapping rules',pid)}</p>`:''}<details class="section-space"><summary>Recent rejected import rows</summary>${r.rejections.map(x=>`<p class="missing">${esc(x.sheet_name)} row ${x.source_row}: ${esc(x.reason)}</p>`).join('')||'<p>No rejected rows.</p>'}</details>`);
  $('#editor').classList.add('mapping-workspace');
  document.querySelectorAll('[data-map-hint]').forEach(button=>button.onclick=async()=>{const group=hintGroups[Number(button.dataset.mapHint)];if(!group)return;button.disabled=true;try{const snapshot=await request({action:'v3_mapping_select',project_id:pid,...last,mapping:'Unmapped',dataset:'Costs',mapping_hint:group.hint});drawer([],pid,group.hint.route,{...snapshot,mapping_hint:group.hint},{account_code:group.hint.account_code,category_code:group.hint.category_code,uploaded_hint:group.hint});}catch(error){notice(error.message,true);}finally{button.disabled=false;}});
  document.querySelectorAll('[data-history-map]').forEach(button=>button.onclick=async()=>{const group=historyGroups[Number(button.dataset.historyMap)];if(!group)return;button.disabled=true;try{const hint={route:group.route,category_code:group.category_code,account_code:group.account_code};const snapshot=await request({action:'v3_mapping_select',project_id:pid,search:'',mapping:'Unmapped',dataset:'Costs',vat_category:'All',history_hint:hint});drawer([],pid,group.route,snapshot,{account_code:group.account_code,category_code:group.category_code});}catch(error){notice(error.message,true);}finally{button.disabled=false;}});
  function sync(){allSelection=null;const list=selectable.filter(x=>selected.has(x.row_id));$('#purchaseBar').hidden=!list.length;$('#purchaseSelection').textContent=`${list.length} rows selected · Net ${money(list.reduce((s,x)=>s+Number(x.normalized.amount||0),0))} · VAT ${money(list.reduce((s,x)=>s+Number(x.normalized.vat||0),0))} · Gross ${money(list.reduce((s,x)=>s+Number(x.normalized.amount||0)+Number(x.normalized.vat||0),0))}`;$('#purchaseAll').checked=selectable.length>0&&selected.size===selectable.length;$('#purchaseAll').indeterminate=selected.size>0&&selected.size<selectable.length;$('#editorBody')._selected=list;}
  document.querySelectorAll('[data-purchase-row]').forEach(b=>b.onchange=()=>{b.checked?selected.add(b.dataset.purchaseRow):selected.delete(b.dataset.purchaseRow);sync();});$('#purchaseAll').onchange=e=>{document.querySelectorAll('[data-purchase-row]').forEach(b=>{b.checked=e.target.checked;b.checked?selected.add(b.dataset.purchaseRow):selected.delete(b.dataset.purchaseRow);});sync();};
  $('#purchaseFilter').onclick=()=>{const settings={offset:0,vat_category:$('#editorBody [name=purchaseRate]').value,search:$('#editorBody [name=purchaseSearch]').value,mapping:$('#editorBody [name=purchaseMapping]').value,dataset:$('#editorBody [name=purchaseDataset]').value};imported(pid,settings).catch(e=>{if($('#editor').open)$('#editorNotice').textContent=e.message;});};
 }
 function addStandaloneStockCategory(pid,config,onBack=null){
  const activities=(config.activities||[]).map(a=>[a.activity_id,a.activity_name]);
  modal('Add stock category',form(
   select('activity_id','Business activity *',activities,activities.length===1?activities[0][0]:'')+
   field('policy_date','Date to check against the stock policy *',today(),'date','required')+
   select('inventory_use','Inventory use *',['Goods for resale','Construction raw materials','Other inventory'])+
   field('stock_class','Product or material category *','','text','required maxlength="100"')+
   '<p class="info full">Choose an activity and a date covered by its saved stock policy. Adding a category keeps the inventory method and existing policy dates.</p>','Add stock category'),f=>{
   const activity=f.get('activity_id'),use=f.get('inventory_use'),at=f.get('policy_date');
   if(!activity||!use)throw Error('Choose the business activity and inventory use.');
   const policy=inventoryMethod({...config,policy:null},activity,[at]);
   if(policy.error)throw Error(policy.error);
   return request({action:'accounting_stock_category_add',project_id:pid,activity_id:activity,inventory_use:use,stock_class:f.get('stock_class')});
  },onBack,{refreshWorkspace:false,onBack});
 }
 async function withholdForm(pid){
  const list=$('#editorBody')._selected||[];if(!list.length)throw Error('Tick the purchase rows first. Select only mapped expense rows such as professional or contractual fees.');
  const info=await request({action:'wht_list',project_id:pid}),rates=(info.rates||[]).map(x=>[x.rate_key,x.label+' · '+x.rate+'%'+(x.status==='Testing'?' (testing rate)':'')]);
  const net=list.reduce((s,x)=>s+Number(x.normalized.amount||0),0);
  $('#editor').close();
  modal(`Withhold tax · ${list.length} row${list.length===1?'':'s'}`,form(`<p class="full"><b>${list.length} selected</b> · Invoice amount before VAT ${money(net)}. Tax is withheld on the amount before VAT and is shown on the withholding schedule and the withholding return. The payee VAT status does not change this. Input VAT is reviewed separately.</p>`+select('payment_code','Payment category *',rates,'','Choose category')+select('payee_residency','Payee residence *',['Resident','Non-resident'],'Resident')+field('evidence_reference','Evidence: invoice number, contract or payment advice *','', 'text','required maxlength="500"')+`<label class="full"><input type="checkbox" name="eligibility_confirmed" required> I confirmed the payee’s residence, the monthly threshold and any exemption for these payments.</label>`,'Record withholding'),f=>request({action:'wht_row_set',project_id:pid,row_ids:list.map(x=>x.row_id),payment_code:f.get('payment_code'),payee_residency:f.get('payee_residency'),evidence_reference:f.get('evidence_reference'),eligibility_confirmed:f.has('eligibility_confirmed')}),async r=>{notice(`Withholding recorded: ${money(r.tax_withheld)} on ${r.count} row${r.count===1?'':'s'}.`);await imported(pid);});
 }
 async function uploadSummary(pid){
  const res=await request({action:'purchase_accounts_summary',project_id:pid});
  $('#editor').close();
  const mapped=(res.mapped||[]).map(x=>`<tr><td>${esc(x.route_name)}</td><td>${esc(x.rows)}</td><td>${esc(money(x.net))}</td></tr>`).join(''),drafts=(res.drafts||[]).map(x=>`<tr><td><b>${esc(x.label)}</b>${x.reason?`<small>${esc(x.reason)}</small>`:''}</td><td>${esc(x.rows)}</td><td>${esc(money(x.net))}</td><td>${esc(x.next)}</td></tr>`).join('');
  modal('Summary of this upload',`<p class="info full">Rows mapped by an approved mapping or by a person are listed first. Rows left as drafts show why and what happens next. A draft is never posted. If the file is wrong, remove the upload (Uploaded files · remove a wrong upload) with a reason and upload the right one; mapped rows stay in the record and are only reversed or superseded with a reason.</p><h3>Mapped · ${esc(res.mapped_rows||0)} rows</h3>${mapped?`<div class="scroll"><table><thead><tr><th>Group</th><th>Rows</th><th>Net</th></tr></thead><tbody>${mapped}</tbody></table></div>`:'<p class="muted">Nothing mapped yet.</p>'}<h3>Left as drafts · ${esc(res.draft_rows||0)} rows</h3>${drafts?`<div class="scroll"><table><thead><tr><th>Reason</th><th>Rows</th><th>Net</th><th>Next step</th></tr></thead><tbody>${drafts}</tbody></table></div>`:'<p class="muted">No drafts: every row is mapped.</p>'}<p class="actions">${btn('rows-back','Back to the purchases list',pid)}</p>`);
 }
// Build 2904: a half-finished mapping form is kept as a private draft. It remembers the rows chosen (with their revisions) and what was typed; it never maps anything.
 // On resume the same page is reloaded, rows that are gone, already mapped or changed are left out and reported, and the person still presses the real Save. The confirmation tick is never kept.
 const mappingDraft=(form,pid,list,extra={})=>{
  const ids=list.map(x=>x.row_id),n=list.length,filter={offset:last.offset,search:last.search,mapping:last.mapping,dataset:last.dataset,vat_category:last.vat_category};
  return {kind:'purchase_mapping',key:`mapping:${pid}:${form}:${extra.route||''}:${shortHash(ids)}`,title:`${form==='drawer'?'Map':form==='codes'?'Confirm uploaded accounts for':'Map suggested accounts for'} ${n} purchase row${n===1?'':'s'}`,project_id:pid,skip:/^confirm/,
   meta:{project_id:pid,form,route:extra.route||null,row_ids:ids,revisions:Object.fromEntries(list.map(x=>[x.row_id,x.revision])),filter},
   collect:form==='drawer'?undefined:f=>({groups:[...f.querySelectorAll('[data-group-code]')].map(el=>{const i=el.name.slice(6);return {code:el.dataset.groupCode,asset:el.value,status:f.elements['status_'+i]?.value||'',use:f.elements['use_'+i]?.value||''};})})};
 };
 async function resumeMappingDraft(d){
  const m=d.payload?.meta||{},pid=m.project_id||d.project_id;
  if(!pid){notice('That draft does not say which engagement it belongs to.',true);return;}
  await imported(pid,{...(m.filter||{})});
  const cmp=compareRows(m,rowsData?.rows||[]),note=changedNote(cmp.changed);
  if(!cmp.rows.length){notice('None of the rows in this draft can still be mapped here. '+note+' The draft is kept; discard it from Home when you no longer need it.',true);return;}
  if(m.form==='drawer')drawer(cmp.rows,pid,m.route||2);
  else{$('#editorBody')._selected=cmp.rows;if(m.form==='codes')await mapByCodes(pid);else await mapSuggested(pid);}
  const f=$('#editForm');if(!f)return;
  const saved={...(d.payload?.fields||{})};for(const k of Object.keys(saved))if(/^confirm/.test(k))delete saved[k];
  applyFields(f,saved);
  for(const el of [...f.elements])if(el.name&&el.name in saved)el.dispatchEvent(new Event('change',{bubbles:true}));
  applyFields(f,saved);
  for(const g of d.payload?.groups||[]){
   const el=f.querySelector(`[data-group-code="${g.code}"]`);if(!el)continue;
   const i=el.name.slice(6);el.value=g.asset??'';
   if(f.elements['status_'+i]&&g.status)f.elements['status_'+i].value=g.status;
   if(f.elements['use_'+i]&&g.use)f.elements['use_'+i].value=g.use;
  }
  if(note)$('#editorNotice').textContent=note;
  ctx.drafts?.()?.current()?.markSaved(d.saved_at);
 }
 function groupsForm(pid,list,by,left,o){
  const groups=[...by.values()];
  if(!groups.length)throw Error(o.none);
  const dateOf=x=>String(x.normalized?.date||'').slice(0,10),first=g=>g.rows.map(dateOf).filter(Boolean).sort()[0]||today(),count=list.length-left.length;
  const rowsHtml=groups.map((g,i)=>`<tr><td><b>${esc(g.account.code)}</b> · ${esc(g.account.name)}</td><td>${esc(routeName(g.account.route))}</td><td>${esc(g.rows.length)}</td><td>${esc(money(g.net))}</td></tr>${g.account.route===3?`<tr><td colspan="4"><label>Asset description *<input name="asset_${i}" data-group-code="${esc(g.account.code)}" required maxlength="1000" value="${esc(String(g.rows[0].normalized?.description||'').slice(0,200))}"></label> <label>Use *<select name="status_${i}"><option>In use</option><option>Not yet in use</option></select></label> <label>First used on<input type="date" name="use_${i}" value="${esc(first(g))}"></label></td></tr>`:''}`).join('');
  $('#editor').close();
  modal(`Map ${count} row${count===1?'':'s'} to ${groups.length} account${groups.length===1?'':'s'}`,form(`<p class="info full">${o.intro} One save maps every group together; if any group is refused, nothing is mapped. This maps rows only. It does not post a journal.${left.length?` ${left.length} selected row${left.length===1?' is':'s are'} left out (no usable account, or stock rows: use Map as Inventory).`:''}</p><div class="scroll full"><table><thead><tr><th>Account</th><th>Used for</th><th>Rows</th><th>Net</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>${o.uploaded?confirmUploaded('confirm_groups',true):`<label class="full"><input type="checkbox" name="confirm_groups" value="yes" required> ${o.confirm}</label>`}`,`Map ${groups.length} account${groups.length===1?'':'s'}`),
   f=>{if(!f.get('confirm_groups'))throw Error('Tick the confirmation first.');return request({action:'workbook_map_groups',project_id:pid,confirm_uploaded_mapping:o.uploaded,groups:groups.map((g,i)=>({route:g.account.route,account_code:g.account.code,rows:g.rows.map(x=>({row_id:x.row_id,revision:x.revision})),...(g.account.route===3?{asset_details:f.get('asset_'+i),first_use_status:f.get('status_'+i),first_use_date:f.get('status_'+i)==='In use'?f.get('use_'+i):null}:{})}))});},
   async out=>{notice(`${out.count} row${out.count===1?'':'s'} mapped to ${out.groups.length} account${out.groups.length===1?'':'s'}. Nothing was posted.`);await imported(pid);},{refreshWorkspace:false,pendingLabel:'Mapping…',pendingMessage:'Mapping the selected rows.',successMessage:'Mapped.',onBack:()=>imported(pid),draft:mappingDraft(o.uploaded?'codes':'suggested',pid,list)});
 }
 async function mapByCodes(pid){
  const list=($('#editorBody')._selected||[]).filter(x=>['Purchases','Expenditure'].includes(x.dataset)&&!x.account_code&&!x.is_split_parent);
  if(!list.length)throw Error('Select unmapped purchase or expenditure rows that carry uploaded routing and TB codes.');
  const accounts=rowsData?.accounts||[],by=new Map(),left=[];
  for(const x of list){const h=x.normalized?.mapping_suggestion,acct=h&&accounts.find(a=>a.code===String(h.account_code)&&a.status==='Active'&&!a.is_legacy&&a.route===Number(h.route)&&a.category_code===h.category_code);
   if(!acct||![2,3].includes(acct.route)){left.push(x);continue;}
   const g=by.get(acct.code)||{account:acct,rows:[],net:0};g.rows.push(x);g.net+=Number(x.normalized?.amount||0);by.set(acct.code,g);}
  groupsForm(pid,list,by,left,{none:'None of the selected rows has an uploaded account for expenditure or an asset. Use Map as Inventory, Map as Expenditure or Map as PPE.',intro:'Each row goes to the account in its own uploaded routing and TB codes.',confirm:'I confirm these uploaded routing and TB codes are correct for the selected rows.',uploaded:true});
 }
 // Build 2895: the suggestions from this client's history (same supplier, same or similar description) are confirmed together in one save. Nothing is mapped until the person ticks the confirmation, and it is recorded as their own manual mapping.
 async function mapSuggested(pid){
  const sug=rowsData?.history_suggestions||{},list=(rowsData?.rows||[]).filter(x=>sug[x.row_id]&&!x.account_code&&['Purchases','Expenditure'].includes(x.dataset)&&!x.is_split_parent);
  if(!list.length)throw Error('No row on this page has a suggestion from history. Refresh, or open the next page.');
  const accounts=rowsData?.accounts||[],by=new Map(),left=[];
  for(const x of list){const sg=sug[x.row_id],acct=accounts.find(a=>a.code===sg.account_code&&a.status==='Active'&&!a.is_legacy&&a.route===Number(sg.route));
   if(!acct||![2,3].includes(acct.route)){left.push(x);continue;}
   const g=by.get(acct.code)||{account:acct,rows:[],net:0};g.rows.push(x);g.net+=Number(x.normalized?.amount||0);by.set(acct.code,g);}
  groupsForm(pid,list,by,left,{none:'The suggestions on this page are for stock rows. Use “Review and map” for them: stock needs its own details.',intro:'Each row goes to the account suggested from this client’s own mapping history (same supplier, or the same or a similar description). A suggestion is not an approval.',confirm:'I have checked these suggested accounts against the rows and they are right.',uploaded:false});
 }
 async function setupUpload(pid){
  const res=await request({action:'purchase_accounts_preview',project_id:pid}),list=res.accounts||[];
  $('#editor').close();
  const ready=list.filter(x=>x.state==='Ready'),rowHtml=x=>`<tr><td>${x.state==='Ready'?`<input type="checkbox" name="code" value="${esc(x.tb_code)}" checked aria-label="Set up ${esc(x.tb_code)}">`:''}</td><td><b>${esc(x.tb_code)}</b> · ${esc(x.account_name||'Unknown')}</td><td>${esc(x.route_name||'')}</td><td>${esc(x.rows)}</td><td>${esc(money(x.net))}</td><td>${esc(x.first_date)}${x.last_date!==x.first_date?' to '+esc(x.last_date):''}</td><td>${x.state==='Ready'?'Ready':x.state==='Already set up'?'Already set up':`<span class="missing">Needs attention</span><small>${esc(x.reason)}</small>`}</td></tr>`;
  const stock=res.stock_method_missing?'<p class="info full">This upload has stock rows and the client has no stock method yet. Set it with “Set up client stock method” on the first stock mapping; stock rows cannot be mapped until it is set.</p>':'';
  const body=list.length?`<p class="info full">One confirmation creates every ready client account below, dated from its first invoice, with the same rights and status as adding one by hand (usable at once, reviewed when a different Manager or Partner approves a journal that uses it). Nothing is mapped, approved or posted. Accounts that need attention are not changed; the reason is shown.</p>${stock}<div class="scroll full"><table><thead><tr><th></th><th>TB code and account</th><th>Used for</th><th>Rows</th><th>Net</th><th>Invoice dates</th><th>State</th></tr></thead><tbody>${list.map(rowHtml).join('')}</tbody></table></div><label class="full"><input type="checkbox" name="propose_routing" checked> Also propose the routing code and TB code pairs of these accounts for a Partner who did not propose them to approve</label>`:'<p class="info full">No unmapped row in this project names a TB code, so there is nothing to set up.</p>';
  modal('Set up the accounts this upload uses',ready.length?form(body,`Set up ${ready.length} account${ready.length===1?'':'s'}`):body,f=>{const codes=f.getAll('code');if(!codes.length)throw Error('Tick at least one account.');return request({action:'purchase_accounts_save',project_id:pid,codes,propose_routing:f.get('propose_routing')==='on'});},async out=>{notice(`${out.created} account${out.created===1?'':'s'} set up, ${out.routing_proposed} routing pair${out.routing_proposed===1?'':'s'} proposed.`+(out.skipped?.length?` ${out.skipped.length} not changed: ${out.skipped[0].reason}`:'')+' '+(out.routing_proposed?'A Partner who did not propose them approves them in the routing map.':''));await imported(pid);},{refreshWorkspace:false,pendingLabel:'Setting up…',pendingMessage:'Setting up the accounts this upload uses.',successMessage:'Done.'});
 }
 async function supplierRules(pid){
  const res=await request({action:'workbook_supplier_blocks',project_id:pid}),list=res.blocks||[];
  $('#editor').close();
  modal('Supplier mapping rules',`<p class="muted">A rule stops one supplier (by PIN) being mapped to one account automatically for invoices dated on or after the rule date. Rules are ended, never deleted.</p>${list.length?`<div class="scroll"><table><thead><tr><th>Supplier PIN</th><th>Account</th><th>From invoice date</th><th>Reason</th><th>Status</th></tr></thead><tbody>${list.map(b=>`<tr><td>${esc(b.party_pin)}</td><td>${esc(b.account_code)} ${esc(b.account_name||'')}</td><td>${esc(String(b.effective_from).slice(0,10))}</td><td>${esc(b.reason)}</td><td>${b.ended_at?`Ended ${esc(String(b.ended_at).slice(0,10))}: ${esc(b.end_reason||'')}`:(leader()?`<button type="button" data-end-rule="${esc(b.block_id)}">End rule</button>`:'In force')}</td></tr>`).join('')}</tbody></table></div>`:'<p>No supplier rules for this client.</p>'}`);
  document.querySelectorAll('[data-end-rule]').forEach(button=>button.onclick=()=>{const bid=button.dataset.endRule;$('#editor').close();modal('End supplier mapping rule',form(`${area('reason','Reason for ending the rule *')}`,'End rule'),f=>request({action:'workbook_supplier_block_end',project_id:pid,block_id:bid,reason:f.get('reason')}),async()=>{await supplierRules(pid);});});
 }
 function removeAutoMapping(pid){
  const list=($('#editorBody')._selected||[]).filter(x=>x.account_code&&['Auto-mapped — chart verified','Auto-mapped — supplier history','Auto-mapped — approved routing map','Uploaded routing and TB codes'].includes(x.review_details?.mapping_confirmation?.method));
  if(!list.length)throw Error('Tick rows that were mapped automatically (from the uploaded codes or the supplier history).');
  $('#editor').close();
  modal(`Remove automatic mapping · ${list.length} row${list.length===1?'':'s'}`,form(`<p class="full">The rows return to Unmapped and will not be mapped automatically again. The uploaded codes and the previous mapping stay in the history. Any tax review of these rows must be done again. This does not change the firm-wide chart of accounts.</p>${area('reason','Reason for removing the mapping *')}<label class="full"><input type="checkbox" name="block_supplier">Also stop this supplier being mapped to this account automatically, from the earliest invoice date among these rows. You can end the rule later under Supplier mapping rules.</label>`,'Remove mapping'),f=>request({action:'workbook_mapping_remove',project_id:pid,row_ids:list.map(x=>x.row_id),reason:f.get('reason'),block_supplier:f.has('block_supplier')}),async()=>{await imported(pid);});
 }
 function drawer(list,pid,route,snapshot=null,draft=null){
  const count=snapshot?.count||list.length,r=rowsData,one=count===1?list[0]:null,suggestion=one?.normalized?.mapping_suggestion,category=draft?.category_code||one?.category_code||((suggestion?.route===Number(route))?suggestion.category_code:'')||'',defaultCode=draft?.account_code||one?.account_code||((suggestion?.route===Number(route))?suggestion.account_code:'')||'',dates=mappingDates(list,snapshot),defaultActivity=draft?.activity_id||one?.review_details?.activity_id||solePurchaseActivity(r.activities||[],dates)?.activity_id||'',defaultUse=draft?.inventory_use||one?.review_details?.inventory_use||purchaseInventoryDefault(r,defaultActivity,defaultCode),periodGroups=snapshot?.mapping_periods?.length?snapshot.mapping_periods:mappingPeriods(list).map(period=>{const group=list.filter(x=>mappingPeriod(x)===period);return {period,count:group.length,net:group.reduce((s,x)=>s+Number(x.normalized.amount||0),0),vat:group.reduce((s,x)=>s+Number(x.normalized.vat||0),0)};}),needsPeriod=periodGroups.length>1&&!snapshot?.mapping_period;
  const uploadedHint=draft?.uploaded_hint||suggestion||null;
  const hintFitsRows=!!uploadedHint&&Number(uploadedHint.route)===Number(route)&&(snapshot?.mapping_hint?Number(snapshot.mapping_hint.route)===Number(uploadedHint.route)&&snapshot.mapping_hint.category_code===uploadedHint.category_code&&String(snapshot.mapping_hint.account_code)===String(uploadedHint.account_code)&&Number(snapshot.count)>0:list.length>0&&list.every(row=>{const hint=row.normalized?.mapping_suggestion;return hint&&Number(hint.route)===Number(uploadedHint.route)&&hint.category_code===uploadedHint.category_code&&String(hint.account_code)===String(uploadedHint.account_code);}));
  const hintAccount=(r.accounts||[]).find(a=>a.code===String(uploadedHint?.account_code||''));
  const moneyText=snapshot?{net:Number(snapshot.net||0),vat:Number(snapshot.vat||0)}:{net:list.reduce((s,x)=>s+Number(x.normalized.amount||0),0),vat:list.reduce((s,x)=>s+Number(x.normalized.vat||0),0)};
  const periodName=v=>new Intl.DateTimeFormat('en-KE',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(v+'T00:00:00Z'));
  const periodChooser=needsPeriod?`<p class="info full">These rows span ${periodGroups.length} client VAT reporting months. Choose one month at a time. Keep each invoice date unchanged. Mapping does not approve a VAT claim; the independent reviewer confirms the supply period and whether Section 17(2)’s conditional six-month proviso applies.</p><label class="full">Client VAT reporting month *<select id="mappingPeriod" required><option value="">Choose one month…</option>${periodGroups.map(x=>`<option value="${esc(x.period)}">${esc(periodName(x.period))} · ${x.count} rows · net ${money(x.net)} · VAT ${money(x.vat)}</option>`).join('')}</select></label>`:'';
  const selectedPeriod=snapshot?.mapping_period||(periodGroups.length===1?periodGroups[0].period:'');
  const periodNotice=selectedPeriod&&!needsPeriod?`<p class="info full"><b>Client VAT reporting month:</b> ${esc(periodName(selectedPeriod))}. Invoice dates remain unchanged. Mapping does not approve a VAT claim; the tax reviewer checks the separate Section 17 conditions and timing.</p>`:'';
  const routeOptions=one?.dataset==='Purchases'?`<div class="actions full" aria-label="Purchase route">${[1,2,3].filter(x=>x!==Number(route)).map(x=>`<button type="button" data-purchase-route="${x}">Map as ${esc(routeName(x))}</button>`).join('')}</div>`:'';
  const inventoryExtras=Number(route)===1?`<h3 class="full section-space">Inventory setup</h3><p id="inventoryMappingHelp" class="info full" role="status"></p>${leader()?'<button type="button" id="configureClientActivity" class="full" hidden>Set up client activity</button><button type="button" id="configureDatedPolicy" class="full" hidden>Set up client stock method</button><div id="stockCategorySetup" class="full" hidden><div id="stockCategorySuggestions" class="full" hidden></div><details><summary>Add a product or material category</summary><p class="muted">Add a category only when the client uses a product or material that is not listed.</p><label>Category name<input id="newStockCategory" maxlength="100"></label><button type="button" id="saveStockCategory">Add category</button><p id="stockCategoryNotice" role="status"></p></details></div>':''}`:'';
  const stockClass=draft?.stock_class||one?.review_details?.stock_class||'',job=draft?.construction_job||one?.review_details?.construction_job||'',narration=draft&&Object.prototype.hasOwnProperty.call(draft,'narration')?draft.narration:one?.narration||one?.normalized.description||'';
  const accountSelector=`<div id="accountSelectorWrap" class="full">${select('account_code',Number(route)===3?'Asset category and account *':'Detailed account *',[],defaultCode)}<p id="accountCoverageHelp" class="muted"></p>${leader()?'<button type="button" id="openClientAccounts" class="full" hidden>Open client account setup</button>':''}</div>`;
  const inventoryDependentFields=Number(route)===1?`<div id="inventoryDependentFields" class="form-grid full">${select('stock_class','Product / material category',[],stockClass)}${field('resale_reason','Reason, only if the client does not sell this line’s VAT category','','text','maxlength="500"')}${field('construction_job','Construction job reference *',job,'text','maxlength="200" placeholder="e.g. Bungoma site 2"')}${accountSelector}</div>`:'';
  modal(hintFitsRows?`Confirm uploaded account · ${count} row${count===1?'':'s'}`:`Map ${count} purchase row${count===1?'':'s'}`,form(`<p class="full"><b>${count} selected</b> · Net ${money(moneyText.net)} · VAT ${money(moneyText.vat)} · Gross ${money(moneyText.net+moneyText.vat)}. Source amounts stay unchanged. Confirming maps the rows; it does not post a journal.</p>${hintFitsRows?`<div class="info full"><b>Uploaded codes checked:</b> routing ${esc(uploadedHint.category_code)} · TB item ${esc(uploadedHint.account_code)}${hintAccount?` · ${esc(hintAccount.name)}`:''}. Check the codes and invoice dates before confirming.</div>${confirmUploaded('confirm_uploaded_mapping')}`:''}${periodChooser}${periodNotice}${routeOptions}<p id="purchaseActivityDefault" class="info full"></p>${inventoryExtras}<input type="hidden" name="route" value="${route}">${r.activities?.length===1?`<input type="hidden" name="activity_id" value="${esc(r.activities[0].activity_id)}">`:r.activities?.length>1||Number(route)===1?select('activity_id','Activity for these source lines *',(r.activities||[]).map(x=>[x.activity_id,x.activity_name+' · '+shortDate(x.effective_from)+'–'+(x.effective_to?shortDate(x.effective_to):'ongoing')]),defaultActivity,'Choose activity'):''}${Number(route)===1?select('inventory_use','Inventory use *',['Goods for resale','Construction raw materials','Other inventory'],defaultUse,'Choose inventory use'):''}${inventoryDependentFields}${Number(route)===2?select('category','Expense category *',Array.from({length:9},(_,i)=>['EXP0'+(i+1),['Operating','Administrative','Employment','Finance','Other','Import / customs','Professional / WHT','Bank charges','Reviewer exception'][i]]),category):''}${Number(route)===1?'':accountSelector}${area('narration','Common narration optional, otherwise retain each row',narration)}${Number(route)===3?field('asset_details','Asset description and intended use *',draft?.asset_details||one?.asset_details||'','text','required maxlength="1000"')+select('first_use_status','First-use status *',['In use','Not yet in use'],draft?.first_use_status||one?.first_use_status||'')+field('first_use_date','Confirmed first date in use',draft?.first_use_date||one?.first_use_date?.slice(0,10)||'','date',`max="${today()}"`):''}${list.length&&list.every(x=>x.dataset==='Non-eTIMS')?'<div id="neException" class="form-grid full"><p class="muted full">Loading legal bases…</p></div>':''}${one?'<p class="info full" id="mappingSuggestion">Checking this client’s reviewed history…</p><button type="button" id="requestMappingCategory" class="full">Request missing category</button>':''}<p class="muted full">Use the client stock setting for each invoice date. VAT claim review is separate.</p>` ,hintFitsRows?'Confirm and map':'Save mapping'),f=>{const confirmed=f.get('confirm_uploaded_mapping')==='yes',values=Object.fromEntries(f);if(confirmed&&(!hintFitsRows||Number(values.route)!==Number(uploadedHint.route)||String(values.account_code)!==String(uploadedHint.account_code)||Number(values.route)===2&&values.category!==uploadedHint.category_code))throw Error('The selected routing/category/account no longer matches the uploaded codes. Review the values or map manually without confirming the uploaded codes.');return request({action:'workbook_map_bulk',mapping_options_version:1,project_id:pid,...(snapshot?{selection_id:snapshot.selection_id,selection_hash:snapshot.selection_hash}:{rows:list.map(x=>({row_id:x.row_id,revision:x.revision}))}),...values,confirm_uploaded_mapping:confirmed});},async result=>{await imported(pid);$('#editorNotice').textContent=`${result.count||count} purchase row(s) mapped${result.confirmed_uploaded_hint_count?` and ${result.confirmed_uploaded_hint_count} uploaded code set${result.confirmed_uploaded_hint_count===1?' was':'s were'} confirmed`:''}. Independent tax review is still required; no ledger journal was posted.`;},{refreshWorkspace:false,onBack:()=>imported(pid),draft:snapshot?null:mappingDraft('drawer',pid,list,{route})});$('#editor').classList.add('accounting-drawer');
  if(needsPeriod)$('#mappingPeriod').onchange=async event=>{const period=event.currentTarget.value;if(!period)return;event.currentTarget.disabled=true;const values={...draft,...Object.fromEntries(new FormData(f))};try{if(snapshot){const filtered=await request({action:'v3_mapping_select',project_id:pid,search:last.search,mapping:last.mapping,dataset:last.dataset,vat_category:last.vat_category,mapping_period:period,...(snapshot.mapping_hint?{mapping_hint:snapshot.mapping_hint}:{})});if(!f.isConnected)return;drawer([],pid,route,{...filtered,...(snapshot.mapping_hint?{mapping_hint:snapshot.mapping_hint}:{})},values);}else drawer(list.filter(x=>mappingPeriod(x)===period),pid,route,null,values);}catch(error){if($('#editor').open)$('#editorNotice').textContent=error.message;}};
  if(one){request({action:'v3_suggestions',project_id:pid,row_id:one.row_id}).then(s=>{if($('#editForm')!==f)return;if(s.activity_id&&f.elements.activity_id&&!f.elements.activity_id.value){f.elements.activity_id.value=s.activity_id;refresh();}const target=$('#mappingSuggestion'),hint=one.normalized?.mapping_suggestion_issue?'Uploaded account hint needs setup: '+one.normalized.mapping_suggestion_issue+' ':suggestion?`Uploaded suggestion: routing code ${suggestion.category_code}, TB item code ${suggestion.account_code}; selected above for confirmation. `:'';if(target)target.textContent=hint+s.confidence+': '+s.reason+(s.account_code?' Prior reviewed account '+s.account_code+'.':'');}).catch(e=>{if($('#editForm')!==f)return;const target=$('#mappingSuggestion');if(target)target.textContent=(suggestion?`Uploaded suggestion: routing code ${suggestion.category_code}, TB item code ${suggestion.account_code}; selected above for confirmation. `:'')+e.message;});
   $('#requestMappingCategory').onclick=()=>{if($('#editor').open)$('#editor').close();modal('Request a purchase category',form(field('proposed_name','Proposed category / plain name *','','text','required')+area('reason','Why existing categories do not fit')+area('evidence','Source invoice / use evidence')),f=>request({action:'v3_category_request',project_id:pid,row_id:one.row_id,...Object.fromEntries(f)}),()=>imported(pid));};}

  const f=$('#editForm');Promise.resolve().then(()=>{if(list.length&&list.every(x=>x.dataset==='Non-eTIMS'))nonEtims.exceptionFields(f,list,pid,draft);});f.elements.account_code.required=true;if(f.elements.activity_id&&f.elements.activity_id.tagName==='SELECT')f.elements.activity_id.required=true;let firstRefresh=true,previousActivity=defaultActivity;
  const refresh=()=>{
   const aid=f.elements.activity_id?.value||'';
   const activity=(r.activities||[]).find(x=>x.activity_id===aid);
   if(f.elements.inventory_use&&aid!==previousActivity){f.elements.inventory_use.value=purchaseInventoryDefault(r,aid,f.elements.account_code.value);previousActivity=aid;}
   const use=f.elements.inventory_use?.value||'',method=Number(route)===1?inventoryMethod(r,aid,dates):{};
   $('#purchaseActivityDefault').textContent=purchaseActivityDefault(activity)?.label||(aid?'Choose the route that matches the purchase’s use.':'Choose the activity before using its purchase defaults.');
   const a=accountChoices(Number(route)===1?{...r,policy:{inventory_method:method.method}}:r,route,f.elements.category?.value||'',dates).filter(x=>Number(route)!==1||inventoryAccountAllowed(x.code,use,activity));
   const hintedAccount=uploadedHint&&hintFitsRows?hintAccount:null;
   if(hintedAccount&&hintedAccount.route===Number(route)&&hintedAccount.category_code===(Number(route)===2?(f.elements.category?.value||''):uploadedHint.category_code)&&(!a.some(x=>x.code===hintedAccount.code))&&(Number(route)!==1||inventoryAccountAllowed(hintedAccount.code,use,activity))&&(Number(route)!==1||hintedAccount.statement===(method.method==='Perpetual'?'Statement of financial position':'Profit or loss')))a.push(hintedAccount);
   const previous=firstRefresh?defaultCode:f.elements.account_code.value,preferred=a.some(x=>x.code===previous)?previous:a.length===1?a[0].code:'';
   f.elements.account_code.innerHTML=opts(a.map(x=>[x.code,x.code+' · '+x.name+(x.account_group?' · '+x.account_group:'')]),preferred,a.length?'Choose…':method.error?'Set up client stock method first':!(r.client_account_mappings||[]).length?'Set up client accounts first':'No approved client account covers every selected invoice date');
   const coverageHelp=$('#accountCoverageHelp'),accountSetupButton=$('#openClientAccounts'),hintCode=uploadedHint?.account_code,allCovered=!!hintCode&&hintFitsRows;
   const chosenAccount=a.find(account=>account.code===f.elements.account_code.value);
   if(coverageHelp)coverageHelp.textContent=chosenAccount?`ERP account checked: ${chosenAccount.code} · ${chosenAccount.name}. ${chosenAccount.account_group||'Account group not set'} · ${chosenAccount.statement||'Statement not set'}. ${chosenAccount.tax_note||''}`:!a.length&&hintCode&&hintAccount?`The uploaded account does not fit this inventory method, use or selected route. Review the client stock setup or map manually.`:!a.length&&one?.normalized?.mapping_suggestion_issue?one.normalized.mapping_suggestion_issue:!a.length&&hintCode&&!hintAccount?`TB item code ${hintCode} is not in the active ERP account list. Ask a Manager to correct the account setup.`:'';
   if(accountSetupButton)accountSetupButton.hidden=!(leader()&&openClientAccounts&&!a.length&&!!(hintCode||one?.normalized?.mapping_suggestion_issue));
   const accountSelector=$('#accountSelectorWrap');if(accountSelector)accountSelector.hidden=Number(route)===1&&!!method.error;
   const dependentFields=$('#inventoryDependentFields');if(dependentFields)dependentFields.hidden=!!method.error;
   const categorySetup=$('#stockCategorySetup');if(categorySetup)categorySetup.hidden=!!method.error||!aid;
   if(f.elements.stock_class){
    const prior=firstRefresh?draft?.stock_class||one?.review_details?.stock_class||'':f.elements.stock_class.value,choices=stockChoices(r,aid,use,one?[one]:[]),preferredCategory=choices.includes(prior)?prior:choices.length===1?choices[0]:'';
    f.elements.stock_class.innerHTML=opts(choices.map(x=>[x,x]),preferredCategory,choices.length?'Choose…':'No product categories configured');
    f.elements.stock_class.required=!!aid;
    const needsJob=purchaseJobRequired(use,f.elements.account_code.value,activity);
    f.elements.construction_job.closest('label').hidden=!needsJob;f.elements.construction_job.required=needsJob;f.elements.construction_job.disabled=!needsJob;
    const missingCategory=f.elements.stock_class.required&&!choices.length;
    const hasActivityPolicy=(r.policies||[]).some(x=>x.activity_id===aid),missingMethod=method.error?.startsWith('A Manager must configure the inventory method');
    const help=!(r.activities||[]).length?(leader()?'Set up the client activity once, then return to this map.':'Ask a Manager to set up the client activity.'):
     !aid?'Choose the activity that applies to these purchases.':missingMethod?(hasActivityPolicy&&me().category_code!=='PARTNER'?'Saved stock settings do not cover these invoice dates. Ask a Partner to update the dated settings.':'The stock method is missing for these invoice dates. Set it up once, then return to this map.'):
     method.error||(!a.length?'No account matches this stock type and invoice date. Ask a Manager to review the account setup.':`Client stock method: ${method.method}. Choose the matching product or material category.`);
    $('#inventoryMappingHelp').textContent=help+(choices.length||!aid?'':' '+(leader()?'Add the approved category below.':'Ask a Manager to add the missing category.'));
    const activityButton=$('#configureClientActivity');if(activityButton)activityButton.hidden=!(leader()&&!(r.activities||[]).length);
    const policyButton=$('#configureDatedPolicy');if(policyButton)policyButton.hidden=!(leader()&&aid&&missingMethod&&(!hasActivityPolicy||me().category_code==='PARTNER'));
    const suggestionBox=$('#stockCategorySuggestions');if(suggestionBox){const activityName=(r.activities||[]).find(x=>x.activity_id===aid)?.activity_name,suggestions=stockCategorySuggestions(activityName,use).filter(x=>!choices.some(existing=>existing.toLowerCase()===x.toLowerCase()));suggestionBox.hidden=!leader()||!suggestions.length;suggestionBox.innerHTML=suggestions.length?`<p class="muted">Suggested labels for ${esc(activityName||'this activity')} · add only those that match the client’s stock.</p><div class="actions">${suggestions.map(x=>`<button type="button" data-stock-suggestion="${esc(x)}">Add ${esc(x)}</button>`).join('')}</div>`:'';}
    $('#editForm button[type=submit]').disabled=!!method.error||!a.length||missingCategory;
   }
   firstRefresh=false;
  };
  if(f.elements.category){f.elements.category.required=true;f.elements.category.onchange=refresh;}
  if(f.elements.activity_id)f.elements.activity_id.onchange=refresh;
  f.elements.account_code.onchange=refresh;
  if(f.elements.inventory_use){f.elements.inventory_use.required=true;f.elements.inventory_use.onchange=refresh;}
  f.querySelectorAll('[data-purchase-route]').forEach(button=>button.onclick=()=>{
   drawer(list,pid,Number(button.dataset.purchaseRoute),snapshot,{activity_id:f.elements.activity_id?.value,narration:f.elements.narration.value});
  });
  refresh();
  if($('#openClientAccounts'))$('#openClientAccounts').onclick=async()=>{const clientId=d().projects.find(x=>x.project_id===pid)?.client_id;if(!clientId||!openClientAccounts){$('#editorNotice').textContent='Open the client record to manage its account approvals.';return;}const mapDraft=Object.fromEntries(new FormData(f));const returnToMap=async()=>{try{const fresh=await request({action:'workbook_rows',project_id:pid,...last});rowsData=fresh;let freshSnapshot=null;if(snapshot)freshSnapshot=await request({action:'v3_mapping_select',project_id:pid,search:last.search,mapping:last.mapping,dataset:last.dataset,vat_category:last.vat_category,...(snapshot.mapping_period?{mapping_period:snapshot.mapping_period}:{})});const current=list.map(row=>fresh.rows.find(x=>x.row_id===row.row_id)).filter(Boolean);drawer(freshSnapshot?[]:current,pid,route,freshSnapshot,mapDraft);}catch(error){notice(error.message,true);}};$('#editor').close();await openClientAccounts(clientId,{onReturn:returnToMap});};
  if($('#configureClientActivity'))$('#configureClientActivity').onclick=async()=>{const clientId=d().projects.find(x=>x.project_id===pid)?.client_id;if(!clientId){$('#editorNotice').textContent='Refresh the project before changing client setup.';return;}if(!openClientSettings){$('#editorNotice').textContent='Open the client setup page to add multiple dated activities and preview their impact.';return;}const mapDraft=Object.fromEntries(new FormData(f)),returnToMap=async()=>{try{const config=await request({action:'v3_project_read',project_id:pid});r.activities=config.activities;r.policies=config.policies;const refreshed=snapshot?await request({action:'v3_mapping_select',project_id:pid,search:last.search,mapping:last.mapping,dataset:last.dataset,vat_category:last.vat_category,...(snapshot.mapping_period?{mapping_period:snapshot.mapping_period}:{})}):null;drawer(snapshot?[]:list,pid,route,refreshed,mapDraft);}catch(error){notice(error.message,true);}};$('#editor').close();await openClientSettings(clientId,{onReturn:returnToMap});};
  if($('#configureDatedPolicy'))$('#configureDatedPolicy').onclick=async()=>{
   const clientId=d().projects.find(x=>x.project_id===pid)?.client_id;
   if(!clientId){$('#editorNotice').textContent='Refresh the project before changing client stock settings.';return;}
   if(!openClientSettings){$('#editorNotice').textContent='Open the client record to change stock settings.';return;}
   const mapDraft=Object.fromEntries(new FormData(f)),activityId=f.elements.activity_id?.value||'';
   const returnToMap=async saved=>{if(saved){const config=await request({action:'v3_project_read',project_id:pid});r.activities=config.activities;r.policies=config.policies;}const refreshed=snapshot?await request({action:'v3_mapping_select',project_id:pid,search:last.search,mapping:last.mapping,dataset:last.dataset,vat_category:last.vat_category,...(snapshot.mapping_period?{mapping_period:snapshot.mapping_period}:{})}):null;drawer(snapshot?[]:list,pid,route,refreshed,mapDraft);};
   $('#editor').close();await openClientSettings(clientId,{stockSetup:true,activityId,onReturn:returnToMap});
  };
  const addStockCategory=async(name,button,target)=>{const aid=f.elements.activity_id.value,use=f.elements.inventory_use.value;if(!name){target.textContent='Enter the product or material category name.';return;}if(!aid){target.textContent='Choose a business activity before adding an activity-specific category.';return;}button.disabled=true;try{const saved=await request({action:'accounting_stock_category_add',project_id:pid,activity_id:aid,inventory_use:use,stock_class:name});if($('#editForm')!==f)return;r.stock_categories=saved.stock_categories;refresh();if(f.elements.activity_id.value===aid&&f.elements.inventory_use.value===use){const found=[...f.elements.stock_class.options].find(o=>o.value.toLowerCase()===name.toLowerCase());if(found)f.elements.stock_class.value=found.value;}const input=$('#newStockCategory');if(input)input.value='';target.textContent='Category saved. It is now available in the dropdown.';}catch(error){target.textContent=error.message;}finally{button.disabled=false;}};
  if($('#saveStockCategory'))$('#saveStockCategory').onclick=e=>addStockCategory($('#newStockCategory').value.trim(),e.currentTarget,$('#stockCategoryNotice'));
  if($('#stockCategorySuggestions'))$('#stockCategorySuggestions').onclick=e=>{const button=e.target.closest('[data-stock-suggestion]');if(button)addStockCategory(button.dataset.stockSuggestion,button,$('#stockCategorySuggestions'));};
  if(Number(route)===3){f.elements.first_use_status.required=true;f.elements.first_use_status.onchange=()=>{f.elements.first_use_date.required=f.elements.first_use_status.value==='In use';f.elements.first_use_date.disabled=f.elements.first_use_status.value==='Not yet in use';};f.elements.first_use_status.onchange();}
 }
 function split(row,pid){const r=rowsData,vatMissing=row.normalized.vat==null,dates=mappingDates([row]),activities=(r.activities||[]).filter(a=>solePurchaseActivity([a],dates)),defaultActivity=activities.find(a=>a.activity_id===row.review_details?.activity_id)||solePurchaseActivity(activities,dates);
  const activityField=activities.length?select('activity_id','Purchase activity *',activities.map(a=>[a.activity_id,a.activity_name]),defaultActivity?.activity_id||'','Choose activity'):'';
  $('#editor').close();modal('Split invoice into allocations',form(`<p class="full">${esc(row.normalized.invoice)} · Original net ${money(row.normalized.amount)} · VAT ${vatMissing?'missing from source':money(row.normalized.vat)}. Allocate the original amounts once.</p>${activityField}<div id="allocationParts" class="full"></div><button type="button" id="addAllocation" class="full">+ Add allocation</button><p id="allocationBalance" class="full" role="status"></p><p class="muted full">The original remains as a control. Only allocation lines enter subsequent review and totals. Each line needs an independent tax decision.</p>`,'Save balanced allocations'),f=>{const parts=[...document.querySelectorAll('[data-allocation-part]')].map(el=>Object.fromEntries([...el.querySelectorAll('[data-part]')].map(x=>[x.dataset.part,x.dataset.part==='vat'&&vatMissing?null:x.value])));return request({action:'workbook_split',project_id:pid,row_id:row.row_id,revision:row.revision,activity_id:f.get('activity_id'),parts});},()=>imported(pid));
  const parts=$('#allocationParts'),submit=$('#editForm button[type=submit]'),activityFieldElement=$('#editForm').elements.activity_id;
  if(activityFieldElement)activityFieldElement.required=true;
  const currentActivity=()=>activities.find(a=>a.activity_id===activityFieldElement?.value);
  function setupAllocation(el,resetUse=false){
   const route=el.querySelector('[data-part=route]').value,account=el.querySelector('[data-part=account_code]'),use=el.querySelector('[data-part=inventory_use]'),activity=currentActivity(),inventory=route==='1';
   const suggestedUse=resetUse?purchaseInventoryDefault(r,activity?.activity_id):'';
   if(suggestedUse)use.value=suggestedUse;
   const config=inventory?{...r,policy:{inventory_method:inventoryMethod(r,activity?.activity_id,dates).method}}:r;
   const accounts=accountChoices(config,route,'',dates).filter(a=>!inventory||inventoryAccountAllowed(a.code,use.value,activity));
   account.innerHTML=opts(accounts.map(a=>[a.code,a.code+' · '+a.name]),account.value);
   use.disabled=!inventory;use.required=inventory;
   el.querySelector('[data-inventory]').hidden=!inventory;
   el.querySelector('[data-part=stock_class]').required=inventory&&use.value==='Construction raw materials';
   el.querySelector('[data-asset]').hidden=route!=='3';
   el.querySelector('[data-part=asset_details]').required=route==='3';
   el.querySelector('[data-part=first_use_status]').required=route==='3';
   el.querySelector('[data-part=first_use_date]').required=route==='3'&&el.querySelector('[data-part=first_use_status]').value==='In use';
   updateJob(el);
  }
  function updateJob(el){
   const required=el.querySelector('[data-part=route]').value==='1'&&purchaseJobRequired(el.querySelector('[data-part=inventory_use]').value,el.querySelector('[data-part=account_code]').value,currentActivity());
   const input=el.querySelector('[data-part=construction_job]');
   input.disabled=!required;input.required=required;el.querySelector('[data-job]').hidden=!required;
  }
  if(activityFieldElement)activityFieldElement.onchange=()=>[...parts.children].forEach(el=>setupAllocation(el,true));
  function balance(){const list=[...parts.children],net=list.reduce((s,e)=>s+Number(e.querySelector('[data-part=amount]').value||0),0),vat=list.reduce((s,e)=>s+Number(e.querySelector('[data-part=vat]').value||0),0);$('#allocationBalance').textContent=`Remaining net ${money(Number(row.normalized.amount)-net)} · ${vatMissing?'VAT missing from source':'Remaining VAT '+money(Number(row.normalized.vat)-vat)}`;submit.disabled=list.length<2||Math.round(net*100)!==Math.round(Number(row.normalized.amount)*100)||Math.round(vat*100)!==Math.round(Number(row.normalized.vat||0)*100);}
  function add(){const el=document.createElement('fieldset');el.dataset.allocationPart='';el.innerHTML=`<legend>Allocation ${parts.children.length+1}</legend><label>Route<select data-part="route" required>${opts([[1,'Inventory'],[2,'Expenditure'],[3,'PPE / capital asset']])}</select></label><label>Detailed account<select data-part="account_code" required></select></label><div data-inventory hidden><label>Inventory use<select data-part="inventory_use">${opts(["Goods for resale","Construction raw materials","Other inventory"].map(x=>[x,x]),"Goods for resale")}</select></label><label>Product / material category<input data-part="stock_class" maxlength="100"></label><label data-job hidden>Construction job reference<input data-part="construction_job" maxlength="200"></label></div><label>Net amount KES<input data-part="amount" type="number" step="0.01" required></label><label>VAT KES<input data-part="vat" type="number" step="0.01" ${vatMissing?'readonly placeholder="Missing from source"':'value="0" required'}></label><label>Narration<input data-part="narration" maxlength="1000" required></label><div data-asset hidden><label>Asset description / use<input data-part="asset_details" maxlength="1000"></label><label>First-use status<select data-part="first_use_status">${opts([['In use','In use'],['Not yet in use','Not yet in use']])}</select></label><label>First date in use<input data-part="first_use_date" type="date" max="${today()}"></label></div><button type="button" data-remove>Remove allocation</button>`;
   el.querySelector('[data-part=route]').onchange=()=>setupAllocation(el,true);
   el.querySelector('[data-part=inventory_use]').onchange=()=>setupAllocation(el);
   el.querySelector('[data-part=account_code]').onchange=()=>updateJob(el);
   el.querySelector('[data-part=first_use_status]').onchange=e=>{el.querySelector('[data-part=first_use_date]').required=e.target.value==='In use';};
   el.querySelector('[data-remove]').onclick=()=>{el.remove();balance();};
   el.oninput=balance;parts.append(el);setupAllocation(el);balance();
  }
  $('#addAllocation').onclick=add;add();add();
 }
 async function policy(pid){const r=await request({action:'accounting_read',project_id:pid});if($('#editor').open)$('#editor').close();modal('Client inventory accounting method',form(select('inventory_method','Inventory method *',['Periodic','Perpetual'],r.policy?.inventory_method)+area('notes','Client policy and supporting reference *',r.policy?.notes||'')+'<p class="muted full">Perpetual purchase classification uses inventory assets. Periodic classification uses purchase accounts. Existing approved snapshots remain unchanged.</p>'),f=>request({action:'accounting_policy_save',project_id:pid,revision:r.policy?.revision,...Object.fromEntries(f)}));$('#editForm').elements.inventory_method.required=true;$('#editForm').elements.notes.required=true;}
 function appliesTo(a){const e=a.entity_types?.length?a.entity_types.join(', '):'All entity types',i=a.industry_packs?.length?a.industry_packs.join(', '):'Core (every client)';return `${e} · ${i}`;}
let catalogContext={code:'',options:{}};
async function catalog(code='',options={}){const {onBack}=options;catalogContext={code,options};const r=await request({action:'accounting_catalog'});if($('#editor').open)$('#editor').close();modal('Chart of accounts · TB code checker',`<p>${r.accounts.length} accounts · Master baseline COA-2026-10-24 with industry additions COA-2026-11-04-IND. Search by item or expense name (for example fuel, diesel or laptop), code, entity type or industry. Each match shows the <b>routing code</b> (upload column M) and the <b>TB code</b> (upload column N) to use together. Account activation does not approve tax treatment, and a client's own Partner-approved routing map still decides what is mapped.</p><label class="full">Search by item name or code<input id="accountCatalogSearch" type="search" value="${esc(code)}" placeholder="Item or expense name, for example fuel" autocomplete="off"></label><p class="muted" id="accountCatalogNote" aria-live="polite"></p>${leader()?btn('account-new','+ Draft account'):''}<div id="accountCatalogRows">${table(['TB code','Account','Routing code','Route / statement','Applies to','Status'],r.accounts.map(a=>{const rc=routingCodeOf(a);return [`<span data-account-code="${esc(a.code)}"><b>${esc(a.code)}</b></span>`,esc(a.name)+`<small>${esc(a.account_group||'')}</small>`,rc?`<b>${esc(rc)}</b>`:`<small>${esc(a.category_code)} · not used on uploads</small>`,esc(a.route?routeName(a.route):a.account_group)+`<small>${esc(a.statement)}</small>`,esc(appliesTo(a).split(' · ')[0])+`<small>${esc(appliesTo(a).split(' · ')[1])}</small>`,a.is_legacy?'Legacy — migration only':a.status==='Draft'&&me().category_code==='PARTNER'?btn('account-approve','Approve account',a.code,`data-revision="${a.revision}"`):esc(a.status)];}))}</div>`,null,null,{onBack,backLabel:onBack?'Return to Quick review':'Return to list'});const search=$('#accountCatalogSearch');if(search){const body=$('#accountCatalogRows')?.querySelector('tbody'),rows=new Map([...(body?.querySelectorAll('tr')||[])].map(row=>[row.querySelector('[data-account-code]')?.dataset.accountCode,row]));const filter=()=>{const q=search.value.trim(),note=$('#accountCatalogNote');if(!q){[...rows.values()].forEach(row=>{row.hidden=false;body.append(row);});if(note)note.textContent='';return;}const hits=itemCodeSearch(r.accounts,q);const keep=new Set(hits.map(h=>h.tb_code));rows.forEach((row,c)=>{row.hidden=!keep.has(c);});hits.forEach(h=>{const row=rows.get(h.tb_code);if(row)body.append(row);});if(note)note.textContent=searchNote(q,hits.length)+(hits[0]?.usable?` · Best match: routing code ${hits[0].routing_code}, TB code ${hits[0].tb_code} (${hits[0].account.name})`:'');};search.oninput=filter;filter();}}
 async function preview(pid){const r=await request({action:'accounting_preview',project_id:pid});if($('#editor').open)$('#editor').close();modal('Purchase accounting preview',`<p class="info">${esc(r.label)}</p><p>Debit ${money(r.debit)} · Credit ${money(r.credit)}</p>${r.issues.length?`<p class="missing">${esc(r.issues.join('; '))}</p>`:''}${table(['Reference','Source row','Account','Debit','Credit'],r.lines.map(x=>[esc(x.reference),x.source_row,esc(x.account_code),money(x.debit),money(x.credit)]))}`);}
 async function reconciliations(pid){const r=await request({action:'accounting_read',project_id:pid});if($('#editor').open)$('#editor').close();modal('Sales and bank reconciliation',`<p>${esc(projectName(pid))}</p><p>Weekly month-to-date reviews are provisional snapshots. Monthly reviews support the VAT approval gate. A source benchmark never creates a sale.</p>${btn('recon-new','+ New weekly / monthly review',pid)}${table(['Review','Period','Status','Preparer','Action'],r.reconciliations.map(c=>[esc(c.review_type),shortDate(c.starts_on)+' – '+shortDate(c.ends_on),esc(c.status),esc(d().staff.find(x=>x.staff_id===c.prepared_by)?.full_name||'Assigned preparer'),btn('recon-open','Open',c.reconciliation_id,`data-project="${pid}"`)]))}`);}
 async function reconOpen(pid,id){const r=await request({action:'sales_recon_read',project_id:pid,reconciliation_id:id}),c=r.record,x=r.result;reconData={pid,...r};if($('#editor').open)$('#editor').close();const edit=['Draft','Returned'].includes(c.status)&&c.prepared_by===me().staff_id;
  modal(`${c.review_type} sales review`,`${c.review_type==='Weekly'?'<p class="info">PROVISIONAL month-to-date review. Weekly approval is not monthly filing approval.</p>':''}<p>${esc(projectName(pid))} · ${shortDate(c.starts_on)} – ${shortDate(c.ends_on)} · <b>${esc(c.status)}</b></p>${table(['Source','Net KES','VAT KES','Gross KES'],[['eTIMS / supported sales register',money(x.etims.net),money(x.etims.vat),money(x.etims.gross)],['POS / Z-report comparator',money(x.pos.net),money(x.pos.vat),money(x.pos.gross)],['Bank receipts','','',x.bank_status==='Bank pending'?'Bank pending':money(x.bank_deposits)]])}<p>Higher-gross benchmark (${esc(x.benchmark_source)}) ${money(x.benchmark_gross)} · Adjusted receipts ${x.bank_status==='Bank pending'?'Not reconciled':money(x.adjusted_gross_receipts)} · Difference ${x.bank_status==='Bank pending'?'Not supplied':money(x.residual_gross)} · eTIMS / POS difference ${money(x.source_difference_gross)}</p><p class="muted">${esc(x.statement)}</p>${x.issues.length?`<ul class="missing">${x.issues.map(i=>`<li>${esc(i)}</li>`).join('')}</ul>`:'<p class="mapping-badge inventory">Reconciliation controls complete</p>'}${table(['Adjustment','Amount KES','Reference','Evidence / note'],(x.allocations||[]).map(a=>[esc(a.category),money(a.amount),esc(a.reference),esc(a.note)]))}<p><b>Source explanation</b> ${esc(x.source_explanation||'')}</p><p><b>POS not applicable</b> ${esc(x.pos_not_applicable_reason||'')}</p><p><b>Conclusion</b> ${esc(x.conclusion||'')}</p>${c.review_note?`<p><b>Reviewer note</b> ${esc(c.review_note)}</p>`:''}<p>Retained submission versions: ${r.versions.length}</p><div class="actions">${edit?btn('recon-edit','Edit reconciliation',id)+btn('recon-submit','Submit for review',id,x.issues.length?'disabled':''):''}${c.status==='Submitted'&&reviewer()&&c.prepared_by!==me().staff_id?btn('recon-review','Review / return',id):''}${canWithdraw(c,me().staff_id)?withdrawButton('sales_recon',c.reconciliation_id||id,c.revision,esc):''}<button type="button" data-v3="bank" data-id="${id}" data-project="${pid}">Bank pending / supplements</button>${btn('recon-back','Back to reviews',pid)}</div>`);
 }
 function reconEdit(){const {pid,record:c}=reconData,p=c.inputs||{};$('#editor').close();modal('Prepare sales and bank reconciliation',form(area('source_explanation','eTIMS / POS difference and corrective source references',p.source_explanation||'')+area('pos_not_applicable_reason','Reason POS is not applicable if no POS source',p.pos_not_applicable_reason||'')+`<h3 class="full">Banking bridge adjustments</h3><p class="muted full">Bank deposits are imported gross receipts. Record non-sales only here, once. Supported corrections to sales must be uploaded as source transactions and reviewed separately.</p><div id="bridgeLines" class="full"></div><button type="button" id="addBridge" class="full">+ Add adjustment</button>`+area('conclusion','Reconciliation conclusion *',p.conclusion||''),'Save reconciliation'),f=>{const allocations=[...document.querySelectorAll('[data-bridge-line]')].map(el=>Object.fromEntries([...el.querySelectorAll('[data-bridge]')].map(x=>[x.dataset.bridge,x.value])));return request({action:'sales_recon_save',project_id:pid,reconciliation_id:c.reconciliation_id,revision:c.revision,inputs:{...Object.fromEntries(f),allocations}});},()=>reconOpen(pid,c.reconciliation_id));$('#editForm').elements.conclusion.required=true;
  function add(v={}){const el=document.createElement('fieldset');el.dataset.bridgeLine='';const docs=d().documents.filter(x=>x.project_id===pid);el.innerHTML=`<label>Adjustment category<select data-bridge="category" required>${opts(['Non-sales receipt','Prior debtor collection','Current credit sales','Cash not banked','Settlement fee','Timing into bank','Timing out of bank','Other supported adjustment'].map(x=>[x,x]),v.category)}</select></label><label>Amount KES<input data-bridge="amount" type="number" step="0.01" min="0.01" required value="${esc(v.amount||'')}"></label><label>Unique receipt / adjustment reference<input data-bridge="reference" maxlength="200" required value="${esc(v.reference||'')}"></label><label>Project evidence<select data-bridge="evidence_id" required>${opts(docs.map(x=>[x.document_id,x.file_name]),v.evidence_id)}</select></label><label>Explanation<textarea data-bridge="note" maxlength="2000" required>${esc(v.note||'')}</textarea></label><button type="button" data-remove>Remove adjustment</button>`;el.querySelector('[data-remove]').onclick=()=>el.remove();$('#bridgeLines').append(el);};$('#addBridge').onclick=()=>add();(p.allocations||[]).forEach(add);
 }
 document.addEventListener('close',e=>{if(e.target.id==='editor'&&!e.target.open)e.target.classList.remove('accounting-drawer');},true);
 bindWithdraw(ctx,['sales_recon'],async(kind,id)=>{await reconOpen(reconData.pid,id);});
 document.addEventListener('click',async e=>{const b=e.target.closest('[data-accounting]');if(!b)return;b.disabled=true;try{const id=b.dataset.id,a=b.dataset.accounting,pid=last.project;
  if(a==='mapping-runs'){const {runs}=await request({action:'workbook_mapping_runs',project_id:id});modal('Mapping runs · '+projectName(id),mappingRunsView(runs,{esc}));return;}
  if(a==='apply-approved-purchases'){applyApprovedPurchaseMappings(id);return;}
  if(a==='select-matching'){allSelection=await request({action:'v3_mapping_select',project_id:id,search:last.search,mapping:last.mapping,dataset:last.dataset,vat_category:last.vat_category});$('#purchaseBar').hidden=false;$('#purchaseSelection').textContent=`All ${allSelection.count} matching rows · Net ${money(allSelection.net)} · VAT ${money(allSelection.vat)} · Gross ${money(allSelection.net+allSelection.vat)}`;}
  if(a==='non-etims-bases'){const back=id||pid;await nonEtims.adminBases(()=>imported(back));return;}
  if(a==='routing-map'){const clientId=d().projects.find(x=>x.project_id===pid)?.client_id;if(!clientId)throw Error('Open the client record first.');await routingMap.open(clientId);return;}
  if(a==='catalog')await catalog();if(a==='policy')await policy(id);if(a==='client-policy'){const clientId=d().projects.find(x=>x.project_id===pid)?.client_id;if(!clientId||!openClientSettings)throw Error('Open the client record to manage its stock policy.');await openClientSettings(clientId);}if(a==='client-accounts'){const clientId=d().projects.find(x=>x.project_id===pid)?.client_id;if(!clientId||!openClientAccounts)throw Error('Open the client record to manage account approvals.');$('#editor').close();await openClientAccounts(clientId,{onReturn:()=>imported(pid)});}if(a==='preview')await preview(id);if(a==='reconciliations'||a==='recon-back')await reconciliations(id);
  if(a==='bulk-decision'){
   if(allSelection)throw Error('Select specific rows on this page to confirm a review decision.');
   ctx.reviewImportRows($('#editorBody')._selected||[],()=>imported(pid));
   return;
  }
  if(a==='stock-category-new'){if(leader())addStandaloneStockCategory(id,rowsData,()=>imported(pid));return;}
  if(a==='client-stock-category'&&leader()){
   const project=d().projects.find(x=>x.client_id===id&&!['Archived','Cancelled'].includes(x.status));
   if(!project)throw Error('An available project is needed to save stock categories for this client.');
   const config=await request({action:'v3_project_read',project_id:project.project_id});
   addStandaloneStockCategory(project.project_id,config);
   return;
  }
  if(a==='rows-prev'||a==='rows-next'){await imported(id,{offset:Math.max(0,last.offset+(a==='rows-next'?100:-100))});}
  if(a==='source'){
   const row=rowsData.rows.find(x=>x.row_id===id),n=row.normalized,c=n.vat_correction;
   const eligible=leader()&&row.dataset==='Purchases'&&!row.parent_row_id&&!row.is_split_parent&&Number(n.amount)<0&&n.vat==null;
   $('#editor').close();modal('Original workbook values',`<p>${esc(row.sheet_name)} · Excel row ${row.source_row}${row.parent_row_id?' · Allocation of original source':''}</p>${c?`<p>VAT correction ${money(n.vat)} · ${esc(c.reference)} · source row ${esc(c.source_row)}</p>`:''}${table(['Workbook field','Original value'],Object.entries(row.raw_values).map(([k,v])=>[esc(k),esc(typeof v==='object'?JSON.stringify(v):v)]))}${eligible?btn('credit-vat-correct','Fill missing credit VAT',row.row_id):''}${priorEligible(row)?btn('prior-period','Record as prior-period voucher',row.row_id):''}${leader()?btn('prior-period-list','Prior-period adjustments',pid):''}${btn('rows-back','Back to purchases',pid)}`);
  }
  if(a==='prior-period'){
   const row=rowsData.rows.find(x=>x.row_id===id);$('#editor').close();
   modal('Record as prior-period voucher',form(`<p class="full">Voucher ${esc(row.normalized.invoice)} · original invoice ${esc(row.normalized.original_invoice||'')} dated ${esc(row.normalized.original_invoice_date||'')}</p><p class="full">This voucher relates to a period before the opening balances. It will not be mapped or posted in the current year and will not change the current month's VAT return. A different Manager or Partner must approve it.</p>`+select('treatment','What does the opening trial balance already show? *',[['ALREADY_IN_OPENING_TB','Everything is already in the opening TB: post nothing'],['ADJUST_OPENING_VAT','The opening VAT brought forward must change']])+select('direction','If VAT changes: direction',[['REDUCE_CREDIT_BF','Reduces VAT credit brought forward (increases payable)'],['INCREASE_CREDIT_BF','Increases VAT credit brought forward (reduces payable)']])+field('vat_amount','If VAT changes: VAT on the voucher (positive KES)','','number','min="0.01" step="0.01"')+select('net_in_opening_tb','Net amount already in the opening TB? *',[['yes','Yes'],['no','No: the opening balances need a Partner correction first']])+area('reason','Reason and evidence reference *'),'Save for independent review'),f=>request({action:'workbook_prior_period_propose',row_id:row.row_id,revision:row.revision,treatment:f.get('treatment'),direction:f.get('treatment')==='ADJUST_OPENING_VAT'?f.get('direction'):null,vat_amount:f.get('treatment')==='ADJUST_OPENING_VAT'?Number(f.get('vat_amount')):null,net_in_opening_tb:f.get('net_in_opening_tb')==='yes',reason:f.get('reason')}),()=>{notice('Saved for independent review');return imported(pid);});
  }
  if(a==='credit-note-list')await creditNoteList(id);
  if(a==='credit-note-search')await creditNoteList(id,null,$('#creditNoteSearch').value.trim());
  if(a==='credit-note-first')await creditNoteList(id,null,creditNotes.search);
  if(a==='credit-note-next')await creditNoteList(id,creditNotes.next,creditNotes.search);
  if(a==='credit-note-open'){const item=creditNotes.items.find(i=>i.row_id===id);if(item)openCreditNote(item);}
  if(a==='etims-differences')await etimsDifferences(id);
  if(a==='etims-next'&&etimsQueue.next)await etimsDifferences(id,etimsQueue.next);
  if(a==='etims-review'){
   const item=etimsQueue.items.find(x=>String(x.difference_id)===id),{project,before}=etimsQueue;
   if(!item)throw Error('Reopen the eTIMS comparison list.');
   modal('Review eTIMS difference',form(`<p class="full">${esc(item.reference)} · ${esc(item.invoice_ref)}</p>`+
    select('decision','Decision *',['Confirmed difference','Already in filed return','Dismissed'])+
    field('filed_reference','Filed return and line (required if already filed)','','text','maxlength="500"')+
    area('note','Review basis *'),'Save review'),
    f=>request({action:'workbook_etims_review',difference_id:id,...Object.fromEntries(f)}),
    ()=>etimsDifferences(project,before),{refreshWorkspace:false});
  }
  if(a==='prior-period-list'){
   await priorPeriodList(id);
  }
  if(a==='pp-replace'){
   const item=priorItems.find(i=>i.adjustment_id===id);
   if(!item)throw Error('Reopen the prior-period adjustments list.');
   const {draft}=await request({action:'form_draft_read',form_kind:'prior_period_replacement',subject_key:id});
   openReplacement(pid,item,draft);
  }
  if(a==='pp-bulk'){
   const c=await request({action:'workbook_prior_period_candidates',project_id:id});$('#editor').close();
   modal('Record all as prior-period',form(`<p class="full">${c.count} credits (net ${money(c.net)}) will be recorded as already in the opening trial balance. Any current mapping is removed first, and they stay out of this year's purchases. A different Manager or Partner must approve them. All are saved together or none are.</p>`+area('reason','Reason and evidence reference *'),`Record ${c.count} credits`),f=>request({action:'workbook_prior_period_bulk_propose',project_id:id,expected_count:c.count,reason:f.get('reason')}),r=>{notice(`${r.proposed} recorded for independent review`);return imported(pid);});
  }
  if(a==='pp-bulk-approve'||a==='pp-bulk-reject'){
   const approve=a==='pp-bulk-approve',c=await request({action:'workbook_prior_period_candidates',project_id:id});$('#editor').close();
   modal(approve?'Approve all prior-period adjustments':'Reject all prior-period adjustments',form(`<p class="full">${c.awaiting_my_decision} adjustments recorded by someone else will be ${approve?'approved':'rejected'} together.</p>`+area('reason','Reason (at least 10 characters) *'),approve?'Approve all':'Reject all'),f=>request({action:'workbook_prior_period_bulk_decide',project_id:id,decision:approve?'APPROVED':'REJECTED',expected_count:c.awaiting_my_decision,reason:f.get('reason')}),r=>{notice(`${r.decided} ${approve?'approved':'rejected'}`);return imported(pid);});
  }
  if(a==='pp-approve'||a==='pp-reject'){
   const approve=a==='pp-approve',item=priorItems.find(i=>i.adjustment_id===id);$('#editor').close();
   const details=item?.replaces_adjustment_id?`<div class="full"><p>Voucher ${esc(item.voucher_ref)}</p>${replacementDetails(item)}<p>${esc(item.reason)}</p></div>`:'';
   modal(approve?'Approve prior-period adjustment':'Reject prior-period adjustment',form(details+area('reason','Reason (at least 10 characters) *'),approve?'Approve':'Reject'),f=>request({action:'workbook_prior_period_decide',adjustment_id:id,decision:approve?'APPROVED':'REJECTED',reason:f.get('reason')}),()=>{notice(approve?'Approved':'Rejected');return priorPeriodList(pid);});
  }
  if(a==='credit-vat-correct'){
   const row=rowsData.rows.find(x=>x.row_id===id);$('#editor').close();
   modal('Fill missing credit VAT',form(`<p class="full">Credit ${esc(row.normalized.invoice)} · original invoice ${esc(row.normalized.original_invoice||'')}</p><p class="full">Enter the retained iTax document reference and its worksheet row. Nexus checks the credit and original invoice details before saving the VAT for independent review.</p>`+field('source_reference','iTax document reference *','','text','required')+field('source_row','iTax worksheet row *','','number','required min="2" max="10001" step="1"'),'Save VAT for review'),f=>request({action:'workbook_credit_vat_correct',row_id:row.row_id,revision:row.revision,source_reference:f.get('source_reference'),source_row:Number(f.get('source_row'))}),result=>notice(`VAT saved for independent review · ${result.audit_reference}`));
  }
  if(a==='undo'){const row=rowsData.rows.find(x=>x.row_id===id);await request({action:'workbook_mapping_undo',project_id:pid,row_id:id,revision:row.revision});await imported(pid);}
  if(a==='rows-back')await imported(id);if(a==='map'){const row=rowsData.rows.find(x=>x.row_id===id);drawer([row],pid,row.route||row.normalized?.mapping_suggestion?.route||(row.dataset==='Purchases'?purchaseActivityDefault(solePurchaseActivity(rowsData.activities||[],mappingDates([row])))?.route:0)||2);}if(a==='setup-upload')await setupUpload(id);else if(a==='upload-summary')await uploadSummary(id);else if(a==='bulk-codes')await mapByCodes(id);else if(a==='map-suggested')await mapSuggested(id);else if(a==='supplier-rules')await supplierRules(id);else if(a==='bulk-unmap')removeAutoMapping(id);else if(a==='bulk-wht')await withholdForm(id);else if(a.startsWith('bulk-')){const list=$('#editorBody')._selected||[];if(!list.length&&!allSelection)throw Error('Select rows first.');drawer(list,id,Number(a.slice(-1)),allSelection);}if(a==='split')split(rowsData.rows.find(x=>x.row_id===id),pid);
  if(a==='account-new'){ $('#editor').close();modal('Draft a new account',form(field('code','Five-digit account code *','','text','required pattern="[0-9]{5}"')+field('name','Account name *','','text','required maxlength="160"')+select('route','Route *',[[1,'Inventory'],[2,'Expenditure'],[3,'Capital asset']])+field('category_code','Category code STOCK EXP01 to EXP09 or PPE selector *','','text','required')+select('statement','Statement *',['Statement of financial position','Profit or loss'])+area('notes','Reason and reporting mapping *')),f=>request({action:'accounting_account_add',...Object.fromEntries(f)}),catalog);}
  if(a==='account-approve'){await request({action:'accounting_account_approve',code:id,revision:b.dataset.revision});await catalog(catalogContext.code,catalogContext.options);}
  if(a==='recon-new'){if($('#editor').open)$('#editor').close();const now=new Date(today()+'T00:00:00Z'),end=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),0)).toISOString().slice(0,10);modal('Create sales review',form(select('review_type','Review type',['Monthly','Weekly'],'Monthly')+field('starts_on','Period start *',end.slice(0,8)+'01','date','required')+field('ends_on','Period end or weekly cutoff *',end,'date','required')) ,f=>request({action:'sales_recon_create',project_id:id,...Object.fromEntries(f)}),r=>reconOpen(id,r.reconciliation_id));}
  if(a==='recon-open')await reconOpen(b.dataset.project,id);if(a==='recon-edit')reconEdit();
  if(a==='recon-submit'){const c=reconData.record;await request({action:'sales_recon_submit',project_id:reconData.pid,reconciliation_id:id,revision:c.revision});await reconOpen(reconData.pid,id);}
  if(a==='recon-review'){const {pid,record:c}=reconData;$('#editor').close();modal('Review sales reconciliation',form(select('status','Decision',['Locked','Returned'],'Locked')+area('review_note','Review conclusion or return reason *')),f=>request({action:'sales_recon_review',project_id:pid,reconciliation_id:id,revision:c.revision,...Object.fromEntries(f)}),()=>reconOpen(pid,id));$('#editForm').elements.review_note.required=true;}
 }catch(err){if($('#editor').open)$('#editorNotice').textContent=err.message;else notice(err.message,true);}finally{b.disabled=false;}});
 return {imported,reconciliations,catalog,resumeMappingDraft,resumePriorPeriodDraft};
}
