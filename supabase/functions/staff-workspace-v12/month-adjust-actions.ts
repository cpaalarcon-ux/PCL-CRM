import ExcelJS from 'exceljs';
import {fail,uuid,text,revision,fileType} from './validation.mjs';
import {checkWorkbookZip} from './workspace-rules.mjs';
import {readWorkbookSheet} from './workbook-reader.mjs';
import {buildAdjustTemplate} from './adjust-template-build.mjs';
import {purchaseLineRate} from './purchase-upload.mjs';
import {monthDays} from './month-journal-rules.mjs';
import {oneActivity,writeLines} from './month-journals-actions.ts';
import {TEMPLATES,SHEET,templateOf,readPlan,readPlanSheet,monthEntries,entryLines,termsOf,planCents,entryKey,correctable,FIELD_LABEL,readCorrection,identityChanged} from './month-adjust-rules.mjs';
// Monthly work, changes 6 to 8. month_adjust_*: adjustments typed once (or uploaded from Excel) that month_journals_draft turns into journals every month. month_correct_*: one
// imported line corrected with a reason and another person's approval. month_risk_answer: the written reason of a Manager or Partner for a high-risk item.
// The rules of who may decide are in the database (20270223100000_month_adjust_correct_stops.sql).
const ACTIONS=['month_adjust_read','month_adjust_save','month_adjust_stop','month_adjust_template','month_adjust_upload','month_correct_read','month_correct_request','month_correct_decide','month_risk_answer'];
const MAX_FILE=2*1024*1024,MAX_LINES=25;
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const monthOf=(v:any)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v||''))?String(v):fail(400,'Choose the month.');
const present=(p:any)=>({...p,amount:Number(p.amount),yearly_rate:p.yearly_rate==null?null:Number(p.yearly_rate),first_month:day(p.first_month).slice(0,7),last_month:p.last_month?day(p.last_month).slice(0,7):null,revision:String(p.revision)});

// The client's plans with what this month needs from each. Used by month_journals_* as well.
export async function monthPlans(tx:any,project:any,month:string){
 const rows=await tx`select p.*,erp_private.staff_name(p.created_by) created_by_name from erp_private.adjustment_plans p where p.client_id=${project.client_id} order by p.status,p.title,p.plan_id`;
 const claims=rows.length?await tx`select * from erp_private.adjustment_plan_entries(${project.project_id}::uuid)`:[];
 const plans=rows.map(present);return {plans,claims,entries:monthEntries(plans,claims,month)};
}
export async function planJournal(tx:any,a:any,l:any,project:any,month:string,e:any,reference:string){
 const back=e.part==='reversal',{start,end}=monthDays(month),date=back?start:end,p=e.plan;
 const lines=await numbered(tx,project,date,entryLines(e));if(lines.length<2)fail(400,'This entry has no lines to enter.');
 const snapshot={kind:'Adjustment plan',plan_id:p.plan_id,part:e.part,month,template:p.template,title:p.title,cents:e.cents,...(back?{of:e.of}:{terms:termsOf(p,month)})};
 const j=(await tx`insert into erp_private.ledger_journals(period_id,project_id,kind,journal_date,reference,description,evidence,source_snapshot,generated,prepared_by,last_prepared_by)
  values(${l.period_id},${project.project_id},'Adjustment',${date}::date,${reference},${(back?`Reversal of ${e.of}: ${p.title}`:wording(p,month,e.cents)).slice(0,2000)},${p.evidence.slice(0,5000)},${tx.json(snapshot)}::jsonb,true,${a.staff_id},${a.staff_id}) returning journal_id`)[0];
 await writeLines(tx,j.journal_id,project.project_id,lines);
 await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id) values('Adjustment plan',${entryKey(p.plan_id,month,e.part)},${j.journal_id},${project.project_id})`;
 return {journal_id:j.journal_id};
}
// A draft whose plan changed since is written again from the plan.
export async function refreshPlan(tx:any,a:any,s:any,project:any,month:string,j:any){
 const p=s.adjust.plans.find((x:any)=>x.plan_id===j.source_snapshot.plan_id),cents=planCents(p,month);if(!cents)fail(400,'The adjustment no longer covers this month.');
 await writeLines(tx,j.journal_id,project.project_id,await numbered(tx,project,monthDays(month).end,entryLines({plan:p,part:'entry',cents})));
 await tx`update erp_private.ledger_journals set source_snapshot=${tx.json({...j.source_snapshot,title:p.title,cents,terms:termsOf(p,month)})}::jsonb,description=${wording(p,month,cents).slice(0,2000)},evidence=${p.evidence},last_prepared_by=${a.staff_id},status='Draft' where journal_id=${j.journal_id}`;
 return {journal_id:j.journal_id};
}
const kes=(n:number)=>n.toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const wording=(p:any,month:string,cents:number)=>`${p.template} ${month}: ${p.title}${p.template==='Loan interest'?` (KES ${kes(p.amount)} at ${p.yearly_rate}% a year, one month)`:templateOf(p.template)?.spread?` (part of KES ${kes(p.amount)}, ${p.first_month} to ${p.last_month})`:''}. KES ${kes(cents/100)}`;
async function numbered(tx:any,project:any,date:string,lines:any[]){const one=await oneActivity(tx,project.client_id,date);return lines.map((x:any,i:number)=>({...x,line_no:i+1,activity_id:x.account_code>='40000'?x.activity_id||one:null}));}

export async function monthAdjustAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Accounting staff prepare the month’s work.');
 const month=monthOf(p.month),project=(await tx`select j.project_id,j.client_id,c.company_name,c.kra_pin from erp_private.projects j join erp_private.clients c on c.client_id=j.client_id where j.project_id=${uuid(p.project_id)} and j.deleted_at is null and erp_private.project_allowed(j.project_id)`)[0];
 if(!project)fail(403,'This engagement is unavailable to your account.');
 if(p.action==='month_risk_answer'){
  await tx`select erp_private.month_risk_answer(${project.project_id}::uuid,${month+'-01'}::date,${text(p.key,300)},${text(p.detail,1000)},${text(p.reason||'',1000,false)})`;return {ok:true};
 }
 if(p.action.startsWith('month_correct_'))return await correctAction(tx,a,p,project,month);
 const accounts=await tx`select code,name from erp_private.account_catalog where status='Active' and not is_legacy order by code`,byCode=new Map(accounts.map((x:any)=>[String(x.code),x]));
 if(p.action==='month_adjust_read')return await adjustView(tx,project,month,accounts);
 if(p.action==='month_adjust_template'){
  const bytes=await buildAdjustTemplate(ExcelJS,{client:project.company_name,pin:project.kra_pin,accounts});let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return {file_name:`${String(project.company_name).replace(/[^A-Za-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,50)}_Adjustments.xlsx`,mime_type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:btoa(s)};
 }
 await tx`select pg_advisory_xact_lock(hashtextextended(${project.client_id+':adjustment-plans'},0))`;
 const insert=(x:any)=>tx`insert into erp_private.adjustment_plans(client_id,project_id,template,title,debit_account,credit_account,amount,yearly_rate,first_month,last_month,reverse_next_month,evidence,created_by,updated_by)
  values(${project.client_id},${project.project_id},${x.template},${x.title},${x.debit_account},${x.credit_account},${x.amount},${x.yearly_rate},${x.first_month+'-01'}::date,${x.last_month?x.last_month+'-01':null}::date,${x.reverse_next_month},${x.evidence},${a.staff_id},${a.staff_id})`;
 const {plans,claims}=await monthPlans(tx,project,month),same=(x:any)=>plans.some((q:any)=>q.status==='Active'&&q.template===x.template&&q.title.trim().toLowerCase()===x.title.toLowerCase()&&q.first_month===x.first_month&&q.plan_id!==p.plan_id);
 if(p.action==='month_adjust_upload'){
  const b64=String(p.file_base64||'').replace(/\s+/g,'');if(!b64||b64.length>MAX_FILE*1.4)fail(400,'Choose an Excel file of at most 2 MB.');
  let bytes:Uint8Array;try{bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));}catch{fail(400,'The file could not be read. Choose it again.');}
  if(fileType(String(p.file_name||''),bytes!)!=='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')fail(400,'Use an XLSX workbook.');checkWorkbookZip(bytes!);
  const names=(await readWorkbookSheet(bytes!,null)).sheets.map((x:any)=>x.name),got:any=readPlanSheet((await readWorkbookSheet(bytes!,names.includes(SHEET)?SHEET:null)).sheet,byCode);if(got.problem)fail(400,got.problem);
  for(const r of got.rows)if(r.plan&&same(r.plan))r.issues.push('This adjustment is already in Nexus.');
  const bad=got.rows.filter((r:any)=>r.issues.length);
  // Checked first, saved on the second press, and only when every row is right, so a file is never half loaded.
  if(p.save===true){if(bad.length)fail(400,`Correct ${bad.length} row(s) in the file first.`);for(const r of got.rows)await insert(r.plan);return {saved:got.rows.length,...await adjustView(tx,project,month,accounts)};}
  return {checked:got.rows.map((r:any)=>({row:r.row,title:r.plan?.title||'',template:r.plan?.template||'',amount:r.plan?.amount??null,first_month:r.plan?.first_month||'',last_month:r.plan?.last_month||null,issues:r.issues})),bad:bad.length};
 }
 const old=p.plan_id?plans.find((x:any)=>x.plan_id===uuid(p.plan_id)):null;if(p.plan_id&&!old)fail(403,'This adjustment is unavailable to your account.');
 const drafted=old?claims.filter((c:any)=>c.plan_id===old.plan_id&&c.part==='entry'):[],open=drafted.filter((c:any)=>c.status!=='Posted');
 if(old&&revision(p.revision)!==old.revision)fail(409,'Someone changed this adjustment. Open the page again.');
 if(p.action==='month_adjust_stop'){
  if(!old)fail(400,'Choose the adjustment.');const why=text(p.reason||'',500,false).trim();if(why.length<10)fail(400,'Say why it stops (at least 10 characters).');
  if(open.length)fail(400,`${open[0].reference} is not posted yet. Finish that entry first. If its amount is wrong, change the adjustment and draft again.`);
  await tx`update erp_private.adjustment_plans set status='Stopped',stop_reason=${why} where plan_id=${old.plan_id}`;return await adjustView(tx,project,month,accounts);
 }
 const got:any=readPlan(p,byCode);if(got.issues.length)fail(400,got.issues.join(' '));const x=got.plan;
 if(same(x))fail(400,'An adjustment of this type with the same name and first month is already here.');
 if(!old)await insert(x);
 else{
  if(x.template!==old.template||x.first_month!==old.first_month)fail(400,'The type and first month do not change. Stop this one and add another.');
  if(drafted.length&&templateOf(x.template)?.spread&&(x.amount!==old.amount||x.last_month!==old.last_month))fail(400,'Part of this total is already entered. Stop this adjustment and add one for the rest.');
  if(open.some((c:any)=>x.last_month&&c.month>x.last_month))fail(400,'A later month is already drafted and not posted. Finish that entry first.');
  await tx`update erp_private.adjustment_plans set title=${x.title},debit_account=${x.debit_account},credit_account=${x.credit_account},amount=${x.amount},yearly_rate=${x.yearly_rate},last_month=${x.last_month?x.last_month+'-01':null}::date,reverse_next_month=${x.reverse_next_month},evidence=${x.evidence} where plan_id=${old.plan_id}`;
 }
 return await adjustView(tx,project,month,accounts);
}
async function adjustView(tx:any,project:any,month:string,accounts:any[]){
 const {plans,entries}=await monthPlans(tx,project,month),of=(id:string,part:string)=>entries.find((e:any)=>e.plan.plan_id===id&&e.part===part),brief=(e:any)=>e?{state:e.state,amount:e.cents/100,reference:e.reference}:null;
 return {ok:true,month,client_name:project.company_name,templates:TEMPLATES,accounts,plans:plans.map((x:any)=>({plan_id:x.plan_id,template:x.template,title:x.title,debit_account:x.debit_account,credit_account:x.credit_account,amount:x.amount,yearly_rate:x.yearly_rate,first_month:x.first_month,last_month:x.last_month,reverse_next_month:x.reverse_next_month,evidence:x.evidence,status:x.status,stop_reason:x.stop_reason,created_by_name:x.created_by_name,revision:x.revision,entry:brief(of(x.plan_id,'entry')),reversal:brief(of(x.plan_id,'reversal'))}))};
}

// One line corrected. The reader finds it by invoice, name, PIN or amount among the lines of the month.
async function correctAction(tx:any,a:any,p:any,project:any,month:string){
 const pid=project.project_id,{start,end}=monthDays(month);
 if(p.action==='month_correct_read'){
  const q=text(p.search||'',100,false).trim(),like='%'+q.replace(/[\\%_]/g,'\\$&')+'%',number=/^-?[\d,]+(\.\d+)?$/.test(q)?Number(q.replace(/,/g,'')):null;
  const lines=q.length<2?[]:await tx`select r.row_id,r.revision,r.dataset,r.normalized,r.source_row,b.sheet_name,erp_private.line_correction_refusal(r.row_id) refusal,exists(select 1 from erp_private.line_corrections c where c.row_id=r.row_id and c.status='Waiting') waiting
   from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.project_id=${pid} and b.archived_at is null and not r.is_split_parent and r.dataset in ('Purchases','Expenditure','Non-eTIMS','Sales')
    and coalesce(nullif(r.normalized->>'date',''),b.period_start::text) between ${start} and ${end}
    and (concat_ws(' ',r.normalized->>'invoice',r.normalized->>'party',r.normalized->>'party_pin',r.normalized->>'description') ilike ${like} or (case when r.normalized->>'amount' ~ '^-?[0-9]+([.][0-9]+)?$' then (r.normalized->>'amount')::numeric end)=${number}::numeric)
   order by r.normalized->>'date',r.source_row,r.row_id limit ${MAX_LINES+1}`;
  const rows=await tx`select c.*,r.dataset,r.normalized,erp_private.staff_name(c.requested_by) requested_name,erp_private.staff_name(c.decided_by) decided_name from erp_private.line_corrections c join erp_private.workbook_rows r using(row_id) where c.project_id=${pid} order by c.status='Waiting' desc,c.requested_at desc limit 50`;
  const alone=(await tx`select erp_private.line_correction_alone(${pid}::uuid) alone`)[0].alone,lead=['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code);
  const shown=(n:any)=>Object.fromEntries(Object.keys(FIELD_LABEL).map(k=>[k,k==='vat_category'?purchaseLineRate(n):n?.[k]??null]));
  return {ok:true,search:q,more:lines.length>MAX_LINES,labels:FIELD_LABEL,rates:['16%','8%','0%','Exempt'],lines:lines.slice(0,MAX_LINES).map((r:any)=>({row_id:r.row_id,revision:String(r.revision),dataset:r.dataset,where:`${r.sheet_name}, row ${r.source_row}`,values:shown(r.normalized),fields:correctable(r.dataset),refusal:r.waiting?'A correction of this line is waiting for approval.':r.refusal})),
   corrections:rows.map((c:any)=>({correction_id:c.correction_id,dataset:c.dataset,invoice:c.normalized?.invoice||'',party:c.normalized?.party||'',before:c.before_values,after:c.after_values,reason:c.reason,status:c.status,requested_name:c.requested_name,requested_at:c.requested_at,decided_name:c.decided_name,decision_note:c.decision_note,can_decide:c.status==='Waiting'&&lead&&(c.requested_by!==a.staff_id||alone),needs_reason:c.requested_by===a.staff_id,can_withdraw:c.status==='Waiting'&&c.requested_by===a.staff_id}))};
 }
 // The same lock as an import, so an invoice cannot be loaded while a line takes its number.
 await tx`select pg_advisory_xact_lock(hashtextextended('purchase-reference-import',0))`;
 if(p.action==='month_correct_request'){
  const r=await line(tx,pid,uuid(p.row_id)),got:any=readCorrection(r,p.values,{start:r.period_start,end:r.period_end});if(got.issues.length)fail(400,got.issues.join(' '));
  const reason=text(p.reason||'',1000,false).trim();if(reason.length<10)fail(400,'Say why the line is wrong and what shows it (at least 10 characters).');
  await noDuplicate(tx,project,r,got.after);
  await tx`select erp_private.line_correction_request(${r.row_id}::uuid,${revision(p.revision)}::bigint,${tx.json(got.after)}::jsonb,${reason})`;return {ok:true};
 }
 const decision=({approve:'Approved',refuse:'Refused',withdraw:'Withdrawn'} as any)[String(p.decision)]||fail(400,'Choose approve, refuse or withdraw.'),c=(await tx`select * from erp_private.line_corrections where correction_id=${uuid(p.correction_id)} and project_id=${pid}`)[0];
 if(!c)fail(403,'This correction is unavailable to your account.');
 if(decision==='Approved')await noDuplicate(tx,project,await line(tx,pid,c.row_id),c.after_values);
 await tx`select erp_private.line_correction_decide(${c.correction_id}::uuid,${decision},${text(p.note||'',1000,false)})`;return {ok:true};
}
async function line(tx:any,pid:string,id:string){
 const r=(await tx`select r.*,b.period_start,b.period_end from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.row_id=${id} and r.project_id=${pid} and b.archived_at is null`)[0];
 return r||fail(403,'This line is unavailable to your account.');
}
async function noDuplicate(tx:any,project:any,r:any,after:any){
 if(r.dataset==='Sales'||!identityChanged(after)&&!('vat_category' in after))return;
 const n={...r.normalized,...after},rate=purchaseLineRate('vat_category' in after?{vat_category:after.vat_category}:n);if(!n.party_pin||!n.invoice)return;
 const hits=await tx`select w.normalized,b.period_start from erp_private.workbook_rows w join erp_private.workbook_batches b using(batch_id) where w.client_id=${project.client_id} and w.row_id<>${r.row_id} and b.archived_at is null and w.parent_row_id is null and w.dataset in ('Purchases','Expenditure','Non-eTIMS')
  and upper(btrim(w.normalized->>'party_pin'))=upper(btrim(${n.party_pin}::text)) and upper(ltrim(btrim(w.normalized->>'invoice'),'|'))=upper(ltrim(btrim(${n.invoice}::text),'|'))`;
 // One invoice may have a line for each VAT rate, in the same month only.
 const hit=hits.find((h:any)=>!rate||!purchaseLineRate(h.normalized)||purchaseLineRate(h.normalized)===rate||day(h.period_start).slice(0,7)!==day(r.period_start).slice(0,7));
 if(hit)fail(409,`This supplier invoice is already recorded for ${day(hit.period_start).slice(0,7)}. The correction would enter it twice.`);
 if(identityChanged(after)&&(await tx`select source_row from erp_private.purchase_reference_conflicts(${project.project_id}::uuid,${tx.json([{source_row:1,supplier_pin:n.party_pin,invoice:n.invoice}])}::jsonb)`).length)fail(409,'This supplier and invoice number already exist elsewhere in Nexus or have an unreversed posting.');
}
