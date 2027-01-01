import {stockTranslation} from './import-control-rules.mjs';
import {fail,text,uuid} from './validation.mjs';
import {mapValue,inventoryDetails,isCost} from './accounting-rules.mjs';
import {chartResolver} from './client-chart.ts';
import {loadBlocks,isBlocked,HISTORY_METHOD} from './purchase-history.ts';
import {classifyPurchasePair,cleanCode,unmappedByCode} from './routing-map-rules.mjs';
import {stockAccountClosed,noStockReason,NO_STOCK_CODE} from './no-stock-rules.mjs';
// Automatic account mapping (rule kept 17 Nov 2026). A purchase row is mapped when it is imported only if its routing code (column M) AND its TB item code (column N) exactly match a mapping
// in force for the client on the invoice date: a standard pair of the approved master chart (28 Dec 2026), or one that a Partner approved firm-wide or for this client. The client's own mapping of a pair always wins (erp_private.client_purchase_routing). Nothing else is mapped automatically: a valid pair with no approved mapping is "Suggested - Awaiting Approval" (nothing is posted;
// a Manager proposes it and a Partner approves it), and a row missing either code goes to the exception queue. Supplier history and uploaded codes alone never map a row.
// The mapping classifies the row; it never approves input VAT, deductibility or posting. A Manager or Partner can remove it with a reason; a removed row is never mapped automatically again.
// A Manager or Partner can also record a dated supplier override so the same supplier and account are not mapped automatically again.
// An automatic mapping also needs the client's approved chart in force on the invoice date; every row left for staff carries the reason.
// A credit note settled as a prior-period adjustment is left out: it is never mapped or posted in this year (20270306100000).
// A stock line whose client has no stock method yet is classified and marked valuation pending; the database refuses it in a journal until the method is set (20270225100000).
export const RULE_VERSION='Charts and approved pairs, 28 Dec 2026';
export const PENDING_CODE='VALUATION_PENDING';
export const PRIOR_CODE='PRIOR_YEAR_WAITING';
export const SUGGESTED_CODE='SUGGESTED_AWAITING_APPROVAL';
export const AUTO_METHOD='Auto-mapped — chart verified';
export const ROUTING_METHOD='Auto-mapped — approved routing map';
export const CODE_METHODS=['Uploaded routing and TB codes',AUTO_METHOD,HISTORY_METHOD,ROUTING_METHOD];
const day=(v:any)=>String(v instanceof Date?v.toISOString():v).slice(0,10);
const isLeader=(a:any)=>['PARTNER','MANAGER'].includes(a.category_code);

// Is this pair accepted for this client on this date? One answer for the upload, the mapping run and any suggestion: master chart, approved mappings, the client's chart, activity and stock settings, and
// supplier blocks. purchasePairRules loads the settings of a client once; purchasePairCheck answers for one line (normalized: routing_code, tb_code, date, party, vat_category …) and writes nothing.
export async function purchasePairRules(tx:any,clientId:string){
 const accounts=await tx`select * from erp_private.account_catalog order by code`,chartAt=await chartResolver(tx,clientId);
 const policy=(await tx`select * from erp_private.accounting_policies where client_id=${clientId}`)[0];
 const activities=await tx`select * from erp_private.client_activities where client_id=${clientId} order by effective_from`;
 const policies=activities.length?await tx`select * from erp_private.stock_policy_versions where activity_id=any(${tx.array(activities.map((x:any)=>x.activity_id))}::uuid[]) order by effective_from desc`:[];
 const soldVat=(await tx`select vat_categories_sold from erp_private.clients where client_id=${clientId}`)[0]?.vat_categories_sold||null;
 const blocks=await loadBlocks(tx,clientId);
 const routingMap=await tx`select module,routing_code,item_code,erp_account_code,side,effective_from,effective_to,status,routing_id,version,scope from erp_private.client_purchase_routing(${clientId}::uuid)`;
 return {accounts,chartAt,policy,activities,policies,soldVat,blocks,routingMap};
}
export function purchasePairCheck(rules:any,r:any):any{
 const {accounts,chartAt,policy,activities,policies,soldVat,blocks,routingMap}=rules,no=(code:string,reason:string)=>({status:'exception',code,reason});
 try{
   // The firm's approval rule (14 Nov, kept 17 Nov): a row maps automatically only when its routing code AND its TB code exactly match a mapping that a Partner approved for this client
   // for the invoice date. A valid pair with no approved mapping is only a suggestion; a row missing either code is an exception. A valid TB code in a file is never approval, and supplier history never maps a row.
   const rcode=cleanCode(r.normalized.routing_code),tb=String(r.normalized.tb_code??'').trim(),at0=String(r.normalized.date||day(r.period_start));
   const found=classifyPurchasePair(r.normalized,accounts,routingMap,{date:at0,expenditure:r.normalized.template_kind==='B03'});
   let hint:any=null,viaMap:any=null;
   if(found.status==='mapped'){
    const acct=accounts.find((x:any)=>x.code===found.mapping.erp_account_code);
    if(!acct)return no('TB_CODE_UNKNOWN',`TB item code ${found.mapping.erp_account_code} is not an account in the master chart.`);
    hint={route:Number(acct.route),category_code:acct.category_code,account_code:acct.code};viaMap=found.mapping;
   }else if(found.status==='suggested'){
    const sAcct=accounts.find((x:any)=>x.code===tb);if(stockAccountClosed(sAcct,activities,at0))return no(NO_STOCK_CODE,noStockReason(tb,at0));
    return {status:'suggested',code:SUGGESTED_CODE,reason:found.reason,routing_code:rcode,tb_code:tb};
   }else return no(found.code,found.reason);
   const at=String(r.normalized.date||day(r.period_start)),route=Number(hint.route),code=String(hint.account_code??'');
   const account=accounts.find((x:any)=>x.code===code);
   if(r.dataset==='Expenditure'&&route!==2)return no('CODES_INVALID','An expenditure source can only use an expenditure account.');
   if(!account)return no('TB_CODE_UNKNOWN',`TB item code ${code||'(blank)'} is not an account in the master chart.`);
   if(account.is_legacy)return no('TB_CODE_LEGACY',`TB item code ${code} is a legacy account and cannot be used.`);
   if(account.status!=='Active')return no('TB_CODE_INACTIVE',`TB item code ${code} is not active in the master chart.`);
   if(Number(account.route)!==route)return no('ROUTE_DIFFERS',`Routing ${hint.route} differs from the master chart: ${code} is routing ${account.route}.`);
   if(String(account.category_code).toUpperCase()!==String(hint.category_code).toUpperCase())return no('CATEGORY_DIFFERS',`Routing/category code ${hint.category_code} differs from the master chart: ${code} is ${account.category_code}.`);
   if(stockAccountClosed(account,activities,at))return no(NO_STOCK_CODE,noStockReason(account.code,at));
   const block=isBlocked(blocks,r,account.code,at);
   if(block)return no('SUPPLIER_BLOCKED',`A Manager or Partner stopped automatic mapping of this supplier to ${code} from ${day(block.effective_from)}: ${String(block.reason).slice(0,160)}`);
   // The mapping means "verified for this client", so it needs the client's approved chart in force on the invoice date.
   const chart=chartAt(at);
   if(!chart)return no('NO_APPROVED_CHART',`No approved client chart of accounts covers ${at}. Approve the client chart first.`);
   if(!chart.codes.has(account.code))return no('NOT_IN_CHART',`Account ${code} is not in the client's approved chart of accounts for ${at}.`);
   const available=activities.filter((x:any)=>day(x.effective_from)<=at&&(!x.effective_to||day(x.effective_to)>=at)),chosen=available.length===1?available[0]:null;
   if(available.length>1)return no('ACTIVITY_REQUIRED','More than one business activity applies on this date. Choose the activity when mapping.');
   if(route===1){
    if(!chosen)return no('ACTIVITY_REQUIRED','Stock needs one approved business activity on the invoice date.');
    const vat=r.normalized.vat_category;if(soldVat&&['16%','8%','0%','Exempt'].includes(vat)&&!soldVat.includes(vat))return no('VAT_CATEGORY_NOT_SOLD',`VAT category ${vat} is not one of the categories this client sells.`);
   }
   const own=policies.filter((v:any)=>v.activity_id===chosen?.activity_id),dated=own.find((v:any)=>day(v.effective_from)<=at);
   const method=own.length?dated:policy;
   if(route===1&&method?.inventory_method==='Perpetual'&&account.statement!=='Statement of financial position')return no('STOCK_METHOD_DIFFERS',`The client is set to Perpetual stock, but the file uses ${account.code}, a Periodic purchase account. ${stockTranslation(account.code,'Perpetual')?`The same goods belong to ${stockTranslation(account.code,'Perpetual')} under Perpetual stock. A Manager proposes this change once in the client's routing map and a Partner approves it, or corrects the stock method if it is wrong.`:'A Manager confirms the right stock method.'}`);
   if(route===1&&method?.inventory_method==='Periodic'&&stockTranslation(account.code,'Periodic'))return no('STOCK_METHOD_DIFFERS',`The client is set to Periodic stock, but the file uses ${account.code}, an inventory account. The same goods belong to ${stockTranslation(account.code,'Periodic')} under Periodic stock. A Manager proposes this change once in the client's routing map and a Partner approves it, or corrects the stock method if it is wrong.`);
   const v=mapValue(r,{route,account_code:account.code},accounts,method,chosen,{valuation:'pending'}),pending=route===1&&!method?.inventory_method;
   return {status:'mapped',account,chart,chosen,viaMap,pending,route,mapped:v,details:inventoryDetails(r,{route,account_code:account.code},chosen)};
 }catch(e:any){ /* Anything the manual mapping would refuse stays unmapped for staff to resolve, with the reason. */ return no('MAPPING_REFUSED',String(e?.message||'The mapping rules refused this row.').slice(0,300)); }
}

export async function autoMapRows(tx:any,a:any,project:any,scope:{batchId?:string,rowIds?:string[],purchasePage?:{after:string|null,limit:number},runId?:string|null}={}){
 const page=scope.purchasePage;
 const fetched=await tx`with open_batches as materialized (
   select b.batch_id,b.period_start from erp_private.workbook_batches b
   where b.project_id=${project.project_id} and b.archived_at is null
   and (${scope.batchId||null}::uuid is null or b.batch_id=${scope.batchId||null}::uuid)
   and erp_private.tax_period_open(b.project_id,b.period_start,b.period_end)
  )
  select r.*,b.period_start,exists(select 1 from erp_private.prior_period_adjustments g where g.row_id=r.row_id and g.status='PROPOSED') prior_waiting from erp_private.workbook_rows r join open_batches b using(batch_id)
  where r.project_id=${project.project_id} and r.account_code is null and r.parent_row_id is null and not r.is_split_parent
  and r.dataset in ('Purchases','Expenditure') and not erp_private.prior_year_settled(r.row_id)
  and (not ${!!page} or r.dataset='Purchases')
  and coalesce((r.review_details->>'auto_map_blocked')::boolean,false)=false
  and (${scope.rowIds?tx.array(scope.rowIds):null}::uuid[] is null or r.row_id=any(${scope.rowIds?tx.array(scope.rowIds):null}::uuid[]))
  and (${page?.after||null}::uuid is null or r.row_id>${page?.after||null}::uuid)
  order by case when not ${!!page} then r.source_row end,r.row_id limit ${page?page.limit+1:10000}`;
 const rows=page?fetched.slice(0,page.limit):fetched,more=!!page&&fetched.length>page.limit;
 // Every run is kept in the evidence register: each line with its reason before and after. A run read page by page is one run.
 const runId=scope.runId||(rows.length?crypto.randomUUID():null);
 if(runId)await tx`select erp_private.mapping_run_start(${runId}::uuid,${project.project_id}::uuid,${scope.batchId||null}::uuid,${RULE_VERSION})`;
 const keep=async(lines:any[])=>{if(runId)await tx`select erp_private.mapping_run_save(${runId}::uuid,${tx.json(lines)}::jsonb,${!more})`;};
 const progress=page?{checked:rows.length,next_cursor:more?rows.at(-1).row_id:null,run_id:runId}:{};
 if(!rows.length)await keep([]);
 if(!rows.length)return {mapped:0,left_for_staff:0,reasons:{},exceptions:[],...progress};
 const pairRules=await purchasePairRules(tx,project.client_id);
 const stamp=new Date().toISOString(),updates:any[]=[],suggested=new Map<string,{routing_code:string,tb_code:string}>();
 const notes=new Map<string,{code:string,reason:string}>(),exceptionCodes=new Map<string,string>();
 for(const r of rows){
  const rcode=cleanCode(r.normalized.routing_code);
  if(rcode)exceptionCodes.set(r.row_id,rcode);
  const found=r.prior_waiting?{status:'exception',code:PRIOR_CODE,reason:'This credit note is for the year before the opening balances, and its adjustment waits for a decision. It is not mapped in this year.'}:purchasePairCheck(pairRules,r);
  if(found.status!=='mapped'){
   if(found.status==='suggested')suggested.set(r.row_id,{routing_code:found.routing_code,tb_code:found.tb_code});
   notes.set(r.row_id,{code:found.code,reason:found.reason});continue;
  }
  const {account,chart,chosen,viaMap,pending,mapped:v,details}=found;
  if(chosen)details.activity_id=chosen.activity_id;delete details.auto_map_note;if(pending)details.valuation_pending=true;else delete details.valuation_pending;
  details.mapping_confirmation={method:ROUTING_METHOD,routing_code:viaMap?viaMap.routing_code:account.category_code,tb_item_code:account.code,chart_version:account.catalog_version??null,client_chart_version_id:chart.version_id??null,client_chart_from:chart.from,mapped_at:stamp,imported_by:a.staff_id,...(viaMap?{routing_map_id:viaMap.routing_id,routing_map_version:viaMap.version,routing_map_scope:viaMap.scope,awaiting_review:true}:{})};
  updates.push({row_id:r.row_id,pending,scope:viaMap.scope,chart:chart.version_id??null,route:v.route,category_code:v.category_code,account_code:v.account_code,narration:v.narration,asset_details:v.asset_details,first_use_status:v.first_use_status,first_use_date:v.first_use_date,review_details:details});
 }
 const mappedIds=new Set(updates.map((u:any)=>u.row_id)),noteUpdates:any[]=[];
 for(const r of rows){const n=notes.get(r.row_id);if(!n||mappedIds.has(r.row_id))continue;const old=r.review_details?.auto_map_note;if(old?.code===n.code&&old?.reason===n.reason)continue;noteUpdates.push({row_id:r.row_id,note:{...n,at:stamp}});}
 for(let i=0;i<noteUpdates.length;i+=500)await tx`update erp_private.workbook_rows r set review_details=coalesce(r.review_details,'{}'::jsonb)||jsonb_build_object('auto_map_note',v.note) from jsonb_to_recordset(${tx.json(noteUpdates.slice(i,i+500))}::jsonb) as v(row_id uuid,note jsonb) where r.row_id=v.row_id and r.account_code is null`;
 const applied:string[]=[];
 for(let i=0;i<updates.length;i+=500){
  const changed=await tx`update erp_private.workbook_rows r set route=v.route,category_code=v.category_code,account_code=v.account_code,narration=v.narration,asset_details=v.asset_details,first_use_status=v.first_use_status,first_use_date=v.first_use_date,review_details=v.review_details from jsonb_to_recordset(${tx.json(updates.slice(i,i+500))}::jsonb) as v(row_id uuid,route integer,category_code text,account_code text,narration text,asset_details text,first_use_status text,first_use_date date,review_details jsonb) where r.row_id=v.row_id and r.account_code is null and coalesce((r.review_details->>'auto_map_blocked')::boolean,false)=false returning r.row_id`;
  for(const row of changed)applied.push(row.row_id);
 }
 if(applied.length)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'workbook_rows','AUTO_MAPPING',${project.project_id},${tx.json({count:applied.length,method:AUTO_METHOD,via_supplier_history:0,row_ids:applied.slice(0,500)})})`;
 const done=new Map(updates.map((u:any)=>[u.row_id,u])),took=new Set(applied);
 await keep(rows.map((r:any)=>{const u:any=done.get(r.row_id),ok=took.has(r.row_id);return {row_id:r.row_id,before:r.review_details?.auto_map_note?.code||null,after:ok?(u.pending?PENDING_CODE:u.scope==='Chart'?'MAPPED_STANDARD_PAIR':'MAPPED_APPROVED_PAIR'):notes.get(r.row_id)?.code||'CHANGED_MEANWHILE',chart:ok?u.chart:null};}));
 const exceptions=rows.filter((r:any)=>!mappedIds.has(r.row_id)&&notes.has(r.row_id)).map((r:any)=>({row_id:r.row_id,source_row:r.source_row,...notes.get(r.row_id)!,routing_code:exceptionCodes.get(r.row_id)||null})),reasons:Record<string,number>={};
 for(const e of exceptions)reasons[e.code]=(reasons[e.code]||0)+1;
 const pairs=new Map<string,{routing_code:string,tb_code:string,rows:number}>();
 for(const x of suggested.values()){const k=x.routing_code+'|'+x.tb_code,cur=pairs.get(k);pairs.set(k,{...x,rows:(cur?.rows||0)+1});}
 const suggestedIds=new Set(suggested.keys());
 return {mapped:applied.length,valuation_pending:applied.filter(id=>(done.get(id) as any).pending).length,left_for_staff:rows.length-applied.length,suggested_awaiting_approval:suggestedIds.size,exception_queue:exceptions.filter((e:any)=>!suggestedIds.has(e.row_id)).length,suggested_pairs:[...pairs.values()].sort((x,y)=>y.rows-x.rows),reasons,exceptions:exceptions.slice(0,200),unmapped_routing_codes:unmappedByCode(exceptions),via_alias:0,via_routing_map:applied.length,...progress};
}

export async function autoMapAction(tx:any,a:any,p:any){
 if(!['workbook_auto_map','workbook_auto_map_purchases','workbook_mapping_runs','workbook_mapping_remove','workbook_supplier_blocks','workbook_supplier_block_end'].includes(p.action))return undefined;
 const pid=uuid(p.project_id),project=(await tx`select * from erp_private.projects where project_id=${pid} and deleted_at is null`)[0];
 if(!project)fail(403,'This project is not available to your account.');
 if(p.action==='workbook_mapping_runs')return {ok:true,runs:await tx`select * from erp_private.mapping_run_list(${pid}::uuid)`};
 if(project.status==='Archived')fail(400,'Archived projects retain read-only accounting history.');
 if(['workbook_auto_map','workbook_auto_map_purchases'].includes(p.action)){
  if(a.category_code==='INTERN')fail(403,'Assigned accounting staff are required.');
  await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':tax'},0))`;
  const purchasePage=p.action==='workbook_auto_map_purchases'?{after:p.after_row_id?uuid(p.after_row_id):null,limit:200}:undefined;
  return {ok:true,...await autoMapRows(tx,a,project,{purchasePage,runId:purchasePage&&p.run_id?uuid(p.run_id):null})};
 }
 if(p.action==='workbook_supplier_blocks'){
  const list=await tx`select b.block_id,b.party_pin,b.account_code,c.name account_name,b.effective_from,b.reason,b.created_at,b.ended_at,b.end_reason,s.full_name created_by_name
   from erp_private.supplier_mapping_blocks b join erp_private.account_catalog c on c.code=b.account_code left join erp_private.staff_members s on s.staff_id=b.created_by
   where b.client_id=${project.client_id} order by b.ended_at is not null,b.created_at desc limit 200`;
  return {ok:true,blocks:list};
 }
 if(p.action==='workbook_supplier_block_end'){
  if(!isLeader(a))fail(403,'Only a Manager or Partner can end a supplier mapping rule.');
  const why=text(p.reason||'',1000,false).trim();if(why.length<10)fail(400,'Give the reason for ending the rule (at least 10 characters).');
  const bid=uuid(p.block_id),b=(await tx`select * from erp_private.supplier_mapping_blocks where block_id=${bid} and client_id=${project.client_id} for update`)[0];
  if(!b)fail(403,'This supplier rule is not available to your account.');if(b.ended_at)fail(409,'This supplier rule has already ended.');
  await tx`update erp_private.supplier_mapping_blocks set ended_at=now(),ended_by=${a.staff_id},end_reason=${why} where block_id=${bid}`;
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'supplier_mapping_blocks','SUPPLIER_MAPPING_RULE_ENDED',${bid},${tx.json({party_pin:b.party_pin,account_code:b.account_code,reason:why})})`;
  return {ok:true,ended:1};
 }
 if(!isLeader(a))fail(403,'Only a Manager or Partner can remove an automatic mapping.');
 const reason=text(p.reason||'',1000,false).trim();if(reason.length<10)fail(400,'Give the reason for removing the mapping (at least 10 characters).');
 const ids=Array.isArray(p.row_ids)?[...new Set(p.row_ids.map((x:any)=>uuid(x)))]:[];if(!ids.length||ids.length>500)fail(400,'Select between 1 and 500 rows.');
 const rows=await tx`select r.*,b.period_start,b.period_end from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.project_id=${pid} and b.archived_at is null and r.row_id=any(${tx.array(ids)}::uuid[]) order by r.row_id for update of r`;
 if(rows.length!==ids.length)fail(403,'All selected rows must belong to this authorised project.');
 const stamp=new Date().toISOString(),updates:any[]=[],returnCases=new Map<string,any>(),wantBlock=p.block_supplier===true||p.block_supplier==='true'||p.block_supplier==='on',blockDates=new Map<string,{pin:string,account:string,from:string}>();
 for(const r of rows){
  if(!isCost(r)||!r.account_code)fail(400,`Source row ${r.source_row} is not mapped.`);
  const method=r.review_details?.mapping_confirmation?.method;
  if(!CODE_METHODS.includes(method))fail(400,`Source row ${r.source_row} was mapped by staff in the mapping screen. Correct it there; only mappings made from the uploaded codes are removed here.`);
  const open=(await tx`select erp_private.tax_period_open(${pid}::uuid,${day(r.period_start)}::date,${day(r.period_end)}::date) as open`)[0].open;
  if(!open){
   // A submitted period is not frozen: the review is cancelled and the case goes back to its preparer. A locked or filed period is corrected only by a controlled adjustment.
   const cases=await tx`select case_id,status,kind,starts_on,ends_on from erp_private.tax_cases where project_id=${pid} and status in ('Submitted','Locked','Filed') and starts_on<=${day(r.period_end)}::date and ends_on>=${day(r.period_start)}::date`;
   if(!cases.length||cases.some((c:any)=>c.status!=='Submitted'))fail(400,`The period of source row ${r.source_row} is locked or filed. Correct it through a controlled adjustment; the original posting is kept.`);
   for(const c of cases)returnCases.set(c.case_id,c);
  }
  const used=(await tx`select journal_id from erp_private.ledger_sources where source_kind='Workbook row' and source_key=${r.row_id}::text limit 1`)[0];
  if(used)fail(400,`Source row ${r.source_row} is already in a journal. Return or reverse that journal first.`);
  const details={...(r.review_details||{})};delete details.mapping_confirmation;details.auto_map_blocked=true;
  details.mapping_history=[...(Array.isArray(details.mapping_history)?details.mapping_history:[]),{action:'Mapping removed',by:a.staff_id,at:stamp,reason,previous:{route:r.route,category_code:r.category_code,account_code:r.account_code,method},uploaded_codes:r.normalized?.mapping_suggestion||null}];
  if(wantBlock){
   const pin=String(r.normalized?.party_pin||'').trim().toUpperCase();if(!pin)fail(400,`Source row ${r.source_row} has no supplier PIN, so a supplier rule cannot be recorded for it.`);
   const from=String(r.normalized?.date||day(r.period_start)).slice(0,10),k=pin+'|'+r.account_code,old=blockDates.get(k);
   if(!old||from<old.from)blockDates.set(k,{pin,account:r.account_code,from});
  }
  updates.push({row_id:r.row_id,review_details:details,previous:{route:r.route,category_code:r.category_code,account_code:r.account_code,method}});
 }
 let blocked=0;
 for(const b of blockDates.values()){
  const cur=(await tx`select block_id,effective_from from erp_private.supplier_mapping_blocks where client_id=${project.client_id} and party_pin=${b.pin} and account_code=${b.account} and ended_at is null for update`)[0];
  if(cur)continue; // a rule for this supplier and account is already in force; end it first to record a different date
  await tx`insert into erp_private.supplier_mapping_blocks(client_id,party_pin,account_code,effective_from,reason,created_by) values(${project.client_id},${b.pin},${b.account},${b.from},${reason},${a.staff_id})`;blocked++;
 }
 for(const c of returnCases.values())await tx`update erp_private.tax_cases set status='Returned',reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${('Review cancelled: a Manager or Partner removed an account mapping in this period. Reason: '+reason).slice(0,2000)} where case_id=${c.case_id} and status='Submitted'`;
 for(const u of updates)await tx`update erp_private.workbook_rows set route=null,category_code=null,account_code=null,asset_details=null,first_use_status=null,first_use_date=null,review_details=${tx.json(u.review_details)} where row_id=${u.row_id}`;
 await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values) values(${a.auth_user_id},current_user,'workbook_rows','MAPPING_REMOVED',${pid},${tx.json({rows:updates.map((u:any)=>({row_id:u.row_id,...u.previous}))})},${tx.json({status:'Unmapped',reason,removed_by:a.staff_id})})`;
 return {ok:true,removed:updates.length,returned_cases:returnCases.size,supplier_rules:blocked};
}
