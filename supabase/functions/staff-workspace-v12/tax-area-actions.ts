// Client tax area and firm compliance calendar (Tax & Returns working area, step 1, 17 Dec 2026).
// Two reads, nothing else: tax_area_read builds one client's iTax-style tax area (obligations register, period list by the client's own
// financial year, filing and amendment history, latest iTax check and open notices); tax_calendar_read builds the firm's month grid.
// Both read records that the existing screens already reviewed or posted. They never create, change or post anything, and they do not
// touch data intake (Excel imports, direct entry, the credit register). Access follows the client and project access rules.
import {workList} from './work-list-rules.mjs';
import {choice,fail,uuid} from './validation.mjs';
import {one} from './suite-actions.ts';
import {scheduledYear} from './project-register-rules.mjs';
import {PENALTY_SOURCE,PENALTY_HEADS} from './tax-tb-rules.mjs';
import {PERIOD_STATES,ITAX_TABS,financialYear,obligationRegister,periodList,pageReturnPeriods,areaSummary,complianceCalendarPage,taxRegisterPage,registerExceptions,pageOfPeriod,OBLIGATION_RULES,iso} from './tax-area-rules.mjs';
import {amountDue,paymentState,PAYMENT_STATES} from './tax-payment-rules.mjs';

const nairobiToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());

export async function clientRecords(tx:any,ids:string[],from:string,to:string){
 // The projects this person may open are listed once, and only their returns are read.
 const cases=await tx`with mine as materialized (select p.project_id,p.client_id from erp_private.projects p
   where p.client_id=any(${ids}::uuid[]) and p.project_id=any((select erp_private.my_allowed_project_ids())::uuid[]))
  select tc.case_id,tc.project_id,p.client_id,tc.kind,tc.starts_on,tc.ends_on,tc.status,tc.amendment_no,tc.amends_case_id,tc.amendment_reason,tc.filing_date
  from erp_private.tax_cases tc join mine p on p.project_id=tc.project_id
  where tc.project_id=any((select array_agg(project_id) from mine)::uuid[]) and tc.deleted_at is null and tc.ends_on>=${from}::date and tc.starts_on<=${to}::date`;
 // Excise months come from the excise schedules (Draft = draft, Reviewed = approved, linked return task Completed = filed on its completion date).
 // Withdrawn schedules are left out. They read as cases of kind 'Excise duty' so the period list treats them like any monthly return.
 const excise=await tx`select s.schedule_id,s.client_id,s.starts_on,s.ends_on,s.status,s.total_duty,s.rules_status,t.task_id,t.status task_status,t.project_id,
   case when t.status='Completed' then (t.updated_at at time zone 'Africa/Nairobi')::date end completed_on
  from erp_private.excise_schedules s left join erp_private.excise_schedule_tasks l on l.schedule_id=s.schedule_id
  left join erp_private.tasks t on t.task_id=l.task_id and t.deleted_at is null
  where s.client_id=any(${ids}::uuid[]) and s.status<>'Withdrawn' and erp_private.client_allowed(s.client_id) and s.ends_on>=${from}::date and s.starts_on<=${to}::date`;
 for(const x of excise)cases.push({case_id:x.schedule_id,project_id:x.project_id||null,client_id:x.client_id,kind:'Excise duty',starts_on:x.starts_on,ends_on:x.ends_on,
  status:x.completed_on?'Filed':x.status==='Reviewed'?'Locked':'Draft',amendment_no:0,amends_case_id:null,amendment_reason:null,filing_date:x.completed_on,
  source:'excise_schedule',schedule_status:x.status,total_duty:x.total_duty,rules_status:x.rules_status,task_id:x.task_id,task_status:x.task_status});
 const filings=await tx`select f.case_id,f.client_id,f.filed_on,f.itax_reference,f.prn,f.acknowledgement_status from erp_private.tax_filings f
  where f.client_id=any(${ids}::uuid[]) and f.ends_on>=${from}::date and f.starts_on<=${to}::date`;
 const dues=await tx`select client_id,filing_class,starts_on,ends_on,kra_due_date from erp_private.period_due_dates
  where client_id=any(${ids}::uuid[]) and status='CONFIRMED' and kra_due_date is not null and ends_on>=${from}::date and starts_on<=${to}::date`;
 const declarations=await tx`select client_id,obligation_code,period_month from erp_private.source_declarations
  where client_id=any(${ids}::uuid[]) and status='Active' and period_month between ${from}::date and ${to}::date`;
 return {cases,filings,dues,declarations};
}

// The rest of each line of the tax register: firm, internal date, preparer, reviewer, payment and what needs attention. It reads only the lines on the page.
async function registerLines(tx:any,lines:any[]){
 if(!lines.length)return [];
 const clients=[...new Set(lines.map(l=>l.client_id))],cases=[...new Set(lines.map(l=>l.latest_case_id).filter(Boolean))];
 const from=lines.map(l=>l.starts_on).sort()[0],to=lines.map(l=>l.ends_on).sort().at(-1);
 const firms=await tx`select l.client_id,string_agg(distinct f.firm_code,', ' order by f.firm_code) codes from erp_private.client_firm_links l join erp_private.firms f on f.firm_id=l.firm_id
  where l.client_id=any(${clients}::uuid[]) and l.deleted_at is null group by l.client_id`;
 const periods=await tx`select client_id,starts_on,ends_on,internal_due_date from erp_private.client_periods where client_id=any(${clients}::uuid[]) and internal_due_date is not null and ends_on>=${from}::date and starts_on<=${to}::date`;
 const notices=await tx`select client_id,tax_head,period_start,period_end from erp_private.kra_cases where client_id=any(${clients}::uuid[]) and status in ('Open','Responded') and period_end>=${from}::date and period_start<=${to}::date`;
 const work=cases.length?await tx`select tc.case_id,case when tc.status in ('Locked','Filed') then coalesce(tc.review_snapshot->'result',tc.result) else tc.result end result,
   w.task_id,(t.due_at at time zone 'Africa/Nairobi')::date task_due,t.deadline_kind,p.full_name preparer,upper(p.login_id) preparer_number,r.full_name reviewer,upper(r.login_id) reviewer_number,
   erp_private.colleague_label(tc.prepared_by) preparer_label,erp_private.colleague_label(coalesce(tc.reviewed_by,w.reviewer_id)) reviewer_label,
   (select coalesce(sum(l.amount),0)::float8 from erp_private.tax_payment_links l where l.case_id=tc.case_id and l.removed_at is null) paid,
   (select count(*)::int from erp_private.tax_findings f where f.case_id=tc.case_id and f.status='Open' and f.deleted_at is null) findings
  from erp_private.tax_cases tc left join erp_private.task_procedures w on w.case_id=tc.case_id left join erp_private.tasks t on t.task_id=w.task_id and t.deleted_at is null
  left join erp_private.staff_members p on p.staff_id=tc.prepared_by left join erp_private.staff_members r on r.staff_id=coalesce(tc.reviewed_by,w.reviewer_id)
  where tc.case_id=any(${cases}::uuid[]) and tc.deleted_at is null and erp_private.project_allowed(tc.project_id)`:[];
 // Staff records are closed to Supervisors and Assistants; the label every page uses gives them the same one name and staff number.
 const person=(name:any,number:any,label:any)=>{const [short,code]=String(label||'').split(' · ');return name||short?{full_name:name||short,staff_number:number||code||null}:null;};
 return lines.map(l=>{
  const w=work.find((x:any)=>x.case_id===l.latest_case_id),period=periods.find((x:any)=>x.client_id===l.client_id&&iso(x.starts_on)===l.starts_on&&iso(x.ends_on)===l.ends_on);
  const due=w?amountDue(l.code,w.result):l.excise?l.excise.total_duty:null,pay=w?paymentState(due,w.paid):'no_figure';
  return {client_id:l.client_id,company_name:l.company_name,kra_pin:l.kra_pin,firm_codes:firms.find((x:any)=>x.client_id===l.client_id)?.codes||'',year:l.year,code:l.code,label:l.label,starts_on:l.starts_on,ends_on:l.ends_on,key:l.key,
   due_on:l.due_on,due_confirmed:l.due_confirmed,internal_on:iso(period?.internal_due_date)||(w?.deadline_kind==='Internal target'?iso(w.task_due):null),state:l.state,state_label:l.state_label,overdue:l.overdue,amended:l.amended,nil_declared:l.nil_declared,
   filed_on:l.filed_on,itax_reference:l.itax_reference,acknowledgement:l.acknowledgement,case_id:l.latest_case_id,project_id:l.project_id,
   preparer:person(w?.preparer,w?.preparer_number,w?.preparer_label),reviewer:person(w?.reviewer,w?.reviewer_number,w?.reviewer_label),amount_due:due,paid:w?.paid??null,payment:pay,payment_label:(PAYMENT_STATES as any)[pay],
   exceptions:registerExceptions(l,{notices,findings:w?.findings||0})};
 });
}

export async function taxAreaAction(tx:any,a:any,p:any):Promise<any>{
 // Assigned Intern tasks do not authorise access to the tax register or iTax records.
 if(['tax_area_read','tax_calendar_read'].includes(p.action)&&!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Tax registers require an authorised staff preparer.');
 if(p.action==='tax_area_read'){
  const cid=uuid(p.client_id),today=nairobiToday();
  const pane=p.pane==null?null:choice(p.pane,ITAX_TABS);
  const forPane=(...panes:string[])=>pane===null||panes.includes(pane);
  const pageTabs=['Returns','Ledger','Notices'];
  let entryPage=p.page??0;const entryPageSize=25;
  if(!Number.isInteger(entryPage)||entryPage<0||entryPage>10000||p.page!==undefined&&!pageTabs.includes(pane??''))fail(400,'Choose a valid page for Returns, Ledger or Notices.');
  const c=one(await tx`select client_id,company_name,trading_name,kra_pin,legal_entity_type,year_end_month,year_end_day from erp_private.clients
   where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
  const ledgerYears=await tx`select period_id,project_id,starts_on,ends_on,erp_private.project_allowed(project_id) allowed from erp_private.ledger_periods where client_id=${cid} order by starts_on desc`;
  let endYear=p.year==null||p.year===''?null:Number(p.year);
  // Opened from a project without a year: use that project's own year, but only for a project of this client that the person may open.
  if(endYear===null&&p.project_id){
   const schedule=(await tx`select s.starts_on,s.ends_on from erp_private.projects p join erp_private.project_schedules s on s.project_id=p.project_id and s.deleted_at is null
    where p.project_id=${uuid(p.project_id)} and p.client_id=${cid} and p.deleted_at is null and erp_private.project_allowed(p.project_id)`)[0];
   endYear=scheduledYear(c,schedule,today);
  }
  if(endYear!==null&&!(Number.isInteger(endYear)&&endYear>=2020&&endYear<=2100))fail(400,'Choose a financial year between 2020 and 2100.');
  const fy=financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears,onDate:today,endYear});
  const profile=forPane('Profile & obligations')?(await tx`select profile_id,entity_type,residency,regime,status,effective_from,effective_to from erp_private.client_tax_profiles
   where client_id=${cid} and deleted_at is null order by (status='Verified') desc,effective_to desc limit 1`)[0]||null:null;
  const obligations=forPane('Profile & obligations','Returns')?await tx`select obligation_code,registered,applicable,client_status,effective_from,effective_to,evidence_reference,is_selected
   from erp_private.client_tax_obligations where client_id=${cid} and is_selected`:[];
  const groups=forPane('Returns')?periodList({obligations,...await clientRecords(tx,[cid],fy.starts_on,fy.ends_on),fy,today}):[];
  // The client heading shows the TCC status on every tab, so the latest iTax check is always read; its balances only on the Ledger tab.
  const check=(await tx`select itax_check_id,checked_on,tcc_status,tcc_serial,tcc_expires_on,refund_payable,payment_plan from erp_private.itax_checks
   where client_id=${cid} order by checked_on desc,created_at desc limit 1`)[0]||null;
  const balances=check&&forPane('Ledger')?await tx`select tax_head,main_balance,penalty_interest,advance_payment from erp_private.itax_check_balances where itax_check_id=${check.itax_check_id} order by tax_head`:[];
  // Opened from a line of the register: show the page that holds that period.
  if(pane==='Returns'&&p.period){if(!/^[A-Za-z ]{2,30}:\d{4}-\d{2}-\d{2}$/.test(String(p.period)))fail(400,'Choose a valid return period.');entryPage=pageOfPeriod(groups,String(p.period),entryPageSize);}
  const returnPage=pane==='Returns'?pageReturnPeriods(groups,entryPage,entryPageSize):null;
  let notices:any[]=[],penalties:any[]=[],totalEntries=0;
  if(returnPage)totalEntries=returnPage.total;
  if(forPane('Notices')){
   const [result]=await tx`with visible as materialized (
    select case_id,notice_type,tax_head,notice_reference,period_start,period_end,notice_date,deadline_date,status from erp_private.kra_cases
    where client_id=${cid} and (status in ('Open','Responded') or notice_date>=${today}::date-interval '24 months')
   ), page as (
    select * from visible order by notice_date desc,case_id desc limit ${pane===null?50:entryPageSize} offset ${entryPage*entryPageSize}
   ) select (select count(*)::int from visible) total,
    coalesce((select jsonb_agg(n order by n.notice_date desc,n.case_id desc) from page n),'[]'::jsonb) rows`;
   notices=result.rows;totalEntries=result.total;
  }
  if(forPane('Ledger')){
   const [result]=await tx`with visible as materialized (
    select j.journal_id,j.reference,j.status,j.journal_date::text journal_date,j.source_snapshot->>'tax_head' tax_head,
     j.source_snapshot->>'period_month' period_month,coalesce((j.source_snapshot->>'penalty')::numeric,0)::float8 penalty,
     coalesce((j.source_snapshot->>'interest')::numeric,0)::float8 interest
    from erp_private.ledger_sources s join erp_private.ledger_journals j using(journal_id) join erp_private.ledger_periods lp on lp.period_id=j.period_id
    where s.source_kind=${PENALTY_SOURCE} and lp.client_id=${cid} and erp_private.project_allowed(s.project_id)
   ), page as (
    select * from visible order by journal_date desc,reference desc,journal_id desc limit ${pane===null?100:entryPageSize} offset ${entryPage*entryPageSize}
   ) select (select count(*)::int from visible) total,
    coalesce((select jsonb_agg(j order by j.journal_date desc,j.reference desc,j.journal_id desc) from page j),'[]'::jsonb) rows`;
   penalties=result.rows;totalEntries=result.total;
  }
  const years=[...new Set([...ledgerYears.map((l:any)=>Number(iso(l.ends_on).slice(0,4))),Number(fy.ends_on.slice(0,4)),Number(today.slice(0,4))])].sort((x,y)=>y-x);
  return {today,pane,tabs:ITAX_TABS,states:PERIOD_STATES,
   client:{client_id:c.client_id,company_name:c.company_name,trading_name:c.trading_name,kra_pin:c.kra_pin,legal_entity_type:c.legal_entity_type,year_end_month:c.year_end_month,year_end_day:c.year_end_day},
   financial_year:fy,years,profile:profile&&{...profile,effective_from:iso(profile.effective_from),effective_to:iso(profile.effective_to)},
   register:obligationRegister(obligations,today),groups:returnPage?.groups??groups,summary:areaSummary(groups,today),
   itax_check:check&&{checked_on:iso(check.checked_on),tcc_status:check.tcc_status,tcc_serial:check.tcc_serial,tcc_expires_on:iso(check.tcc_expires_on),
    refund_payable:check.refund_payable,payment_plan:check.payment_plan,balances},
   ledgers:(forPane('Ledger')?ledgerYears:[]).filter((l:any)=>l.allowed).map((l:any)=>({period_id:l.period_id,project_id:l.project_id,starts_on:iso(l.starts_on),ends_on:iso(l.ends_on)})),
   penalties,penalty_heads:PENALTY_HEADS,
   ...(pageTabs.includes(pane??'')?{entries_page:{page:entryPage,page_size:entryPageSize,total:totalEntries,has_more:(entryPage+1)*entryPageSize<totalEntries}}:{}),
   notices:notices.map((n:any)=>({...n,period_start:iso(n.period_start),period_end:iso(n.period_end),notice_date:iso(n.notice_date),deadline_date:iso(n.deadline_date)}))};
 }
 if(p.action==='tax_calendar_read'){
  const today=nairobiToday(),month=p.month?String(p.month).slice(0,7):today.slice(0,7);
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))fail(400,'Choose a month as YYYY-MM.');
  const byReturn=p.by==='return',look=byReturn?workList('taxreg',p):workList('taxcal',p,'all',25),page=look.out||p.page==null?0:Number(p.page), query=String(p.query??'').trim();
  if(!Number.isSafeInteger(page)||page<0||page>10000||query.length>120)fail(400,'Choose a valid calendar page or search.');
  const firm=p.firm_id?uuid(p.firm_id):null;
  if(firm&&!(await tx`select erp_private.firm_allowed(${firm}) as allowed`)[0]?.allowed)fail(403,'This firm is not available to your account.');
  // Annual returns due this month can cover a year that ended several months earlier.
  const from=`${Number(month.slice(0,4))-2}-01-01`,to=`${month}-28`;
  // Who may see which client is worked out once for the whole read. Asking the access rules again for every batch and count was most of the waiting time.
  const preparer=['SUPERVISOR','ASSISTANT'].includes(a.category_code);
  const allowed=await tx`select c.client_id,c.company_name,c.kra_pin,c.year_end_month,c.year_end_day,
    case when ${preparer} then erp_private.tax_obligations_open(c.client_id) else true end open_to_me,
    (${query}='' or position(lower(${query}) in lower(concat_ws(' ',c.company_name,c.trading_name,c.kra_pin)))>0) matches
   from erp_private.clients c where c.deleted_at is null
    and (${firm}::uuid is null or exists(select 1 from erp_private.client_firm_links l where l.client_id=c.client_id and l.firm_id=${firm} and l.deleted_at is null))
   order by c.company_name,c.client_id`;
  const readable=allowed.filter((c:any)=>c.open_to_me&&c.matches).map(({open_to_me:_o,matches:_m,...c}:any)=>c);
  async function* loadBatches(){
   for(let at=0;at<readable.length;at+=100){
    const batch=readable.slice(at,at+100),all=batch.map((c:any)=>c.client_id);
    const obligations=await tx`select client_id,obligation_code,registered,applicable,client_status,effective_from,effective_to,is_selected
     from erp_private.client_tax_obligations where client_id=any(${all}::uuid[]) and is_selected`;
    const held=new Set(obligations.map((o:any)=>o.client_id)),clients=batch.filter((c:any)=>held.has(c.client_id)),ids=clients.map((c:any)=>c.client_id);
    if(!ids.length)continue;
    const ledgers=await tx`select client_id,starts_on,ends_on from erp_private.ledger_periods where client_id=any(${ids}::uuid[])`;
    const r=await clientRecords(tx,ids,from,to);
    yield {clients:clients.map((c:any)=>({...c,obligations:obligations.filter((o:any)=>o.client_id===c.client_id),ledgerYears:ledgers.filter((l:any)=>l.client_id===c.client_id)})),...r};
   }
  }
  if(byReturn){
   const code=p.code?choice(p.code,Object.keys(OBLIGATION_RULES)):'',found=await taxRegisterPage({month,today,offset:look.offset,loadBatches,view:look.view,sort:look.sort,size:look.size,code});
   const lines=await registerLines(tx,found.lines);
   if(!look.out){
    // Clients left out because part of their tax work is in a project this person is not on, so their returns cannot be shown truthfully.
    return {...found,lines,query,code,left_out:allowed.filter((c:any)=>!c.open_to_me).length};
   }
   const {workListFile}=await import('./work-list-export.ts'),who=(x:any)=>x?`${x.full_name}${x.staff_number?` (${x.staff_number})`:''}`:'';
   return {file:await workListFile(tx,a,'taxreg',lines.map((l:any)=>({...l,confirmed:l.due_confirmed?'Confirmed on iTax':'Suggested',preparer:who(l.preparer),reviewer:who(l.reviewer),attention:l.exceptions.join('. ')})),
    ['Due in: '+month,'Returns: '+look.view.replaceAll('_',' '),code?'Return: '+code:'',query?'Search: '+query:''])};
  }
  if(look.out){
   // One line for each return of the clients in the view.
   const all=await complianceCalendarPage({month,today,page:0,loadBatches,view:look.view,size:look.size}),{workListFile}=await import('./work-list-export.ts');
   return {file:await workListFile(tx,a,'taxcal',all.rows.flatMap((r:any)=>r.items.map((i:any)=>({company_name:r.company_name,kra_pin:r.kra_pin,...i,confirmed:i.due_confirmed?'Confirmed on iTax':'Suggested',state_text:(PERIOD_STATES as any)[i.state]||i.state}))),['Month: '+month,'Clients with: '+look.view.replaceAll('_',' '),query?'Search: '+query:''])};
  }
  // Separate coverage from return totals: a missing profile must never be
  // interpreted as no tax liability or a filed return. Search and firm scope
  // are identical to the calendar; every row remains under invoker RLS.
  const [coverage]=await tx`with visible as materialized (
   select c.client_id,c.company_name,
    case when not exists(select 1 from erp_private.client_tax_profiles p where p.client_id=c.client_id and p.deleted_at is null and p.status='Verified'
      and p.effective_from < ${month+'-01'}::date and p.effective_to>=${month+'-01'}::date-interval '1 month')
     then 'No verified profile for the preceding month'
     when not exists(select 1 from erp_private.client_tax_obligations o where o.client_id=c.client_id and o.is_selected
      and o.effective_from < ${month+'-01'}::date and o.effective_to>=${month+'-01'}::date-interval '1 month')
     then 'No effective structured obligation records'
     else null end reason
    from erp_private.clients c where c.deleted_at is null and erp_private.client_allowed(c.client_id)
    and (${!['SUPERVISOR','ASSISTANT'].includes(a.category_code)} or erp_private.tax_obligations_open(c.client_id))
    and (${firm}::uuid is null or exists(select 1 from erp_private.client_firm_links l where l.client_id=c.client_id and l.firm_id=${firm} and l.deleted_at is null))
    and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',c.company_name,c.trading_name,c.kra_pin)))>0)
  ), gaps as (select * from visible where reason is not null)
  select count(*)::int total,coalesce((select jsonb_agg(g order by g.company_name,g.client_id) from
   (select * from gaps order by company_name,client_id limit 25) g),'[]'::jsonb) rows from gaps`;
  return {...await complianceCalendarPage({month,today,page,loadBatches,view:look.view,size:look.size}),coverage,query,today,states:PERIOD_STATES};
 }
 return undefined;
}
