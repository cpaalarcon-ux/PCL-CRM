import {fail,fileType,text,uuid,choice} from './validation.mjs';
import {readWorkbookSheet} from './workbook-reader.mjs';
import {checkWorkbookZip} from './workspace-rules.mjs';
import {day} from './suite-rules.mjs';
import {one,today} from './suite-actions.ts';
import {workList} from './work-list-rules.mjs';
import {sheetRows} from './owner-batch-actions.ts';
import {workbook,XLSX} from './billing-reports.ts';
import {checkPaymentRefs,numberRanges,noticeText,codeKey,REF_SHEET,REF_COLUMNS,MAX_REF_ROWS} from './payment-ref-rules.mjs';
import ExcelJS from 'exceljs';
// Bulk mapping of previous-system payment references. See migration 20270308100000_payment_reference_map.sql.
// Upload: every line is checked against the payment on record; one error and nothing is numbered. "check" shows the result, "save" numbers the payments.
// Nothing here writes to a payment, an invoice, a statement, VAT or a ledger, and an upload never schedules a message to a client.
const ACTIONS=['payment_ref_list','payment_ref_read','payment_ref_template','payment_ref_export','payment_ref_correct','payment_ref_notice_options','payment_ref_notice_schedule','payment_ref_notices','payment_ref_notice_decide'];
// The same view, search and order for the page and for the Excel file.
const REF_VIEWS:Record<string,(r:any)=>boolean>={all:()=>true,unnumbered:r=>!r.nexus_reference,numbered:r=>!!r.nexus_reference,no_code:r=>!!r.nexus_reference&&!r.payment_reference};
function pick(all:any[],p:any){
 const q=workList('refs',p),query=String(p.query??'').trim().toLowerCase();if(query.length>150)fail(400,'Invalid page or search.');
 const found=all.filter((r:any)=>!query||[r.reference,r.nexus_reference,r.payment_reference,r.company_name,r.firm_code,r.note].join(' ').toLowerCase().includes(query)),rows=found.filter(REF_VIEWS[q.view]);
 if(q.sort!=='oldest')rows.reverse();
 if(q.sort==='amount')rows.sort((x:any,y:any)=>Number(y.total_amount)-Number(x.total_amount));else if(q.sort==='client')rows.sort((x:any,y:any)=>x.company_name.localeCompare(y.company_name));
 return {q,rows,views:Object.fromEntries(Object.entries(REF_VIEWS).map(([k,test])=>[k,found.filter(test).length]))};
}
const hex=(b:ArrayBuffer)=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
async function reader(tx:any){if(!(await tx`select erp_private.prior_billing_reader() ok`)[0].ok)fail(403,'You do not have access to previous-system billing.');}
const mayWrite=async(tx:any)=>(await tx`select erp_private.payment_ref_writer() ok`)[0].ok===true;
async function writer(tx:any){if(!(await mayWrite(tx)))fail(403,'This needs a Partner or Manager with the Finance right.');}
// Payments the person can open, with their numbers.
const payments=(tx:any,firm:string|null=null)=>tx`select d.doc_id,d.client_id,c.company_name,d.firm_id,f.firm_code,d.reference,d.doc_date::text doc_date,d.total_amount,d.method,d.source_detail->>'issuer_evidence' evidence,r.ref_id,r.nexus_reference,r.payment_reference,r.note,r.duplicate_reason,
  (select n.status||'|'||n.send_on::text from erp_private.payment_ref_notices n where r.ref_id=any(n.ref_ids) and n.status<>'Cancelled' order by n.created_at desc limit 1) notice
 from erp_private.prior_billing_documents d join erp_private.clients c using(client_id) left join erp_private.firms f on f.firm_id=d.firm_id left join erp_private.payment_refs r on r.doc_id=d.doc_id
 where d.kind='Payment' and (d.firm_id is null or erp_private.firm_allowed(d.firm_id)) and (${firm}::uuid is null or d.firm_id=${firm}::uuid) order by d.doc_date,d.reference limit ${MAX_REF_ROWS}`;
// Where a bank or M-Pesa code is already used: on another previous-system payment, or on a receipt recorded in Nexus.
async function usedCodes(tx:any,codes:string[],skip:string|null=null){
 const keys=[...new Set(codes.map(codeKey).filter(Boolean))],used=new Map<string,string>();if(!keys.length)return used;
 const list='{'+keys.map(k=>'"'+k.replace(/["\\]/g,'\\$&')+'"').join(',')+'}';
 for(const r of await tx`select k.code,(select m.receipt_number from erp_private.payment_reference_matches(null::uuid,'',k.code,null::uuid) m limit 1) receipt,
   (select x.nexus_reference from erp_private.payment_refs x where upper(regexp_replace(x.payment_reference,'[[:space:]]','','g'))=k.code and (${skip}::uuid is null or x.ref_id<>${skip}::uuid) order by x.nexus_reference limit 1) ref
  from unnest(${list}::text[]) k(code)`){const where=r.ref||(r.receipt?'receipt '+r.receipt:null);if(where)used.set(r.code,where);}
 return used;
}

export async function paymentRefUpload(tx:any,a:any,f:FormData){
 await reader(tx);await writer(tx);
 const mode=choice(f.get('mode'),['check','save']),file=f.get('file');if(!(file instanceof File))fail(400,'Choose an Excel workbook.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(fileType(file.name,bytes)!==XLSX)fail(400,'Use an XLSX workbook.');checkWorkbookZip(bytes);
 const names=(await readWorkbookSheet(bytes,null)).sheets.map((s:any)=>String(s.name));
 if(!names.includes(REF_SHEET))fail(400,`The workbook needs a sheet named “${REF_SHEET}”. Download the template to start.`);
 const sheet=sheetRows((await readWorkbookSheet(bytes,REF_SHEET)).sheet,MAX_REF_ROWS);
 if(!sheet.heads.includes('odoo_reference'))fail(400,'The first row needs a column named Odoo reference.');
 const sha=hex(await crypto.subtle.digest('SHA-256',bytes)),[same]=await tx`select batch_ref from erp_private.payment_ref_batches where file_sha256=${sha} limit 1`;
 if(same)fail(400,`This file was already uploaded (${same.batch_ref}).`);
 const held=await payments(tx),out=checkPaymentRefs(sheet.rows,{payments:held,used:await usedCodes(tx,sheet.rows.map((r:any)=>r.values.payment_reference))});
 const already=out.already.slice(0,300),counts={lines:sheet.rows.length,to_number:out.clean.length,already:out.already.length};
 if(out.errors.length)return {status:'VALIDATION_FAILED',message:`${out.errors.length} line${out.errors.length===1?' needs':'s need'} correcting. Nothing was numbered.`,errors:out.errors.slice(0,300),notices:out.notices.slice(0,300),already,counts};
 const last=new Map<string,number>((await tx`select series,max(seq)::int seq from erp_private.payment_refs group by series`).map((x:any)=>[x.series,x.seq]));
 const summary={ranges:numberRanges(out.clean,last),notices:out.notices.slice(0,300),already,counts};
 if(mode==='check')return {status:'CHECKED',...summary};
 const ref='RM-'+today().replaceAll('-','')+'-'+hex(crypto.getRandomValues(new Uint8Array(3)).buffer).toUpperCase();
 const [done]=await tx`select erp_private.payment_ref_assign(${ref},${text(file.name,200)},${sha},${tx.json(out.clean.map((c:any)=>({doc_id:c.doc_id,payment_reference:c.payment_reference,duplicate_reason:c.duplicate_reason,note:c.note})))}) r`;
 return {status:'SAVED',...done.r,...summary};
}

export async function paymentRefAction(tx:any,a:any,p:any,{sending=false}={}):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 await reader(tx);
 const firm=p.firm_id?uuid(p.firm_id):null;
 switch(p.action){
 case 'payment_ref_list':{
  const page=p.page??0;if(!Number.isInteger(page)||page<0||page>10000)fail(400,'Invalid page or search.');
  const all=await payments(tx,firm),{q,rows,views}=pick(all,{...p,export:false});
  return {rows:rows.slice(page*q.size,(page+1)*q.size),total:rows.length,page,page_size:q.size,has_more:(page+1)*q.size<rows.length,view:q.view,sort:q.sort,views,can_write:await mayWrite(tx),sending,
   counts:{all:all.length,numbered:all.filter((r:any)=>r.nexus_reference).length,without_code:all.filter((r:any)=>r.nexus_reference&&!r.payment_reference).length},
   files:await tx`select b.batch_ref,b.file_name,b.line_count,b.created_at,erp_private.staff_name(b.created_by) created_by_name from erp_private.payment_ref_batches b order by b.created_at desc limit 20`,
   waiting:(await tx`select count(*)::int n from erp_private.payment_ref_notices where status in ('Scheduled','Sending') and (${firm}::uuid is null or firm_id=${firm}::uuid)`)[0].n};
 }
 case 'payment_ref_read':{
  const r=one((await payments(tx)).filter((x:any)=>x.doc_id===uuid(p.doc_id)));
  return {...r,can_write:await mayWrite(tx),history:r.ref_id?await tx`select * from erp_private.payment_ref_history(${r.ref_id}::uuid)`:[]};
 }
 case 'payment_ref_template':{
  await writer(tx);
  const rows=(await payments(tx,firm)).filter((r:any)=>!r.nexus_reference);if(!rows.length)fail(400,'Every payment already has a Nexus reference.');
  return {...await template(rows),rows:rows.length};
 }
 case 'payment_ref_export':{
  // With no view or search this is every payment, oldest first, as before.
  const {rows}=pick(await payments(tx,firm),{...p,sort:p.sort||'oldest'}),c=(key:string,label:string,type:any='')=>({key,label,type,sum:type==='money'});
  const base64=await workbook('Payment references',['Previous-system payments and their Nexus references'],[c('nexus_reference','Nexus reference'),c('reference','Odoo reference'),c('payment_reference','Payment reference'),c('company_name','Client'),c('firm_code','Firm'),c('doc_date','Payment date','date'),c('total_amount','Amount','money'),c('evidence','Allocation in Odoo'),c('note','Note')] as any,rows);
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'payment_refs','PAYMENT_REF_EXPORT',${firm||'all'},${tx.json({rows:rows.length})})`;
  return {file_name:`PAYMENT REFERENCES ${today()}.xlsx`,mime_type:XLSX,base64,rows:rows.length};
 }
 case 'payment_ref_correct':{
  await writer(tx);
  const id=uuid(p.ref_id),code=text(p.payment_reference||'',100,false),why=text(p.duplicate_reason||'',500,false),reason=text(p.reason||'',500,false);
  if(reason.length<10)fail(400,'Give the reason for the change in at least 10 characters.');if(code&&code.length<3)fail(400,'Use at least 3 characters for the payment reference.');
  const where=(await usedCodes(tx,[code],id)).get(codeKey(code));
  if(where&&why.length<10)return {saved:false,duplicate:where};
  await tx`select erp_private.payment_ref_correct(${id}::uuid,${code},${where?why:''},${text(p.note||'',500,false)},${reason})`;return {saved:true};
 }
 // Who could be told: clients with a numbered payment that no message covers yet, one line per client and firm.
 case 'payment_ref_notice_options':await writer(tx);return {sending,today:today(),rows:(await candidates(tx,firm)).map(({refs,...x}:any)=>({...x,payments:refs.length}))};
 case 'payment_ref_notice_schedule':{
  await writer(tx);
  const on=day(p.send_on);if(on<today())fail(400,'Choose today or a later date.');if(p.confirm!==true)fail(400,'Tick the box to confirm that these clients will be told.');
  const wanted=Array.isArray(p.clients)?p.clients:[];if(!wanted.length||wanted.length>300)fail(400,'Choose between 1 and 300 clients.');
  const list=await candidates(tx,null);let messages=0;const keys=new Set<string>();
  for(const w of wanted){
   const client=uuid(w?.client_id),from=uuid(w?.firm_id),contact=uuid(w?.contact_id);if(keys.has(client+from))fail(400,'A client is listed twice.');keys.add(client+from);
   const x:any=list.find((y:any)=>y.client_id===client&&y.firm_id===from)||fail(400,'One of the clients has nothing new to be told. Reload the list.');
   const to=x.contacts.find((c:any)=>c.contact_id===contact)||fail(400,`Choose an email contact for ${x.company_name}.`);
   // Up to 100 payments in one message keeps it readable.
   for(let i=0;i<x.refs.length;i+=100){
    const part=x.refs.slice(i,i+100),m=noticeText({contact_name:to.full_name,firm:x.firm,rows:part});
    await tx`insert into erp_private.payment_ref_notices(client_id,firm_id,contact_id,email,ref_ids,subject,body,send_on,created_by) values(${client},${from},${contact},${to.email},${'{'+part.map((r:any)=>r.ref_id).join(',')+'}'}::uuid[],${m.subject},${m.body},${on},${a.staff_id})`;messages++;
   }
  }
  return {messages,send_on:on,sending};
 }
 case 'payment_ref_notices':return {sending,today:today(),can_write:await mayWrite(tx),rows:await tx`select n.notice_id,n.client_id,n.firm_id,c.company_name,f.firm_code,n.email,cardinality(n.ref_ids) payments,n.subject,n.body,n.send_on::text send_on,n.status,n.sent_by_hand,n.sent_at,n.problem,erp_private.staff_name(n.created_by) created_by_name
   from erp_private.payment_ref_notices n join erp_private.clients c using(client_id) join erp_private.firms f on f.firm_id=n.firm_id where (${firm}::uuid is null or n.firm_id=${firm}::uuid) order by (n.status in ('Scheduled','Sending')) desc,n.send_on desc,c.company_name limit 500`};
 case 'payment_ref_notice_decide':{
  await writer(tx);const ids=(Array.isArray(p.notice_ids)?p.notice_ids:[p.notice_id]).map((x:any)=>uuid(x)),decision=choice(p.decision,['Cancel','Sent by hand']);if(!ids.length||ids.length>500)fail(400,'Choose a message.');
  for(const id of ids)await tx`select erp_private.payment_ref_notice_decide(${id}::uuid,${decision},${text(p.note||'',500,false)})`;
  return {ok:true,count:ids.length};
 }
 }
}

async function candidates(tx:any,firm:string|null){
 const refs=(await payments(tx,firm)).filter((r:any)=>r.nexus_reference&&r.firm_id&&(!r.notice||r.notice.startsWith('Failed|')));if(!refs.length)return [];
 const firms=new Map((await tx`select firm_id,firm_code,legal_name,email,phone from erp_private.firms`).map((f:any)=>[f.firm_id,f]));
 const people=await tx`select contact_id,client_id,full_name,btrim(email_address) email,role_in_decision from erp_private.client_contacts where deleted_at is null and btrim(email_address) ~ '^[^[:space:]<>,@]+@[^[:space:]<>,@]+[.][^[:space:]<>,@]+$'
  order by case role_in_decision when 'Billing Contact' then 0 when 'Decision Maker' then 1 when 'Day-to-Day Contact' then 2 else 3 end,full_name`;
 const map=new Map<string,any>();
 for(const r of refs){const k=r.client_id+r.firm_id,x=map.get(k)||{client_id:r.client_id,company_name:r.company_name,firm_id:r.firm_id,firm_code:r.firm_code,firm:firms.get(r.firm_id),contacts:people.filter((c:any)=>c.client_id===r.client_id),refs:[]};x.refs.push(r);map.set(k,x);}
 return [...map.values()].filter(x=>x.firm).sort((x,y)=>x.company_name.localeCompare(y.company_name));
}

// One line per payment without a number, filled in from the record. Staff add the bank or M-Pesa code where they have it, then upload the same file.
async function template(rows:any[]){
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet(REF_SHEET),widths=[22,34,10,14,14,36,26,34,30];
 sheet.addRow(REF_COLUMNS.map(c=>c[1]));
 for(const r of rows)sheet.addRow([r.reference,r.company_name,r.firm_code||'',new Date(r.doc_date+'T00:00:00Z'),Number(r.total_amount),r.evidence||'','','','']);
 widths.forEach((w,i)=>{sheet.getColumn(i+1).width=w;});sheet.getColumn(4).numFmt='yyyy-mm-dd';sheet.getColumn(5).numFmt='#,##0.00';sheet.getColumn(7).numFmt='@';
 // Dark green: from the record, only compared. Amber: for staff to fill in.
 sheet.getRow(1).eachCell((x:any,i:number)=>{x.font={bold:true,color:{argb:i>6?'FF18232C':'FFFFFFFF'}};x.fill={type:'pattern',pattern:'solid',fgColor:{argb:i>6?'FFFFE3A3':'FF0B3D2E'}};});
 sheet.views=[{state:'frozen',ySplit:1}];
 const help=book.addWorksheet('How to use');help.getColumn(1).width=110;
 for(const line of ['How to use this file','1. Keep the green columns as they are. They identify the payment and are only compared with Nexus.','2. In the amber columns, type the bank, cheque or M-Pesa code of the payment if you have it. You may leave it blank and add it later.',
  '3. If one deposit covered two payments, the same code appears twice. Say so in “Reason if repeated”.','4. Delete the lines you do not want to number yet, then upload the file on Finance & Billing, Payment references.','Nexus gives the new references itself, in order of payment date. Amounts, dates, allocations, VAT and balances never change, and clients are not told.'])help.addRow([line]);
 help.getRow(1).font={bold:true,size:13};
 const bytes=new Uint8Array(await book.xlsx.writeBuffer());let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return {file_name:`PAYMENT REFERENCES TEMPLATE ${today()}.xlsx`,mime_type:XLSX,base64:btoa(s)};
}
