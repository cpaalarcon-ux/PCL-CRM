// Compliance alert register (Tax & Returns working area, step 7, 17 Dec 2026).
// tax_alerts_read lists red and amber alerts for one client or every client the person can see. tax_alerts_notify (Managers and
// Partners) sends each red alert once a day to the client owner and the client's tax leads (the owners and the Managers and
// Partners on its tax compliance projects) as an in-app notification. Nothing else is written. No alert compares the ERP with KRA
// pre-filled returns or KRA CSV files.
import {uuid} from './validation.mjs';
import {one} from './suite-actions.ts';
import {financialYear,periodList,iso} from './tax-area-rules.mjs';
import {clientRecords} from './tax-area-actions.ts';
import {TRANSFER_SOURCE} from './tax-tb-rules.mjs';
import {clientAlerts,sortAlerts,alertTotals,ALERT_TONES,ALERT_KINDS} from './tax-alert-rules.mjs';

const nairobiToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const addDays=(s:string,n:number)=>{const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};

export async function buildAlerts(tx:any,clientId:string|null,today:string){
 const clients=clientId
  ?[one(await tx`select client_id,company_name,kra_pin,year_end_month,year_end_day,owner_staff_id,erp_private.staff_name(owner_staff_id) owner_name from erp_private.clients where client_id=${clientId} and deleted_at is null and erp_private.client_allowed(client_id)`)]
  :await tx`select c.client_id,c.company_name,c.kra_pin,c.year_end_month,c.year_end_day,c.owner_staff_id,erp_private.staff_name(c.owner_staff_id) owner_name from erp_private.clients c
    where c.deleted_at is null and erp_private.client_allowed(c.client_id) and exists(select 1 from erp_private.client_tax_obligations o where o.client_id=c.client_id and o.is_selected)
    order by c.company_name limit 1000`;
 if(!clients.length)return [];
 const ids=clients.map((c:any)=>c.client_id);
 const obligations=await tx`select client_id,obligation_code,registered,applicable,client_status,effective_from,effective_to,is_selected from erp_private.client_tax_obligations where client_id=any(${ids}::uuid[]) and is_selected`;
 const ledgers=await tx`select client_id,starts_on::text starts_on,ends_on::text ends_on from erp_private.ledger_periods where client_id=any(${ids}::uuid[])`;
 const from=`${Number(today.slice(0,4))-2}-01-01`,to=addDays(today,400);
 const r=await clientRecords(tx,ids,from,to);
 const filed=await tx`select tc.case_id,p.client_id,tc.kind,tc.starts_on::text starts_on,tc.ends_on::text ends_on,tc.amendment_no,coalesce(tc.review_snapshot->'result',tc.result) result,
   (select coalesce(sum(l.amount),0)::float8 from erp_private.tax_payment_links l join erp_private.tax_cases o on o.case_id=l.case_id where o.project_id=tc.project_id and o.kind=tc.kind and o.starts_on=tc.starts_on and o.ends_on=tc.ends_on and l.removed_at is null) paid,
   exists(select 1 from erp_private.ledger_sources s join erp_private.ledger_journals j on j.journal_id=s.journal_id where s.source_kind=${TRANSFER_SOURCE} and s.source_key=tc.case_id::text and j.status='Posted') transfer_posted
  from erp_private.tax_cases tc join erp_private.projects p on p.project_id=tc.project_id
  where p.client_id=any(${ids}::uuid[]) and tc.status='Filed' and tc.deleted_at is null and erp_private.project_allowed(tc.project_id) and tc.ends_on>=${from}::date
   and not exists(select 1 from erp_private.tax_cases n where n.project_id=tc.project_id and n.kind=tc.kind and n.starts_on=tc.starts_on and n.ends_on=tc.ends_on and n.amendment_no>tc.amendment_no and n.status='Filed' and n.deleted_at is null)`;
 const notices=await tx`select case_id,client_id,notice_type,tax_head,notice_reference,deadline_date::text deadline_date,status from erp_private.kra_cases where client_id=any(${ids}::uuid[]) and status in ('Open','Responded')`;
 const checks=await tx`select distinct on (client_id) itax_check_id,client_id,checked_on::text checked_on,tcc_expires_on::text tcc_expires_on from erp_private.itax_checks where client_id=any(${ids}::uuid[]) order by client_id,checked_on desc,created_at desc`;
 const balances=checks.length?await tx`select itax_check_id,tax_head,main_balance,penalty_interest from erp_private.itax_check_balances where itax_check_id=any(${checks.map((c:any)=>c.itax_check_id)}::uuid[])`:[];
 const all:any[]=[];
 for(const c of clients){
  const mine=(x:any)=>x.client_id===c.client_id,ledgerYears=ledgers.filter(mine);
  const cur=financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears,onDate:today});
  const prev=financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears,onDate:addDays(cur.starts_on,-1)});
  const recs={obligations:obligations.filter(mine),cases:r.cases.filter(mine),filings:r.filings.filter(mine),dues:r.dues.filter(mine),declarations:r.declarations.filter(mine),today};
  const periods=[...periodList({...recs,fy:prev}),...periodList({...recs,fy:cur})].flatMap((g:any)=>g.periods);
  const dueOf=new Map(periods.map((p:any)=>[`${p.code}:${p.starts_on}:${p.ends_on}`,p.due_on]));
  const filedCases=filed.filter(mine).map((x:any)=>({...x,due_on:dueOf.get(`${x.kind}:${x.starts_on}:${x.ends_on}`)||null}));
  const ck=checks.find(mine);
  const check=ck?{...ck,balances:balances.filter((b:any)=>b.itax_check_id===ck.itax_check_id)}:null;
  for(const a of clientAlerts({client:c,periods,filedCases,notices:notices.filter(mine),check,today}))all.push({...a,owner_name:c.owner_name||null});
 }
 return sortAlerts(all);
}

export async function taxAlertAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action==='tax_alerts_read'){
  const today=nairobiToday(),alerts=await buildAlerts(tx,p.client_id?uuid(p.client_id):null,today);
  return {today,alerts,totals:alertTotals(alerts),tones:ALERT_TONES,kinds:ALERT_KINDS,can_notify:['PARTNER','MANAGER'].includes(a.category_code),
   note:'Alerts come from the ERP’s own records: return due dates, reviews, filings, linked payments, the VAT transfer to the TB, KRA notices and the latest iTax check. There are no alerts comparing the ERP with KRA pre-filled returns.'};
 }
 if(p.action==='tax_alerts_notify'){
  const today=nairobiToday(),alerts=(await buildAlerts(tx,p.client_id?uuid(p.client_id):null,today)).filter((x:any)=>x.tone==='red');
  let sent=0;
  for(const x of alerts)sent+=Number((await tx`select erp_private.tax_alert_notify(${x.client_id}::uuid,${x.key},${`${x.company_name}: ${x.title}. ${x.detail}`}) n`)[0].n)||0;
  return {ok:true,red_alerts:alerts.length,notifications_sent:sent,note:'Each red alert is sent once a day to the client owner and its tax leads.'};
 }
 return undefined;
}
