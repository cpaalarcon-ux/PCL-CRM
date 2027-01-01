import {fail,text,uuid,date} from './validation.mjs';
import {holdsNoStock} from './no-stock-rules.mjs';
import {amountDue,paymentState,PAYMENT_STATES} from './tax-payment-rules.mjs';
import {CLOSE_ITEMS,WEEK_ITEMS,controlSections,controlProgress,weekMessage} from './month-control-rules.mjs';
// Monthly work: the four week tasks and the month-end close open together on the first day, months run in parallel, and tasks can be added until the return is filed.
// The database functions (20261214200000_monthly_work_period.sql, 20270125100000_monthly_work_and_close.sql 20270201110000_month_ticks_from_records.sql and 20270226100000_weeks_close_with_exceptions_carried.sql) hold the rules and re-check who is calling.
const ACTIONS=['month_work_read','month_work_open','month_work_new_week','month_work_submit','month_work_clear','month_work_add_task','month_work_close_submit','month_work_close_decide','month_work_control','month_work_confirm','month_work_check','month_work_client_confirms','month_work_message','month_work_sent','month_work_week_check','work_exceptions_read','work_exception_owner'];
const monthOf=(v:any)=>/^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/.test(String(v||''))?String(v).slice(0,7)+'-01':fail(400,'Choose the month.');
// Only explanations travel from the screen. The database works out every tick from the records.
const explained=(given:any,items:any[])=>Object.fromEntries(items.map(([k])=>[k,text(given?.[k]||'',1000,false).trim()]).filter(([,v])=>v));
export async function monthWorkAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(p.action==='month_work_read'){
  const [r]=await tx`select erp_private.month_overview(${p.project_id?uuid(p.project_id):null}::uuid) as o,erp_private.month_auto_gaps() as gaps,erp_private.sole_active_partner() as sole,(now() at time zone 'Africa/Nairobi')::date::text as today`;
  const months=r.o as any[];
  const exceptions=months.filter(m=>m.flag!=='On track'&&!m.closed).map(m=>({work_period_id:m.work_period_id,client_name:m.client_name,month_start:m.month_start,cleared:m.cleared,flag:m.flag}));
  return {ok:true,months,exceptions,not_opened:p.project_id?(r.gaps as any[]).filter(g=>g.project_id===p.project_id):r.gaps,week_items:WEEK_ITEMS,close_items:CLOSE_ITEMS,sole_partner:!!r.sole,today:r.today,me:{staff_id:a.staff_id,category_code:a.category_code}};
 }
 if(p.action==='month_work_open'){
  const month=monthOf(p.month);
  const [r]=await tx`select erp_private.month_open(${uuid(p.project_id)}::uuid,${month}::date,${uuid(p.preparer_id)}::uuid,${p.duplicate_reason?text(p.duplicate_reason,1000):null}) as id`;
  return {ok:true,work_period_id:r.id};
 }
 if(p.action==='month_work_confirm'){
  await tx`select erp_private.month_confirm(${uuid(p.work_period_id)}::uuid,${p.preparer_id?uuid(p.preparer_id):null}::uuid)`;
  return {ok:true};
 }
 if(p.action==='month_work_new_week'){
  const [r]=await tx`select erp_private.month_new_week(${uuid(p.work_period_id)}::uuid) as id`;
  return {ok:true,task_id:r.id};
 }
 if(p.action==='month_work_submit'){
  const list=explained(p.explanations,WEEK_ITEMS);
  await tx`select erp_private.month_week_submit(${uuid(p.task_id)}::uuid,${tx.json?tx.json(list):JSON.stringify(list)}::jsonb)`;
  return {ok:true};
 }
 if(p.action==='month_work_check'){
  // Weeks whose records are in close first, so the check shows what is left. The screen reads the month again when one closed.
  const [w]=await tx`select erp_private.month_weeks_refresh(${uuid(p.work_period_id)}::uuid) as n`;
  const [r]=await tx`select erp_private.month_record_check(${uuid(p.work_period_id)}::uuid) as c`;
  return {ok:true,work_period_id:p.work_period_id,closed_weeks:Number(w.n),...r.c};
 }
 if(p.action==='month_work_clear'){
  const clear=p.clear===true;
  await tx`select erp_private.month_week_clear(${uuid(p.task_id)}::uuid,${clear},${text(p.note||'',1000,false)})`;
  return {ok:true};
 }
 if(p.action==='month_work_week_check'){
  await tx`select erp_private.month_week_check(${uuid(p.task_id)}::uuid)`;
  return {ok:true};
 }
 if(p.action==='work_exceptions_read')return await exceptionList(tx,uuid(p.work_period_id));
 if(p.action==='work_exception_owner'){
  await tx`select erp_private.work_exception_owner(${uuid(p.exception_id)}::uuid,${uuid(p.owner_id)}::uuid)`;
  return {ok:true};
 }
 if(p.action==='month_work_client_confirms'){
  if(typeof p.required!=='boolean')fail(400,'Choose yes or no.');
  await tx`select erp_private.month_week_confirmation(${uuid(p.project_id)}::uuid,${p.required})`;
  return {ok:true};
 }
 // The message is only prepared here. A person sends it from their own email or WhatsApp and then records it.
 if(p.action==='month_work_message'){
  const w=(await tx`select x.status,x.auto_closed,x.checked_at,x.window_start::text,x.window_end::text,x.facts,c.client_id,c.company_name,f.legal_name,erp_private.comm_external_allowed(c.client_id) allowed from erp_private.work_period_weeks x join erp_private.project_work_periods k using(work_period_id) join erp_private.projects j using(project_id) join erp_private.clients c on c.client_id=j.client_id join erp_private.firms f on f.firm_id=j.handling_firm_id where x.task_id=${uuid(p.task_id)} and erp_private.project_allowed(j.project_id)`)[0];
  if(!w)fail(403,'This week is unavailable to your account.');
  if(w.status!=='Cleared')fail(400,'Only a cleared week can be sent to the client.');
  if(w.auto_closed&&!w.checked_at)fail(400,'A Supervisor or a Manager checks this week before it is sent to the client.');
  if(!w.allowed)fail(403,'External client communications are locked for you on this client.');
  const contacts=await tx`select full_name,email_address,phone_number from erp_private.client_contacts where client_id=${w.client_id} and deleted_at is null and (coalesce(email_address,'')<>'' or coalesce(phone_number,'')<>'') order by full_name`;
  return {ok:true,task_id:p.task_id,contacts,...weekMessage(w)};
 }
 if(p.action==='month_work_sent'){
  await tx`select erp_private.month_week_sent(${uuid(p.task_id)}::uuid,${text(p.channel,20)},${text(p.sent_to,200)},${text(p.message,4000)})`;
  return {ok:true};
 }
 if(p.action==='month_work_close_submit'){
  const list={...explained(p.explanations,CLOSE_ITEMS),figures:p.figures===true};
  await tx`select erp_private.month_close_submit(${uuid(p.task_id)}::uuid,${tx.json?tx.json(list):JSON.stringify(list)}::jsonb,${text(p.note||'',2000,false)})`;
  return {ok:true};
 }
 if(p.action==='month_work_close_decide'){
  if(typeof p.approve!=='boolean')fail(400,'Choose approve or return.');
  await tx`select erp_private.month_close_decide(${uuid(p.task_id)}::uuid,${p.approve},${text(p.note||'',2000,false)})`;
  return {ok:true};
 }
 if(p.action==='month_work_control')return await monthControl(tx,uuid(p.client_id),monthOf(p.month));
 const due=date(p.due_date);if(!due)fail(400,'Choose a due date.');
 const [r]=await tx`select erp_private.month_add_task(${uuid(p.work_period_id)}::uuid,${text(p.task_name,200)},${due}::date,${uuid(p.assigned_to)}::uuid,${p.amendment_case_id?uuid(p.amendment_case_id):null}::uuid) as id`;
 return {ok:true,task_id:r.id};
}

// The exception register of one month: open items first, oldest first, then the ones settled in it, each with its whole history.
async function exceptionList(tx:any,period:string){
 const [n]=await tx`select erp_private.month_weeks_refresh(${period}::uuid) as n`;
 const places=await tx`select x.task_id,'Week '||x.week_no as label from erp_private.work_period_weeks x where x.work_period_id=${period} union all select c.task_id,'Month-end close' from erp_private.month_closes c where c.work_period_id=${period}`;
 const [count]=await tx`select count(*) filter(where status='Open')::int open,count(*) filter(where status='Closed')::int closed,count(*) filter(where status='Open' and severity='Blocking')::int blocking,count(*) filter(where status='Open' and severity='Valuation pending')::int valuation,count(*) filter(where status='Open' and severity='Review')::int review,count(*) filter(where status='Open' and carried>=2)::int carried_twice from erp_private.work_exceptions where work_period_id=${period}`;
 const items=await tx`select x.exception_id,x.exception_no::int,x.kind,x.severity,x.on_date::text,x.amount::float8,x.detail,x.first_task,x.current_task,x.carried,x.owner_id,s.full_name owner_name,x.status,x.opened_at,x.closed_at,
   ((now() at time zone 'Africa/Nairobi')::date-(x.opened_at at time zone 'Africa/Nairobi')::date) age_days
  from erp_private.work_exceptions x left join erp_private.staff_members s on s.staff_id=x.owner_id where x.work_period_id=${period} order by x.status desc,array_position(array['Blocking','Valuation pending','Review'],x.severity),x.on_date,x.exception_no limit 500`;
 const events=items.length?await tx`select e.exception_id,e.event,e.step,e.from_task,e.to_task,o.full_name owner_name,s.full_name actor_name,e.note,e.at from erp_private.work_exception_events e left join erp_private.staff_members o on o.staff_id=e.owner_id left join erp_private.staff_members s on s.staff_id=e.actor_id where e.exception_id=any(${tx.array(items.map((x:any)=>x.exception_id))}::uuid[]) order by e.event_no`:[];
 const name=new Map(places.map((x:any)=>[x.task_id,x.label])),history=new Map<string,any[]>();
 for(const e of events)history.set(e.exception_id,[...(history.get(e.exception_id)||[]),{event:e.event,step:e.step,from:name.get(e.from_task)||null,to:name.get(e.to_task)||null,owner:e.owner_name,by:e.actor_name||'Nexus',note:e.note,at:e.at}]);
 return {ok:true,work_period_id:period,closed_weeks:Number(n.n),count,items:items.map(({first_task,current_task,...x}:any)=>({...x,first:name.get(first_task)||'',now:name.get(current_task)||'',history:history.get(x.exception_id)||[]}))};
}

// The Monthly Accounting Control Centre: one client, one month, every section worked out from the records the signed-in person may see. It changes nothing.
// With a project it reads that engagement only (the monthly pack); without one, everything of the client.
export async function monthControl(tx:any,clientId:string,start:string,only:string|null=null){
 const client=(await tx`select client_id,company_name from erp_private.clients where client_id=${clientId} and deleted_at is null and erp_private.client_allowed(client_id)`)[0];
 if(!client)fail(403,'This client is unavailable to your account.');
 const projects=(await tx`select project_id from erp_private.projects where client_id=${clientId} and deleted_at is null and (${only}::uuid is null or project_id=${only}::uuid) and erp_private.project_allowed(project_id)`).map((r:any)=>r.project_id);
 const [{ends,today}]=await tx`select (${start}::date+interval '1 month -1 day')::date::text ends,(now() at time zone 'Africa/Nairobi')::date::text today`;
 const ids=tx.array(projects);
 const profiles=await tx`select obligations from erp_private.client_tax_profiles where client_id=${clientId} and status='Verified' and deleted_at is null and effective_from<=${ends}::date and effective_to>=${start}::date`;
 const [ledger]=await tx`select count(distinct l.period_id)::int periods,count(*) filter(where j.kind='Opening' and j.status='Posted')::int opening,
   count(*) filter(where j.kind not in ('Opening','Year close') and j.status='Posted' and j.journal_date between ${start}::date and ${ends}::date)::int posted,
   count(*) filter(where j.kind<>'Opening' and j.status<>'Posted' and j.journal_date between ${start}::date and ${ends}::date)::int waiting
  from erp_private.ledger_periods l left join erp_private.ledger_journals j using(period_id) where l.project_id=any(${ids}::uuid[]) and l.starts_on<=${ends}::date and l.ends_on>=${start}::date`;
 const imports=await tx`select kind,status,count(*)::int n from erp_private.period_imports where project_id=any(${ids}::uuid[]) and kind in ('Sales','Payroll') and status in ('Draft','Submitted','Returned','Confirmed') and starts_on<=${ends}::date and ends_on>=${start}::date group by kind,status`;
 const rows=await tx`select r.dataset,count(*)::int n,count(*) filter(where r.dataset<>'Bank' and r.dataset<>'Sales' and (r.route is null or r.account_code is null) and not erp_private.prior_year_settled(r.row_id))::int unmapped,
   count(*) filter(where r.dataset='Purchases' and r.normalized->>'vat_category'='Unconfirmed' and not erp_private.prior_year_settled(r.row_id) and not (v.source_revision is not distinct from r.revision and coalesce(v.decision,'') in ('Eligible','Excluded') and coalesce(v.vat_rate_key,'')<>''))::int open_vat
  from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v on v.row_id=r.row_id
  where r.project_id=any(${ids}::uuid[]) and b.archived_at is null and not r.is_split_parent and r.dataset in ('Sales','Purchases','Expenditure','Non-eTIMS','Bank')
   and coalesce(nullif(r.normalized->>'date',''),b.period_start::text) between ${start} and ${ends} group by r.dataset`;
 const declared=(await tx`select distinct source_key from erp_private.source_declarations where project_id=any(${ids}::uuid[]) and status='Active' and period_month=${start}::date`).map((r:any)=>r.source_key);
 const cases=await tx`select distinct on(c.kind) c.kind,c.status,case when c.status in ('Locked','Filed') then coalesce(c.review_snapshot->'result',c.result) else c.result end result,
   (select coalesce(sum(k.amount),0)::float8 from erp_private.tax_payment_links k where k.case_id=c.case_id and k.removed_at is null) paid
  from erp_private.tax_cases c where c.project_id=any(${ids}::uuid[]) and c.deleted_at is null and c.starts_on=${start}::date and c.ends_on=${ends}::date order by c.kind,c.amendment_no desc`;
 const returns=cases.map((c:any)=>({kind:c.kind,status:c.status,payment:c.status==='Filed'?PAYMENT_STATES[paymentState(amountDue(c.kind,typeof c.result==='string'?JSON.parse(c.result):c.result),c.paid) as keyof typeof PAYMENT_STATES]||'':''}));
 // Stock, depreciation and apportionment, each from the posted or approved record.
 const activities=await tx`select pack_code,effective_from,effective_to from erp_private.client_activities where client_id=${clientId}`;
 const [stock]=await tx`select exists(select 1 from erp_private.ledger_journals j join erp_private.ledger_periods l using(period_id) where l.project_id=any(${ids}::uuid[]) and j.kind='Stock' and j.status='Posted' and j.journal_date between ${start}::date and ${ends}::date) posted,
  exists(select 1 from erp_private.stock_controls c where c.project_id=any(${ids}::uuid[]) and c.status='Approved' and c.starts_on<=${ends}::date and c.ends_on>=${ends}::date) approved`;
 const [depreciation]=await tx`select count(*)::int assets,count(*) filter(where not exists(select 1 from erp_private.ledger_asset_charges g join erp_private.ledger_journals j using(journal_id) where g.asset_id=x.asset_id and j.status='Posted' and g.ends_on>=${ends}::date))::int uncovered
  from erp_private.ledger_assets x join erp_private.ledger_periods l using(period_id) where l.project_id=any(${ids}::uuid[]) and l.starts_on<=${ends}::date and l.ends_on>=${start}::date and x.first_use_date<=${ends}::date`;
 const [mixed]=await tx`select count(*)::int n from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) join erp_private.tax_row_reviews v on v.row_id=r.row_id
  where r.project_id=any(${ids}::uuid[]) and b.archived_at is null and not r.is_split_parent and v.input_attribution in ('Mixed','Exempt') and coalesce(nullif(r.normalized->>'date',''),b.period_start::text) between ${start} and ${ends}`;
 const reports=await tx`select r.status from erp_private.ledger_report_reviews r join erp_private.ledger_periods l using(period_id) where l.project_id=any(${ids}::uuid[]) and r.as_of=${ends}::date order by r.created_at desc limit 1`;
 const month=((await tx`select erp_private.month_overview(${only}::uuid) o`)[0].o as any[]).find(m=>m.client_id===clientId&&m.month_start===start)||null;
 const facts={stock:{holds:!holdsNoStock(activities,ends),...stock},depreciation,apportion_rows:mixed.n,obligations:[...new Set(profiles.flatMap((p:any)=>p.obligations||[]))],profile:profiles.length>0,ledger,imports,rows,declared,returns,report:reports[0]?.status||null,month,ended:today>ends},sections=controlSections(facts);
 return {obligations:facts.obligations,client_id:clientId,client_name:client.company_name,month:start.slice(0,7),due_on:month?.due_on||null,project_id:month?.project_id||projects[0]||null,sections,progress:controlProgress(sections),month_record:month,
  note:'Worked out from the records in Nexus. Nothing here stops a return from being filed.'};
}
