import {fail,text,uuid} from './validation.mjs';
import {cleanCode} from './routing-map-rules.mjs';
// The firm-wide purchase mappings (27 Dec 2026): a routing code and TB code pair is proposed once by a Manager or Partner, approved once by a Partner who did not propose it, and then serves every client.
// The database holds the rules (20270201100000_firm_routing_map.sql). A client's own mapping of a pair, or an exception with a reason, keeps the firm-wide one away from that client. Nothing here posts anything.
const ACTIONS=['routing_map_firm_read','routing_map_firm_propose','routing_map_firm_approve','routing_map_firm_end','routing_map_firm_withdraw','routing_map_firm_waiting','routing_map_firm_client','routing_map_firm_except','routing_map_firm_except_end'];
const isDate=(v:any)=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))&&!Number.isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const startDate=(v:any)=>isDate(v)?String(v):fail(400,'Enter the date it applies from.');
const why=(v:any)=>{const s=text(v||'',500,false).trim();if(s.length<10)fail(400,'Say why (at least 10 characters).');return s;};
const isLeader=(a:any)=>['PARTNER','MANAGER'].includes(a.category_code);
const pairLabel=(x:any)=>`${x.routing_code} / ${x.item_code}`;

export async function firmRoutingAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(['INTERN','ADMIN'].includes(a.category_code))fail(403,'The routing map is maintained by staff with client access.');
 if(p.action==='routing_map_firm_client'){
  const cid=uuid(p.client_id);if(!(await tx`select client_id from erp_private.clients where client_id=${cid}`).length)fail(403,'This is unavailable to your account.');
  const maps=await tx`select q.routing_id,q.version,q.routing_code,q.item_code,q.effective_from::text,q.effective_to::text,c.name account_name from erp_private.client_purchase_routing(${cid}::uuid) q left join erp_private.account_catalog c on c.code=q.erp_account_code where q.scope='Firm' order by q.routing_code,q.item_code,q.effective_from`;
  // Standard pairs come from the charts. Only the ones this client's lines use are listed.
  const standard=await tx`select q.routing_code,q.item_code,q.effective_to::text,c.name account_name,u.rows from erp_private.client_purchase_routing(${cid}::uuid) q join (select upper(btrim(r.normalized->>'routing_code')) routing_code,btrim(r.normalized->>'tb_code') item_code,count(*)::int rows from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.client_id=${cid} and b.archived_at is null and not r.is_split_parent and r.dataset in ('Purchases','Expenditure') group by 1,2) u using(routing_code,item_code) left join erp_private.account_catalog c on c.code=q.erp_account_code where q.scope='Chart' order by u.rows desc,q.item_code limit 200`;
  const exceptions=await tx`select x.exception_id,x.routing_code,x.item_code,x.effective_from::text,x.reason,erp_private.reviewer_label(x.created_by) created_by_name from erp_private.firm_routing_exceptions x where x.client_id=${cid} and x.ended_at is null order by x.routing_code,x.item_code`;
  return {ok:true,maps,standard,exceptions,can_except:isLeader(a),can_end_exception:a.category_code==='PARTNER'};
 }
 if(p.action==='routing_map_firm_waiting')return {ok:true,projects:await waiting(tx)};
 if(!isLeader(a))fail(403,'A Manager or Partner maintains the firm-wide mappings.');
 if(p.action==='routing_map_firm_read'){
  const maps=await tx`select m.routing_id,m.version,m.routing_code,m.item_code,m.effective_from::text,m.effective_to::text,m.status,m.created_by,erp_private.reviewer_label(m.created_by) created_by_name,erp_private.reviewer_label(m.approved_by) approved_by_name,m.closed_reason,m.revision,c.name account_name
   from erp_private.firm_routing_map m left join erp_private.account_catalog c on c.code=m.erp_account_code order by m.status='Inactive',m.routing_code,m.item_code,m.effective_from desc limit 1000`;
  const found=await tx`select upper(btrim(r.normalized->>'routing_code')) routing_code,btrim(r.normalized->>'tb_code') item_code,count(*)::int rows,count(distinct r.client_id)::int clients,min(coalesce(nullif(r.normalized->>'date',''),b.period_start::text)) first_date
   from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where b.archived_at is null and r.account_code is null and r.parent_row_id is null and not r.is_split_parent and not erp_private.prior_year_settled(r.row_id) and r.dataset in ('Purchases','Expenditure')
    and r.review_details->'auto_map_note'->>'code'='SUGGESTED_AWAITING_APPROVAL' group by 1,2 order by rows desc,1,2 limit 500`;
  const codes=found.map((x:any)=>x.item_code),accounts=new Map((await tx`select code,name,category_code from erp_private.account_catalog where status='Active' and not is_legacy and code=any(${tx.array(codes)}::text[])`).map((x:any)=>[x.code,x]));
  const pairs=found.map((x:any)=>{const account:any=accounts.get(x.item_code),open=maps.find((m:any)=>m.status!=='Inactive'&&!m.effective_to&&m.routing_code===x.routing_code&&m.item_code===x.item_code);
   return {...x,first_date:String(x.first_date).slice(0,10),account_name:account?.name||'',follows_chart:!!account&&cleanCode(account.category_code)===x.routing_code,state:open?.status||null};});
  const [sole]=await tx`select erp_private.sole_active_partner() v`,projects=await waiting(tx);
  return {ok:true,maps,pairs,ready_rows:projects.reduce((n:number,x:any)=>n+x.rows,0),sole_partner:!!sole.v,me:{staff_id:a.staff_id,category_code:a.category_code}};
 }
 if(p.action==='routing_map_firm_propose'){
  const pairs=Array.isArray(p.pairs)?p.pairs:[],from=startDate(p.effective_from);if(!pairs.length||pairs.length>200)fail(400,'Choose between 1 and 200 pairs.');
  const accounts=new Map((await tx`select code,category_code,status,is_legacy,route from erp_private.account_catalog`).map((x:any)=>[x.code,x])),problems:any[]=[],seen=new Set<string>();let saved=0;
  for(const raw of pairs){
   const x={routing_code:cleanCode(raw.routing_code),item_code:String(raw.item_code??'').trim()},label=pairLabel(x),account:any=accounts.get(x.item_code);if(seen.has(label))continue;seen.add(label);
   if(!account||account.status!=='Active'||account.is_legacy||![1,2,3].includes(Number(account.route))){problems.push({pair:label,issue:'The TB code is not an active purchase account.'});continue;}
   if(cleanCode(account.category_code)!==x.routing_code){problems.push({pair:label,issue:`The chart of accounts puts ${x.item_code} under ${account.category_code}. Correct the file, or approve the pair for the one client.`});continue;}
   if((await tx`select 1 from erp_private.firm_routing_map where routing_code=${x.routing_code} and item_code=${x.item_code} and status in ('Draft','Active') and coalesce(effective_to,'9999-12-31'::date)>=${from}::date limit 1`).length){problems.push({pair:label,issue:'A draft or approved firm-wide mapping already covers this pair.'});continue;}
   await tx`insert into erp_private.firm_routing_map(routing_code,item_code,erp_account_code,effective_from,created_by) values(${x.routing_code},${x.item_code},${x.item_code},${from},${a.staff_id})`;saved++;
  }
  if(!saved)fail(400,problems.slice(0,5).map(x=>`${x.pair}: ${x.issue}`).join(' '));
  return {ok:true,saved,problems};
 }
 if(p.action==='routing_map_firm_approve'){
  if(a.category_code!=='PARTNER')fail(403,'A Partner approves a firm-wide mapping. A Manager proposes it.');
  const items=Array.isArray(p.items)?p.items:[],wanted=new Map(items.map((x:any)=>[uuid(x?.routing_id),String(x?.revision)]));if(!wanted.size||wanted.size>200)fail(400,'Choose between 1 and 200 mappings.');
  const ids=[...wanted.keys()],rows=await tx`select * from erp_private.firm_routing_map where routing_id=any(${tx.array(ids)}::uuid[]) order by routing_id for update`;
  if(rows.length!==ids.length||rows.some((x:any)=>x.status!=='Draft'||String(x.revision)!==wanted.get(x.routing_id)))fail(409,'A mapping changed or was already approved. Nothing was approved; refresh and choose again.');
  const mine=rows.filter((x:any)=>x.created_by===a.staff_id);if(mine.length)fail(403,`A Partner who did not propose a mapping must approve it. You proposed: ${mine.slice(0,8).map(pairLabel).join(', ')}. Nothing was approved.`);
  const done=await tx`update erp_private.firm_routing_map set status='Active',approved_by=${a.staff_id},approved_at=now() where routing_id=any(${tx.array(ids)}::uuid[]) and status='Draft' returning routing_id`;
  if(done.length!==ids.length)fail(409,'Some mappings changed while approving. Nothing was approved; refresh and try again.');
  return {ok:true,approved:done.length,projects:await waiting(tx)};
 }
 if(p.action==='routing_map_firm_except'){
  const cid=uuid(p.client_id),code=cleanCode(p.routing_code),item=String(p.item_code??'').trim(),from=startDate(p.effective_from),reason=why(p.reason);
  if(!(await tx`select 1 from erp_private.clients where client_id=${cid}`).length)fail(403,'This is unavailable to your account.');
  if(!(await tx`select 1 from erp_private.client_purchase_routing(${cid}::uuid) where scope<>'Client' and routing_code=${code} and item_code=${item} limit 1`).length)fail(409,'This client does not use a firm-wide or standard mapping for this pair.');
  if((await tx`select 1 from erp_private.firm_routing_exceptions where client_id=${cid} and routing_code=${code} and item_code=${item} and ended_at is null`).length)fail(409,'This client already has an exception for this pair.');
  await tx`insert into erp_private.firm_routing_exceptions(client_id,routing_code,item_code,effective_from,reason,created_by) values(${cid},${code},${item},${from},${reason},${a.staff_id})`;
  return {ok:true};
 }
 if(p.action==='routing_map_firm_except_end'){
  if(a.category_code!=='PARTNER')fail(403,'A Partner lets a client use the firm-wide mapping again.');
  const r=await tx`update erp_private.firm_routing_exceptions set ended_by=${a.staff_id},ended_at=now(),end_reason=${why(p.reason)} where exception_id=${uuid(p.exception_id)} and client_id=${uuid(p.client_id)} and ended_at is null returning exception_id`;
  if(!r.length)fail(409,'This exception has already ended or is unavailable. Refresh first.');
  return {ok:true};
 }
 const reason=why(p.reason),id=uuid(p.routing_id),m=(await tx`select *,effective_from::text as start_day from erp_private.firm_routing_map where routing_id=${id} for update`)[0];
 if(!m||String(m.revision)!==String(p.revision))fail(409,'This mapping changed. Refresh before continuing.');
 if(p.action==='routing_map_firm_end'){
  const to=startDate(p.effective_to);if(m.status!=='Active'||m.effective_to)fail(409,'Only an approved mapping without an end date can be ended.');
  if(to<m.start_day)fail(400,'Enter an end date on or after the start date.');
  await tx`update erp_private.firm_routing_map set effective_to=${to},closed_by=${a.staff_id},closed_at=now(),closed_reason=${reason} where routing_id=${id}`;
  return {ok:true};
 }
 if(m.status==='Inactive')fail(409,'This mapping is already withdrawn.');
 await tx`update erp_private.firm_routing_map set status='Inactive',closed_by=${a.staff_id},closed_at=now(),closed_reason=${reason} where routing_id=${id}`;
 return {ok:true};
}

// Projects this person can open whose waiting purchase lines now have an approved pair. The screen maps them page by page with workbook_auto_map_purchases, so a dropped connection loses nothing.
async function waiting(tx:any){
 return await tx`with lines as materialized (select r.client_id,r.project_id,b.batch_id,upper(btrim(r.normalized->>'routing_code')) routing_code,btrim(r.normalized->>'tb_code') item_code,coalesce(nullif(r.normalized->>'date',''),b.period_start::text) at,b.period_start,b.period_end,r.review_details->'auto_map_note'->>'code' in ('STOCK_METHOD_DIFFERS','MAPPING_REFUSED') needs_change
   from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where b.archived_at is null and r.account_code is null and r.parent_row_id is null and not r.is_split_parent and not erp_private.prior_year_settled(r.row_id) and r.dataset='Purchases'
    and coalesce((r.review_details->>'auto_map_blocked')::boolean,false)=false and r.review_details->'auto_map_note'->>'code' in ('SUGGESTED_AWAITING_APPROVAL','STOCK_METHOD_DIFFERS','MAPPING_REFUSED')),
  maps as materialized (select c.client_id,q.routing_code,q.item_code,q.erp_account_code,q.effective_from,q.effective_to from (select distinct client_id from lines) c cross join lateral erp_private.client_purchase_routing(c.client_id) q),
  open_batches as materialized (select batch_id from (select distinct batch_id,project_id,period_start,period_end from lines) x where erp_private.tax_period_open(x.project_id,x.period_start,x.period_end))
  select l.project_id,count(*)::int rows from lines l join open_batches using(batch_id) join erp_private.projects p on p.project_id=l.project_id and p.status<>'Archived' and p.deleted_at is null
  where exists(select 1 from maps m where m.client_id=l.client_id and m.routing_code=l.routing_code and m.item_code=l.item_code and (not l.needs_change or m.erp_account_code<>l.item_code) and m.effective_from::text<=l.at and (m.effective_to is null or m.effective_to::text>=l.at)) group by l.project_id order by l.project_id`;
}
