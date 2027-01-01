import {fail,uuid} from './validation.mjs';
import {grid} from './catch-up-actions.ts';
import {BLOCKS} from './month-matrix-rules.mjs';
import {clientsWithUsableContact} from './client-contact-readiness.ts';
import {workbook} from './workbook-file.ts';
import {ANNUAL_KINDS,COMPLETION_STAGES,READINESS_STAGES,completionRow,progressRow,progressSheet,progressTotals,readinessRow,sheetRows,totals} from './year-control-rules.mjs';
// Two control registers for management: what is left to complete a year, and what each client needs before the next year's work can run.
// They read only. Row security decides which clients a person sees; the files of KYC are open to Managers and Partners only, so the registers are too.
const ACTIONS=['work_year_completion','work_year_readiness'];
const today=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
const by=(rows:any[])=>new Map<string,any>(rows.map(r=>[r.client_id,r]));
const group=(rows:any[])=>{const m=new Map<string,any[]>();for(const r of rows)m.set(r.client_id,[...(m.get(r.client_id)||[]),r]);return m;};
export async function yearControlAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'The control registers are for Managers and Partners.');
 const now=today(),year=Number(p.year),completion=p.action==='work_year_completion',last=Number(now.slice(0,4))+(completion?0:1);
 if(!Number.isInteger(year)||year<2026||year>last)fail(400,'Choose the year.');
 const firm=p.firm_id?uuid(p.firm_id):null;
 // Every client the firm serves, with or without an engagement, so that none is left out of the register.
 const clients=await tx`select c.client_id,c.company_name client_name,c.kra_pin,c.opening_balance_status='No opening balances' confirmed_none,coalesce(c.year_end_month,12)::int year_end_month,coalesce(c.year_end_day,31)::int year_end_day,
   (select string_agg(distinct f.legal_name,', ') from erp_private.client_firm_links l join erp_private.firms f using(firm_id) where l.client_id=c.client_id) firm_name
  from erp_private.clients c where c.deleted_at is null and c.archived_at is null and c.record_status='Existing' and erp_private.client_allowed(c.client_id)
   and (${firm}::uuid is null or exists(select 1 from erp_private.client_firm_links l where l.client_id=c.client_id and l.firm_id=${firm}::uuid)) order by c.company_name,c.client_id`;
 const ids=tx.array(clients.map((c:any)=>c.client_id)),stages=completion?COMPLETION_STAGES:READINESS_STAGES;
 const facts=clients.length?completion?await completionFacts(tx,clients,ids,year,now):await readinessFacts(tx,clients,ids,year):{rows:[],people:new Map(),late:new Map()};
 const rows=clients.map((c:any,i:number)=>{const who=facts.people.get(c.client_id)||{};return {client_id:c.client_id,client_name:c.client_name,firm_name:c.firm_name,project_id:who.project_id||null,owner:who.owner||null,preparer:who.preparer||null,late:facts.late.get(c.client_id)?.n||0,...facts.rows[i]};});
 if(p.export===true){
  const s=sheetRows(stages,rows),t=totals(stages,rows),bytes=await workbook([[completion?`${year} completion`:`${year} readiness`,s.headers,s.rows],['By stage',['Stage','Done','Not needed','To approve','To finish','Nothing recorded'],t.stages.map((x:any)=>[x.label,x.done,x.na,x.approve,x.work,x.none])],...(completion?[['By month',progressSheet(rows).headers,progressSheet(rows).rows]]:[])]);
  let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {ok:true,base64:btoa(binary),filename:`PCL Nexus - ${year} ${completion?'completion':'readiness'} - ${now}.xlsx`};
 }
 const rates=completion?[]:await tx`select distinct r.label from erp_private.tax_rates r where r.deleted_at is null and not r.is_test and r.status<>'Approved' and r.effective_from<=${year+'-01-31'}::date and r.effective_to>=${year+'-01-01'}::date
   and not exists(select 1 from erp_private.tax_rates k where k.rate_key=r.rate_key and k.deleted_at is null and k.status='Approved' and k.effective_from<=${year+'-01-31'}::date and k.effective_to>=${year+'-01-01'}::date) order by 1`;
 return {ok:true,year,last,today:now,stages,rows,totals:totals(stages,rows),...(completion?{progress:progressTotals(rows)}:{}),rates:rates.map((r:any)=>r.label)};
}
// The engagement that carries the client's work, the people on it, and its late tasks.
async function peopleOf(tx:any,ids:any){
 const people=by(await tx`select distinct on(p.client_id) p.client_id,p.project_id,p.status,p.client_hold is not null hold,erp_private.colleague_label(p.owner_staff_id) owner,erp_private.colleague_label(s.assigned_to) preparer,
   s.project_id is not null scheduled,s.enabled,s.starts_on::text,s.ends_on::text,s.assigned_to is not null has_preparer,s.reviewer_id is not null has_reviewer,
   exists(select 1 from erp_private.project_assignments g where g.project_id=p.project_id and g.deleted_at is null and g.role_on_job in('MANAGER','PARTNER')) lead
  from erp_private.projects p left join erp_private.project_schedules s on s.project_id=p.project_id and s.deleted_at is null
  where p.client_id=any(${ids}::uuid[]) and p.deleted_at is null and p.status<>'Archived' and erp_private.project_allowed(p.project_id) and (p.tax_master or p.service_code in('TAX-COMP','ACC-BOOK'))
  order by p.client_id,(p.status='Active') desc,(p.service_code='TAX-COMP') desc,p.created_at,p.project_id`);
 const late=by(await tx`select p.client_id,count(*)::int n from erp_private.tasks t join erp_private.projects p using(project_id) where p.client_id=any(${ids}::uuid[]) and p.deleted_at is null and t.deleted_at is null and t.status not in('Completed','Cancelled') and (t.due_at at time zone 'Africa/Nairobi')::date<(now() at time zone 'Africa/Nairobi')::date group by 1`);
 return {people,late};
}
// The verified profile decides; when a year has more than one, the obligations of all of them count.
const obligationsOf=async(tx:any,ids:any,from:string,to:string)=>by(await tx`select v.client_id,array_agg(distinct o) obligations from erp_private.client_tax_profiles v cross join lateral unnest(v.obligations) o where v.client_id=any(${ids}::uuid[]) and v.status='Verified' and v.deleted_at is null and v.effective_from<=${to}::date and v.effective_to>=${from}::date group by 1`);
async function completionFacts(tx:any,clients:any[],ids:any,year:number,now:string){
 const from=year+'-01-01',to=year+'-12-31',g=await grid(tx,String(year),from,to,now),rows=by(g.clients),{people,late}=await peopleOf(tx,ids);
 const ob=await obligationsOf(tx,ids,from,to);
 const openings=by(await tx`select distinct on(l.client_id) l.client_id,j.status from erp_private.ledger_journals j join erp_private.ledger_periods l using(period_id) where j.kind='Opening' and l.client_id=any(${ids}::uuid[]) and l.starts_on<=${to}::date and l.ends_on>=${from}::date order by l.client_id,l.starts_on desc,(j.status='Posted') desc,j.created_at desc`);
 const items=new Map<string,number>(),exceptions=new Map<string,Map<string,number>>(),shut=new Map<string,Set<string>>(),inner=(m:Map<string,any>,id:string,make:()=>any)=>{if(!m.has(id))m.set(id,make());return m.get(id);};
 for(const r of await tx`select client_id,to_char(month,'YYYY-MM') "month",open_items,filed from erp_private.month_matrix(${year}::int,true) where open_items<>'{}'::jsonb or filed`){
  const open=BLOCKS.reduce((n:number,k:string)=>n+Number(r.open_items[k]||0),0),months=inner(exceptions,r.client_id,()=>new Map());items.set(r.client_id,(items.get(r.client_id)||0)+open);months.set(r.month,(months.get(r.month)||0)+open);if(r.filed)inner(shut,r.client_id,()=>new Set()).add(r.month);
 }
 // What the month counts need besides the grid: bank statements that agree, sales whose VAT Nexus worked out with no evidence yet, the oldest record that waits, and the opening balances of the next year.
 const banks=group(await tx`select p.client_id,to_char(b.period_start,'YYYY-MM') "from",to_char(b.period_end,'YYYY-MM') "to",coalesce(b.balance_status,'') in('Pass','Overridden') ok from erp_private.workbook_batches b join erp_private.projects p using(project_id) where p.client_id=any(${ids}::uuid[]) and p.deleted_at is null and b.dataset='Bank' and b.archived_at is null and b.period_start<=${to}::date and b.period_end>=${from}::date`);
 const worked=group(await tx`select distinct i.client_id,coalesce(nullif(g->>'month',''),to_char(i.starts_on,'YYYY-MM')) "month" from erp_private.period_imports i cross join lateral jsonb_array_elements(case when jsonb_typeof(i.payload->'groups')='array' then i.payload->'groups' else '[]'::jsonb end) g
  where i.client_id=any(${ids}::uuid[]) and i.kind='Sales' and i.status in('Draft','Returned','Submitted','Confirmed') and i.starts_on<=${to}::date and i.ends_on>=${from}::date and i.payload->>'vat_calculated'='true' and coalesce(nullif(g->>'vat',''),'0')::numeric<>0
   and not exists(select 1 from erp_private.ledger_journals j join erp_private.journal_evidence e using(journal_id) where j.project_id=i.project_id and j.source_snapshot->>'import_id'=i.import_id::text and coalesce(j.source_snapshot->>'month',to_char(j.journal_date,'YYYY-MM'))=coalesce(nullif(g->>'month',''),to_char(i.starts_on,'YYYY-MM')) and e.withdrawn_by is null and e.net_cents is not null)`);
 const oldest=by(await tx`select client_id,((now() at time zone 'Africa/Nairobi')::date-(min(at) at time zone 'Africa/Nairobi')::date)::int days from (
   select i.client_id,i.created_at at from erp_private.period_imports i where i.client_id=any(${ids}::uuid[]) and i.status in('Draft','Returned','Submitted') and i.starts_on<=${to}::date and i.ends_on>=${from}::date
   union all select p.client_id,j.created_at from erp_private.ledger_journals j join erp_private.projects p using(project_id) where p.client_id=any(${ids}::uuid[]) and j.status in('Draft','Returned','Submitted') and j.journal_date between ${from}::date and ${to}::date
   union all select r.client_id,min(b.created_at) from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.client_id=any(${ids}::uuid[]) and b.archived_at is null and r.account_code is null and not r.is_split_parent and r.dataset in('Purchases','Expenditure','Non-eTIMS','Bank') and b.period_start<=${to}::date and b.period_end>=${from}::date group by 1) x group by 1`);
 const next=by(await tx`select distinct on(l.client_id) l.client_id,j.status from erp_private.ledger_journals j join erp_private.ledger_periods l using(period_id) where j.kind='Opening' and l.client_id=any(${ids}::uuid[]) and l.starts_on between ${year+'-01-02'}::date and ${(year+1)+'-12-31'}::date and l.starts_on>coalesce((select max(k.ends_on) from erp_private.ledger_periods k where k.client_id=l.client_id and k.ends_on between ${from}::date and ${to}::date),${to}::date) order by l.client_id,l.starts_on,(j.status='Posted') desc,j.created_at desc`);
 const cases=group(await tx`select distinct on(p.client_id,c.kind,c.starts_on,c.ends_on) p.client_id,c.kind,to_char(c.starts_on,'YYYY-MM') "month",c.status from erp_private.tax_cases c join erp_private.projects p using(project_id)
  where p.client_id=any(${ids}::uuid[]) and p.deleted_at is null and c.deleted_at is null and (c.kind in('VAT','PAYE') and c.starts_on between ${from}::date and ${to}::date or c.kind=any(${tx.array(ANNUAL_KINDS)}::text[]) and c.ends_on between ${from}::date and ${to}::date) order by p.client_id,c.kind,c.starts_on,c.ends_on,c.amendment_no desc`);
 const ends=(c:any)=>`${year}-${String(c.year_end_month).padStart(2,'0')}-${String(Math.min(c.year_end_day,new Date(Date.UTC(year,c.year_end_month,0)).getUTCDate())).padStart(2,'0')}`;
 const dates=tx.array(clients.map(ends)),noStock=new Set((await tx`select x.c client_id from unnest(${ids}::uuid[],${dates}::date[]) x(c,d) where erp_private.client_holds_no_stock(x.c,x.d)`).map((r:any)=>r.client_id));
 const closures=by(await tx`select distinct on(y.client_id) y.client_id,y.status from erp_private.ledger_year_closures y join erp_private.ledger_periods l using(period_id) where y.client_id=any(${ids}::uuid[]) and y.status<>'Withdrawn' and l.ends_on between ${from}::date and ${to}::date order by y.client_id,l.ends_on desc,y.version desc`);
 const counts=group(await tx`select p.client_id,s.status from erp_private.stock_controls s join erp_private.projects p using(project_id) join unnest(${ids}::uuid[],${dates}::date[]) x(c,d) on x.c=p.client_id and x.d=s.ends_on`);
 return {people,late,rows:clients.map((c:any)=>{const cs=cases.get(c.client_id)||[];return {age:oldest.get(c.client_id)?.days??null,
  progress:progressRow({grid:rows.get(c.client_id)||null,months:g.months,obligations:ob.get(c.client_id)?.obligations||null,returns:cs.filter(x=>!ANNUAL_KINDS.includes(x.kind)),bank:banks.get(c.client_id)||[],closed:shut.get(c.client_id)||new Set(),exceptions:exceptions.get(c.client_id)||new Map(),unsupported:new Set((worked.get(c.client_id)||[]).map(x=>x.month)),
   opening:openings.get(c.client_id)?.status||null,confirmed_none:c.confirmed_none,closure:closures.get(c.client_id)?.status||null,next_opening:next.get(c.client_id)?.status||null}),ends:ends(c),in_grid:rows.get(c.client_id)?.project_id||null,...completionRow({grid:rows.get(c.client_id)||null,months:g.months,opening:openings.get(c.client_id)?.status||null,confirmed_none:c.confirmed_none,obligations:ob.get(c.client_id)?.obligations||null,open_items:items.get(c.client_id)||0,
  returns:cs.filter(x=>!ANNUAL_KINDS.includes(x.kind)),holds_stock:!noStock.has(c.client_id),stock:(counts.get(c.client_id)||[]).map(x=>x.status),annual:cs.find(x=>ANNUAL_KINDS.includes(x.kind))?.status||null,closure:closures.get(c.client_id)?.status||null})};})};
}
async function readinessFacts(tx:any,clients:any[],ids:any,year:number){
 // A day in the first month: the year of a client with another year end than December is the one that holds it.
 const from=year+'-01-01',on=year+'-01-31',{people,late}=await peopleOf(tx,ids);
 const kyc=by(await tx`select client_id,verified_by is not null verified,(review_due is not null and review_due>=greatest(${from}::date,(now() at time zone 'Africa/Nairobi')::date)) current,(is_pep or risk_rating='High') edd_needed,edd_approved_by is not null edd_ok from erp_private.client_compliance where client_id=any(${ids}::uuid[]) and deleted_at is null`);
 const sections=group(await tx`select client_id,section_code code,status from erp_private.client_setup_sections where client_id=any(${ids}::uuid[])`),contacts=await clientsWithUsableContact(tx,clients.map(c=>c.client_id));
 // A signed letter counts from the letter register or from the engagement file, as elsewhere in Nexus.
 const letters=by(await tx`select client_id,case when bool_or(good and live) then 'ok' when bool_or(live) then 'waiting' else 'expired' end state from (
   select client_id,confirmed_by is not null good,(expires_on is null or expires_on>=${from}::date) live from erp_private.client_letter_records where superseded_at is null and client_id=any(${ids}::uuid[])
   union all select p.client_id,e.letter_verified_by is not null,(e.letter_expires_on is null or e.letter_expires_on>=${from}::date) from erp_private.engagement_controls e join erp_private.projects p using(project_id) where e.deleted_at is null and p.deleted_at is null and e.signed_letter_id is not null and p.client_id=any(${ids}::uuid[])) x group by 1`);
 const tax=by(await tx`select distinct on(client_id) client_id,status,effective_to::text "to" from erp_private.client_tax_profiles where client_id=any(${ids}::uuid[]) and deleted_at is null and effective_from<=${on}::date and effective_to>=${on}::date order by client_id,(status='Verified') desc,effective_from desc`);
 const ob=await obligationsOf(tx,ids,on,on),before=await obligationsOf(tx,ids,(year-1)+'-01-01',(year-1)+'-12-31');
 const charts=by(await tx`select distinct on(client_id) client_id,status from erp_private.client_chart_versions where client_id=any(${ids}::uuid[]) and status<>'Withdrawn' and effective_from<=${on}::date order by client_id,(status='Approved') desc,created_at desc`);
 const codes=by(await tx`select distinct on(client_id) client_id,status from erp_private.client_routing_map where client_id=any(${ids}::uuid[]) and module='Payroll' and status in('Draft','Active') and effective_from<=${on}::date and coalesce(effective_to,'9999-12-31'::date)>=${on}::date order by client_id,(status='Active') desc`);
 const paid=new Set((await tx`select distinct client_id from erp_private.period_imports where client_id=any(${ids}::uuid[]) and kind='Payroll' and status in('Draft','Returned','Submitted','Confirmed')`).map((r:any)=>r.client_id));
 const stock=by(await tx`select a.client_id,count(*)::int activities,bool_and(a.pack_code='Consultancy') none,count(*) filter(where a.pack_code<>'Consultancy' and not exists(select 1 from erp_private.stock_policy_versions s where s.client_id=a.client_id and s.activity_id=a.activity_id and s.effective_from<=${on}::date))::int missing
  from erp_private.client_activities a where a.client_id=any(${ids}::uuid[]) and a.effective_from<=${on}::date and (a.effective_to is null or a.effective_to>=${on}::date) group by 1`);
 const periods=group(await tx`select l.client_id,l.starts_on::text,l.ends_on::text,l.status,(select j.status from erp_private.ledger_journals j where j.period_id=l.period_id and j.kind='Opening' order by (j.status='Posted') desc,j.created_at desc limit 1) opening from erp_private.ledger_periods l where l.client_id=any(${ids}::uuid[]) and l.starts_on<=${on}::date order by l.client_id,l.starts_on desc`);
 const rolled=by(await tx`select distinct on(client_id) client_id,status from erp_private.client_year_rollovers where client_id=any(${ids}::uuid[]) and status<>'Withdrawn' and new_starts_on<=${on}::date and new_ends_on>=${on}::date order by client_id,created_at desc`);
 return {people,late,rows:clients.map((c:any)=>{
  const id=c.client_id,k=kyc.get(id),p=people.get(id),ls=periods.get(id)||[],period=ls.find(x=>x.ends_on>=on)||null,earlier=ls.find(x=>x!==period&&x.ends_on<on)||null,s=stock.get(id);
  return readinessRow({year,kra_pin:c.kra_pin,kyc_recorded:!!k,kyc_verified:!!k?.verified,kyc_current:!!k?.current,edd_needed:!!k?.edd_needed,edd_ok:!!k?.edd_ok,letter:letters.get(id)?.state||null,tax:tax.get(id)||null,project:p?.status||null,hold:!!p?.hold,lead:!!p?.lead,
   schedule:p?.scheduled?{enabled:!!p.enabled,in_year:p.starts_on<=on&&p.ends_on>=on,preparer:p.has_preparer,reviewer:p.has_reviewer}:null,
   sections:(sections.get(id)||[]).filter(x=>x.code!=='contacts'||contacts.has(id)),chart:charts.get(id)?.status||null,obligations:ob.get(id)?.obligations||before.get(id)?.obligations||null,has_payroll:paid.has(id),paycodes:codes.get(id)?.status||null,
   no_activity:!s,holds_stock:!!s&&!s.none,stock_missing:s?.missing||0,period,rollover:rolled.get(id)?.status||null,opening:period?.opening||null,confirmed_none:c.confirmed_none,earlier_year:earlier?.status||null});
 })};
}
