// One-page client tax report: preview, generate (PDF with a printed reference and a register entry), confirm, and the file for sending.
// It reads the ledger, reviewed weekly sales, approved stock rolls, returns and payments, and never posts or changes a figure.
// Confirmation: any Manager or Partner other than the person who generated it. Nobody confirms their own report, whatever their role.
// Email and WhatsApp: the PDF for sending is given only for a confirmed report whose figures have not moved since.
import {fail,uuid} from './validation.mjs';
import {digestOf} from './statement-version-rules.mjs';
import {reportWindow} from './tax-report-rules.mjs';
import {holdsNoStock} from './no-stock-rules.mjs';
import {overrideRequested,recordSelfApproval,selfApprovalHint,solePractice} from './self-approval.ts';
import {buildModel,layout,markOf,monthEnd,referenceFor,CTR_KIND,CTR_REFERENCE,REPORT_KIND,SEND_NEEDS_CONFIRMATION} from './client-tax-report-rules.mjs';
import {clientTaxReportPdf} from './client-tax-report-pdf.mjs';

const ACTIONS=['ledger_ctr_read','ledger_ctr_generate','ledger_ctr_confirm','ledger_ctr_file','ledger_ctr_send','ledger_ctr_lookup'];
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const parse=(v:any)=>typeof v==='string'?JSON.parse(v):v;
const nairobiToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const canWrite=(a:any)=>['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code);
const REFERENCE=/^(CTR|TPS)-[A-Z0-9]{6,20}-[0-9]{8}-[0-9]{2,}$/;

function windowFrom(l:any,p:any){
 const fy={starts_on:day(l.starts_on),ends_on:day(l.ends_on)},today=nairobiToday(),basis=String(p.basis||'month');
 const on=String(p.on||(today<fy.starts_on?fy.starts_on:today>fy.ends_on?fy.ends_on:today)).slice(0,10);
 const w=reportWindow({basis,on,from:p.from,to:p.to,fy,today});
 if(w.problem)fail(400,w.problem);
 if(basis!=='custom'&&(on<fy.starts_on||on>fy.ends_on))fail(400,`Choose a date inside this financial year (${fy.starts_on} to ${fy.ends_on}).`);
 const starts=w.starts_on<fy.starts_on?fy.starts_on:w.starts_on,ends=w.ends_on>fy.ends_on?fy.ends_on:w.ends_on;
 if(starts>today)fail(400,'That period has not started yet.');
 return {basis,starts_on:starts,ends_on:ends,as_of:ends>today?today:ends,ytd_starts_on:fy.starts_on,fy_ends_on:fy.ends_on};
}
async function factsFor(tx:any,l:any,w:any){
 // VAT and payroll cover the whole calendar month of the last day, so lines are read to that month end.
 const from=w.ytd_starts_on,month=monthEnd(w.as_of),to=month>w.fy_ends_on?w.fy_ends_on:month,cid=l.client_id;
 const lines=await tx`select x.account_code,x.debit::float8 debit,x.credit::float8 credit,j.kind,j.journal_date::text journal_date,coalesce(o.kind,j.kind) base_kind,
   coalesce(o.source_snapshot,j.source_snapshot)->>'kind'='Period import' summary,coalesce(o.source_snapshot,j.source_snapshot)->>'kind'='Tax return transfer' transfer
  from erp_private.ledger_lines x join erp_private.ledger_journals j on j.journal_id=x.journal_id left join erp_private.ledger_journals o on o.journal_id=j.reversal_of
  where j.period_id=${l.period_id} and j.status='Posted' and coalesce(o.kind,j.kind)<>'Year close' and j.journal_date<=${to}::date and x.account_code is not null
  order by j.journal_date,j.journal_id,x.line_no`;
 const imports=(await tx`select i.starts_on::text starts_on,i.ends_on::text ends_on,i.payload->'groups' groups from erp_private.period_imports i join erp_private.projects pr on pr.project_id=i.project_id
  where pr.client_id=${cid} and erp_private.project_allowed(pr.project_id) and i.kind='Sales' and i.status='Confirmed' and coalesce(i.source_type,'ETIMS')='ETIMS' and i.starts_on>=${from}::date and i.ends_on<=${to}::date order by i.starts_on,i.ends_on,i.import_id`)
  .map((i:any)=>({...i,groups:parse(i.groups)||[]}));
 const rolls=(await tx`select c.activity_id,c.vat_category,c.starts_on::text starts_on,c.ends_on::text ends_on,c.snapshot->'result' snap,c.result from erp_private.stock_controls c join erp_private.projects pr on pr.project_id=c.project_id
  where pr.client_id=${cid} and erp_private.project_allowed(pr.project_id) and c.status='Approved' and c.vat_category is not null and c.starts_on>=${from}::date and c.ends_on<=${to}::date order by c.starts_on,c.ends_on,c.control_id`)
  .map((r:any)=>{const x=parse(r.snap)||parse(r.result)||{},v=(k:string)=>x[k]===null||x[k]===undefined?null:Number(x[k]);return {activity_id:r.activity_id,vat_category:r.vat_category,starts_on:r.starts_on,ends_on:r.ends_on,opening:v('opening_value'),closing:v('closing_value'),cost:v('cost_of_sales'),provisional:!!x.provisional};});
 const cases=(await tx`select tc.case_id,tc.kind,tc.starts_on::text starts_on,tc.ends_on::text ends_on,tc.status,tc.amendment_no,case when tc.status in ('Locked','Filed') then coalesce(tc.review_snapshot->'result',tc.result) else tc.result end result,f.filed_on::text filed_on
  from erp_private.tax_cases tc join erp_private.projects pr on pr.project_id=tc.project_id left join erp_private.tax_filings f on f.case_id=tc.case_id
  where pr.client_id=${cid} and tc.deleted_at is null and erp_private.project_allowed(pr.project_id) and tc.kind in ('VAT','PAYE','Housing levy','NITA','NSSF','SHIF') and tc.starts_on>=${from}::date and tc.ends_on<=${month}::date order by tc.starts_on,tc.kind,tc.amendment_no`)
  .map((c:any)=>({...c,result:parse(c.result)}));
 const ids=cases.map((c:any)=>c.case_id);
 const payments=ids.length?await tx`select k.case_id,k.amount::float8 amount,coalesce(nullif(w.normalized->>'date',''),b.period_end::text,e.txn_date::text) paid_on from erp_private.tax_payment_links k
  left join erp_private.workbook_rows w on w.row_id=k.bank_row_id left join erp_private.workbook_batches b on b.batch_id=w.batch_id left join erp_private.kra_ledger_lines e on e.line_id=k.kra_line_id where k.client_id=${cid} and k.removed_at is null and k.case_id=any(${tx.array(ids)}::uuid[]) order by k.linked_at,k.link_id`:[];
 const dues=await tx`select filing_class,starts_on::text starts_on,ends_on::text ends_on,kra_due_date::text kra_due_date from erp_private.period_due_dates where client_id=${cid} and status='CONFIRMED' and starts_on>=${from}::date and ends_on<=${month}::date`;
 const obligations=(await tx`select distinct obligation_code from erp_private.client_tax_obligations where client_id=${cid} and is_selected and registered='YES' and applicable='YES' and effective_from<=${w.as_of}::date and (effective_to is null or effective_to>=${from}::date)`).map((o:any)=>o.obligation_code);
 const cross=await tx`select vat_category,revenue_account from erp_private.sales_revenue_crosswalk where status='Approved' and effective_from<=${w.as_of}::date and (effective_to is null or effective_to>=${from}::date)`;
 const activities=await tx`select pack_code,effective_from,effective_to from erp_private.client_activities where client_id=${cid}`;
 // Purchases, expenses and other invoices still outside the ledger, such as those waiting for the VAT apportionment ratio.
 // Rows first (the read rules already limit them to projects this person may open), then the posted-source check on a
 // plain text key, so it can use the ledger_sources index instead of checking every source row for every client row.
 const waiting=(await tx`with r as materialized (select r.row_id::text k from erp_private.workbook_rows r join erp_private.workbook_batches b on b.batch_id=r.batch_id join erp_private.projects pr on pr.project_id=r.project_id
  where pr.client_id=${cid} and b.archived_at is null and not r.is_split_parent and r.dataset in ('Purchases','Expenditure','Non-eTIMS')
   and coalesce(nullif(r.normalized->>'date',''),b.period_start::text)>=${from} and coalesce(nullif(r.normalized->>'date',''),b.period_end::text)<=${to})
  select count(*)::int n from r where not exists(select 1 from erp_private.ledger_sources s join erp_private.ledger_journals j on j.journal_id=s.journal_id where s.source_kind='Workbook row' and s.source_key=r.k and j.status='Posted')`)[0].n;
 // VAT the client withheld from its suppliers as an appointed agent, by payment month, and what was paid to KRA. Empty for every other client.
 const held=await tx`select to_char(period_month,'YYYY-MM') as month,sum(vat_whole)::float8 as withheld from erp_private.wht_vat_agent_lines where client_id=${cid} and status='Active' and payment_date<=${w.as_of}::date group by 1 order by 1`;
 const remitted=(await tx`select to_char(r.period_month,'YYYY-MM') as month,r.amount::float8 as amount,coalesce(nullif(x.normalized->>'date',''),b.period_end::text) as paid_on from erp_private.wht_vat_remittances r join erp_private.workbook_rows x on x.row_id=r.bank_row_id join erp_private.workbook_batches b on b.batch_id=x.batch_id
  where r.client_id=${cid} and r.removed_at is null order by r.linked_at,r.link_id`).filter((r:any)=>String(r.paid_on).slice(0,10)<=w.as_of);
 const openHeld=(await tx`select count(*)::int as n from erp_private.wht_vat_upload_lines where client_id=${cid} and state in('Held','Exception','Awaiting confirmation') and payment_date<=${w.as_of}::date`)[0].n;
 const c=(await tx`select company_name,kra_pin,legal_entity_type,vat_categories_sold from erp_private.clients where client_id=${cid}`)[0]||{};
 const firm=(await tx`select legal_name from erp_private.firms where firm_id=${l.handling_firm_id}`)[0]?.legal_name||'';
 return {client:{name:c.company_name||'Client',pin:c.kra_pin,legal_form:c.legal_entity_type},firm,
  facts:{waiting,...(held.length||openHeld?{whtvat:{held,remitted,open:openHeld}}:{}),lines,imports,rolls,cases,payments,dues,obligations,revenue:Object.fromEntries(cross.map((x:any)=>[x.revenue_account,x.vat_category])),sells:c.vat_categories_sold||[],noStock:holdsNoStock(activities,w.as_of)}};
}
type Gate=(tx:any,l:any,kind:string,asOf:string)=>Promise<any>;
async function build(tx:any,l:any,w:any,gateFor:Gate){
 // Both halves only read, so they are sent together on the same transaction instead of one after the other.
 const [f,gate]=await Promise.all([factsFor(tx,l,w),gateFor(tx,l,'Year to date',w.as_of)]);
 const model=buildModel({...f,window:w,checks:(gate.gate.checks||[]).filter((x:any)=>x.code!=='SIGN_OFF')}),page=layout(model);
 // The fingerprint covers what the page says and what the checks say, so a confirmation belongs to exactly these figures.
 return {model,page,pin:f.client.pin,fingerprint:await digestOf({version:model.version,page,open_checks:model.open_checks,provisional:model.provisional})};
}
export async function clientReportFingerprint(tx:any,l:any,window:any,gateFor:Gate){return (await build(tx,l,parse(window),gateFor)).fingerprint;}

async function registerOf(tx:any,l:any,a:any){
 const rows=await tx`select k.pack_id,k.report_reference,k.report_kind,k.report_window,k.as_of,k.fingerprint,k.is_final,k.generated_by,k.generated_at,erp_private.staff_name(k.generated_by) generated_name,
   e.occurred_at confirmed_at,erp_private.staff_name(e.actor_id) confirmed_name,e.sole_partner_approval,e.note confirm_reason
  from erp_private.ledger_report_packs k left join erp_private.ledger_report_pack_events e on e.pack_id=k.pack_id and e.event='Confirmed'
  where k.period_id=${l.period_id} and k.pack_kind=${CTR_KIND} order by k.generated_at desc,k.report_reference desc limit 50`;
 const manager=['PARTNER','MANAGER'].includes(a.category_code),sole=await solePractice(tx,l.project_id);
 return rows.map((r:any)=>{const done=!!r.confirmed_at,own=r.generated_by===a.staff_id,window=parse(r.report_window);
  return {pack_id:r.pack_id,reference:r.report_reference,report_kind:r.report_kind,window,as_of:day(r.as_of),fingerprint:r.fingerprint,is_final:r.is_final,generated_name:r.generated_name,generated_at:r.generated_at,
   confirmed:done,confirmed_name:r.confirmed_name,confirmed_at:r.confirmed_at,sole_partner_approval:r.sole_partner_approval===true,confirm_reason:r.confirm_reason||'',
   can_confirm:manager&&!done&&(!own||sole),needs_reason:own&&sole&&!done,
   confirm_blocked:done?'Confirmed already.':!manager?'A Manager or Partner confirms.':own&&!sole?'Someone else confirms a report you generated.':''};});
}
const sameWindow=(x:any,w:any)=>['basis','starts_on','ends_on','as_of'].every(k=>x?.[k]===w[k]);
const base64=(bytes:Uint8Array)=>{let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s);};

export async function clientTaxReportAction(tx:any,a:any,l:any,p:any,deps:{gateFor:Gate,pdfLib:()=>any}){
 if(!ACTIONS.includes(p.action))return undefined;
 if(['INTERN','ADMIN'].includes(a.category_code))fail(403,'The client tax report is for staff who prepare or review reports.');
 const fileFor=async(row:any,built:any)=>{
  const lib=deps.pdfLib();if(!lib)fail(500,'The PDF writer is not available.');
  const bytes=await clientTaxReportPdf(built.page,lib,{reference:row.reference,fingerprint:built.fingerprint,mark:markOf(built.model,row.confirmed),confirmed:row.confirmed,issuedAt:built.model.window.as_of+'T00:00:00Z'});
  return {reference:row.reference,pack_id:row.pack_id,confirmed:row.confirmed,provisional:built.model.provisional,file_name:row.reference+(row.confirmed?'':'-DRAFT')+'.pdf',mime_type:'application/pdf',base64:base64(bytes)};
 };
 if(p.action==='ledger_ctr_lookup'){
  const ref=String(p.reference||'').toUpperCase().trim();
  if(!REFERENCE.test(ref))fail(400,'A reference looks like CTR-P051234567A-20261031-01. Older reports start with TPS.');
  return {...parse((await tx`select erp_private.tax_status_lookup(${ref}) r`)[0].r),note:'Names and staff IDs are for staff only. The printed report shows only the reference, the fingerprint and whether it was confirmed.'};
 }
 if(p.action==='ledger_ctr_read'){
  // Timing only: statement text prefixes and milliseconds, no values or results, so slow reads can be traced in the logs.
  const started=Date.now(),timed:[string,number][]=[];
  const ttx=new Proxy(tx,{apply(target:any,self:any,args:any[]){const t0=Date.now(),q=target.apply(self,args);
   if(Array.isArray(args[0])&&args[0].raw)q.then(()=>timed.push([String(args[0][0]).replace(/\s+/g,' ').trim().slice(0,60),Date.now()-t0]),()=>{});return q;}});
  const w=windowFrom(l,p),built=await build(ttx,l,w,deps.gateFor),register=await registerOf(tx,l,a);
  console.info('PCL_CTR_TIMING',JSON.stringify({role:a.category_code,total_ms:Date.now()-started,statements:timed.length,slowest:[...timed].sort((x,y)=>y[1]-x[1]).slice(0,15),sum_ms:timed.reduce((n,x)=>n+x[1],0)}));
  const current=register.find((r:any)=>sameWindow(r.window,w)&&r.fingerprint===built.fingerprint)||null;
  return {window:w,page:built.page,mark:markOf(built.model,!!current?.confirmed),provisional:built.model.provisional,provisional_reasons:built.model.provisional_reasons,open_checks:built.model.open_checks,
   fingerprint:built.fingerprint,current,register,can_generate:canWrite(a),send_needs_confirmation:SEND_NEEDS_CONFIRMATION,client_id:l.client_id,firm_id:l.handling_firm_id,project_id:l.project_id};
 }
 if(p.action==='ledger_ctr_generate'){
  if(!canWrite(a))fail(403,'Staff who prepare reports generate this report.');
  const w=windowFrom(l,p),built=await build(tx,l,w,deps.gateFor);
  await tx`select pg_advisory_xact_lock(hashtextextended(${l.client_id+':client-tax-report'},0))`;
  let row=(await registerOf(tx,l,a)).find((r:any)=>sameWindow(r.window,w)&&r.fingerprint===built.fingerprint);
  if(!row){
   const seq=Number((await tx`select count(*)::int n from erp_private.ledger_report_packs where pack_kind=${CTR_KIND} and client_id=${l.client_id} and as_of=${w.as_of}::date`)[0].n)+1;
   const reference=referenceFor({pin:built.pin,clientId:l.client_id,asOf:w.as_of,seq});
   if(!CTR_REFERENCE.test(reference))fail(500,'The report reference could not be created.');
   const made=(await tx`insert into erp_private.ledger_report_packs(period_id,project_id,client_id,pack_kind,report_kind,as_of,file_format,file_name,status_word,fingerprint,is_final,generated_by,report_reference,report_window)
    values(${l.period_id},${l.project_id},${l.client_id},${CTR_KIND},${(REPORT_KIND as any)[w.basis]},${w.as_of}::date,'pdf',${reference+'.pdf'},${built.model.provisional?'Provisional':'Reviewed'},${built.fingerprint},${!built.model.provisional},${a.staff_id},${reference},${tx.json(w)}) returning pack_id`)[0];
   row={pack_id:made.pack_id,reference,confirmed:false};
  }
  return await fileFor(row,built);
 }
 // The remaining actions work on one registered report.
 const id=uuid(p.pack_id),row=(await registerOf(tx,l,a)).find((r:any)=>r.pack_id===id);
 if(!row)fail(404,'That report is not in this ledger year’s register.');
 if(p.action==='ledger_ctr_send'&&SEND_NEEDS_CONFIRMATION&&!row.confirmed)fail(403,'A Manager or Partner confirms the report before it is sent to the client.');
 if(p.action==='ledger_ctr_confirm'){
  if(!row.can_confirm)fail(row.confirmed?409:403,row.confirm_blocked||'You cannot confirm this report.');
  if(!row.is_final&&p.as_provisional!==true)fail(400,'This report is provisional, so it cannot be confirmed as final. It can be checked as provisional: it keeps the PROVISIONAL mark on every copy.');
  if(row.needs_reason&&!overrideRequested(p))fail(403,selfApprovalHint(a,'report'));
 }
 const built=await build(tx,l,row.window,deps.gateFor);
 if(built.fingerprint!==row.fingerprint)fail(409,'The figures changed after this report was generated. Generate it again and have the new one confirmed.');
 if(p.action==='ledger_ctr_confirm'){
  // The Partner of a declared sole practice confirms their own report with a recorded reason; everyone else confirms another person's.
  const own=row.needs_reason===true,reason=own?overrideRequested(p):null;if(own)await recordSelfApproval(tx,a,'ledger_report_packs',id,reason!);
  await tx`insert into erp_private.ledger_report_pack_events(pack_id,project_id,event,actor_id,sole_partner_approval,note) values(${id},${l.project_id},'Confirmed',${a.staff_id},${own},${reason?.slice(0,500)??null})`;
  return {confirmed:true,provisional:!row.is_final,reference:row.reference};
 }
 return await fileFor(row,built);
}
