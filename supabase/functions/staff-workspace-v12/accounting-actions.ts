import {routingConfirmed,resolveRouting,ROUTING_METHOD_LABEL} from './routing-map-rules.mjs';
import {stockCategoryOptions} from './stock-category-options.ts';
import {chartResolver,chartMessage,chartCatalogue} from './client-chart.ts';
import {summarySalesRows,salesSourceCoverage} from './period-import-actions.ts';
import {digest} from './improvement-actions.ts';
import {VAT_CATEGORIES} from './improvement-rules.mjs';
import {fail,uuid,text,choice,date,revision} from './validation.mjs';
import {mapValue,splitValues,reconciliation,isCost,money,inventoryDetails} from './accounting-rules.mjs';
import {exceptionPatches} from './non-etims-actions.ts';
import {rowClaimCents} from './vat-apportionment-rules.mjs';
import {byMonth,stockTranslation,stockCodeChanges,stockChangeApproval} from './import-control-rules.mjs';
const one=(r:any[])=>{if(!r.length)fail(403,'Record unavailable to this account.');return r[0];};
const leader=(a:any)=>{if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Partner or Manager must configure accounting.');};
const reviewer=(a:any)=>{if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'A Supervisor, Manager or Partner must review.');};
const current=(r:any,p:any)=>{if(String(r.revision)!==revision(p.revision))fail(409,'This record changed. Refresh before saving.');};
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10);
const hash=async(v:any)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v))))).map(n=>n.toString(16).padStart(2,'0')).join('');
export async function reconSource(tx:any,project:string,start:string,end:string){
 const rows=await tx`select r.*,v.decision,v.source_revision,v.deductible_percentage,v.vat_rate_key,v.income_treatment,v.reviewed_by from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v using(row_id) where r.project_id=${project} and b.archived_at is null and b.period_start>=${start} and b.period_start<=${end} and (r.dataset not in ('Sales','POS','Bank') or (r.normalized->>'date'>=${start} and r.normalized->>'date'<=${end})) and not r.is_split_parent order by r.row_id limit 10001`;
 rows.push(...await summarySalesRows(tx,project,start,end));
 if(rows.length>10000)fail(400,'Split the review into periods with at most 10,000 rows.');
 const summaryCrossing=(await tx`select count(*)::int n from erp_private.period_imports where project_id=${project} and kind='Sales' and status='Confirmed' and starts_on<=${end} and ends_on>=${start} and (starts_on<${start} or ends_on>${end})`)[0].n;
 return {rows,fingerprint:await hash(rows),crossing:summaryCrossing+(await tx`select count(*)::int n from erp_private.workbook_batches where project_id=${project} and archived_at is null and period_start<=${end} and period_end>=${start} and (period_start<${start} or period_end>${end})`)[0].n};
}
async function calculate(tx:any,c:any,inputs:any){const source=await reconSource(tx,c.project_id,day(c.starts_on),day(c.ends_on)),deferral=c.review_type==='Monthly'?(await tx`select * from erp_private.bank_deferrals where reconciliation_id=${c.reconciliation_id}`)[0]:null,result=reconciliation(source.rows,inputs,{bankPendingApproved:!!deferral});
 if(c.review_type==='Monthly'&&source.crossing)result.issues.push('An import batch crosses this review period. Use matching import periods.');
 if(c.review_type==='Monthly'){
  const etims=await salesSourceCoverage(tx,c.project_id,day(c.starts_on),day(c.ends_on),'ETIMS'),pos=await salesSourceCoverage(tx,c.project_id,day(c.starts_on),day(c.ends_on),'Z_REPORT');
  if(!etims.complete)result.issues.push(`Complete eTIMS coverage is required to close the month: ${etims.covered_days} of ${etims.required_days} days are covered.`);
  if(!pos.complete&&!String(inputs.pos_not_applicable_reason||'').trim())result.issues.push(`Complete Z/POS coverage is required to close the month: ${pos.covered_days} of ${pos.required_days} days are covered, or record why POS is not applicable.`);
 }
 if(source.rows.some((r:any)=>['Sales','Bank'].includes(r.dataset)&&(r.decision!=='Confirmed'||r.source_revision!==r.revision)))result.issues.push('Another reviewer must confirm the sales and bank source rows.');
 for(const x of result.allocations){if(!x.evidence_id)result.issues.push('Every adjustment needs a project evidence document.');else one(await tx`select document_id from erp_private.documents where document_id=${uuid(x.evidence_id)} and project_id=${c.project_id} and deleted_at is null`);}
 return {...source,result,deferral};
}
export async function accountingAction(tx:any,a:any,p:any,opts:{limit?:number}={}):Promise<any>{
 if(!String(p.action).startsWith('accounting_')&&!String(p.action).startsWith('sales_recon_')&&!['workbook_map','workbook_map_bulk','workbook_map_groups','workbook_map_periods','workbook_split','workbook_mapping_undo'].includes(p.action))return undefined;
 if(a.category_code==='INTERN'&&p.action!=='accounting_catalog')fail(403,'A staff preparer must handle purchase and tax working papers.');
 if(p.action==='accounting_catalog')return {accounts:await tx`select * from erp_private.account_catalog order by code`};
 if(p.action==='accounting_account_add'){
  leader(a);const code=text(p.code,5);if(!/^\d{5}$/.test(code))fail(400,'Use a unique five-digit account code.');const route=Number(p.route);if(![1,2,3].includes(route))fail(400,'Choose a purchase route.');
  const category=text(p.category_code,30);if(route===1&&category!=='STOCK'||route===2&&!/^EXP0[1-9]$/.test(category)||route===3&&!/^PPE[A-Z0-9]*$/.test(category))fail(400,'Choose a valid category for this route.');
  return one(await tx`insert into erp_private.account_catalog(code,name,route,category_code,statement,account_group,catalog_version,status,tax_note,proposed_by) values(${code},${text(p.name,160)},${route},${category},${choice(p.statement,['Statement of financial position','Profit or loss'])},'Custom account','CUSTOM-2026','Draft',${text(p.notes,2000)},${a.staff_id}) returning code`);
 }
 if(p.action==='accounting_account_approve'){if(a.category_code!=='PARTNER')fail(403,'Partner approval required.');const r=one(await tx`select * from erp_private.account_catalog where code=${text(p.code,5)} for update`);current(r,p);if(r.status!=='Draft')fail(400,'Choose a draft account.');if(r.proposed_by&&String(r.proposed_by)===String(a.staff_id))fail(403,'The person who proposed this account cannot approve it.');if(!r.proposed_by)fail(409,'The proposer for this draft account could not be identified. Re-enter it as a new proposal before approval.');await tx`update erp_private.account_catalog set status='Active',approved_by=${a.staff_id},approved_at=now() where code=${r.code}`;return {ok:true};}
 const pid=uuid(p.project_id|| (p.row_id?(await tx`select r.project_id from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.row_id=${uuid(p.row_id)} and b.archived_at is null`)[0]?.project_id:null));
 const project=one(await tx`select * from erp_private.projects where project_id=${pid} and deleted_at is null`);
 const policy=(await tx`select * from erp_private.accounting_policies where client_id=${project.client_id}`)[0];
 if(p.action==='accounting_stock_category_add'){
  leader(a);const activity=p.activity_id?uuid(p.activity_id):null;
  if(activity)one(await tx`select activity_id from erp_private.client_activities where activity_id=${activity} and client_id=${project.client_id}`);
  const use=choice(p.inventory_use,['Goods for resale','Construction raw materials','Other inventory']),name=text(p.stock_class,100);
  if(/^(?:n\/?a|not applicable|—|-)$/i.test(name))fail(400,'Enter the actual product or material category.');
  await tx`insert into erp_private.stock_categories(client_id,activity_id,inventory_use,stock_class,created_by) values(${project.client_id},${activity},${use},${name},${a.staff_id}) on conflict do nothing`;
  return {stock_categories:await stockCategoryOptions(tx,project.client_id)};
 }
 if(p.action==='accounting_read')return {policy:policy||null,accounts:await tx`select * from erp_private.account_catalog order by code`,reconciliations:await tx`select reconciliation_id,review_type,starts_on,ends_on,status,prepared_by,revision from erp_private.sales_reconciliations where project_id=${pid} order by ends_on desc,review_type limit 100`};
 if(p.action==='accounting_policy_save'){
  leader(a);const method=choice(p.inventory_method,['Periodic','Perpetual']),note=text(p.notes,2000);if(note.length<10)fail(400,'Document the client inventory method and source.');
  if(policy){current(policy,p);await tx`update erp_private.accounting_policies set inventory_method=${method},notes=${note},configured_by=${a.staff_id} where client_id=${project.client_id}`;}else await tx`insert into erp_private.accounting_policies(client_id,inventory_method,notes,configured_by) values(${project.client_id},${method},${note},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='workbook_mapping_undo'){
  await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':tax'},0))`;
  const r=one(await tx`select r.*,b.period_start,b.period_end from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.row_id=${uuid(p.row_id)} and r.project_id=${pid} and b.archived_at is null for update of r`);current(r,p);
  const history=one(await tx`select * from erp_private.mapping_history where row_id=${r.row_id} order by after_revision desc limit 1`);
  if(history.changed_by!==a.staff_id||history.after_revision!==r.revision||r.is_split_parent||r.parent_row_id)fail(409,'Only your latest unreviewed mapping can be undone. Refresh and review this row.');
  if(!(await tx`select erp_private.tax_period_open(${pid}::uuid,${r.period_start}::date,${r.period_end}::date) as open`)[0].open)fail(400,'Submitted or locked work cannot be undone.');
  if((await tx`select row_id from erp_private.tax_row_reviews where row_id=${r.row_id} and source_revision=${r.revision} and decision in ('Eligible','Excluded','Confirmed')`).length)fail(400,'Independently reviewed mapping cannot be undone. Use a controlled correction.');
  const v=history.before_mapping;await tx`select set_config('erp.mapping_operation','undo',true)`;
  await tx`update erp_private.workbook_rows set route=${v.route},category_code=${v.category_code},account_code=${v.account_code},narration=${v.narration},asset_details=${v.asset_details},review_details=${tx.json(v.review_details)},first_use_status=${v.first_use_status},first_use_date=${v.first_use_date} where row_id=${r.row_id}`;return {ok:true};
 }
 // Build 2894: one save maps several accounts. Each group is one account with its own rows (and, for an asset, its own description and first-use date); every group runs through exactly the same checks and
// writes as a one-account bulk mapping, in the same transaction, so either every group is mapped or none is. The "I confirm these uploaded codes" attestation is the person's and is passed through unchanged.
 if(p.action==='workbook_map_groups'){
  if(project.status==='Archived')fail(400,'Archived projects cannot change.');
  const groups=Array.isArray(p.groups)?p.groups:[];if(!groups.length||groups.length>30)fail(400,'Choose between 1 and 30 account groups.');
  const seen=new Set<string>();let total=0;
  for(const g of groups){if(!Array.isArray(g.rows)||!g.rows.length)fail(400,'Every group needs at least one row.');for(const r of g.rows){const k=String(r.row_id);if(seen.has(k))fail(400,'A row was selected more than once.');seen.add(k);total++;}}
  if(total>500)fail(400,'Select 1–500 rows.');
  const done:any[]=[];let count=0;
  for(const [i,g] of groups.entries()){
   try{const out=await accountingAction(tx,a,{...p,...g,groups:undefined,action:'workbook_map_bulk',project_id:pid,rows:g.rows,selection_id:undefined,selection_hash:undefined,confirm_uploaded_mapping:p.confirm_uploaded_mapping===true});count+=Number(out.count||0);done.push({account_code:g.account_code,count:out.count});}
   catch(e:any){if(e&&e.status){e.message=`Account ${g.account_code||i+1}: ${e.message} Nothing was mapped.`;}throw e;}
  }
  return {ok:true,count,groups:done};
 }
 // One save for lines of several VAT months (31 Dec 2026). Each month is mapped on its own, with the same checks and its own audit event: a month that is refused is named with its reason and leaves
 // nothing behind, and the others are kept. Every line stays in the VAT month it was imported for. Fixed assets are left out, because each needs its own description and first-use date.
 if(p.action==='workbook_map_periods'){
  if(project.status==='Archived')fail(400,'Archived projects cannot change.');
  if(![1,2].includes(Number(p.route)))fail(400,'Map fixed assets one month at a time: each asset needs its own description and first-use date.');
  await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':tax'},0))`;
  const selection=p.selection_id?one(await tx`select * from erp_private.mapping_selections where selection_id=${uuid(p.selection_id)} and project_id=${pid} and selected_by=${a.staff_id} for update`):null;
  const payload=await digest(['periods',...Object.entries(p).filter(([k])=>!['action','selection_id','selection_hash'].includes(k)).sort(([x],[y])=>x<y?-1:1)]);
  if(selection){
   if(selection.selection_hash!==p.selection_hash)fail(409,'Selection confirmation does not match. Select again.');
   // The same press sent twice, after a lost connection, gets the first answer and writes nothing.
   if(selection.consumed_at){if(selection.result?.payload_hash!==payload)fail(409,'This selection has already been applied with different values.');return selection.result;}
   if(new Date(selection.expires_at).getTime()<Date.now())fail(409,'Selection expired. Apply the filters and select again.');
  }
  const items=selection?selection.rows_snapshot:p.rows;
  if(!Array.isArray(items)||!items.length||items.length>(selection?10000:500))fail(400,'Select 1–500 rows or confirm all matching rows.');
  const wanted=new Map<string,any>(items.map((r:any)=>[uuid(r.row_id),r]));if(wanted.size!==items.length)fail(400,'A row was selected more than once.');
  const found=await tx`select r.row_id,r.normalized,b.period_start from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.project_id=${pid} and b.archived_at is null and r.row_id=any(${tx.array([...wanted.keys()])}::uuid[]) order by r.row_id`;
  if(found.length!==wanted.size)fail(403,'All selected rows must belong to this authorised project.');
  const months=byMonth(found),chosen=Array.isArray(p.periods)?new Set(p.periods.map((x:any)=>date(x))):null;
  if(chosen&&(!chosen.size||[...chosen].some(x=>!months.some(m=>m.period===x))))fail(400,'Choose at least one of the VAT months in this selection.');
  const values={...p,action:'workbook_map_bulk',project_id:pid,selection_id:undefined,selection_hash:undefined,periods:undefined},periods:any[]=[];let count=0,confirmed=0;
  for(const m of months){
   const line={period:m.period,rows:m.rows.length,net:m.net,vat:m.vat};
   if(chosen&&!chosen.has(m.period)){periods.push({...line,status:'Left out',mapped:0});continue;}
   try{const out=await tx.savepoint((t:any)=>accountingAction(t,a,{...values,rows:m.rows.map((r:any)=>({row_id:r.row_id,revision:wanted.get(r.row_id).revision}))},{limit:10000}));count+=out.count;confirmed+=Number(out.confirmed_uploaded_hint_count||0);periods.push({...line,status:'Mapped',mapped:out.count});}
   catch(e:any){if(!e?.status)throw e;periods.push({...line,status:'Refused',mapped:0,reason:String(e.message)});}
  }
  const result={ok:true,count,confirmed_uploaded_hint_count:confirmed,periods,payload_hash:payload};
  // A selection is used up only when something was saved, so a refused save can be corrected and sent again.
  if(selection&&count)await tx`update erp_private.mapping_selections set consumed_at=now(),result=${tx.json(result)} where selection_id=${selection.selection_id}`;
  return result;
 }
 if(['workbook_map','workbook_map_bulk','workbook_split','workbook_mapping_undo'].includes(p.action)){
  if(project.status==='Archived')fail(400,'Archived projects cannot change.');await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':tax'},0))`;
  const selection=p.selection_id?one(await tx`select * from erp_private.mapping_selections where selection_id=${uuid(p.selection_id)} and project_id=${pid} and selected_by=${a.staff_id} for update`):null;
  const mappingHash=await digest([p.route,p.account_code,p.narration||'',p.asset_details||'',p.first_use_status||'',p.first_use_date||'',p.activity_id||'',p.stock_class||'',p.inventory_use||'',p.construction_job||'',p.legal_category||'',p.legal_basis||'',p.evidence||'',p.basis_code||'',p.evidence_reference||'',p.evidence_document_id||'',p.duplicate_reason||'',p.resale_reason||'',p.confirm_uploaded_mapping===true,...(p.override_reason?[p.override_reason]:[])]);
  if(selection){if(selection.selection_hash!==p.selection_hash)fail(409,'Selection confirmation does not match. Select again.');if(selection.consumed_at){if(selection.result?.payload_hash!==mappingHash)fail(409,'This selection has already been applied with different values.');return selection.result;}if(new Date(selection.expires_at).getTime()<Date.now())fail(409,'Selection expired. Apply the filters and select again.');}
  const items=selection?selection.rows_snapshot:p.action==='workbook_map_bulk'?p.rows:[{row_id:p.row_id,revision:p.revision}];if(!Array.isArray(items)||!items.length||items.length>(selection?10000:opts.limit||500))fail(400,'Select 1–500 rows or confirm all matching rows.');
  if(Number(p.route)===1&&p.mapping_options_version===1&&!p.stock_class&&p.action!=='workbook_split')fail(400,'Enter the stock class for the selected activity.');

  const ids=items.map((r:any)=>uuid(r.row_id));if(new Set(ids).size!==ids.length)fail(400,'A row was selected more than once.');
  const rows=await tx`select r.*,b.period_start,b.period_end from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.project_id=${pid} and b.archived_at is null and r.row_id=any(${tx.array(ids)}::uuid[]) order by r.row_id for update of r`;if(rows.length!==ids.length)fail(403,'All selected rows must belong to this authorised project.');
  const clientActivities=await tx`select * from erp_private.client_activities where client_id=${project.client_id} order by effective_from`,selectedActivity=p.activity_id?one(await tx`select * from erp_private.client_activities where activity_id=${uuid(p.activity_id)} and client_id=${project.client_id}`):null,activityByRow=new Map<string,any>();
  for(const row of rows){const at=String(row.normalized.date||day(row.period_start)),available=clientActivities.filter((x:any)=>day(x.effective_from)<=at&&(!x.effective_to||day(x.effective_to)>=at)),chosen=selectedActivity||(available.length===1?available[0]:null);
   if(selectedActivity&&!available.some((x:any)=>x.activity_id===selectedActivity.activity_id))fail(400,`The selected activity does not cover invoice ${row.normalized.invoice||row.source_row} dated ${at}. Split the rows by activity-effective date.`);
   if(available.length>1&&!chosen)fail(400,`Source row ${row.source_row} needs an activity because multiple activities apply on ${at}.`);
   if(Number(p.route)===1&&p.mapping_options_version===1&&!chosen)fail(400,`Source row ${row.source_row} needs a configured activity before it can be classified as inventory.`);
   activityByRow.set(row.row_id,chosen);
  }
  const accounts=await tx`select * from erp_private.account_catalog order by code`,clientMappings=await tx`select erp_account_code,effective_from,effective_to,status from erp_private.client_account_mappings where client_id=${project.client_id} and status in ('Active','Draft')`;
  const chartAt=await chartResolver(tx,project.client_id);
  const clientAccountCovers=(code:string,row:any)=>{const at=String(row.normalized.date||day(row.period_start)),chart=chartAt(at);if(chart&&!chart.codes.has(code))fail(400,chartMessage(code));return clientMappings.some((m:any)=>m.erp_account_code===code&&day(m.effective_from)<=at&&(!m.effective_to||day(m.effective_to)>=at));};
  const selectedRevisions=new Map(items.map((i:any)=>[i.row_id,i]));for(const r of rows)current(r,selectedRevisions.get(r.row_id));
  const closed=await tx`select b.batch_id from erp_private.workbook_batches b where b.batch_id=any(${tx.array([...new Set(rows.map((r:any)=>r.batch_id))])}::uuid[]) and b.archived_at is null and not erp_private.tax_period_open(${pid}::uuid,b.period_start,b.period_end) limit 1`;if(closed.length)fail(400,'This period is submitted or locked.');
  // A change of stock code (50000 in the file, 10190 for the client) is used only after a Partner approved it in the routing map. The database refuses it as well.
  const routingMaps=await tx`select * from erp_private.client_purchase_routing(${project.client_id}::uuid)`;
  const stockChange=(r:any,code:string)=>{const tb=String(r.normalized?.tb_code??'').trim(),at=String(r.normalized.date||day(r.period_start));if(!stockCodeChanges(tb,code))return null;
   const found=stockChangeApproval(routingMaps,{routing_code:r.normalized?.routing_code,tb_code:tb,to:code,date:at});
   // A line that already has this account may still be corrected in other ways.
   if(!found&&String(r.account_code||'')!==String(code))fail(400,`Source row ${r.source_row}: the file says ${tb}, and no approved change lets this client use ${code} on ${at}. A Manager proposes the change in the client's routing map and a Partner approves it first.`);return found;};
  const update=async(r:any,v:any,details:any)=>{await tx`update erp_private.workbook_rows set route=${v.route},category_code=${v.category_code},account_code=${v.account_code},narration=${v.narration},asset_details=${v.asset_details},first_use_status=${v.first_use_status},first_use_date=${v.first_use_date},review_details=${tx.json(details)} where row_id=${r.row_id}`;};
  const activityIds=[...new Set([...activityByRow.values()].filter(Boolean).map((x:any)=>x.activity_id))],activityPolicies=activityIds.length?await tx`select * from erp_private.stock_policy_versions where activity_id=any(${tx.array(activityIds)}::uuid[]) order by effective_from desc`:[];
  const policyFor=(activity:any,at:string)=>{
   const versions=activityPolicies.filter((v:any)=>v.activity_id===activity?.activity_id);
   return versions.length?versions.find((v:any)=>day(v.effective_from)<=at):policy;
  };
  if(p.action==='workbook_split'){
   const r=rows[0],activity=activityByRow.get(r.row_id),dated=policyFor(activity,String(r.normalized.date||day(r.period_start))),parts=splitValues(r,p.parts),values=parts.map((part:any)=>mapValue(r,part,accounts,dated,activity));
   for(const v of values)if(!clientAccountCovers(v.account_code,r)&&String(stockChange(r,v.account_code)?.erp_account_code)!==v.account_code)fail(400,`ERP account ${v.account_code} is not approved for this client and invoice date. Ask a Manager to add or date the client account setup.`);
   await tx`update erp_private.workbook_rows set is_split_parent=true where row_id=${r.row_id}`;
   for(let i=0;i<parts.length;i++){const {amount,vat}=parts[i],n={...r.normalized,amount,vat,gross:vat==null?null:money(amount+vat),line_id:'allocation-'+(i+1),description:values[i].narration},v=values[i];
    const details=inventoryDetails(r,parts[i],activity);if(activity)details.activity_id=activity.activity_id;
    await tx`insert into erp_private.workbook_rows(batch_id,project_id,client_id,dataset,source_row,row_key,raw_values,normalized,route,category_code,narration,asset_details,review_details,account_code,first_use_status,first_use_date,parent_row_id) values(${r.batch_id},${pid},${r.client_id},${r.dataset},${r.source_row},${r.row_key+':allocation:'+(i+1)},${tx.json(r.raw_values)},${tx.json(n)},${v.route},${v.category_code},${v.narration},${v.asset_details},${tx.json(details)},${v.account_code},${v.first_use_status},${v.first_use_date},${r.row_id})`;
   }return {ok:true,count:parts.length};
  }
  // Validate every member before mutating any member. The enclosing transaction is all-or-nothing.
  const categoryChoices=Number(p.route)===1&&p.mapping_options_version===1?await stockCategoryOptions(tx,project.client_id):[];
  const soldVat=(await tx`select vat_categories_sold from erp_private.clients where client_id=${project.client_id}`)[0]?.vat_categories_sold||null,resaleReason=text(p.resale_reason||'',500,false),overrideReason=text(p.override_reason||'',500,false).trim();
  // The account a person chose is not the account of the file's own valid codes. The same goods under the client's stock method need no reason; any other change does.
  const overrideOf=(r:any,code:string,at:string)=>{const hint=r.normalized?.mapping_suggestion;if(!hint?.account_code||String(hint.account_code)===String(code))return null;
   return {uploaded_routing_code:hint.category_code,uploaded_tb_code:String(hint.account_code),account_code:String(code),basis:stockTranslation(hint.account_code,policyFor(activityByRow.get(r.row_id),at)?.inventory_method)===String(code)?'Client stock method':'Chosen by staff'};};
  // Build 2898 (amendment H): confirming an uploaded code pair maps a row only when the pair is approved for the client in the routing map. A valid pair in a file is never approval.
  const approvedRouting=p.confirm_uploaded_mapping===true?await tx`select module,routing_code,item_code,erp_account_code,side,effective_from,effective_to,status,routing_id,version,scope from erp_private.client_purchase_routing(${project.client_id}::uuid)`:[];
  // A standard pair rests on the charts, so the client's approved chart must have the account on the invoice date.
  const changeByRow=new Map<string,any>();
  const values=rows.map((r:any)=>{
   const at=String(r.normalized.date||day(r.period_start));
   const rowActivity=activityByRow.get(r.row_id),rowActivityId=rowActivity?.activity_id||null;
   if(Number(p.route)===1&&p.mapping_options_version===1&&p.stock_class){
    const matching=(x:any)=>x.stock_class===p.stock_class&&(!x.activity_id||x.activity_id===(rowActivityId||''))&&(!x.inventory_use||x.inventory_use===p.inventory_use);
    const old=r.review_details||{},sameOld=old.stock_class===p.stock_class&&(old.activity_id||'')===(rowActivityId||'')&&(old.inventory_use||(['10200','50010'].includes(r.account_code)?'Construction raw materials':['10190','50000'].includes(r.account_code)?'Goods for resale':'Other inventory'))===p.inventory_use;
    if(!categoryChoices.some(matching)&&!sameOld)fail(400,'Choose a configured product category for this activity and inventory use. Ask a Manager to add a missing category.');
   }
   const rowVat=r.normalized?.vat_category;
   if(Number(p.route)===1&&soldVat&&VAT_CATEGORIES.includes(rowVat)&&!soldVat.includes(rowVat)&&resaleReason.length<10)fail(400,`Client does not sell ${rowVat} goods. Choose Expenditure or PPE for source row ${r.source_row}, or enter a reason of at least 10 characters to treat it as resale.`);
   const value=mapValue(r,p,accounts,policyFor(rowActivity,at),rowActivity),hint=r.normalized?.mapping_suggestion;
   if(p.mapping_options_version===1&&overrideOf(r,value.account_code,at)?.basis==='Chosen by staff'&&overrideReason.length<10)fail(400,`Source row ${r.source_row}: the file says ${hint.category_code} / ${hint.account_code} and you chose ${value.account_code}. Say why, and what supports it, in at least 10 characters.`);
   const approvedPair=!!hint&&!!r.normalized?.routing_code&&!!r.normalized?.tb_code&&(()=>{const f=resolveRouting(approvedRouting,{module:'Purchases',routing_code:r.normalized.routing_code,item_code:String(r.normalized.tb_code).trim(),date:at,requireExactItem:true});return f.status==='mapped'&&String(f.mapping.erp_account_code)===String(value.account_code)&&(f.mapping.scope!=='Chart'||!!chartAt(at)?.codes.has(value.account_code));})();
   const confirmedPair=p.confirm_uploaded_mapping===true&&!!hint&&approvedPair&&Number(hint.route)===Number(value.route)&&hint.category_code===value.category_code&&String(hint.account_code)===String(value.account_code);
   if(p.confirm_uploaded_mapping===true&&!confirmedPair)fail(400,`The uploaded routing code ${r.normalized?.routing_code||'(blank)'} and TB code ${r.normalized?.tb_code||'(blank)'} are a valid pair but are not approved for this client. A Manager proposes the pair in the routing map and a different Partner approves it. A valid code in a file is never approval.`);
   const approvedChange=stockChange(r,value.account_code),exactChange=String(approvedChange?.erp_account_code)===String(value.account_code)?approvedChange:null;if(exactChange)changeByRow.set(r.row_id,exactChange);
   if(!clientAccountCovers(value.account_code,r)&&!confirmedPair&&!exactChange)fail(400,`ERP account ${value.account_code} is not approved for this client and invoice date. Confirm an exact valid routing/TB code pair from the upload, or ask a Manager to add a client account mapping (it is reviewed when the journal is approved and posted).`);
   return value;
  });
  const exceptionByRow=await exceptionPatches(tx,a,p,rows,pid),confirmedAt=new Date().toISOString(),updates=rows.map((r:any,i:number)=>{const rowActivity=activityByRow.get(r.row_id),details=inventoryDetails(r,p,rowActivity);for(const k of ['legal_category','legal_basis','evidence'])if(p[k]!==undefined)details[k]=text(p[k],2000,false);if(exceptionByRow.has(r.row_id))Object.assign(details,exceptionByRow.get(r.row_id));if(Number(p.route)===1&&resaleReason)details.resale_reason=resaleReason;if(rowActivity)details.activity_id=rowActivity.activity_id;const hint=r.normalized?.mapping_suggestion,v=values[i],matches=!!hint&&Number(hint.route)===Number(v.route)&&hint.category_code===v.category_code&&String(hint.account_code)===String(v.account_code);if(p.confirm_uploaded_mapping===true&&!matches)fail(400,'The uploaded routing and TB codes do not match every selected row. Reopen the selection and confirm only matching code sets.');if(p.confirm_uploaded_mapping===true)details.mapping_confirmation={method:'Uploaded routing and TB codes',routing_code:hint.category_code,tb_item_code:hint.account_code,confirmed_by:a.staff_id,confirmed_at:confirmedAt};else if(changeByRow.has(r.row_id)){const m=changeByRow.get(r.row_id);details.mapping_confirmation={method:ROUTING_METHOD_LABEL,routing_code:m.routing_code,tb_item_code:String(v.account_code),routing_map_id:m.routing_id,routing_map_version:m.version,routing_map_scope:m.scope,confirmed_by:a.staff_id,confirmed_at:confirmedAt,awaiting_review:true};}else delete details.mapping_confirmation;const over=overrideOf(r,v.account_code,String(r.normalized.date||day(r.period_start)));if(over)details.code_override={...over,...(over.basis==='Chosen by staff'?{reason:overrideReason||null}:{}),by:a.staff_id,at:confirmedAt};else delete details.code_override;return {row_id:r.row_id,...v,review_details:details,uploaded_hint_matches:matches,uploaded_hint:hint||null};});
  for(let i=0;i<updates.length;i+=500)await tx`update erp_private.workbook_rows r set route=v.route,category_code=v.category_code,account_code=v.account_code,narration=v.narration,asset_details=v.asset_details,first_use_status=v.first_use_status,first_use_date=v.first_use_date,review_details=v.review_details from jsonb_to_recordset(${tx.json(updates.slice(i,i+500))}::jsonb) as v(row_id uuid,route integer,category_code text,account_code text,narration text,asset_details text,first_use_status text,first_use_date date,review_details jsonb) where r.row_id=v.row_id`;
  if(selection)await tx`update erp_private.mapping_selections set consumed_at=now(),result=${tx.json({ok:true,count:rows.length,payload_hash:mappingHash})} where selection_id=${selection.selection_id}`;
  const confirmedCount=updates.filter((x:any)=>x.uploaded_hint_matches).length;
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'workbook_rows','BULK_MAPPING',${pid},${tx.json({row_ids:ids,count:rows.length,confirmed_uploaded_hint_count:p.confirm_uploaded_mapping===true?confirmedCount:0,account_mappings:updates.map((x:any)=>({row_id:x.row_id,route:x.route,category_code:x.category_code,account_code:x.account_code,uploaded_codes_confirmed:p.confirm_uploaded_mapping===true&&x.uploaded_hint_matches}))})})`;return {ok:true,count:rows.length,confirmed_uploaded_hint_count:p.confirm_uploaded_mapping===true?confirmedCount:0};
 }
 if(p.action==='accounting_preview'){
  const rows=await tx`select r.*,v.decision,v.source_revision,v.deductible_percentage,v.input_attribution,case when v.input_attribution='Mixed' then erp_private.vat_apportionment_ratio(r.project_id,b.period_start) end apportionment_ratio,case when v.input_attribution='Mixed' then erp_private.vat_apportionment_fraction(r.project_id,b.period_start) end apportionment_fraction from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v using(row_id) where r.project_id=${pid} and b.archived_at is null and r.dataset in ('Purchases','Expenditure','Non-eTIMS') and not r.is_split_parent order by r.source_row limit 10001`;
  if(rows.length>10000)fail(400,'Use smaller project periods.');const lines:any[]=[],issues:string[]=[];
  const clientMappings=await tx`select erp_account_code,effective_from,effective_to,status from erp_private.client_account_mappings where client_id=${project.client_id} and status in ('Active','Draft')`,accounts=await tx`select * from erp_private.account_catalog order by code`,routingMaps=await tx`select routing_id,routing_code,item_code,erp_account_code,effective_from,effective_to,status from erp_private.client_purchase_routing(${project.client_id}::uuid)`;
  for(const r of rows){if(!r.account_code){issues.push('Unmapped row '+r.source_row);continue;}const at=String(r.normalized.date||r.period_start),approved=clientMappings.some((m:any)=>m.erp_account_code===r.account_code&&day(m.effective_from)<=at&&(!m.effective_to||day(m.effective_to)>=at)),hint=r.normalized?.mapping_suggestion,confirmation=r.review_details?.mapping_confirmation,account=accounts.find((x:any)=>x.code===r.account_code),confirmed=['Uploaded routing and TB codes','Auto-mapped — chart verified'].includes(confirmation?.method)&&hint&&String(confirmation.tb_item_code)===String(r.account_code)&&String(hint.account_code)===String(r.account_code)&&String(confirmation.routing_code)===String(hint.category_code)&&String(account?.category_code)===String(hint.category_code)&&Number(account?.route)===Number(hint.route)&&account?.status==='Active'&&!account?.is_legacy;if(!approved&&!confirmed&&!routingConfirmed(confirmation,r.account_code,at,routingMaps)){issues.push('Client account setup does not cover source row '+r.source_row);continue;}const net=Number(r.normalized.amount||0),vat=Number(r.normalized.vat||0),reviewed=r.source_revision===r.revision&&['Eligible','Excluded'].includes(r.decision);if(!reviewed)issues.push('Unreviewed row '+r.source_row);const claimC=reviewed?rowClaimCents(r,Math.round(vat*100)):0;if(claimC===null)issues.push('Calculate the VAT return first: source row '+r.source_row+' is apportioned between taxable and exempt supplies');const claim=(claimC??0)/100;const add=(code:string,value:number)=>lines.push({reference:r.normalized.invoice,source_row:r.source_row,account_code:code,debit:Math.max(0,money(value)),credit:Math.max(0,money(-value))});add(r.account_code,net+vat-claim);if(claim)add('10160',claim);add('20000',-net-vat);}
  return {lines,issues,debit:money(lines.reduce((s,l)=>s+l.debit,0)),credit:money(lines.reduce((s,l)=>s+l.credit,0)),label:'DRAFT accounting preview only. No journal or client ledger has been posted.'};
 }
 if(p.action==='sales_recon_create'){
  const type=choice(p.review_type,['Weekly','Monthly']),start=date(p.starts_on),end=date(p.ends_on);if(!start||!end||end<start||start.slice(0,7)!==end.slice(0,7))fail(400,'Choose a valid review period within one calendar month.');
  const now=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());if(end>now)fail(400,'Do not create a future review.');
  if(type==='Weekly'){const days=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;if(start.slice(0,7)!==now.slice(0,7)||days>7)fail(400,'Weekly reviews are limited to up to seven days in the current month.');}
  if(type==='Monthly'&&(!start.endsWith('-01')||end!==new Date(Date.UTC(Number(start.slice(0,4)),Number(start.slice(5,7)),0)).toISOString().slice(0,10)))fail(400,'Monthly reviews must cover the full calendar month.');
  const existing=await tx`select reconciliation_id from erp_private.sales_reconciliations where project_id=${pid} and review_type=${type} and starts_on=${start} and ends_on=${end}`;if(existing.length)return existing[0];
  return one(await tx`insert into erp_private.sales_reconciliations(project_id,review_type,starts_on,ends_on,prepared_by) values(${pid},${type},${start},${end},${a.staff_id}) returning reconciliation_id`);
 }
 const c=one(await tx`select * from erp_private.sales_reconciliations where reconciliation_id=${uuid(p.reconciliation_id)} and project_id=${pid} for update`);
 if(p.action==='sales_recon_read'){const x=await calculate(tx,c,c.inputs);return {record:c,result:c.status==='Locked'?c.review_snapshot.result:x.result,source_fingerprint:x.fingerprint,deferral:x.deferral,versions:await tx`select version_id,created_at,created_by from erp_private.sales_review_versions where reconciliation_id=${c.reconciliation_id} order by created_at desc`};}
 current(c,p);
 if(p.action==='sales_recon_save'||p.action==='sales_recon_submit'){
  if(c.prepared_by!==a.staff_id||!['Draft','Returned'].includes(c.status))fail(403,'Only the assigned preparer can change a draft or returned review.');
  await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':tax'},0))`;
  const inputs=p.action==='sales_recon_save'?p.inputs:c.inputs;if(!inputs||typeof inputs!=='object'||Array.isArray(inputs)||JSON.stringify(inputs).length>150000)fail(400,'Invalid reconciliation inputs.');
  const x=await calculate(tx,c,inputs);if(p.action==='sales_recon_submit'&&x.result.issues.length)fail(400,x.result.issues.join(' '));
  const status=p.action==='sales_recon_submit'?'Submitted':'Draft';
  await tx`update erp_private.sales_reconciliations set inputs=${tx.json(inputs)},result=${tx.json(x.result)},source_fingerprint=${x.fingerprint},status=${status} where reconciliation_id=${c.reconciliation_id}`;
  if(status==='Submitted'){const snapshot={result:x.result,deferral:x.deferral,inputs,rows:x.rows,source_fingerprint:x.fingerprint,submitted_by:a.staff_id,submitted_at:new Date().toISOString()};await tx`insert into erp_private.sales_review_versions(reconciliation_id,project_id,snapshot,created_by) values(${c.reconciliation_id},${pid},${tx.json(snapshot)},${a.staff_id})`;}
  return {ok:true};
 }
 if(p.action==='sales_recon_review'){
  reviewer(a);if(c.prepared_by===a.staff_id||c.status!=='Submitted')fail(403,'Another reviewer must review a submitted reconciliation.');const status=choice(p.status,['Locked','Returned']),note=text(p.review_note,2000);
  await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':tax'},0))`;const x=await calculate(tx,c,c.inputs);
  if(status==='Locked'&&(x.fingerprint!==c.source_fingerprint||x.result.issues.length))fail(400,'Sources changed or issues remain. Return the review for correction.');
  const snapshot={result:x.result,deferral:x.deferral,inputs:c.inputs,rows:x.rows,source_fingerprint:x.fingerprint,reviewed_by:a.staff_id,reviewed_at:new Date().toISOString()};await tx`update erp_private.sales_reconciliations set status=${status},review_note=${note},reviewed_by=${a.staff_id},review_snapshot=${status==='Locked'?tx.json(snapshot):null} where reconciliation_id=${c.reconciliation_id}`;
  return {ok:true};
 }
 fail(404,'Unknown accounting action.');
}
