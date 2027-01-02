import {stockCategoryOptions} from './stock-category-options.ts';
import {assertSupportedPeriod} from './supported-period.ts';
import {autoMapRows} from './auto-map.ts';
import {suggestionsFor,groupSuggestions} from './purchase-history.ts';
import {chartCatalogue} from './client-chart.ts';
import {statementBank,bankRegister} from './bank-accounts.ts';
import {applyBankRules} from './bank-lines.ts';
import {reconcileStatement} from './bank-statement.mjs';
import {detectImportProfile,profilePurchase} from './import-profiles.mjs';
import {assertTemplateClient,assertReadFirstClient,importEntry,importWithoutPin,sameImport,purchaseUploadProfile,purchaseUploadRows,purchaseUploadHeaders,purchaseUploadRates,purchaseDisplayValues,purchasePendingMatch,purchaseUploadId,purchaseReference,purchaseLineRate,purchaseDifferentRate,purchaseSamePeriod,purchaseMonthOf,validatedPurchaseRows,purchaseUploadSummary,importRowRange} from './purchase-upload.mjs';
import {pendingPurchases} from './purchase-pending.ts';
import {compareEtimsPurchases,etimsReviewAction} from './etims-comparison.ts';
import {creditNoteReviewAction} from './credit-note-review.ts';
import {readSourceSheet} from './source-reader.mjs';
import categories from './purchase-categories.json' with {type:'json'};
import {fail,text,uuid,choice,date,revision} from './validation.mjs';
import {checkWorkbookZip,importMap,normalizeImport} from './workspace-rules.mjs';
import {detectTemplate,sheetValues,templateRow,normalizeTemplate,rowWarnings,workbookCategories,legalCategories} from './workbook-templates.mjs';
const allCategories=[...workbookCategories,...categories.filter(c=>c.kind==='Purchase')];
const one=(r:any[])=>{if(!r.length)fail(403,'Document or project unavailable.');return r[0];};
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const invoiceRef=(value:any)=>purchaseReference(value).toUpperCase();
const invoiceIdentity=(row:any)=>JSON.stringify([String(row.party_pin||'').trim().toUpperCase(),invoiceRef(row.invoice)]);
const purchaseFacts=(row:any)=>JSON.stringify([row.date,row.amount,row.vat,invoiceRef(row.original_invoice),row.original_invoice_date||null]);
function samePurchase(left:any,right:any){
 if(purchaseFacts(left)!==purchaseFacts(right))return false;
 if(left.return_month&&right.return_month&&left.return_month!==right.return_month)return false;
 return !purchaseUploadRates.includes(left.vat_category)||!purchaseUploadRates.includes(right.vat_category)||left.vat_category===right.vat_category;
}
export async function matchingPurchases(tx:any,clientId:string,references:any[],includeCosts=false){
 const refs=[...new Set(references.map(invoiceRef).filter(Boolean))],rows:any[]=[];
 for(let i=0;i<refs.length;i+=500)rows.push(...await tx`select r.row_id,r.normalized,b.period_start from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id)
  where r.client_id=${clientId} and (r.dataset='Purchases' or (${includeCosts} and r.dataset in ('Expenditure','Non-eTIMS'))) and r.parent_row_id is null and b.archived_at is null
  and upper(ltrim(r.normalized->>'invoice','|'))=any(${tx.array(refs.slice(i,i+500))}::text[])`);
 return rows.map(r=>({...r.normalized,_period_start:r.period_start,_row_id:r.row_id}));
}
const priorRule=async(tx:any,pid:string,pin:string|null)=>tx`select l.row_id,l.source_row,l.net_amount from erp_private.purchase_ledger_items l
  where l.project_id=${pid} and l.credit_link_status='No matching invoice' and l.prior_period_status is null and l.original_invoice_date is not null
   and l.original_invoice_date<(select j.journal_date from erp_private.ledger_journals j where j.project_id=${pid} and j.kind='Opening' and j.status in ('Draft','Submitted','Posted') order by j.created_at desc limit 1)
   and (${pin}::text is null or upper(l.supplier_pin)=${pin}::text) order by l.source_row limit 501`;
export async function workbookAction(tx:any,a:any,p:any,storage:any):Promise<any>{
 if(!String(p.action).startsWith('workbook_'))return undefined;
 if(a.category_code==='INTERN')fail(403,'A staff preparer must import and map working papers.');
 if(['workbook_credit_note_list','workbook_credit_note_record'].includes(p.action))return creditNoteReviewAction(tx,p);
 if(p.action==='workbook_etims_differences'||p.action==='workbook_etims_review')return etimsReviewAction(tx,p);
 if(p.action==='workbook_credit_vat_correct'){
  const sourceRow=Number(p.source_row);
  if(!Number.isInteger(sourceRow)||sourceRow<2||sourceRow>10001)fail(400,'Enter the source worksheet row number.');
  return (await tx`select erp_private.correct_purchase_credit_vat(${uuid(p.row_id)}::uuid,${revision(p.revision)}::bigint,${text(p.source_reference,40)}::text,${sourceRow}::integer) result`)[0].result;
 }
 if(p.action==='workbook_prior_period_propose'){
  const treatment=choice(p.treatment,['ALREADY_IN_OPENING_TB','ADJUST_OPENING_VAT']),adjust=treatment==='ADJUST_OPENING_VAT';
  const vat=adjust?Number(p.vat_amount):null;
  if(adjust&&(!Number.isFinite(vat)||vat<=0||Math.round(vat*100)!==vat*100))fail(400,'Enter the VAT on the voucher as a positive amount with at most two decimals.');
  const direction=adjust?choice(p.direction,['REDUCE_CREDIT_BF','INCREASE_CREDIT_BF']):null;
  if(p.net_in_opening_tb!==true)fail(400,'Confirm that the net amount is already in the opening trial balance. If it is not, the opening balances need a Partner correction first.');
  const evidence=p.evidence_document_id?uuid(p.evidence_document_id):null;
  return (await tx`select erp_private.propose_prior_period_adjustment(${uuid(p.row_id)}::uuid,${revision(p.revision)}::bigint,${treatment}::text,${direction}::text,${vat}::numeric,${true}::boolean,${text(p.reason,500)}::text,${evidence}::uuid) result`)[0].result;
 }
 if(p.action==='workbook_prior_period_decide'){
  const decision=choice(p.decision,['APPROVED','REJECTED']);
  return (await tx`select erp_private.decide_prior_period_adjustment(${uuid(p.adjustment_id)}::uuid,${decision}::text,${text(p.reason,500)}::text) result`)[0].result;
 }
 if(p.action==='workbook_prior_period_replace'){
  const entitlement=date(p.entitlement_date);
  if(!entitlement||typeof p.net_in_opening_tb!=='boolean')fail(400,'Confirm the entitlement date and whether the net credit is in the opening trial balance.');
  const ledgerRef=text(p.closing_ledger_reference,500);
  if(ledgerRef.length<3)fail(400,'Enter the confirmed ledger entry or reconciliation line.');
  const references=p.opening_tb_reference
   ? text(`Opening TB reviewed: ${text(p.opening_tb_reference,150)} | Ledger entry: ${ledgerRef}`,500)
   : ledgerRef;
  return (await tx`select erp_private.propose_prior_period_replacement(${uuid(p.adjustment_id)}::uuid,
   ${entitlement}::date,${text(p.entitlement_reference,500)}::text,${references}::text,
   ${text(p.filed_vat_reference,500)}::text,${p.net_in_opening_tb}::boolean,${text(p.reason,500)}::text) result`)[0].result;
 }
 if(p.action==='workbook_prior_period_candidates'){
  const pid=uuid(p.project_id);one(await tx`select project_id from erp_private.projects where project_id=${pid}`);
  const pin=p.supplier_pin?text(p.supplier_pin,20).toUpperCase():null,rows=await priorRule(tx,pid,pin);
  const proposed=(await tx`select count(*)::int n from erp_private.prior_period_adjustments where project_id=${pid}
   and status='PROPOSED' and replaces_adjustment_id is null and proposed_by<>${a.staff_id}`)[0].n;
  return {count:rows.length,net:rows.reduce((t:number,r:any)=>t+Number(r.net_amount||0),0),awaiting_my_decision:proposed};
 }
 if(p.action==='workbook_prior_period_bulk_propose'){
  const pid=uuid(p.project_id),reason=text(p.reason,500),expected=Number(p.expected_count),pin=p.supplier_pin?text(p.supplier_pin,20).toUpperCase():null;
  if(reason.length<10)fail(400,'Give the reason (at least 10 characters).');
  if(!Number.isInteger(expected)||expected<1||expected>500)fail(400,'Enter how many vouchers you expect (1 to 500).');
  if(!['MANAGER','PARTNER'].includes(a.category_code))fail(403,'A Manager or Partner must record a prior-period adjustment.');
  one(await tx`select project_id from erp_private.projects where project_id=${pid}`);
  await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':tax'},0))`;
  const rows=await priorRule(tx,pid,pin);
  if(rows.length!==expected)fail(409,`The rule now finds ${rows.length} vouchers, not ${expected}. Refresh and check before continuing.`);
  let unmapped=0;
  for(const x of rows){
   let r=one(await tx`select r.*,b.period_start,b.period_end from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.row_id=${x.row_id} and r.project_id=${pid} for update of r`);
   if(r.account_code){
    const h=(await tx`select * from erp_private.mapping_history where row_id=${r.row_id} order by after_revision desc limit 1`)[0];
    if(!h||h.changed_by!==a.staff_id||h.after_revision!==r.revision)fail(409,`Source row ${r.source_row} was mapped by someone else or changed since. Its mapping must be removed by that person first.`);
    if(!(await tx`select erp_private.tax_period_open(${pid}::uuid,${r.period_start}::date,${r.period_end}::date) as open`)[0].open)fail(400,`The period of source row ${r.source_row} is submitted or locked.`);
    if((await tx`select row_id from erp_private.tax_row_reviews where row_id=${r.row_id} and source_revision=${r.revision} and decision in ('Eligible','Excluded','Confirmed')`).length)fail(400,`Source row ${r.source_row} was independently reviewed. Use a controlled correction.`);
    const v=h.before_mapping;await tx`select set_config('erp.mapping_operation','undo',true)`;
    await tx`update erp_private.workbook_rows set route=${v.route},category_code=${v.category_code},account_code=${v.account_code},narration=${v.narration},asset_details=${v.asset_details},review_details=${tx.json(v.review_details)},first_use_status=${v.first_use_status},first_use_date=${v.first_use_date} where row_id=${r.row_id}`;
    r=one(await tx`select revision from erp_private.workbook_rows where row_id=${r.row_id}`);unmapped++;
   }
   await tx`select erp_private.propose_prior_period_adjustment(${x.row_id}::uuid,${r.revision}::bigint,${'ALREADY_IN_OPENING_TB'}::text,${null}::text,${null}::numeric,${true}::boolean,${reason}::text,${null}::uuid)`;
  }
  return {proposed:rows.length,unmapped};
 }
 if(p.action==='workbook_prior_period_bulk_decide'){
  const pid=uuid(p.project_id),decision=choice(p.decision,['APPROVED','REJECTED']),reason=text(p.reason,500),expected=Number(p.expected_count);
  if(reason.length<10)fail(400,'Give the reason (at least 10 characters).');
  if(!Number.isInteger(expected)||expected<1||expected>500)fail(400,'Enter how many adjustments you expect (1 to 500).');
  one(await tx`select project_id from erp_private.projects where project_id=${pid}`);
  const ids=await tx`select adjustment_id from erp_private.prior_period_adjustments where project_id=${pid}
   and status='PROPOSED' and replaces_adjustment_id is null and proposed_by<>${a.staff_id} order by proposed_at limit 501`;
  if(ids.length!==expected)fail(409,`${ids.length} adjustments await your decision, not ${expected}. Refresh and check.`);
  for(const x of ids)await tx`select erp_private.decide_prior_period_adjustment(${x.adjustment_id}::uuid,${decision}::text,${reason}::text)`;
  return {decided:ids.length,status:decision};
 }
 if(p.action==='workbook_prior_period_list'){
  const adjustment=p.adjustment_id?uuid(p.adjustment_id):null;
  const pid=uuid(p.project_id);one(await tx`select project_id from erp_private.projects where project_id=${pid}`);
  const items=await tx`select adjustment_id,row_id,voucher_ref,original_invoice,original_invoice_date,opening_date,
   treatment,direction,vat_amount,vat_effect,reason,status,proposed_by,proposed_at,decided_by,decided_at,decision_reason,
   replaces_adjustment_id,entitlement_date,entitlement_reference,closing_ledger_reference,filed_vat_reference,net_in_opening_tb,
   exists(select 1 from erp_private.prior_period_adjustments p where p.row_id=x.row_id
    and p.replaces_adjustment_id is not null and p.status='PROPOSED') as replacement_pending
   from erp_private.prior_period_adjustments x where project_id=${pid}
   and (${adjustment}::uuid is null or x.adjustment_id=${adjustment}::uuid)
   order by (status='PROPOSED') desc,proposed_at desc limit 500`;
  const bf=(await tx`select erp_private.opening_vat_bf_adjustment(${pid}::uuid) as amount`)[0].amount;
  return {items,opening_vat_bf_adjustment:Number(bf)};
 }
 if(p.action==='workbook_rows'){
  const pid=uuid(p.project_id),offset=Math.max(0,Math.min(100000,Math.trunc(Number(p.offset)||0)));
  const project=one(await tx`select project_id,client_id from erp_private.projects where project_id=${pid}`);
  const search='%'+text(p.search||'',160,false)+'%',mapping=choice(p.mapping||'All',['All','Unmapped','Inventory','Expenditure','PPE']),dataset=choice(p.dataset||'All',['Costs','All','Purchases','Expenditure','Non-eTIMS','Sales','POS','Bank']),rate=choice(p.vat_category||'All',['All','16%','8%','0%','Exempt','Non-eTIMS','Unconfirmed']);
  // Fetch one sentinel row to determine whether another page exists. Avoid
  // counting every matching row on each mapper load; bulk selection calculates
  // exact totals only when staff ask to select all matching rows.
  const fetched=await tx`select r.*,b.sheet_name,b.document_id,b.period_start,b.period_end,v.decision,v.source_revision
   from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v using(row_id)
   where r.project_id=${pid} and b.archived_at is null and not r.is_split_parent and (${dataset}='All' or ${dataset}='Costs' and r.dataset in ('Purchases','Expenditure','Non-eTIMS') or r.dataset=${dataset})
   and (${mapping}='All' or ${mapping}='Unmapped' and r.account_code is null or r.account_code is not null and r.route=case ${mapping} when 'Inventory' then 1 when 'Expenditure' then 2 when 'PPE' then 3 else 0 end)
   and (${rate}='All' or (case when r.dataset='Non-eTIMS' then 'Non-eTIMS' else coalesce(r.normalized->>'vat_category','Unconfirmed') end)=${rate})
   and concat_ws(' ',r.normalized->>'invoice',r.normalized->>'reference',r.normalized->>'party',r.normalized->>'party_pin',r.normalized->>'description') ilike ${search}
   order by r.created_at,r.source_row,r.row_id limit 101 offset ${offset}`;
  const hasMore=fetched.length>100,rows=fetched.slice(0,100),total=hasMore?null:offset+rows.length,clientId=project.client_id;
  // Suggestions from this client's mapping history, for every unmapped cost row of the project (the groups) and for this page (the row labels).
  const unmappedCost=await tx`select r.row_id,r.dataset,r.normalized,b.period_start from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.project_id=${pid} and b.archived_at is null and not r.is_split_parent and r.parent_row_id is null and r.account_code is null and r.dataset in ('Purchases','Expenditure','Non-eTIMS') limit 10000`,
   historyMap=await suggestionsFor(tx,project,unmappedCost),
   whtLines=rows.length?await tx`select row_id,payment_label,rate,tax_withheld,journal_id from erp_private.withholding_lines where row_id=any(${tx.array(rows.map((r:any)=>r.row_id))}::uuid[]) and status='Active'`:[];
  const clientAccountMappings=await tx`select erp_account_code,effective_from,effective_to,status from erp_private.client_account_mappings where client_id=${clientId} and status in ('Active','Draft') order by erp_account_code,effective_from`,accounts=await tx`select code,name,route,category_code,account_group,statement,tax_note,status,is_legacy from erp_private.account_catalog where status='Active' and not is_legacy order by code`;
  return {stock_code_changes:await tx`select routing_code,item_code,erp_account_code,effective_from,effective_to,status from erp_private.client_purchase_routing(${clientId}::uuid) where status='Active' and erp_account_code in ('10190','10200','50000','50010') and erp_account_code is distinct from item_code union all select routing_code,item_code,erp_account_code,effective_from,effective_to,status from erp_private.client_routing_map where client_id=${clientId} and module='Purchases' and status='Draft' and erp_account_code in ('10190','10200','50000','50010') and erp_account_code is distinct from item_code`,stock_categories:await stockCategoryOptions(tx,clientId),policies:await tx`select * from erp_private.stock_policy_versions where client_id=${clientId} order by effective_from desc`,activities:await tx`select * from erp_private.client_activities where client_id=${clientId} order by activity_name`,accounts:await chartCatalogue(tx,accounts,clientId,new Date().toISOString().slice(0,10)),client_account_mappings:clientAccountMappings,policy:(await tx`select * from erp_private.accounting_policies where client_id=${clientId}`)[0]||null,rows:rows.map((r:any)=>({...r,warnings:rowWarnings(r)})),withholding:Object.fromEntries(whtLines.map((l:any)=>[l.row_id,{label:l.payment_label,rate:Number(l.rate),tax_withheld:Number(l.tax_withheld),in_journal:!!l.journal_id}])),history_groups:groupSuggestions(unmappedCost,historyMap),history_suggestions:Object.fromEntries(rows.filter((r:any)=>historyMap.has(r.row_id)).map((r:any)=>[r.row_id,historyMap.get(r.row_id)])),legal_categories:legalCategories,total,has_more:hasMore,offset,page_size:100,
   categories:allCategories,pending_information:await pendingPurchases(tx,pid),
   rejections:await tx`select r.source_row,r.reason,b.sheet_name,b.dataset from erp_private.workbook_rejections r join erp_private.workbook_batches b using(batch_id) where b.project_id=${pid} and b.archived_at is null and not r.raw_values ? '_pending_purchase' order by b.created_at desc limit 100`};
 }
 if(p.action==='workbook_map'){
  const target=one(await tx`select r.project_id from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.row_id=${uuid(p.row_id)} and b.archived_at is null`);await tx`select pg_advisory_xact_lock(hashtextextended(${target.project_id+':tax'},0))`;
  const route=Number(p.route),category=allCategories.find(c=>c.code===p.category_code&&c.route===route&&c.kind==='Purchase');
  if(!category)fail(400,'Choose a category for the selected purchase route.');
  const narration=text(p.narration,1000),asset=text(p.asset_details||'',1000,route===3);
  const details={legal_category:text(p.legal_category||'',100,false),legal_basis:text(p.legal_basis||'',2000,false),evidence:text(p.evidence||'',1000,false)};
  if(details.legal_category&&!legalCategories.includes(details.legal_category))fail(400,'Choose a workbook legal category.');
  const r=await tx`update erp_private.workbook_rows set route=${route},category_code=${category.code},narration=${narration},asset_details=${asset||null},review_details=${tx.json(details)}
   where row_id=${uuid(p.row_id)} and dataset in ('Purchases','Expenditure','Non-eTIMS') and revision=${revision(p.revision)} and exists(select 1 from erp_private.workbook_batches b where b.batch_id=workbook_rows.batch_id and b.archived_at is null) returning row_id`;
  if(!r.length)fail(409,'This purchase changed or is unavailable. Refresh first.');return {ok:true};
 }
 if(!['workbook_preview','workbook_commit','workbook_etims_compare'].includes(p.action))fail(404,'Unknown workbook action.');
 const d=one(await tx`select * from erp_private.documents where document_id=${uuid(p.document_id)} and deleted_at is null and archived_at is null for share`);
 if(!d.project_id||!['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','application/zip'].includes(d.mime_type))fail(400,'Choose a CSV, XLSX or ZIP document linked to a project.');
 const project=one(await tx`select p.project_id,p.client_id,p.status,c.company_name,c.kra_pin from erp_private.projects p join erp_private.clients c using(client_id) where p.project_id=${d.project_id} and p.deleted_at is null`);
 if(project.status==='Archived')fail(400,'Archived projects cannot receive imports.');
 const result=await storage.download(d.object_key);if(result.error||!result.data)fail(404,'The original workbook is unavailable.');
 const bytes=new Uint8Array(await result.data.arrayBuffer());
 const sourceInfo:any=await readSourceSheet(bytes,d.file_name,p.sheet_name||null,{preferPurchases:!p.selected_dataset||p.selected_dataset==='Purchases'});const {sheet,sheets}=sourceInfo;
 if(sheet.columnCount>80||sheet.rowCount>20000)fail(400,'Split the worksheet into at most 80 columns and 20,000 rows.');
 const standard=purchaseUploadProfile(sheet,p.upload_format===purchaseUploadId),standardData=standard?purchaseUploadRows(sheet,standard):null;
 const purchaseAccounts=await tx`select code,name,route,category_code,status,is_legacy from erp_private.account_catalog order by code`,purchaseClientMappings=standard?await tx`select erp_account_code,effective_from,effective_to,status from erp_private.client_account_mappings where client_id=${project.client_id} and status in ('Active','Draft') order by erp_account_code,effective_from`:[],purchaseRoutingMap=standard?await tx`select module,routing_code,item_code,erp_account_code,effective_from,effective_to,status from erp_private.client_purchase_routing(${project.client_id}::uuid)`:[];
 if(standard?.source_layout)assertTemplateClient(sheet,standard.header_row,project.kra_pin);
 else await assertReadFirstClient(sheets,async(name:string)=>(await readSourceSheet(bytes,d.file_name,name)).sheet,project.kra_pin);
 const template=standard?null:detectTemplate(sheet),profile=standard||detectImportProfile(sheet);
 const rates=standard?.rates||purchaseUploadRates;
 const amounts=standard?.amounts||standardData?.derive_vat||false;
 if(standard&&!standard.source_layout&&p.header_row!=null&&Number(p.header_row)!==1)fail(400,'The standard purchase template reserves row 1 for headings. Transactions start on row 2.');
 const header=standard?standard.header_row:p.header_row===0||p.header_row==='0'?0:Math.trunc(Number(p.header_row)||template?.blocks[0].header_row||profile?.header_row||(sourceInfo.headerless?0:1));
 if(header<0||header>sheet.rowCount||(!template&&header>200))fail(400,'Choose a valid header row.');
 const block=template?.blocks.find((b:any)=>b.header_row===header);
 if(template&&!block)fail(400,'Choose one of the recognised workbook sections.');
 const values=(i:number)=>sheetValues(sheet,i);
 const previewTotal=standard?standardData.rows.length:Math.max(0,(block?.last_row||sheet.rowCount)-header),previewOffset=Math.max(0,Math.min(previewTotal,Math.trunc(Number(p.preview_offset)||0))),previewPageSize=standard?10:200;
 await tx`insert into erp_private.document_access_events(document_id,actor_auth_id,action) values(${d.document_id},${a.auth_user_id},'DOWNLOAD')`;
 if(p.action==='workbook_preview')return {client_id:project.client_id,client_name:project.company_name,client_pin:project.kra_pin,bank_accounts:(await bankRegister(tx,project.client_id)).filter((b:any)=>b.status==='Active'),document_id:d.document_id,project_id:d.project_id,sheets,sheet_name:sheet.name,header_row:header,headers:standard?purchaseUploadHeaders:block?.headers||(header===0?Array.from({length:sheet.columnCount},(_,i)=>'Column '+(i+1)):values(header)),import_profile:profile,source_inventory:sourceInfo.inventory||null,source_adapter:sourceInfo.adapter||'XLSX',template:template?{...template,selected:block}:null,
  standard_purchase:standard?{id:purchaseUploadId,template_version:profile.version,source_layout:!!standard.source_layout,header_row:standard.header_row,rates,itax:amounts==='itax',net_template:amounts==='net-template',ignored_count:standardData.ignored,approved_client_account_count:new Set(purchaseClientMappings.map((m:any)=>m.erp_account_code)).size,summary:p.vat_category&&p.period_start&&p.period_end?purchaseUploadSummary(standardData.rows,choice(p.vat_category,rates),date(p.period_start),date(p.period_end),purchaseAccounts,purchaseClientMappings,amounts,purchaseRoutingMap,await matchingPurchases(tx,project.client_id,standardData.rows.map(n=>n.values[10])),project.kra_pin):null}:null,
  preview_total:previewTotal,preview_offset:previewOffset,preview_page_size:previewPageSize,
  preview:standard?standardData.rows.slice(previewOffset,previewOffset+previewPageSize).map(r=>({row:r.source_row,values:r.values,display_values:purchaseDisplayValues(r.values)})):Array.from({length:Math.min(previewPageSize,previewTotal-previewOffset)},(_,i)=>({row:header+previewOffset+i+1,values:values(header+previewOffset+i+1).slice(0,block?.headers.length||sheet.columnCount)})),categories:allCategories};
 if((standard||['text/csv','application/zip'].includes(d.mime_type))&&p.confirmed_client_id!==project.client_id)fail(400,'Confirm the legal client before committing this source.');
 if(p.action==='workbook_etims_compare'){
  if(amounts!=='itax'||!standardData?.rows.length)fail(400,'Choose an iTax eTIMS purchase export.');
  const start=date(p.period_start),end=date(p.period_end);
  if(!start||!end||end<start||purchaseMonthOf(start)!==purchaseMonthOf(end))fail(400,'Choose one reporting month.');
  await assertSupportedPeriod(tx,project.client_id,start);
  await tx`select pg_advisory_xact_lock(hashtextextended(${project.project_id+':tax'},0))`;
  const records=standardData.rows,prior=await matchingPurchases(tx,project.client_id,records.map(n=>n.values[4]));
  return compareEtimsPurchases(tx,a,{project,document:d,sheet:sheet.name,start,end,rate:choice(p.vat_category,rates),records,prior});
 }
 await tx`select pg_advisory_xact_lock(hashtextextended(${project.project_id+':tax'},0))`;
 const dataset=template?template.dataset:profile?.recognised?profile.dataset:choice(p.dataset,['Sales','POS','Purchases','Bank','General']);
 if(['Sales','POS','Payroll'].includes(dataset))fail(400,'Use the controlled eTIMS / Z-report sales update or Payroll import. Sales sources must not bypass period coverage and independent review.');
 if(profile&&!profile.recognised)fail(400,'Review the changed source format: '+(profile.errors||[]).join(' '));
 if(template&&p.dataset&&p.dataset!==dataset)fail(400,'The import type must match the recognised workbook.');
 const bankAccountId=dataset==='Bank'?await statementBank(tx,project.client_id,p.bank_account_id):null;
 if(sourceInfo.section&&!profile?.recognised&&!p.section_contract_confirmed)fail(400,'Confirm the selected KRA CSV section column mapping. A section name alone is not a validated filing contract.');
 const start=date(p.period_start),end=date(p.period_end);
 if(!start||!end||end<start)fail(400,'Choose the import period.');await assertSupportedPeriod(tx,project.client_id,start);const map=block?block.column_map:profile?.recognised?profile.column_map:importMap(p.column_map,dataset),batch=crypto.randomUUID();
 if(!one(await tx`select erp_private.tax_period_open(${project.project_id}::uuid,${start}::date,${end}::date) as open`).open)fail(400,'Return the submitted tax case before adding source rows. Locked periods cannot receive imports.');
 const first=standard?header+1:Number(p.first_row||block?.first_row||header+1),last=standard?sheet.rowCount:Number(p.last_row||block?.last_row||sheet.rowCount);
 if(!standard)importRowRange({header,first,last,rowCount:sheet.rowCount,block});
 if(standard&&!standardData.rows.length)fail(400,'No purchase transactions found. Keep the headings in row 1 and paste transactions from row 2.');
 if(standard&&!rates.includes(p.vat_category))fail(400,'Select the VAT category supported by this source.');
 const selectedRate=standard?p.vat_category:null;
 const signatureData={digest:d.sha256,sheet:sheet.name,header,dataset,start,end,first,last,map,profile:profile?.id||null,vat_category:selectedRate,allow_pending_credit_details:p.allow_pending_credit_details===true};
 const legacySignature=await hash(JSON.stringify({version:6,...signatureData}));
 const priorSignature=await hash(JSON.stringify({version:7,document_id:d.document_id,...signatureData}));
 const signature=await hash(JSON.stringify({version:8,document_id:d.document_id,...signatureData}));
 const previous=(await tx`select b.* from erp_private.workbook_import_requests r join erp_private.workbook_batches b using(batch_id) where r.project_id=${project.project_id} and r.signature in (${signature},${priorSignature},${legacySignature}) and b.archived_at is null order by (r.signature=${signature}) desc,(r.signature=${priorSignature}) desc limit 1`)[0];
 if(previous){const pending=await pendingPurchases(tx,project.project_id,null,null,previous.batch_id),history=Number((await tx`select count(*)::int n from erp_private.workbook_rejections where batch_id=${previous.batch_id} and raw_values ? '_pending_purchase'`)[0].n);return {ok:true,batch_id:previous.batch_id,duplicate_upload:true,dataset:previous.dataset,source_count:previous.source_count,new_count:0,duplicate_count:previous.new_count+previous.duplicate_count+history-pending.total,pending_count:pending.total,rejected_count:previous.rejected_count-history,rejections:[]};}
 const isCost=['Purchases','Expenditure','Non-eTIMS'].includes(dataset);
 if(isCost)await tx`select pg_advisory_xact_lock(hashtextextended('purchase-reference-import',0))`;
 await tx`select pg_advisory_xact_lock(hashtextextended(${project.client_id+':'+(isCost?'Cost':dataset)},0))`;
 let source=0,added=0,duplicates=0;const rejected:any[]=[],parsed:any[]=[];
 // What the line in Nexus says, shown beside the line of the file. Only for the answer to the person; the source and the record are not changed.
 const inNexus=(x:any)=>x&&{invoice:x.invoice??null,party:x.party??null,date:x.date??null,net:x.amount??null,vat:x.vat??null,vat_category:x.vat_category??null,month:x._period_start?purchaseMonthOf(x._period_start):x.return_month?purchaseMonthOf(x.return_month):null};
 const same:any[]=[],already=(n:any,x:any)=>{if(same.length<100)same.push({row:n.source_row,invoice:n.row.invoice??null,existing:inNexus(x)});};
 const canonical=(r:any)=>JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k])=>!template&&!standard||['date','invoice','party','party_pin','line_id','description','customs_entry','amount','vat','purchase_type','original_invoice','original_invoice_date'].includes(k)||standard&&k==='vat_category').sort(([a],[b])=>a.localeCompare(b))));
 let ignored=standard?standardData.ignored:0;
 const validated=standard?validatedPurchaseRows(standardData.rows,selectedRate,start,end,purchaseAccounts,purchaseClientMappings,amounts,await matchingPurchases(tx,project.client_id,standardData.rows.map(n=>n.values[10])),project.kra_pin):null;
 const bySource=new Map(validated?.rows.map(n=>[n.source_row,n]));
 const sourceRows=standard?standardData.rows:Array.from({length:last-first+1},(_,offset)=>{
  const i=first+offset;return {source_row:i,values:template?templateRow(sheet,i,template,block):values(i)};
 });
 for(const {source_row:i,values:v} of sourceRows){
  if(!v){ignored++;continue;}
  const n=standard?bySource.get(i):template?normalizeTemplate(v,template,block,start,end,purchaseAccounts):profile?.recognised&&dataset==='Purchases'?profilePurchase(v,profile,start,end):normalizeImport(v,map,dataset,start,end);if(!n){ignored++;continue;}source++;
  if(n.issues.length){rejected.push({row:i,raw:n.raw,reason:n.issues.join(' ')});continue;}
  if(standard&&n.pending.length){rejected.push({row:i,raw:{...n.raw,_pending_purchase:{key:await hash(n.key),match:purchasePendingMatch(n.row),row:n.row}},reason:'Pending information: '+n.pending.join(' '),pending:true});continue;}
  parsed.push({...n,source_row:i,row_key:await hash(n.key)});
 }
 const pendingCount=rejected.filter(r=>r.pending).length;
 // Stage each valid row even when another row needs correction. The rejected rows
 // remain attached to this import batch with their original values and row numbers.
 // Staff can fix and re-upload them without blocking the clean rows.
 if(pendingCount&&p.allow_pending_credit_details!==true)fail(400,`Confirm that ${pendingCount} credit note(s) will be retained as Pending information, outside posting, until the original invoice details are supplied.`);
 const known=new Map<string,string>();
 for(let i=0;i<parsed.length;i+=500){const keys=parsed.slice(i,i+500).map(n=>n.row_key);
  const rows=await tx`select r.row_key,r.normalized from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.client_id=${project.client_id} and b.archived_at is null and r.parent_row_id is null and r.dataset=${dataset} and r.row_key=any(${tx.array(keys)}::text[])`;
  for(const row of rows)known.set(row.row_key,canonical(row.normalized));
 }
 // Legacy column-mapped purchases used a different key. Hold a matching
 // reference for review when the same source is opened with the new parser.
 const legacyPurchases=new Map<string,any[]>();
 if(standard)for(let i=0;i<parsed.length;i+=500){
  const refs=[...new Set(parsed.slice(i,i+500).map(n=>String(n.row.invoice).toUpperCase()))];
  const prior=await tx`select r.normalized,r.source_row,b.document_id,b.sheet_name from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id)
   where r.client_id=${project.client_id} and r.dataset='Purchases' and b.archived_at is null and r.parent_row_id is null
   and coalesce(r.normalized->>'source_profile','')<>${purchaseUploadId} and upper(r.normalized->>'invoice')=any(${tx.array(refs)}::text[])`;
  for(const row of prior){
   const key=String(row.normalized.invoice).toUpperCase();
   if(!legacyPurchases.has(key))legacyPurchases.set(key,[]);
   legacyPurchases.get(key)!.push(row);
  }
 }
 const cross=new Set<string>();
 const refParty=(n:any)=>JSON.stringify([invoiceRef(n.invoice),String(n.party||'').trim().replace(/\s+/g,' ').toUpperCase()]);
 if(isCost)for(let i=0;i<parsed.length;i+=500){
  const refs=[...new Set(parsed.slice(i,i+500).map(n=>String(n.row.invoice||'').toUpperCase()))];
  const others=await tx`select w.normalized from erp_private.workbook_rows w join erp_private.workbook_batches b using(batch_id) where w.client_id=${project.client_id} and b.archived_at is null and w.parent_row_id is null and w.dataset in ('Purchases','Expenditure','Non-eTIMS') and w.dataset<>${dataset} and upper(ltrim(btrim(w.normalized->>'invoice'),'|'))=any(${tx.array(refs)}::text[])`;
  for(const r of others){cross.add(refParty(r.normalized));if(r.normalized.party_pin)cross.add(invoiceIdentity(r.normalized));}
 }
 const accepted:any[]=[];
 const priorByInvoice=new Map<string,any[]>(),globalConflicts=new Set<number>();
 if(isCost&&parsed.length){
  const keys=parsed.filter(n=>n.row.party_pin&&n.row.invoice).map(n=>({source_row:n.source_row,supplier_pin:n.row.party_pin,invoice:n.row.invoice}));
  if(keys.length)for(const hit of await tx`select source_row from erp_private.purchase_reference_conflicts(${project.project_id}::uuid,${tx.json(keys)}::jsonb)`)globalConflicts.add(Number(hit.source_row));
 }
 if(isCost)for(const row of await matchingPurchases(tx,project.client_id,parsed.map(n=>n.row.invoice),true)){
  if(!row.party_pin)continue;
  const id=invoiceIdentity(row);
  if(!priorByInvoice.has(id))priorByInvoice.set(id,[]);
  priorByInvoice.get(id)!.push(row);
 }
 // Imports by customs entry number. One side may have a supplier PIN and the other none. A removed upload still counts while its posting stands, as it does for suppliers with a PIN.
 const priorImports:any[]=[],entryNumbers=isCost?[...new Set(parsed.map(n=>importEntry(n.row)).filter(Boolean))]:[];
 for(let i=0;i<entryNumbers.length;i+=500)priorImports.push(...(await tx`select w.normalized,b.period_start,b.archived_at is not null as removed from erp_private.workbook_rows w join erp_private.workbook_batches b using(batch_id)
  where w.client_id=${project.client_id} and w.parent_row_id is null and w.dataset in ('Purchases','Expenditure','Non-eTIMS') and regexp_replace(upper(coalesce(w.normalized->>'customs_entry','')),'[^A-Z0-9]','','g')=any(${tx.array(entryNumbers.slice(i,i+500))}::text[])
  and (b.archived_at is null or exists(select 1 from erp_private.workbook_rows line join erp_private.ledger_sources s on s.source_kind='Workbook row' and s.source_key=line.row_id::text join erp_private.ledger_journals j on j.journal_id=s.journal_id
   where (line.row_id=w.row_id or line.parent_row_id=w.row_id) and j.status='Posted' and not exists(select 1 from erp_private.ledger_journals v where v.reversal_of=j.journal_id and v.status='Posted')))`).map((r:any)=>({...r.normalized,_period_start:r.period_start,_removed:r.removed})));
 // A control unit invoice number belongs to one supplier invoice, in this upload and in every earlier one of the client.
 const priorByCu=new Map<string,any>(),cuNumbers=isCost?[...new Set(parsed.map(n=>n.row.cu_invoice).filter(Boolean))]:[];
 for(let i=0;i<cuNumbers.length;i+=500)for(const r of await tx`select w.normalized,b.period_start from erp_private.workbook_rows w join erp_private.workbook_batches b using(batch_id) where w.client_id=${project.client_id} and b.archived_at is null and w.parent_row_id is null and w.normalized->>'cu_invoice'=any(${tx.array(cuNumbers.slice(i,i+500))}::text[]) order by b.period_start,w.source_row`)
  if(!priorByCu.has(r.normalized.cu_invoice))priorByCu.set(r.normalized.cu_invoice,{...r.normalized,_period_start:r.period_start});
 // Lines a person kept in the weekly eTIMS check: the same number again, confirmed as not a duplicate with a written reason.
 const keptLine=(pin:any,invoice:any,date:any,net:any)=>JSON.stringify([String(pin||'').trim().toUpperCase(),invoiceRef(invoice),date,Math.round(Number(net)*100)]);
 const kept=new Set<string>();
 if(isCost&&parsed.length)for(const k of await tx`select line from erp_private.etims_duplicate_decisions where client_id=${project.client_id} and decision='Not a duplicate' and status in ('Done','Approved')`)kept.add(keptLine(k.line.pin,k.line.invoice,k.line.date,k.line.net));
 for(const n of parsed){
  const keep=kept.size>0&&kept.has(keptLine(n.row.party_pin,n.row.invoice,n.row.date,n.row.amount));
  const sameCu=n.row.cu_invoice&&priorByCu.get(n.row.cu_invoice);
  if(sameCu&&invoiceIdentity(sameCu)!==invoiceIdentity(n.row)){rejected.push({row:n.source_row,raw:n.raw,reason:`CU invoice number ${n.row.cu_invoice} is already used by invoice ${sameCu.invoice||'(no number)'} from ${sameCu.party||sameCu.party_pin||'another supplier'}, imported for ${purchaseMonthOf(sameCu._period_start)}. Check the number on both invoices before importing this one.`});continue;}
  if(globalConflicts.has(n.source_row)){rejected.push({row:n.source_row,raw:n.raw,reason:'This supplier and invoice reference already exist elsewhere in Nexus or have an unreversed posting. Resolve the duplicate before importing.'});continue;}
  if(!keep&&(cross.has(refParty(n.row))||n.row.party_pin&&cross.has(invoiceIdentity(n.row)))){rejected.push({row:n.source_row,raw:n.raw,reason:'This supplier reference already exists in another cost dataset. Review the existing entry to avoid counting expenditure twice.'});continue;}
  const id=invoiceIdentity(n.row),line=String(n.row.line_id||'').trim();
  const priorInvoices=n.row.party_pin&&priorByInvoice.get(id)?.filter(r=>(!line||!r.line_id||String(r.line_id)===line||r.date!==n.row.date)&&!(purchaseDifferentRate(r,n.row)&&purchaseSamePeriod(r,start)));
  if(priorInvoices?.length){
   if(priorInvoices.length===1&&samePurchase(priorInvoices[0],n.row)||keep&&priorInvoices.some(r=>samePurchase(r,n.row))){duplicates++;already(n,priorInvoices.find(r=>samePurchase(r,n.row)));continue;}
   if(!keep){
    const other=priorInvoices.find(r=>!purchaseSamePeriod(r,start));
    rejected.push({row:n.source_row,raw:n.raw,existing:inNexus(other||priorInvoices[0]),reason:other
     ?`DUPLICATE ACROSS PERIODS: this supplier invoice is already imported for ${purchaseMonthOf(other._period_start)}. An invoice cannot be claimed in two VAT months. Reverse the earlier line or ask a Partner before importing it again.`
     :'This supplier invoice already has a line at this VAT rate with different values. Merge the amounts into one line, or file the other line under its own VAT rate. Reconcile the existing purchase before applying a correction.'});
    continue;
   }
  }
  const again=priorImports.find(r=>sameImport(n.row,r)&&!(!r._removed&&purchaseDifferentRate(r,n.row)&&purchaseSamePeriod(r,start)));
  if(again){
   if(!again._removed&&samePurchase(again,n.row)&&invoiceRef(again.invoice)===invoiceRef(n.row.invoice)&&purchaseSamePeriod(again,start)){duplicates++;already(n,again);continue;}
   rejected.push({row:n.source_row,raw:n.raw,existing:inNexus(again),reason:again._removed
    ?`Customs entry ${n.row.customs_entry} is in an upload that was removed, but its posting stands. Reverse that journal before importing it again.`
    :`Customs entry ${n.row.customs_entry} is already imported for ${purchaseMonthOf(again._period_start)} as invoice ${again.invoice||'(no number)'} from ${again.party||'a supplier without a name'}. An import cannot be counted twice. Check the customs entry, or merge the amounts into one line.`});continue;
  }
  const existing=known.get(n.row_key),fingerprint=canonical(n.row);
  if(existing!==undefined&&(!keep||existing===fingerprint)){if(existing===fingerprint){duplicates++;already(n,JSON.parse(existing));}else rejected.push({row:n.source_row,raw:n.raw,existing:inNexus(JSON.parse(existing)),reason:'An existing reference has different values. Review the original entry; imports never overwrite it.'});continue;}
  const legacy=(legacyPurchases.get(String(n.row.invoice||'').toUpperCase())||[]).find(r=>
   r.normalized.date===n.row.date&&(!r.normalized.party_pin||r.normalized.party_pin===n.row.party_pin));
  if(legacy&&!keep){
   if(legacy.document_id===d.document_id&&legacy.sheet_name===sheet.name&&legacy.source_row===n.source_row){duplicates++;already(n,legacy.normalized);}
   else rejected.push({row:n.source_row,raw:n.raw,existing:inNexus(legacy.normalized),reason:'This purchase reference is already staged from an earlier import. Review the existing row before replacing its source.'});
   continue;
  }
  known.set(n.row_key,fingerprint);accepted.push({source_row:n.source_row,row_key:n.row_key,raw_values:n.raw,normalized:n.row,route:n.route||null,category_code:n.category_code||null,narration:n.narration||null});
  if(isCost&&n.row.party_pin){
   if(!priorByInvoice.has(id))priorByInvoice.set(id,[]);
   priorByInvoice.get(id)!.push(n.row);
  }
  if(isCost&&importEntry(n.row))priorImports.push({...n.row,_period_start:start});
 }
 // A bank statement must prove itself: opening + money in - money out = closing. A Manager or Partner can import a statement that
 // does not, with a recorded reason; the override stays visible on the close checks.
 let balanceProof:any={status:null,opening:null,closing:null,reason:null,by:null};
 if(dataset==='Bank'){
  const num=(v:any,label:string)=>{if(v===''||v==null)return null;const x=Number(v);if(!Number.isFinite(x))fail(400,`${label} must be a number.`);return Math.round(x*100)/100;};
  const rec:any=reconcileStatement({rows:parsed.map((n:any)=>({source_row:n.source_row,credit:n.row.credit,debit:n.row.debit,balance:n.row.balance})),declaredOpening:num(p.statement_opening,'The opening balance'),declaredClosing:num(p.statement_closing,'The closing balance')});
  if(rejected.length&&!rec.issues.length&&rec.status!=='Not checked')rec.issues.push(`${rejected.length} statement row(s) were rejected, so the totals cannot be proved. Correct them and import again.`);
  const reason=text(p.balance_override_reason||'',500,false);
  if(rec.issues.length){
   if(!(reason.length>=10&&['PARTNER','MANAGER'].includes(a.category_code)))fail(400,`This statement does not balance. ${rec.issues.join(' ')} Correct the file or the balances you entered. A Manager or Partner can import it anyway by recording a reason of at least 10 characters.`);
   balanceProof={status:'Overridden',opening:rec.opening,closing:rec.closing,reason,by:a.staff_id};
  }else balanceProof={status:rec.status,opening:rec.opening,closing:rec.closing,reason:null,by:null};
 }
 for(let i=0;i<accepted.length;i+=500){
  const inserted=await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,narration)
   select ${batch}::uuid,${d.project_id}::uuid,${project.client_id}::uuid,${dataset},r.source_row,r.row_key,r.raw_values,r.normalized,r.route,r.category_code,r.narration
   from jsonb_to_recordset(${tx.json(accepted.slice(i,i+500))}::jsonb) as r(source_row integer,row_key text,raw_values jsonb,normalized jsonb,route integer,category_code text,narration text)
   on conflict(batch_id,row_key) do nothing returning row_id`;
  added+=inserted.length;duplicates+=accepted.slice(i,i+500).length-inserted.length;
 }
 await tx`insert into erp_private.workbook_batches(batch_id,project_id,document_id,sheet_name,header_row,dataset,period_start,period_end,column_map,source_count,new_count,duplicate_count,rejected_count,uploaded_by,bank_account_id,statement_opening,statement_closing,balance_status,balance_override_reason,balance_override_by)
 values(${batch},${d.project_id},${d.document_id},${sheet.name},${header},${dataset},${start},${end},${tx.json(map)},${source},${added},${duplicates},${rejected.length},${a.staff_id},${bankAccountId},${balanceProof.opening},${balanceProof.closing},${balanceProof.status},${balanceProof.reason},${balanceProof.by})`;
 await tx`insert into erp_private.workbook_import_requests(project_id,signature,batch_id,document_id) values(${project.project_id},${signature},${batch},${d.document_id})`;
 // Approved narration rules map the new statement lines straight away; whatever is left goes to the Fix-It queue.
 if(dataset==='Bank'&&added)try{await applyBankRules(tx,a,{project_id:project.project_id,client_id:project.client_id,starts_on:start,ends_on:end},end);}catch(e:any){if(!e?.status)throw e;}
 for(let i=0;i<rejected.length;i+=500)await tx`insert into erp_private.workbook_rejections(batch_id,source_row,reason,raw_values) select ${batch}::uuid,r.row,r.reason,r.raw from jsonb_to_recordset(${tx.json(rejected.slice(i,i+500))}::jsonb) as r(row integer,reason text,raw jsonb)`;
 await tx`insert into erp_private.document_access_events(document_id,actor_auth_id,action) values(${d.document_id},${a.auth_user_id},'DOWNLOAD')`;
 const outstanding=pendingCount?(await pendingPurchases(tx,project.project_id,null,null,batch)).total:0;
 const auto:any=dataset==='Purchases'||template?.kind==='B03'?await autoMapRows(tx,a,project,{batchId:batch}):{mapped:0,left_for_staff:0,reasons:{}};
 return {ok:true,batch_id:batch,auto_mapped_count:auto.mapped,auto_via_alias:auto.via_alias||0,auto_left_for_staff:auto.left_for_staff,auto_reasons:auto.reasons||{},ignored_count:ignored,dataset,source_count:source,new_count:added,missing_vat_count:dataset==='Purchases'?accepted.filter(n=>n.normalized.vat==null).length:0,duplicate_count:duplicates+pendingCount-outstanding,pending_count:outstanding,rejected_count:rejected.length-pendingCount,same_lines:same,rejections:rejected.filter(r=>!r.pending).slice(0,100).map(r=>({row:r.row,reason:r.reason,...(r.existing?{existing:r.existing,file:{invoice:r.raw?.['5: Invoice number']??null,net:r.raw?.['8: Net amount']??null,vat:r.raw?.['9: VAT amount']??null}}:{})}))};
}
