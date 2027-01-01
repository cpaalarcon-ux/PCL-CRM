import {fail,uuid,text,choice,date} from './validation.mjs';
import {ANNUAL,HEADS,PILOT_YEAR,PILOT_FROM,filingGate,packReady,pilotFit,planLines,planYear,afterSplit,addBack,coveredMonths,manualCsv,marginCheck,monthsOf,notInExport,payrollDue,remittances,settled,steps,strictYear,yearOfIncome} from './prefiling-rules.mjs';
import {IT2C_ROWS,compareReturn,copySheet} from './it2c-rules.mjs';
import {annualWarnings,HELD} from './etims-week-rules.mjs';
import {readExport} from './etims-week-actions.ts';
import {missingFromExport} from './tax-review-actions.ts';
import {yearLedger} from './year-ledger.ts';
import {paperFile} from './paper-evidence.ts';
import {prefilingPack} from './prefiling-pack.mjs';
import {packPdf} from './annual-pack-pdf.mjs';
import {digestOf} from './statement-version-rules.mjs';
// Before filing: the nine checks of one client's year before its income tax return is filed. The page reads the records that are there and says what is still needed.
// It never files, posts, claims or changes a purchase. The database (20270320100000_before_filing.sql) checks who writes each record.
const ACTIONS=['prefiling_clients','prefiling_read','prefiling_compare','prefiling_return_compare','prefiling_manual_file','prefiling_note','prefiling_margin_save','prefiling_payment_save','prefiling_payment_decide','prefiling_plan_payment','prefiling_split_save','prefiling_split_decide','prefiling_pack','prefiling_pack_approve','prefiling_test_start','prefiling_test_result','prefiling_test_review','prefiling_override'];
const today=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const lead=(a:any)=>['PARTNER','MANAGER'].includes(a.category_code);
const num=(v:any,label:string)=>{const n=Number(String(v??'').replace(/,/g,''));if(String(v??'').trim()===''||!Number.isFinite(n))fail(400,`Enter ${label} as a number.`);return Math.round(n*100)/100;};
export async function yearOf(tx:any,p:any){
 const x=(await tx`select p.project_id,p.client_id,c.company_name client_name,c.kra_pin,c.legal_entity_type,c.year_end_month,c.year_end_day from erp_private.projects p join erp_private.clients c using(client_id) where p.project_id=${uuid(p.project_id)} and p.deleted_at is null and erp_private.project_allowed(p.project_id)`)[0];
 if(!x)fail(403,'This client is unavailable to your account.');
 const ends=date(p.ends_on);if(!ends)fail(400,'Choose the financial year.');
 const starts=day((await tx`select erp_private.client_financial_year_start(${ends}::date,${x.year_end_month||12}::int,${x.year_end_day||31}::int)::text s`)[0].s);
 return {...x,starts,ends};
}
export async function costRows(tx:any,x:any){
 return await tx`select r.row_id,r.revision,r.dataset,r.source_row,r.route,r.account_code,r.narration,r.normalized,r.review_details,v.income_treatment,v.source_revision,v.decision from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v on v.row_id=r.row_id
  where r.project_id=${x.project_id} and b.archived_at is null and not r.is_split_parent and r.dataset in('Purchases','Expenditure','Non-eTIMS') and b.period_start>=${x.starts}::date and b.period_end<=${x.ends}::date and not erp_private.prior_year_settled(r.row_id) order by r.source_row limit 20001`;
}
export async function unsupported(tx:any,x:any,rows:any[]){
 const bases=new Map((await tx`select basis_code,status,effective_from,effective_to from erp_private.non_etims_bases`).map((b:any)=>[b.basis_code,b])),{check,missing}=await missingFromExport(tx,x.project_id,x.starts,x.ends);
 const split=(await tx`select s.split_id,s.stock_total,s.unsold,s.explanation,s.status,s.decision_note,s.prepared_by,erp_private.staff_name(s.prepared_by) prepared_by_name,erp_private.staff_name(s.decided_by) decided_by_name,d.file_name from erp_private.stock_addback_splits s join erp_private.documents d using(document_id) where s.project_id=${x.project_id} and s.ends_on=${x.ends}::date order by s.prepared_at desc limit 1`)[0]||null;
 return {check,missing,split,addback:afterSplit(addBack(rows,bases,missing),split) as any};
}
export const exportsOf=(tx:any,x:any)=>tx`select distinct on(r.document_id) r.run_id,r.document_id,d.file_name,r.file_from::text,r.file_to::text,r.counts,r.period_type,r.uploaded_at from erp_private.etims_week_runs r join erp_private.documents d using(document_id) where r.project_id=${x.project_id} and d.deleted_at is null and d.archived_at is null and r.file_from<=${x.ends}::date and r.file_to>=${x.starts}::date order by r.document_id,r.uploaded_at desc`;
export async function payments(tx:any,x:any){
 const pays=await tx`select to_char(i.starts_on,'YYYY-MM') "month",i.payload->'totals' totals,coalesce(jsonb_array_length(i.payload->'casual'->'warnings'),0)::int casual,coalesce((i.payload->'casual'->>'count')::int,0) casuals from erp_private.period_imports i where i.project_id=${x.project_id} and i.kind='Payroll' and i.status='Confirmed' and i.starts_on between ${x.starts}::date and ${x.ends}::date order by i.starts_on`;
 const by=new Map<string,any>();for(const r of pays){const due:any=payrollDue(r.totals),m=by.get(r.month)||{month:r.month,due:{paye:0,nssf:0,shif:0,ahl:0,nita:0},casual:0,casuals:0};for(const [h] of HEADS as any)m.due[h]=Math.round((m.due[h]+due[h])*100)/100;m.casual+=r.casual;m.casuals+=r.casuals;by.set(r.month,m);}
 const records=await tx`select distinct on(month,head) payment_id,month::text,head,due,paid,document_id,reference,reason,worker_share,worker_share_basis,status,prepared_by,erp_private.staff_name(prepared_by) prepared_by_name,erp_private.staff_name(decided_by) decided_by_name,decision_note from erp_private.payroll_payments where project_id=${x.project_id} and month between ${x.starts}::date and ${x.ends}::date order by month,head,prepared_at desc`;
 // The dated amounts of a payment plan (from January 2027) and what was paid under it.
 const ids=tx.array(records.map((r:any)=>r.payment_id)),lines=await tx`select payment_id,due_on::text,amount::float8 from erp_private.payroll_plan_lines where payment_id=any(${ids}::uuid[]) order by due_on`,paid=await tx`select payment_id,paid_on::text,amount::float8,reference from erp_private.payroll_plan_payments where payment_id=any(${ids}::uuid[]) order by paid_on,added_at`;
 const plans=new Map(records.map((r:any)=>[r.payment_id,{lines:lines.filter((l:any)=>l.payment_id===r.payment_id),paid:paid.filter((l:any)=>l.payment_id===r.payment_id)}]));
 return {months:[...by.values()],rows:remittances([...by.values()],records,plans,today()) as any[]};
}
async function readYear(tx:any,a:any,x:any){
 const months=monthsOf(x.starts,x.ends),year=(await tx`select erp_private.etims_year(${x.project_id}::uuid,${x.starts}::date,${x.ends}::date) y`)[0].y,rows=await costRows(tx,x);if(rows.length>20000)fail(400,'This year has more than 20,000 cost lines.');
 const [u,runs,pay,ledger]=[await unsupported(tx,x,rows),await exportsOf(tx,x),await payments(tx,x),await yearLedger(tx,x.project_id,x.starts,x.ends)];
 const covered=[...new Set([...(u.check?.months||[]),...runs.flatMap((r:any)=>monthsOf(r.file_from,r.file_to))])].filter((m:any)=>months.includes(m)).sort() as string[];
 const latest=[...runs].sort((p:any,q:any)=>day(q.uploaded_at)<day(p.uploaded_at)?-1:1).find((r:any)=>r.period_type==='Income tax')||null,count=(k:string)=>Number(latest?.counts?.[k]||0);
 const inNexusOnly=rows.filter((r:any)=>u.missing.has(r.row_id)&&String(u.missing.get(r.row_id))===String(r.revision)).length;
 const recs=new Set((await tx`select to_char(starts_on,'YYYY-MM') m from erp_private.sales_reconciliations where project_id=${x.project_id} and review_type='Monthly' and status='Locked' and starts_on>=${x.starts}::date and ends_on<=${x.ends}::date`).map((r:any)=>r.m));
 const none=new Set(year.months.filter((m:any)=>(m.none||[]).includes('sales')).map((m:any)=>m.start.slice(0,7))),notes=await tx`select item,note,erp_private.staff_name(written_by) written_by_name,written_at from erp_private.prefiling_notes where project_id=${x.project_id} and ends_on=${x.ends}::date order by written_at desc limit 100`;
 const range=(await tx`select low::float8,high::float8,basis,effective_from::text,erp_private.staff_name(set_by) set_by_name from erp_private.client_margin_ranges where client_id=${x.client_id} and effective_from<=${x.ends}::date order by effective_from desc,set_at desc limit 1`)[0]||null;
 const taxCase=(await tx`select c.case_id,c.kind,c.status,c.amendment_no,c.prepared_by,c.reviewed_at,erp_private.staff_name(c.reviewed_by) reviewed_by_name,erp_private.staff_name(c.prepared_by) prepared_by_name,exists(select 1 from erp_private.task_procedures w where w.case_id=c.case_id and w.approval_document_id is not null) accepted from erp_private.tax_cases c where c.project_id=${x.project_id} and c.kind=any(${tx.array(ANNUAL)}::text[]) and c.deleted_at is null and c.ends_on=${x.ends}::date order by c.amendment_no desc limit 1`)[0]||null;
 const edits=taxCase?await tx`select erp_private.staff_name(staff_id) name,changed,edited_at from erp_private.tax_case_edits where case_id=${taxCase.case_id} order by edited_at desc limit 50`:[],changes=taxCase?await tx`select request,erp_private.staff_name(recorded_by) name,requested_at from erp_private.tax_client_changes where case_id=${taxCase.case_id} order by requested_at desc limit 50`:[];
 const sheet=ledger?copySheet(ledger.tb):null,wip=Number(ledger?.tb.find((r:any)=>String(r.code)==='10210')?.net||0),holds=year.holds_stock===true;
 const salesRows=await tx`select to_char(starts_on,'YYYY-MM') "month",status,(result->'etims'->>'gross')::float8 etims,(result->'pos'->>'gross')::float8 pos,(result->>'bank_deposits')::float8 bank,(result->>'residual_gross')::float8 residual from erp_private.sales_reconciliations where project_id=${x.project_id} and review_type='Monthly' and starts_on>=${x.starts}::date and ends_on<=${x.ends}::date order by starts_on`;
 const stock=(ledger?.tb||[]).filter((r:any)=>[10190,10200,10220,10230,10240,10250].includes(Number(r.code))).reduce((n:number,r:any)=>n+Number(r.net||0),0);
 const pilot=(await tx`select erp_private.kra_return_test_state() s`)[0].s,override=taxCase?(await tx`select override_id,deadline_date::text,reason,erp_private.staff_name(approved_by) approved_by_name,approved_at from erp_private.filing_deadline_overrides where case_id=${taxCase.case_id}`)[0]||null:null;
 const facts:any={ends:x.ends,project_id:x.project_id,today:today(),pilot,override,stock,casuals:pay.months.reduce((n:number,m:any)=>n+m.casuals,0),months,covered,exports:runs.length+(u.check?1:0),held:count('NEW')+count('LATE')+(HELD as string[]).reduce((n,k)=>n+count(k),0),not_recorded:count('NEW')+count('LATE'),in_nexus_only:inNexusOnly,unmapped:year.months.reduce((n:number,m:any)=>n+Number(m.unmapped||0),0),addback:u.addback,
  paper_waiting:rows.filter((r:any)=>r.review_details?.paper&&!(String(r.source_revision)===String(r.revision)&&['Eligible','Excluded','Confirmed'].includes(r.decision))).length,
  sales_open:months.filter(m=>!recs.has(m)&&!none.has(m)),warnings:annualWarnings(year),notes,holds_stock:holds,stock_approved:year.stock_approved===true,wip,wip_without_schedule:wip>0&&!notes.some((n:any)=>n.item==='stock'),
  margin:marginCheck(ledger?.profit,range,{holdsStock:holds,counted:year.stock_approved===true}),pay_open:pay.rows.filter(r=>!settled(r)).length,pay_owed:Math.round(pay.rows.filter(r=>r.state==='Shortfall approved').reduce((n,r)=>n+r.shortfall,0)*100)/100,casual_warnings:pay.months.filter((m:any)=>m.casual).map((m:any)=>`${m.month}: ${m.casual} point${m.casual===1?'':'s'} to check on the casual workers. Open that month's payroll.`),
  case:taxCase,accepted:taxCase?.accepted===true,sheet};
 // The approval counts while the figures and checks are the ones the Partner saw. The client's acceptance comes later and is not part of them.
 const list=steps(facts),fingerprint=await digestOf({ends:x.ends,sheet,addback:u.addback,split:u.split&&{id:u.split.split_id,s:u.split.status},pay:pay.rows.map(r=>[r.month,r.head,r.due,r.paid,r.state]),sales:salesRows,margin:facts.margin,steps:list.filter((s:any)=>s.key!=='client').map((s:any)=>[s.key,s.state,s.text,s.items])});
 const approved=taxCase?(await tx`select fingerprint,note,erp_private.staff_name(approved_by) approved_by_name,approved_at from erp_private.prefiling_packs where case_id=${taxCase.case_id} order by approved_at desc limit 1`)[0]||null:null;
 const pack={...(approved||{}),state:!approved?'None':approved.fingerprint===fingerprint&&['Locked','Filed'].includes(taxCase.status)?'Approved':'Changed'};facts.pack_state=pack.state;
 const tests=yearOfIncome(x.ends)===PILOT_YEAR?await tx`select t.test_id,t.test_type,t.status,t.fit,t.kra_response,t.tested_on::text,t.tested_by,erp_private.staff_name(t.prepared_by) prepared_by_name,erp_private.staff_name(t.tested_by) tested_by_name,erp_private.staff_name(t.reviewed_by) reviewed_by_name,t.review_note,d.file_name from erp_private.kra_return_tests t left join erp_private.documents d using(document_id) where t.project_id=${x.project_id} and t.ends_on=${x.ends}::date order by t.prepared_at desc limit 20`:[];
 return {facts,x,rows,u,runs,pay,sheet,range,notes,taxCase,edits,changes,list,gate:filingGate(facts,list) as any[],pack,fingerprint,salesRows,tests};
}
/** What still stops the filing of this year, with the figures as they are now. An approval given for other figures does not count. */
export async function prefilingOpen(tx:any,a:any,project_id:string,ends_on:any){return (await readYear(tx,a,await yearOf(tx,{project_id,ends_on:day(ends_on)}))).gate.filter((g:any)=>!g.met).map((g:any)=>g.why) as string[];}
export async function prefilingAction(tx:any,a:any,p:any,storage:any,pdfLib?:()=>any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Accounting staff make the checks before filing.');
 if(p.action==='prefiling_clients'){
  // One engagement for each client: the tax engagement, or the one that holds its ledger. Draft engagements are listed too, because most of 2026 is kept in them.
  const clients=await tx`select distinct on(p.client_id) p.project_id,c.company_name client_name,p.status,coalesce(c.year_end_month,12)::int year_end_month,coalesce(c.year_end_day,31)::int year_end_day from erp_private.projects p join erp_private.clients c using(client_id)
   where p.deleted_at is null and c.deleted_at is null and p.status<>'Archived' and erp_private.project_allowed(p.project_id) and (p.tax_master or p.service_code in('TAX-COMP','ACC-BOOK') or exists(select 1 from erp_private.ledger_periods l where l.project_id=p.project_id))
   order by p.client_id,exists(select 1 from erp_private.ledger_periods l where l.project_id=p.project_id) desc,(p.service_code='TAX-COMP') desc,p.created_at`;
  return {clients:clients.sort((m:any,n:any)=>String(m.client_name).localeCompare(String(n.client_name))),today:new Date(Date.now()+3*3600000).toISOString().slice(0,10)};
 }
 const x=await yearOf(tx,p);
 if(p.action==='prefiling_read'){
  const r=await readYear(tx,a,x),strict=strictYear(x.ends);
  return {project_id:x.project_id,client_name:x.client_name,kra_pin:x.kra_pin,entity_type:x.legal_entity_type,starts_on:x.starts,ends_on:x.ends,year_of_income:yearOfIncome(x.ends),strict,steps:r.list,gate:r.gate,pack:{...r.pack,fingerprint:r.fingerprint,can_approve:a.category_code==='PARTNER'&&r.taxCase?.status==='Locked'&&r.pack.state!=='Approved'&&!packReady(r.gate).length,blocked:packReady(r.gate).map((g:any)=>g.why)},
   split:r.u.split?{...r.u.split,can_decide:r.u.split.status==='Waiting'&&lead(a)&&r.u.split.prepared_by!==a.staff_id}:null,
   pilot:yearOfIncome(x.ends)===PILOT_YEAR?{...r.facts.pilot,fit:pilotFit(r.facts),tests:r.tests.map((t:any)=>({...t,can_review:lead(a)&&!t.reviewed_by_name&&['Accepted','Rejected','Flagged'].includes(t.status)&&t.tested_by!==a.staff_id})),override:r.facts.override,can_choose:a.category_code==='PARTNER'&&r.facts.accepted&&x.ends<today()&&today()>=PILOT_FROM,made_up:lead(a)&&/^(test|uat|fictional)\b/i.test(x.client_name),can_override:a.category_code==='PARTNER'&&r.taxCase?.status==='Locked'&&r.facts.accepted&&!r.facts.override&&r.facts.pilot.result==='None',amend:!!r.facts.override&&['Rejected','Flagged'].includes(r.facts.pilot.result)}:null,
   partner:a.category_code==='PARTNER',sheet:x.legal_entity_type==='Limited company'?r.sheet:null,rows:IT2C_ROWS,
   addback:{...r.u.addback,lines:r.u.addback.lines.slice(0,300),more:Math.max(0,r.u.addback.lines.length-300)},support_check:r.u.check?{...r.u.check,missing:r.u.check.missing.length}:null,exports:r.runs.map((q:any)=>({document_id:q.document_id,file_name:q.file_name,file_from:q.file_from,file_to:q.file_to})),
   payments:r.pay.rows.map(q=>({...q,can_decide:q.state==='Shortfall waiting'&&(planYear(q.month)?a.category_code==='PARTNER':lead(a))&&q.record.prepared_by!==a.staff_id})),margin:{range:r.range,...r.facts.margin},notes:r.notes,case:r.taxCase,edits:r.edits,changes:r.changes,leader:lead(a),
   documents:await tx`select document_id,file_name from erp_private.documents where project_id=${x.project_id} and deleted_at is null and archived_at is null order by uploaded_at desc limit 300`};
 }
 if(p.action==='prefiling_compare'){
  // The recorded purchases of the year against the client's own eTIMS exports, for the whole months the staff confirm the files cover.
  if(p.confirmed!==true)fail(400,'Confirm the dates that the export covers.');
  const from=date(p.from),to=date(p.to),months=coveredMonths(from,to).filter(m=>m>=x.starts.slice(0,7)&&m<=x.ends.slice(0,7));if(!months.length)fail(400,'The dates must cover at least one whole month of the year.');
  const ids=[...new Set((Array.isArray(p.document_ids)?p.document_ids:[]).map(uuid))].slice(0,24) as string[];if(!ids.length)fail(400,'Choose the eTIMS export.');
  const docs=await tx`select document_id,file_name,object_key,file_removed_at from erp_private.documents where document_id=any(${tx.array(ids)}::uuid[]) and project_id=${x.project_id} and deleted_at is null and archived_at is null`;if(docs.length!==ids.length)fail(403,'One of the exports is unavailable.');
  const lines:any[]=[];for(const d of docs){const s=d.file_removed_at?null:await storage.download(d.object_key);if(!s||s.error||!s.data)fail(404,`${d.file_name} is unavailable. Upload it again.`);lines.push(...await readExport(new Uint8Array(await s.data.arrayBuffer()),d.file_name,String(x.kra_pin||'').trim().toUpperCase()));}
  // A month that the export says nothing about would mark every line of it as missing, so it is refused and named.
  const has=new Set(lines.map((l:any)=>String(l.date||'').slice(0,7))),rows=await costRows(tx,x),used=new Set(rows.filter((r:any)=>r.dataset!=='Non-eTIMS').map((r:any)=>day(r.normalized?.date).slice(0,7))),empty=months.filter(m=>!has.has(m)&&used.has(m));
  if(empty.length)fail(400,`The export has no line dated in ${empty.join(', ')}, but purchases are recorded there. Upload the export of those months, or change the dates.`);
  const missing=notInExport(rows,lines,months);
  await tx`insert into erp_private.etims_support_checks(project_id,starts_on,ends_on,documents,months,missing,checked_by) values(${x.project_id},${x.starts},${x.ends},${tx.json(docs.map((d:any)=>({document_id:d.document_id,file_name:d.file_name})))},${tx.json(months)},${tx.json(missing.map((r:any)=>({row_id:r.row_id,revision:r.revision})))},${a.staff_id})`;
  return {ok:true,months:months.length,missing:missing.length};
 }
 if(p.action==='prefiling_return_compare'){
  const ledger=await yearLedger(tx,x.project_id,x.starts,x.ends);if(!ledger)fail(400,'The posted ledger of this year is needed first.');
  const draft:any={};for(const [k,v] of Object.entries(p.figures&&typeof p.figures==='object'?p.figures:{}))if((IT2C_ROWS as any).some(([row]:any)=>row===k)&&String(v??'').trim()!=='')draft[k]=num(v,'the figure of row '+k);
  if(!Object.keys(draft).length)fail(400,'Type at least one figure of KRA\u2019s draft return.');
  return {differences:compareReturn(copySheet(ledger.tb),draft),typed:Object.keys(draft).length};
 }
 if(p.action==='prefiling_manual_file'){
  if(strictYear(x.ends))fail(400,'KRA\u2019s manual file is for 2025 returns only. From 2026 an expense without eTIMS support is added back.');
  const rows=await costRows(tx,x),u=await unsupported(tx,x,rows),byId=new Map<string,any>(rows.map((r:any)=>[r.row_id,r]));if(!u.addback.lines.length)fail(400,'No expense of this year is without eTIMS support.');
  const vat=(await tx`select 1 from erp_private.client_tax_profiles where client_id=${x.client_id} and status='Verified' and deleted_at is null and 'VAT'=any(obligations) and effective_from<=${x.ends}::date and coalesce(effective_to,'9999-12-31')>=${x.starts}::date limit 1`).length>0;
  const body=manualCsv(u.addback.lines.map((l:any)=>{const n=byId.get(l.row_id).normalized;return {party_pin:n.party_pin,party:n.party,invoice:n.invoice,date:n.date,description:n.description||byId.get(l.row_id).narration,net:n.amount,vat:n.vat};}),{vatRegistered:vat});
  return {ok:true,lines:u.addback.lines.length,file_name:`Manual_non_eTIMS_${x.ends.slice(0,4)}.csv`,mime_type:'text/csv',base64:btoa(body)};
 }
 if(p.action==='prefiling_note'){
  await tx`insert into erp_private.prefiling_notes(project_id,ends_on,item,note,written_by) values(${x.project_id},${x.ends},${choice(p.item,['return','missing','codes','etims','sales','stock','margin','payroll','client'])},${text(p.note,2000)},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='prefiling_margin_save'){
  if(!lead(a))fail(403,'A Manager or Partner sets the expected margin.');
  const low=num(p.low,'the lowest margin'),high=num(p.high,'the highest margin');if(low>high||low<-100||high>100)fail(400,'Enter the lowest margin first, both between -100 and 100.');
  const basis=text(p.basis,1000);if(basis.length<10)fail(400,'Say where the range comes from (at least 10 characters).');
  await tx`insert into erp_private.client_margin_ranges(client_id,low,high,basis,effective_from,set_by) values(${x.client_id},${low},${high},${basis},${x.starts},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='prefiling_payment_save'){
  const head=choice(p.head,(HEADS as any).map(([h]:any)=>h)),month=String(p.month||'');if(!/^\d{4}-\d{2}$/.test(month))fail(400,'Choose the month.');
  const row=(await payments(tx,x)).rows.find(r=>r.month===month&&r.head===head);if(!row)fail(400,'No confirmed payroll has this deduction in that month.');
  const paid=num(p.paid,'the amount paid');if(paid<0)fail(400,'The amount paid cannot be negative.');
  const paper=await paperFile(tx,a,p,x.client_id),reference=[text(p.reference||'',200,false).trim(),paper&&`Paper file ${paper.file_ref}`].filter(Boolean).join(' · ')||null,doc=p.document_id?uuid(p.document_id):null,reason=text(p.reason||'',1000,false).trim()||null;
  if(paid>0&&!doc&&!reference)fail(400,'Attach the payment proof, or write the PRN or receipt number.');if(paid<row.due&&(!reason||reason.length<10))fail(400,'Write why less was paid (at least 10 characters). A different Manager or Partner decides.');
  // NSSF or SHIF applied to a month that was already paid in full: the client bears the worker's share, unless a Manager writes another basis with its evidence.
  const share=choice(p.worker_share||'Client',['Client','Other']),shareBasis=share==='Other'?text(p.worker_share_basis||'',1000,false).trim():null;
  if(share==='Other'&&!lead(a))fail(403,'A Manager or Partner records another basis for the worker\u2019s share.');if(share==='Other'&&((shareBasis||'').length<10||!doc))fail(400,'Another basis for the worker\u2019s share needs a reason (at least 10 characters) and a document.');
  // From January 2027 a shortfall goes to a Partner with the dates on which it will be paid.
  const plan=planLines(p.plan,Math.round((row.due-paid)*100)/100,today());if(plan.length&&!planYear(month))fail(400,'A payment plan is for payroll months from January 2027.');
  const [r]=await tx`insert into erp_private.payroll_payments(project_id,month,head,due,paid,document_id,reference,reason,worker_share,worker_share_basis,status,prepared_by) values(${x.project_id},${month+'-01'},${head},${row.due},${paid},${doc},${reference},${reason},${share},${shareBasis},'Paid',${a.staff_id}) returning payment_id,status`;
  for(const l of plan)await tx`insert into erp_private.payroll_plan_lines(payment_id,project_id,due_on,amount,added_by) values(${r.payment_id},${x.project_id},${l.due_on},${l.amount},${a.staff_id})`;return {ok:true,status:r.status};
 }
 if(p.action==='prefiling_plan_payment'){
  const row=(await payments(tx,x)).rows.find(r=>r.record?.payment_id===p.payment_id);if(!row||row.record.status!=='Approved'||!row.plan?.lines.length)fail(400,'No approved payment plan is recorded for this deduction.');
  const amount=num(p.amount,'the amount paid'),on=date(p.paid_on),reference=text(p.reference||'',300,false).trim();if(amount<=0||amount>row.shortfall)fail(400,`Enter an amount up to ${row.shortfall}, which is still owed.`);if(!on||on>today())fail(400,'Enter the date of the payment.');if(reference.length<3)fail(400,'Write the PRN or receipt number.');
  await tx`insert into erp_private.payroll_plan_payments(payment_id,project_id,paid_on,amount,reference,document_id,added_by) values(${row.record.payment_id},${x.project_id},${on},${amount},${reference},${p.document_id?uuid(p.document_id):null},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='prefiling_split_save'){
  const u=await unsupported(tx,x,await costRows(tx,x)),unsold=num(p.unsold,'the cost of the stock still held'),why=text(p.explanation||'',2000,false).trim();if(!u.addback.stock_total)fail(400,'No stock of this year is without eTIMS support.');
  if(unsold<0||unsold>u.addback.stock_total)fail(400,`Enter an amount between 0 and ${u.addback.stock_total}.`);if(why.length<10)fail(400,'Explain how the unsold part was worked out (at least 10 characters).');if(!p.document_id)fail(400,'Choose the closing stock schedule or the count.');
  await tx`insert into erp_private.stock_addback_splits(project_id,ends_on,stock_total,unsold,explanation,document_id,status,prepared_by) values(${x.project_id},${x.ends},${u.addback.stock_total},${unsold},${why},${uuid(p.document_id)},'Waiting',${a.staff_id})`;return {ok:true};
 }
 if(p.action==='prefiling_pack'||p.action==='prefiling_pack_approve'){
  const r=await readYear(tx,a,x);
  if(p.action==='prefiling_pack_approve'){
   if(a.category_code!=='PARTNER')fail(403,'A Partner approves the pre-filing pack.');if(r.taxCase?.status!=='Locked')fail(400,'The income tax return is reviewed and locked first.');
   const left=packReady(r.gate);if(left.length)fail(400,'Finish these first: '+left.map((g:any)=>g.why).join(' '));if(p.fingerprint!==r.fingerprint)fail(409,'The figures changed since you opened the pack. Read it again.');
   const why=text(p.note||'',2000,false).trim();if(why.length<10)fail(400,'Write your conclusion (at least 10 characters).');
   await tx`insert into erp_private.prefiling_packs(project_id,ends_on,case_id,fingerprint,open_items,note,approved_by) values(${x.project_id},${x.ends},${r.taxCase.case_id},${r.fingerprint},${tx.json(r.list.filter((s:any)=>s.state!=='done'&&s.state!=='none').map((s:any)=>s.title))},${why},${a.staff_id})`;return {ok:true};
  }
  if(!pdfLib)fail(500,'The PDF writer is not available.');
  const model=prefilingPack({client:{name:x.client_name,pin:x.kra_pin},starts_on:x.starts,ends_on:x.ends,steps:r.list,gate:r.gate,sheet:x.legal_entity_type==='Limited company'?r.sheet:null,addback:r.u.addback,split:r.u.split,sales:r.salesRows,payments:r.pay.rows,margin:r.facts.margin,notes:r.notes,taxCase:r.taxCase,pack:r.pack,pilot:r.facts.pilot,override:r.facts.override,facts:r.facts}),bytes:Uint8Array=await packPdf(model as any,pdfLib!(),{fingerprint:r.fingerprint,issuedAt:Date.now()} as any);
  let bin='';for(let i=0;i<bytes.length;i+=8192)bin+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {ok:true,file_name:`${r.pack.state==='Approved'?'':'DRAFT '}Pre-filing pack ${x.client_name.replace(/[^\w ]+/g,'')} ${x.ends.slice(0,4)}.pdf`,mime_type:'application/pdf',base64:btoa(bin)};
 }
 if(p.action==='prefiling_test_start'){
  if(yearOfIncome(x.ends)!==PILOT_YEAR)fail(400,'The test is for 2026 returns.');
  const type=choice(p.test_type,['Made-up','Real pilot']),r=await readYear(tx,a,x);
  if(!lead(a)||type==='Real pilot'&&a.category_code!=='PARTNER')fail(403,'A Partner chooses the pilot client.');
  if(type==='Made-up'&&!/^(test|uat|fictional)\b/i.test(x.client_name))fail(400,'A made-up test uses a fictional client on the test system, never a real one. Its name starts with TEST.');
  if(type==='Real pilot'&&x.ends>=today())fail(400,'The pilot is a real return, so it starts after the client\u2019s year has ended.');if(type==='Real pilot'&&today()<PILOT_FROM)fail(400,'The pilot starts from 15 January 2027, after the December returns are filed.');if(type==='Real pilot'&&!r.facts.accepted)fail(400,'The client accepts the reviewed return in writing before it becomes the pilot.');
  if((await tx`select 1 from erp_private.kra_return_tests where project_id=${x.project_id} and test_type=${type} and reviewed_by is null`).length||type==='Real pilot'&&['Prepared','Submitted','Waiting for review'].includes(r.facts.pilot.state))fail(409,'A test is already open. Finish it first.');
  await tx`insert into erp_private.kra_return_tests(project_id,ends_on,test_type,fit,prepared_by) values(${x.project_id},${x.ends},${type},${tx.json(pilotFit(r.facts))},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='prefiling_test_result'||p.action==='prefiling_test_review'){
  const t=(await tx`select test_id,status,tested_by,reviewed_by from erp_private.kra_return_tests where test_id=${uuid(p.test_id)} and project_id=${x.project_id} for update`)[0];if(!t)fail(404,'This test is unavailable.');if(t.reviewed_by)fail(409,'This test was already reviewed.');
  if(p.action==='prefiling_test_review'){
   if(!lead(a)||t.tested_by===a.staff_id)fail(403,'A Manager or Partner who did not record the answer reviews it.');if(!['Accepted','Rejected','Flagged'].includes(t.status))fail(400,'Record the answer first.');
   const why=text(p.note||'',1000,false).trim();if(why.length<10)fail(400,'Write a note of at least 10 characters.');await tx`update erp_private.kra_return_tests set reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${why} where test_id=${t.test_id}`;return {ok:true};
  }
  const status=choice(p.status,['Submitted','Accepted','Rejected','Flagged']),on=date(p.tested_on),answer=text(p.kra_response||'',4000,false).trim()||null;if(!on||on>today())fail(400,'Enter the date of the test.');if(status!=='Submitted'&&(answer||'').length<10)fail(400,'Write what the answer was, with its messages (at least 10 characters).');
  await tx`update erp_private.kra_return_tests set status=${status},kra_response=${answer},document_id=${p.document_id?uuid(p.document_id):null},tested_on=${on},tested_by=${a.staff_id} where test_id=${t.test_id}`;return {ok:true};
 }
 if(p.action==='prefiling_override'){
  if(a.category_code!=='PARTNER')fail(403,'Only a Partner lets a return go ahead before the pilot has a result.');if(yearOfIncome(x.ends)!==PILOT_YEAR)fail(400,'The override is for 2026 returns.');
  const r=await readYear(tx,a,x),reason=text(p.reason||'',2000,false).trim(),deadline=date(p.deadline_date);if(r.taxCase?.status!=='Locked'||!r.facts.accepted)fail(400,'The client accepts the reviewed return in writing first.');
  if(r.facts.pilot.result!=='None')fail(400,'The pilot has a result, so the deadline override is not used. Follow the result.');if(!deadline||deadline<=x.ends)fail(400,'Enter the filing deadline.');if(reason.length<20)fail(400,'Explain why filing cannot wait (at least 20 characters).');if(p.rules_confirmed!==true||p.acceptance_confirmed!==true)fail(400,'Tick both confirmations.');
  const [o]=await tx`insert into erp_private.filing_deadline_overrides(project_id,ends_on,case_id,deadline_date,reason,rules_confirmed,acceptance_confirmed,approved_by) values(${x.project_id},${x.ends},${r.taxCase.case_id},${deadline},${reason},true,true,${a.staff_id}) returning override_id`;
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'filing_deadline_overrides','PARTNER_DEADLINE_OVERRIDE_FILED',${o.override_id},${tx.json({client_id:x.client_id,year:yearOfIncome(x.ends),deadline,reason})})`;return {ok:true};
 }
 if(typeof p.approve!=='boolean')fail(400,'Choose approve or refuse.');
 const note=text(p.note||'',1000,false).trim();if(note.length<10)fail(400,'Write a note of at least 10 characters.');
 if(p.action==='prefiling_split_decide'){
  const t=(await tx`select split_id,status,prepared_by from erp_private.stock_addback_splits where split_id=${uuid(p.split_id)} and project_id=${x.project_id} for update`)[0];if(!t)fail(404,'This record is unavailable.');
  if(!lead(a)||t.prepared_by===a.staff_id)fail(403,'A Manager or Partner who did not make this record decides on it.');if(t.status!=='Waiting')fail(409,'This was already decided. Refresh the page.');
  await tx`update erp_private.stock_addback_splits set status=${p.approve?'Approved':'Refused'},decision_note=${note},decided_by=${a.staff_id},decided_at=now() where split_id=${t.split_id}`;return {ok:true};
 }
 const r=(await tx`select payment_id,month::text,status,prepared_by from erp_private.payroll_payments where payment_id=${uuid(p.payment_id)} and project_id=${x.project_id} for update`)[0];if(!r)fail(404,'This payment record is unavailable.');
 if(!lead(a)||r.prepared_by===a.staff_id)fail(403,'A Manager or Partner who did not record the shortfall decides on it.');if(p.approve&&planYear(r.month)&&a.category_code!=='PARTNER')fail(403,'From 2027 a shortfall is paid before the return is filed, or a Partner approves its payment plan.');if(r.status!=='Waiting')fail(409,'This shortfall was already decided. Refresh the page.');
 await tx`update erp_private.payroll_payments set status=${p.approve?'Approved':'Refused'},decision_note=${note},decided_by=${a.staff_id},decided_at=now() where payment_id=${r.payment_id}`;return {ok:true};
}
