import {fail,uuid} from './validation.mjs';
import {monthControl} from './month-work-actions.ts';
import {monthJournalsAction} from './month-journals-actions.ts';
import {monthDays} from './month-journal-rules.mjs';
import {debtorsRead} from './debtors.ts';
import {payablesReport} from './payables.ts';
import {postedVatLedgerBridge} from './vat-workpaper-actions.ts';
import {holdsNoStock} from './no-stock-rules.mjs';
import {CTR_KIND} from './client-tax-report-rules.mjs';
import {packSections,packCount} from './month-pack-rules.mjs';
// The review pack of one client month: 14 sections and the one decision that covers them, the month-end close (month_work_close_decide, unchanged). It reads the records the signed-in person may see and
// changes nothing. When a mapping, a VAT decision, a stock count, a posting or a return figure changes after the approval, the database shows the close as changed (20270228100000).
const parse=(v:any)=>typeof v==='string'?JSON.parse(v):v;
// What a month-end check still misses, in its own words; nothing when it holds.
const gapsOf=(items:any[],key:string)=>items.filter((x:any)=>x.key===key&&!x.ok).map((x:any)=>String(x.detail));
const day=(v:any)=>String(v instanceof Date?v.toISOString():v||'').slice(0,10);
export async function monthPackAction(tx:any,a:any,p:any,storage:any):Promise<any>{
 if(p.action!=='month_pack_read')return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Accounting staff read the monthly pack.');
 const month=/^\d{4}-(0[1-9]|1[0-2])$/.test(String(p.month||''))?String(p.month):fail(400,'Choose the month.'),pid=uuid(p.project_id);
 const project=(await tx`select project_id,client_id from erp_private.projects where project_id=${pid} and deleted_at is null and erp_private.project_allowed(project_id)`)[0];
 if(!project)fail(403,'This engagement is unavailable to your account.');
 const {start,end}=monthDays(month),journals=await monthJournalsAction(tx,a,{action:'month_journals_read',project_id:pid,month},storage);
 const control=await monthControl(tx,project.client_id,start,pid),record=control.month_record,close=record?.close||null;
 const l=(await tx`select * from erp_private.ledger_periods where project_id=${pid} and starts_on<=${start}::date and ends_on>=${end}::date order by starts_on desc limit 1`)[0]||null;
 const sources=await tx`select r.dataset,count(*)::int n,coalesce(sum(erp_private.risk_amount(r.normalized->>'amount')),0)::float8 net,
   count(*) filter(where r.route is null or r.account_code is null)::int unmapped,
   count(*) filter(where r.dataset='Purchases' and r.normalized->>'vat_category'='Unconfirmed' and not (v.source_revision is not distinct from r.revision and coalesce(v.decision,'') in ('Eligible','Excluded') and coalesce(v.vat_rate_key,'')<>''))::int open_vat,
   count(*) filter(where s.ok)::int posted,coalesce(sum(erp_private.risk_amount(r.normalized->>'amount')) filter(where s.ok),0)::float8 posted_net
  from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v on v.row_id=r.row_id
  cross join lateral (select exists(select 1 from erp_private.ledger_sources g join erp_private.ledger_journals j using(journal_id) where g.source_kind='Workbook row' and g.source_key=r.row_id::text and j.status='Posted') ok) s
  where r.project_id=${pid} and b.archived_at is null and not r.is_split_parent and r.dataset in ('Purchases','Expenditure','Non-eTIMS') and not erp_private.prior_year_settled(r.row_id) and coalesce(nullif(r.normalized->>'date',''),b.period_start::text) between ${start} and ${end} group by r.dataset`;
 const lines=l?await tx`select x.account_code,sum(x.debit)::float8 debit,sum(x.credit)::float8 credit from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) where j.period_id=${l.period_id} and j.status='Posted' and j.kind not in ('Opening','Year close') and j.journal_date between ${start}::date and ${end}::date and x.account_code is not null group by x.account_code`:[];
 const [balance]=l?await tx`select coalesce(sum(x.debit),0)::float8 debit,coalesce(sum(x.credit),0)::float8 credit,count(*)::int posted,count(*) filter(where x.account_code is null)::int unassigned,
   (bool_or(j.kind='Opening') or (select c.opening_balance_status='No opening balances' from erp_private.clients c where c.client_id=${project.client_id})) opening
  from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) where j.period_id=${l.period_id} and j.status='Posted' and j.journal_date<=${end}::date`:[null];
 // The latest version of each return that ends with this month: the monthly ones, and the annual one in the last month of the year.
 const cases=(await tx`select distinct on(c.kind) c.*,c.starts_on::text starts_on,c.ends_on::text ends_on from erp_private.tax_cases c where c.project_id=${pid} and c.deleted_at is null and c.ends_on=${end}::date and (c.starts_on=${start}::date or c.kind in ('Company','Individual','Partnership')) order by c.kind,c.amendment_no desc`);
 const vat=cases.find((c:any)=>c.kind==='VAT'),vatResult=vat?parse(['Locked','Filed'].includes(vat.status)?parse(vat.review_snapshot)?.result||vat.result:vat.result):null;
 const safe=async(fn:()=>Promise<any>)=>{try{return await fn();}catch(e:any){if(!e?.status)throw e;return {error:String(e.message)};}};
 const debtors=l?await safe(async()=>{const d=await debtorsRead(tx,l,end);return {balance:d.reconciliation.ledger_10060,difference:d.reconciliation.difference,used:d.customers.length>0};}):{},
  creditors=l?await safe(async()=>{const d=await payablesReport(tx,l,end),used=d.totals.gl_control!==0||d.unassigned.count>0,held=d.checks.filter((c:any)=>['Blocked','Not started'].includes(c.status)).map((c:any)=>c.detail);return {balance:d.totals.gl_control,used,reason:used?held.join(' '):''};}):{};
 const [report]=l?await tx`select k.report_reference reference,exists(select 1 from erp_private.ledger_report_pack_events e where e.pack_id=k.pack_id and e.event='Confirmed') confirmed,
   exists(select 1 from erp_private.ledger_journals j where j.period_id=k.period_id and j.status='Posted' and j.journal_date<=k.as_of and j.posted_at>k.generated_at) stale
  from erp_private.ledger_report_packs k where k.period_id=${l.period_id} and k.pack_kind=${CTR_KIND} and k.as_of=${end}::date order by k.generated_at desc limit 1`:[null];
 const activities=await tx`select pack_code,effective_from,effective_to from erp_private.client_activities where client_id=${project.client_id}`;
 const items=record&&close?(await tx`select erp_private.month_record_check(${record.work_period_id}::uuid) c`)[0].c?.close:null;
 const sections=packSections({control:control.sections,journals,sources,lines,balance,vat:vat?{status:vat.status,bridge:await postedVatLedgerBridge(tx,vat,vatResult||{})}:null,bank_items:items?gapsOf(items,'balances'):null,debtors,creditors,cases,obligations:control.obligations,year_end:l?day(l.ends_on):null,month_end:end,report:report||null,risks:journals.risks||[],holds_stock:!holdsNoStock(activities,end)});
 return {ok:true,project_id:pid,client_name:control.client_name,month,sections,count:packCount(sections),close:close&&{task_id:close.task_id,status:close.status,return_note:close.return_note,outstanding:close.outstanding,...decision(a,record,close)},opened:!!record,filed:!!record?.closed};
}
// What the signed-in person may do with the pack now. The database checks it again.
function decision(a:any,m:any,c:any){
 const waiting=['Submitted','Checked'].includes(c.status)&&!m.closed,own=c.submitted_by===a.staff_id,lead=['PARTNER','MANAGER'].includes(a.category_code);
 const check=waiting&&a.category_code==='SUPERVISOR'&&!own&&c.status==='Submitted',approve=waiting&&lead&&(!own||m.alone&&a.category_code==='PARTNER');
 return {can:check?'check':approve?'approve':null,needs_reason:approve&&(own||c.status==='Submitted'&&c.needs_check)};
}
