import {fail,uuid,text,choice,date} from './validation.mjs';
import {financialYear,periodList} from './tax-area-rules.mjs';
import {clientRecords} from './tax-area-actions.ts';
import {amountDue} from './tax-payment-rules.mjs';
import {keys,pickRate} from './tax-registry.mjs';
import {stagingRates,preferredRates} from './testing-rates.mjs';
import {ppeRegisterFor} from './ppe-actions.ts';
import {yearLedger} from './year-ledger.ts';
import {yearOf,costRows,unsupported,exportsOf,payments} from './prefiling-actions.ts';
import {monthsOf} from './prefiling-rules.mjs';
import {digestOf} from './statement-version-rules.mjs';
import {PLAN_START,clientMessage,defaultMonth,etimsCover,lastOf,lossRows,taxPlan,yearsLater} from './tax-plan-rules.mjs';
// 2027 tax planning: one plan a month for each client, worked out from the records, prepared by one person and reviewed by another. It never posts, files or sends anything.
// The database (20270420100000_tax_planning.sql) checks who writes each record.
const ACTIONS=['tax_plan_list','tax_plan_read','tax_plan_input_save','tax_plan_loss_save','tax_plan_loss_decide','tax_plan_prepare','tax_plan_review','tax_plan_told'];
const today=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const lead=(a:any)=>['PARTNER','MANAGER'].includes(a.category_code);
const num=(v:any,label:string,min=-1e12)=>{const n=Number(String(v??'').replace(/,/g,''));if(String(v??'').trim()===''||!Number.isFinite(n)||n<min||n>1e12)fail(400,`Enter ${label} as an amount${min===0?' of zero or more':''}.`);return Math.round(n*100)/100;};
const optional=(v:any,label:string,min?:number)=>String(v??'').trim()===''?null:num(v,label,min);
const monthOf=(v:any)=>{const m=String(v||defaultMonth(today()));if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)||m<PLAN_START||m>today().slice(0,7))fail(400,'Choose a month from January 2027 to this month.');return m;};
// The engagement that holds the client's work in a month: the ledger of that year, then an engagement with payroll, sales or purchases of that year, then the tax engagement.
const clientsFor=(tx:any,month:string,client:string|null=null)=>tx`select distinct on(p.client_id) p.project_id,p.client_id,c.company_name client_name,coalesce(c.year_end_month,12)::int year_end_month,coalesce(c.year_end_day,31)::int year_end_day
  from erp_private.projects p join erp_private.clients c using(client_id) where p.deleted_at is null and c.deleted_at is null and p.status<>'Archived' and erp_private.project_allowed(p.project_id) and (${client}::uuid is null or p.client_id=${client}::uuid)
   and (p.tax_master or p.service_code in('TAX-COMP','ACC-BOOK') or exists(select 1 from erp_private.ledger_periods l where l.project_id=p.project_id))
  order by p.client_id,exists(select 1 from erp_private.ledger_periods l where l.project_id=p.project_id and l.starts_on<=${lastOf(month)}::date and l.ends_on>=${month+'-01'}::date) desc,
   (exists(select 1 from erp_private.period_imports i where i.project_id=p.project_id and i.ends_on>=${month+'-01'}::date) or exists(select 1 from erp_private.workbook_batches b where b.project_id=p.project_id and b.archived_at is null and b.period_end>=${month+'-01'}::date)) desc,
   (p.service_code='TAX-COMP') desc,(p.status='Active') desc,p.created_at desc,p.project_id`;
async function contextOf(tx:any,p:any){
 const month=monthOf(p.month),project=(await tx`select client_id from erp_private.projects where project_id=${uuid(p.project_id)} and deleted_at is null and erp_private.project_allowed(project_id)`)[0];if(!project)fail(403,'This client is unavailable to your account.');
 const c=(await tx`select year_end_month,year_end_day from erp_private.clients where client_id=${project.client_id}`)[0],ledgers=await tx`select project_id,starts_on::text,ends_on::text from erp_private.ledger_periods where client_id=${project.client_id} and erp_private.project_allowed(project_id)`;
 const find=(onDate:string)=>financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears:ledgers,onDate}) as any,fy=find(month+'-01'),x=await yearOf(tx,{project_id:p.project_id,ends_on:fy.ends_on});
 // A ledger year keeps its own first day, for example the short first year of a new company.
 x.starts=fy.starts_on;const before=new Date(Date.parse(fy.starts_on)-864e5).toISOString().slice(0,10),prev=find(before);
 return {x,month,fy,prev,ledgers,asOf:lastOf(month)<fy.ends_on?lastOf(month):fy.ends_on};
}
async function factsOf(tx:any,p:any){
 const {x,month,fy,prev,ledgers,asOf}=await contextOf(tx,p),now=today();
 const profile=(await tx`select entity_type,regime,obligations,status from erp_private.client_tax_profiles where client_id=${x.client_id} and deleted_at is null and status='Verified' and effective_from<=${asOf}::date and coalesce(effective_to,'9999-12-31')>=${month+'-01'}::date order by effective_from desc limit 1`)[0]||null;
 const entity=String(x.legal_entity_type||''),kind=profile?profile.entity_type:/partnership/i.test(entity)?'Partnership':/company|limited|plc|branch/i.test(entity)?'Company':/sole|individual|propriet/i.test(entity)?'Individual':'Other';
 const input=(await tx`select annual_profit::float8,prior_tax::float8,adjustments::float8,nonresident_interest::float8,interest_exempt,related_party::float8,agricultural,reason,erp_private.staff_name(entered_by) entered_by_name,entered_at from erp_private.tax_plan_inputs where project_id=${x.project_id} and ends_on=${x.ends}::date order by entered_at desc limit 1`)[0]||null;
 const losses=lossRows(await tx`select l.loss_id,l.arose_on::text,l.amount::float8,l.source_of_income,l.evidence,l.status,l.prepared_by,l.prepared_at,l.decision_note,erp_private.staff_name(l.prepared_by) prepared_by_name,erp_private.staff_name(l.decided_by) decided_by_name from erp_private.tax_plan_losses l where l.project_id=${x.project_id} and l.ends_on=${x.ends}::date order by l.prepared_at desc limit 100`,x.ends) as any[];
 const held=(s:string,e:string)=>ledgers.find((l:any)=>day(l.starts_on)===s&&day(l.ends_on)===e)?.project_id||null,mine=held(fy.starts_on,fy.ends_on),last=held(prev.starts_on,prev.ends_on),sameDay=yearsLater(asOf,-1);
 const ledger=mine?await yearLedger(tx,mine,fy.starts_on,fy.ends_on,asOf):null,old=last&&sameDay>=prev.starts_on?await yearLedger(tx,last,prev.starts_on,prev.ends_on,sameDay):null,posted=(l:any)=>l&&l.tb.some((r:any)=>Number(r.movement_debit)||Number(r.movement_credit))?l.profit:null;
 const register=(await ppeRegisterFor(tx,{client_id:x.client_id,starts_on:fy.starts_on,ends_on:fy.ends_on},ledger?.tb||[])).register as any,tot=register.totals;
 const notIn=Number((await tx`select count(*)::int n from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.client_id=${x.client_id} and b.archived_at is null and r.route=3 and r.account_code is not null and not r.is_split_parent and coalesce(nullif(r.normalized->>'date','')::date,b.period_start) between ${fy.starts_on}::date and ${asOf}::date
   and coalesce((r.normalized->>'amount')::numeric,0)>0 and not exists(select 1 from erp_private.ppe_assets q where q.source_row_id=r.row_id and q.status='Approved')`)[0].n);
 const rows=await costRows(tx,x),u=await unsupported(tx,x,rows),runs=await exportsOf(tx,x),months=monthsOf(x.starts,asOf) as string[],covered=new Set([...(u.check?.months||[]),...runs.flatMap((r:any)=>monthsOf(r.file_from,r.file_to))]),used=new Set(rows.filter((r:any)=>r.dataset!=='Non-eTIMS').map((r:any)=>day(r.normalized?.date).slice(0,7)));
 const year=(await tx`select erp_private.etims_year(${x.project_id}::uuid,${x.starts}::date,${x.ends}::date) y`)[0].y,pay=await payments(tx,x);
 const prior=(await tx`select tc.kind,coalesce(tc.review_snapshot->'result',tc.result) result from erp_private.tax_cases tc join erp_private.projects pr using(project_id) where pr.client_id=${x.client_id} and tc.kind in('Company','Individual') and tc.status in('Locked','Filed') and tc.deleted_at is null and erp_private.project_allowed(tc.project_id) and tc.ends_on between ${prev.starts_on}::date and ${prev.ends_on}::date order by tc.ends_on desc,tc.amendment_no desc limit 1`)[0]||null;
 const instalments=await tx`select j.journal_date::text date,(l.debit-l.credit)::float8 amount from erp_private.ledger_lines l join erp_private.ledger_journals j using(journal_id) join erp_private.ledger_periods lp on lp.period_id=j.period_id where lp.client_id=${x.client_id} and j.status='Posted' and j.kind<>'Opening' and l.account_code='10140' and erp_private.project_allowed(j.project_id) and j.journal_date between ${fy.starts_on}::date and ${fy.ends_on}::date`;
 const vatReturns=(await tx`select distinct on(tc.starts_on) to_char(tc.starts_on,'YYYY-MM') "month",(coalesce(tc.review_snapshot->'result',tc.result)->>'carry_forward')::float8 carry_forward from erp_private.tax_cases tc join erp_private.projects pr using(project_id) where pr.client_id=${x.client_id} and tc.kind='VAT' and tc.status in('Locked','Filed') and tc.deleted_at is null and erp_private.project_allowed(tc.project_id) and tc.ends_on<=${asOf}::date and tc.ends_on>=${asOf}::date-400 order by tc.starts_on desc,tc.amendment_no desc`);
 const credits=(await tx`select coalesce(sum(coalesce(claim_amount,itax_amount)) filter(where status in('RECONCILED','MANAGER_APPROVED')),0)::float8 ready,coalesce(sum(erp_amount) filter(where status in('PENDING','DISPUTED')),0)::float8 waiting from erp_private.tax_credit_entries where client_id=${x.client_id} and applies_to='INCOME_TAX' and credit_type<>'INSTALMENT_TAX' and claimed_in_case_id is null`)[0];
 let rate:any=null,rate_problem='';const rateKey=(keys as any)[kind]?.[0];
 if(rateKey&&['Company','Individual'].includes(kind)){const all=stagingRates(await tx`select * from erp_private.tax_rates where rate_key=${rateKey} and status in('Approved','Testing') and deleted_at is null`,Deno.env.get('SUPABASE_URL')||'');
  // A year that crosses December is planned with the rule that holds on the last day of the planned month, until one rule covers the whole year.
  for(const [s,e] of [[fy.starts_on,fy.ends_on],[asOf,asOf]])try{rate=(pickRate(preferredRates(all,rateKey,s,e),rateKey,s,e) as any).parameters;break;}catch{rate_problem='No approved income tax rate covers this year. A Tax Lead adds it under Settings, Accounting & tax rules.';}}
 const bal=(code:string)=>Number(ledger?.tb.find((r:any)=>String(r.code)===code)?.net||0),sum=(k:string)=>Number(tot[k]||0);
 const obligations=await tx`select obligation_code,registered,applicable,client_status,effective_from,effective_to,is_selected from erp_private.client_tax_obligations where client_id=${x.client_id} and is_selected`,recs=await clientRecords(tx,[x.client_id],prev.starts_on,fy.ends_on),soon=new Date(Date.parse(now)+62*864e5).toISOString().slice(0,10);
 const dates=[prev,fy].flatMap((y:any)=>periodList({obligations,...recs,fy:y,today:now} as any)).flatMap((g:any)=>g.periods.filter((q:any)=>!q.filed_on&&!q.nil_declared&&q.due_on&&q.due_on<=soon).map((q:any)=>({what:g.label,period:q.starts_on.slice(0,7)===q.ends_on.slice(0,7)?q.starts_on.slice(0,7):`year to ${q.ends_on}`,due_on:q.due_on,late:q.due_on<now})));
 // The estimate spreads the months that are really posted, not the months that have passed.
 const posted_to=mine?(await tx`select to_char(max(j.journal_date),'YYYY-MM') m from erp_private.ledger_journals j join erp_private.ledger_periods l using(period_id) where l.project_id=${mine} and l.starts_on=${fy.starts_on}::date and l.ends_on=${fy.ends_on}::date and j.status='Posted' and j.kind<>'Opening' and j.journal_date<=${asOf}::date`)[0].m:null;
 const f:any={today:now,month,running:lastOf(month)>=now,posted_to,fy:{starts_on:fy.starts_on,ends_on:fy.ends_on},kind,regime:profile?.regime||'',months_done:monthsOf(fy.starts_on,posted_to?lastOf(posted_to):asOf).length,months_total:monthsOf(fy.starts_on,fy.ends_on).length,profit:posted(ledger),prior_profit:posted(old),input,losses,rate,rate_problem,
  stock_open:year.holds_stock===true,allowances:Math.round((sum('tax_allowance')+sum('tax_balancing_allowance')-sum('tax_balancing_charge'))*100)/100,assets:{count:register.rows.length,additions:sum('additions'),issues:register.issues.length+register.rate_gaps.length,not_in_register:notIn},
  cover:etimsCover(rows,u.addback,asOf),unchecked:months.filter(m=>used.has(m)&&!covered.has(m)),payments:pay.rows,year,prior_tax:prior?amountDue(prior.kind,prior.result):null,instalments,
  vat:{registered:profile?.obligations?.includes('VAT')===true,balance:Math.round(-(bal('21020')+bal('10160'))*100)/100,returns:vatReturns},credits};
 f.addback=f.cover.missing;
 const plan=taxPlan(f) as any;
 // The states that only follow the calendar are left out, so a plan does not read as changed because a day went by.
 const fingerprint=await digestOf({month,ends:x.ends,lines:plan.estimate.lines,tax:plan.estimate.tax,base:plan.instalments?.base??null,paid:plan.instalments?.paid_in_year??null,cover:f.cover,pay:pay.rows.filter(r=>r.month<=month).map(r=>[r.month,r.head,r.due,r.paid,r.record?.status||'']),vat:f.vat,credits,allowances:f.allowances,months:year.months.filter((m:any)=>m.start.slice(0,7)<=month)});
 return {x,f,plan,fingerprint,dates:dates.sort((m:any,n:any)=>m.due_on.localeCompare(n.due_on)),profile};
}
const plansOf=(tx:any,month:string,projects:string[])=>tx`select distinct on(m.project_id) m.plan_id,m.project_id,m.ends_on::text,m.fingerprint,m.compliant,m.figures->'summary' summary,m.actions,m.status,m.prepared_by,erp_private.staff_name(m.prepared_by) prepared_by_name,m.prepared_at,erp_private.staff_name(m.decided_by) decided_by_name,m.decided_at,m.decision_note,
   (select count(*)::int from erp_private.tax_plan_client_notes n where n.plan_id=m.plan_id) told from erp_private.tax_plan_months m where m.month=${month+'-01'}::date and m.project_id=any(${tx.array(projects)}::uuid[]) order by m.project_id,m.prepared_at desc`;
export async function taxPlanAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Accounting staff prepare the tax plans.');
 if(p.action==='tax_plan_list'){
  const month=monthOf(p.month),clients=(await clientsFor(tx,month)).sort((m:any,n:any)=>String(m.client_name).localeCompare(String(n.client_name))),by=new Map((await plansOf(tx,month,clients.map((c:any)=>c.project_id))).map((r:any)=>[r.project_id,r]));
  return {month,today:today(),start:PLAN_START,running:month===today().slice(0,7),leader:lead(a),clients:clients.map((c:any)=>{const r:any=by.get(c.project_id)||null;return {project_id:c.project_id,client_name:c.client_name,plan:r&&{...r,can_review:r.status==='Waiting'&&lead(a)&&r.prepared_by!==a.staff_id}};})};
 }
 if(p.action==='tax_plan_review'){
  // One press for one plan or for many ticked plans. Each plan is checked again with the figures as they are now.
  if(!lead(a))fail(403,'A Manager or Partner reviews the tax plans.');if(typeof p.approve!=='boolean')fail(400,'Choose approve or return.');
  const ids=[...new Set((Array.isArray(p.plan_ids)?p.plan_ids:[]).map(uuid))].slice(0,20) as string[],note=text(p.note||'',1000,false).trim();if(!ids.length)fail(400,'Tick at least one plan.');if(note.length<10)fail(400,'Write a note of at least 10 characters.');
  const done:string[]=[],left:any[]=[];
  for(const id of ids){
   const m=(await tx`select m.plan_id,m.project_id,to_char(m.month,'YYYY-MM') "month",m.fingerprint,m.status,m.prepared_by,c.company_name client_name,exists(select 1 from erp_private.tax_plan_months z where z.project_id=m.project_id and z.month=m.month and z.prepared_at>m.prepared_at) newer from erp_private.tax_plan_months m join erp_private.projects p using(project_id) join erp_private.clients c using(client_id) where m.plan_id=${id} for update of m`)[0];
   const why=!m?'This plan is unavailable.':m.prepared_by===a.staff_id?'You prepared this plan, so another Manager or Partner reviews it.':m.status!=='Waiting'?'This plan was already decided.':m.newer?'A newer plan exists for this month.':p.approve&&(await factsOf(tx,{project_id:m.project_id,month:m.month})).fingerprint!==m.fingerprint?'The figures changed. Prepare the plan again.':'';
   if(why){left.push({client_name:m?.client_name||'',why});continue;}
   await tx`update erp_private.tax_plan_months set status=${p.approve?'Reviewed':'Returned'},decision_note=${note},decided_by=${a.staff_id},decided_at=now() where plan_id=${id}`;done.push(m.client_name);
  }
  if(!done.length)fail(ids.length===1&&/prepared/.test(left[0].why)?403:409,left.map(l=>l.why)[0]);return {ok:true,done,left};
 }
 if(p.action==='tax_plan_loss_decide'){
  const l=(await tx`select loss_id,project_id,status,prepared_by from erp_private.tax_plan_losses where loss_id=${uuid(p.loss_id)} for update`)[0];if(!l)fail(404,'This loss is unavailable.');if(!lead(a)||l.prepared_by===a.staff_id)fail(403,'A Manager or Partner who did not record the loss decides on it.');if(l.status!=='Waiting')fail(409,'This was already decided. Refresh the page.');
  const note=text(p.note||'',1000,false).trim();if(typeof p.approve!=='boolean')fail(400,'Choose approve or refuse.');if(note.length<10)fail(400,'Write a note of at least 10 characters.');
  await tx`update erp_private.tax_plan_losses set status=${p.approve?'Approved':'Refused'},decision_note=${note},decided_by=${a.staff_id},decided_at=now() where loss_id=${l.loss_id}`;return {ok:true};
 }
 if(p.action==='tax_plan_told'){
  const m=(await tx`select plan_id,project_id,status from erp_private.tax_plan_months where plan_id=${uuid(p.plan_id)}`)[0];if(!m)fail(404,'This plan is unavailable.');if(m.status!=='Reviewed')fail(400,'A Manager or Partner reviews the plan before the client is told.');
  const on=date(p.told_on),message=text(p.message||'',6000,false).trim(),to=text(p.told_to||'',160);if(!on||on>today())fail(400,'Enter the day the client was told.');if(message.length<20)fail(400,'Keep the message that the client received.');if(to.length<2)fail(400,'Write who was told.');
  await tx`insert into erp_private.tax_plan_client_notes(plan_id,project_id,message,told_on,told_to,channel,recorded_by) values(${m.plan_id},${m.project_id},${message},${on},${to},${choice(p.channel,['Email','WhatsApp','Phone','Meeting','Letter'])},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='tax_plan_input_save'||p.action==='tax_plan_loss_save'){
  const {x}=await contextOf(tx,p);
  if(p.action==='tax_plan_loss_save'){
   const arose=date(p.arose_on),evidence=text(p.evidence||'',1000,false).trim();if(!arose||arose>=x.starts)fail(400,'Enter the last day of an earlier year, in which the loss arose.');if(evidence.length<5)fail(400,'Write where the loss is shown, for example the return of that year.');
   await tx`insert into erp_private.tax_plan_losses(project_id,ends_on,arose_on,amount,source_of_income,evidence,document_id,prepared_by) values(${x.project_id},${x.ends},${arose},${num(p.amount,'what is left of the loss',0)},${choice(p.source_of_income,['Business','Rent','Farming','Other'])},${evidence},${p.document_id?uuid(p.document_id):null},${a.staff_id})`;return {ok:true};
  }
  const reason=text(p.reason||'',2000,false).trim();if(reason.length<10)fail(400,'Write the reason for these figures (at least 10 characters).');
  await tx`insert into erp_private.tax_plan_inputs(project_id,ends_on,annual_profit,prior_tax,adjustments,nonresident_interest,interest_exempt,related_party,agricultural,reason,entered_by) values(${x.project_id},${x.ends},${optional(p.annual_profit,'the expected profit')},${optional(p.prior_tax,'last year’s tax',0)},${optional(p.adjustments,'the other tax adjustments')??0},${optional(p.nonresident_interest,'the interest',0)??0},${p.interest_exempt===true},${optional(p.related_party,'the related dealings',0)??0},${p.agricultural===true},${reason},${a.staff_id})`;return {ok:true};
 }
 const r=await factsOf(tx,p),{x,f,plan}=r;
 const summary={tax:plan.estimate.tax,taxable:plan.estimate.taxable??null,due_on:(plan.missed||plan.next_instalment)?.due_on||null,short:(plan.missed||plan.next_instalment)?.shortfall??null,late:!!plan.missed,etims:f.cover.percent,missing:f.cover.missing,open:plan.open};
 if(p.action==='tax_plan_prepare'){
  const actions=text(p.actions||'',4000,false).trim()||null;
  // Preparing many clients at once never replaces a plan that still agrees with the records.
  const last=(await plansOf(tx,f.month,[x.project_id]))[0];if(p.only_new===true&&last&&last.fingerprint===r.fingerprint&&last.status!=='Returned')return {ok:true,skipped:true,client_name:x.client_name};
  await tx`insert into erp_private.tax_plan_months(project_id,ends_on,month,figures,fingerprint,compliant,actions,prepared_by) values(${x.project_id},${x.ends},${f.month+'-01'},${tx.json({summary,items:plan.items,estimate:plan.estimate,instalments:plan.instalments})},${r.fingerprint},${plan.compliant},${actions},${a.staff_id})`;return {ok:true,client_name:x.client_name,compliant:plan.compliant};
 }
 const saved=(await plansOf(tx,f.month,[x.project_id]))[0]||null;
 return {project_id:x.project_id,client_name:x.client_name,month:f.month,today:f.today,fy:f.fy,kind:f.kind,regime:f.regime,profile:!!r.profile,summary,...plan,cover:{...f.cover,by:f.cover.by.slice(0,30)},input:f.input,losses:f.losses.map((l:any)=>({...l,can_decide:l.status==='Waiting'&&lead(a)&&l.prepared_by!==a.staff_id})),dates:r.dates,leader:lead(a),
  history:await tx`select distinct on(m.month) to_char(m.month,'YYYY-MM') "month",m.status,m.compliant,m.figures->'summary' summary from erp_private.tax_plan_months m where m.project_id=${x.project_id} and m.ends_on=${x.ends}::date order by m.month,m.prepared_at desc`,
  saved:saved&&{...saved,changed:saved.fingerprint!==r.fingerprint,can_review:saved.status==='Waiting'&&lead(a)&&saved.prepared_by!==a.staff_id&&saved.fingerprint===r.fingerprint},
  message:clientMessage(f,plan,x.client_name),notes:await tx`select n.message,n.told_on::text,n.told_to,n.channel,erp_private.staff_name(n.recorded_by) recorded_by_name from erp_private.tax_plan_client_notes n where n.project_id=${x.project_id} order by n.recorded_at desc limit 20`,
  documents:await tx`select document_id,file_name from erp_private.documents where project_id=${x.project_id} and deleted_at is null and archived_at is null order by uploaded_at desc limit 300`};
}
