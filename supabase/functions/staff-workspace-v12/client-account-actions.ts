import {choice,fail,text,uuid} from './validation.mjs';
import {amount,day,round,paymentEvidence,PAYMENT_METHODS} from './suite-rules.mjs';
import {workList} from './work-list-rules.mjs';
import {one,partner,today,dayOf,nextNumber,pdfLib,billing} from './suite-actions.ts';
import {askReversal,decideApproval} from './billing-approvals.ts';
import {receiptPdf,executiveFileName} from './invoice-pdf.mjs';
// What one client owes one firm, and the money received for it. Invoices issued here and invoices brought over from the previous system are
// treated alike; money is never shared across firms or clients.
const PAGE=25;
const day10=(v:any)=>v?dayOf(v):null;
const long=(v:any,message:string)=>{const why=String(v??'').trim();if(why.length<10)fail(400,message);return text(why,1000);};
const priorReader=async(tx:any)=>(await tx`select erp_private.prior_billing_reader() ok`)[0]?.ok===true;
async function mayWrite(tx:any,client:string,firm:string){
 await billing(tx,{project_id:null,client_id:client,firm_id:firm},true);
 if(!(await tx`select 1 from erp_private.client_firm_links where client_id=${client} and firm_id=${firm}`).length)fail(400,'The client is not linked to this firm.');
}
// Every posted invoice of the client, with what has been taken off it. "previous" marks an invoice brought over from the previous system.
const invoiceRows=(tx:any,previous:boolean,client:string|null,firm:string|null)=>tx`
 select 'invoice' as kind,i.invoice_id as id,i.client_id,i.firm_id,i.project_id,i.invoice_number as reference,i.invoice_date as doc_date,i.due_date,i.total_amount as total,
  coalesce((select sum(p.amount) from erp_private.payments p where p.invoice_id=i.invoice_id),0) as paid,erp_private.invoice_withheld(i.invoice_id) as withheld,
  erp_private.invoice_credited(i.invoice_id)-erp_private.invoice_withheld(i.invoice_id) as credited,
  round(i.total_amount-coalesce((select sum(p.amount) from erp_private.payments p where p.invoice_id=i.invoice_id),0)-erp_private.invoice_credited(i.invoice_id),2) as balance
 from erp_private.invoices i where i.status='Posted' and i.deleted_at is null and (${client}::uuid is null or i.client_id=${client}::uuid) and (${firm}::uuid is null or i.firm_id=${firm}::uuid)
 union all
 select 'previous',d.doc_id,d.client_id,d.firm_id,null::uuid,d.reference,d.doc_date,d.due_date,v.total,
  v.total-erp_private.prior_billing_outstanding(d.doc_id)-w.held-v.credited,w.held,v.credited,erp_private.prior_billing_outstanding(d.doc_id)
 from erp_private.prior_billing_documents d cross join lateral (select coalesce(sum(x.amount),0) held from erp_private.client_withholdings x where x.prior_doc_id=d.doc_id and x.status='Approved') w
  cross join lateral (select erp_private.prior_billing_total(d.doc_id) total,coalesce((select -sum(j.owed_change) from erp_private.prior_billing_adjustments j where j.doc_id=d.doc_id and j.kind='Historical credit note'),0) credited) v
 where v.total>0 and ${previous} and d.kind='Invoice' and d.firm_id is not null and erp_private.firm_allowed(d.firm_id) and (${client}::uuid is null or d.client_id=${client}::uuid) and (${firm}::uuid is null or d.firm_id=${firm}::uuid)`;
const openItems=async(tx:any,client:string,firm:string|null)=>{
 const now=today(),rows=await tx`select * from (${invoiceRows(tx,await priorReader(tx),client,firm)}) x where balance>0 order by coalesce(due_date,doc_date),doc_date,reference limit 2000`;
 return rows.map((r:any)=>({...r,doc_date:day10(r.doc_date),due_date:day10(r.due_date),days_overdue:Math.max(0,Math.round((Date.parse(now)-Date.parse(day10(r.due_date)||day10(r.doc_date)||now))/86400000))}));
};
const credits=(tx:any,client:string,firm:string|null)=>tx`select a.advance_id,a.firm_id,a.project_id,a.receipt_number,a.received_date::text received_date,a.method,a.amount,a.purpose,erp_private.advance_balance(a.advance_id) balance,p.project_name
 from erp_private.client_advances a left join erp_private.projects p on p.project_id=a.project_id where a.client_id=${client} and (${firm}::uuid is null or a.firm_id=${firm}::uuid) and erp_private.advance_balance(a.advance_id)>0 order by a.received_date,a.receipt_number`;
function position(open:any[],held:any[]){
 const sum=(list:any[])=>round(list.reduce((s,r)=>s+Number(r.balance),0)),overdue=open.filter(r=>r.days_overdue>0),total=sum(open),credit=sum(held);
 return {open:total,open_count:open.length,overdue:sum(overdue),overdue_count:overdue.length,not_yet_due:round(total-sum(overdue)),unused_credit:credit,net_due:round(total-credit)};
}
const withholdings=(tx:any,where:any)=>tx`select w.*,w.certificate_date::text certificate_date,coalesce(i.invoice_number,d.reference) invoice_reference,c.company_name,f.firm_code,s.full_name prepared_by_name,q.full_name decided_by_name,doc.file_name evidence_file
 from erp_private.client_withholdings w left join erp_private.invoices i on i.invoice_id=w.invoice_id left join erp_private.prior_billing_documents d on d.doc_id=w.prior_doc_id join erp_private.clients c on c.client_id=w.client_id join erp_private.firms f on f.firm_id=w.firm_id
 left join lateral (select erp_private.staff_name(w.prepared_by) full_name) s on true left join lateral (select erp_private.staff_name(w.decided_by) full_name) q on true left join erp_private.documents doc on doc.document_id=w.evidence_document_id where ${where} order by w.created_at desc limit 200`;
const approvals=(tx:any,where:any)=>tx`select x.approval_id,x.kind,x.client_id,x.firm_id,x.target_id,x.target_label,x.amount,x.details,x.reason,x.status,x.requested_by,x.requested_at,x.decided_at,x.decision_note,x.override_reason,c.company_name,f.firm_code,s.full_name requested_by_name,q.full_name decided_by_name
 from erp_private.billing_approvals x join erp_private.clients c on c.client_id=x.client_id join erp_private.firms f on f.firm_id=x.firm_id left join lateral (select erp_private.staff_name(x.requested_by) full_name) s on true left join lateral (select erp_private.staff_name(x.decided_by) full_name) q on true where ${where} order by x.requested_at desc limit 200`;

export async function clientAccountAction(tx:any,a:any,p:any):Promise<any>{
 switch(p.action){
 case 'billing_client_accounts':return accounts(tx,a,p);
 case 'billing_client_account':return account(tx,p);
 case 'billing_invoice_account':return invoiceAccount(tx,p);
 case 'billing_receipt_options':{
  const client=uuid(p.client_id),firm=uuid(p.firm_id);await mayWrite(tx,client,firm);const open=await openItems(tx,client,firm),held=await credits(tx,client,firm);return {open,position:position(open,held),accounts:await tx`select account_id,label from erp_private.firm_receiving_accounts where firm_id=${firm} and is_active order by label`};
 }
 case 'billing_receipt_add':return addReceipt(tx,a,p);
 case 'billing_receipt_read':return readReceipt(tx,uuid(p.client_receipt_id));
 case 'billing_receipt_pdf':return receiptFile(tx,a,uuid(p.client_receipt_id));
 case 'billing_receipt_reverse':return askReversal(tx,a,p,'client_receipt',uuid(p.client_receipt_id));
 case 'billing_credit_apply':return applyCredit(tx,a,p);
 case 'billing_requests':return {me:a.staff_id,can_approve:a.category_code==='PARTNER',requests:await approvals(tx,p.all===true?tx`true`:tx`x.status='Requested'`),withholdings:await withholdings(tx,p.all===true?tx`true`:tx`w.status='Submitted'`)};
 case 'billing_request_decide':return decideApproval(tx,a,p);
 case 'billing_withholding_add':return addWithholding(tx,a,p);
 case 'billing_withholding_decide':case 'billing_withholding_reverse':return decideWithholding(tx,a,p);
 case 'billing_attachment_add':return attach(tx,a,p);
 }
 return undefined;
}

async function accounts(tx:any,a:any,p:any){
 const q=workList('accounts',p,'all',PAGE),page=q.out?0:p.page??0,query=String(p.query??'').trim(),firm=p.firm_id?uuid(p.firm_id):null,previous=await priorReader(tx);
 if(!Number.isInteger(page)||page<0||page>10000||query.length>150)fail(400,'Invalid page or search.');
 const [r]=await tx`with items as materialized (select client_id,firm_id,balance,coalesce(due_date,doc_date)<(now() at time zone 'Africa/Nairobi')::date late from (${invoiceRows(tx,previous,null,firm)}) x where balance>0),
  held as materialized (select client_id,firm_id,sum(erp_private.advance_balance(advance_id)) credit from erp_private.client_advances where ${firm}::uuid is null or firm_id=${firm}::uuid group by 1,2),
  joined as (select client_id,firm_id,sum(open) open,sum(overdue) overdue,sum(open_count)::int open_count,sum(credit) unused_credit from (
    select client_id,firm_id,sum(balance) open,coalesce(sum(balance) filter(where late),0) overdue,count(*) open_count,0::numeric credit from items group by 1,2
    union all select client_id,firm_id,0,0,0,credit from held where credit>0) u group by 1,2),
  named as materialized (select j.*,j.open-j.overdue not_yet_due,j.open-j.unused_credit net_due,c.company_name,f.firm_code from joined j join erp_private.clients c using(client_id) join erp_private.firms f using(firm_id)
   where (${query}='' or position(lower(${query}) in lower(c.company_name||' '||f.firm_code))>0)),
  shown as materialized (select * from named where case ${q.view} when 'owing' then net_due>0 when 'overdue' then overdue>0 when 'credit' then unused_credit>0 else true end)
  select (select count(*)::int from shown) total,(select jsonb_build_object('all',count(*),'owing',count(*) filter(where net_due>0),'overdue',count(*) filter(where overdue>0),'credit',count(*) filter(where unused_credit>0)) from named) views,(select jsonb_build_object('open',coalesce(sum(open),0),'overdue',coalesce(sum(overdue),0),'not_yet_due',coalesce(sum(not_yet_due),0),'unused_credit',coalesce(sum(unused_credit),0),'net_due',coalesce(sum(net_due),0)) from shown) totals,
   coalesce((select jsonb_agg(to_jsonb(s)-'place' order by s.place) from (select w.*,row_number() over(order by case ${q.sort} when 'overdue' then -overdue when 'credit' then -unused_credit when 'client' then 0 else -net_due end,lower(company_name),firm_code) place from shown w order by place limit ${q.size} offset ${page*q.size}) s),'[]'::jsonb) rows`;
 if(q.out){const {workListFile}=await import('./work-list-export.ts');return {file:await workListFile(tx,a,'accounts',r.rows,['View: '+q.view,query?'Search: '+query:''])};}
 return {...r,page,page_size:q.size,view:q.view,sort:q.sort,has_more:(page+1)*q.size<r.total};
}
async function account(tx:any,p:any){
 const client=uuid(p.client_id),firm=p.firm_id?uuid(p.firm_id):null,c=one(await tx`select client_id,company_name,kra_pin from erp_private.clients where client_id=${client}`);
 const open=await openItems(tx,client,firm),held=await credits(tx,client,firm),names=await tx`select l.firm_id,f.firm_code,f.legal_name from erp_private.client_firm_links l join erp_private.firms f using(firm_id) where l.client_id=${client} and erp_private.firm_allowed(l.firm_id) order by f.firm_code`;
 const firms=names.filter((f:any)=>!firm||f.firm_id===firm).map((f:any)=>({...f,...position(open.filter((x:any)=>x.firm_id===f.firm_id),held.filter((x:any)=>x.firm_id===f.firm_id))}));
 const receipts=await tx`select r.client_receipt_id,r.firm_id,f.firm_code,r.receipt_number,r.received_date::text received_date,r.method,r.amount,r.evidence_type,r.evidence_reference,d.file_name evidence_file,r.evidence_document_id,r.reversed_on::text reversed_on,s.full_name created_by_name
  from erp_private.client_receipts r join erp_private.firms f using(firm_id) left join erp_private.documents d on d.document_id=r.evidence_document_id left join lateral (select erp_private.staff_name(r.created_by) full_name) s on true where r.client_id=${client} and (${firm}::uuid is null or r.firm_id=${firm}::uuid) order by r.received_date desc,r.created_at desc limit 50`;
 return {client:c,firms,position:position(open,held),open,credits:held,receipts,
  withholdings:await withholdings(tx,tx`w.client_id=${client} and (${firm}::uuid is null or w.firm_id=${firm}::uuid)`),requests:await approvals(tx,tx`x.client_id=${client} and (${firm}::uuid is null or x.firm_id=${firm}::uuid)`)};
}
async function theInvoice(tx:any,p:any,lock=false){
 if(!!p.invoice_id===!!p.doc_id)fail(400,'Choose one invoice.');
 if(p.invoice_id){const i=lock?one(await tx`select * from erp_private.invoices where invoice_id=${uuid(p.invoice_id)} and deleted_at is null for update`):one(await tx`select * from erp_private.invoices where invoice_id=${uuid(p.invoice_id)} and deleted_at is null`);
  return {kind:'invoice',id:i.invoice_id,invoice_id:i.invoice_id,doc_id:null,project_id:i.project_id,client_id:i.client_id,firm_id:i.firm_id,reference:i.invoice_number,date:dayOf(i.invoice_date),status:i.status};}
 const d=one(await tx`select * from erp_private.prior_billing_documents where doc_id=${uuid(p.doc_id)} and kind='Invoice'`);if(!d.firm_id||!(await tx`select erp_private.firm_allowed(${d.firm_id}) ok`)[0].ok)fail(404,'This record is not available.');
 return {kind:'previous',id:d.doc_id,invoice_id:null,doc_id:d.doc_id,project_id:null,client_id:d.client_id,firm_id:d.firm_id,reference:d.reference,date:dayOf(d.doc_date),status:'Posted'};
}
// Everything the invoice window shows beside the invoice itself: the client's whole balance, the other open invoices, files, tax withheld and history.
async function invoiceAccount(tx:any,p:any){
 const i=await theInvoice(tx,p);await billing(tx,i);
 const open=await openItems(tx,i.client_id,i.firm_id),held=await credits(tx,i.client_id,i.firm_id);
 const attachments=await tx`select x.attachment_id,x.document_id,x.label,d.file_name,x.created_at,s.full_name created_by_name from erp_private.invoice_attachments x left join erp_private.documents d using(document_id) left join lateral (select erp_private.staff_name(x.created_by) full_name) s on true where (x.invoice_id=${i.invoice_id}::uuid or x.prior_doc_id=${i.doc_id}::uuid) order by x.created_at desc limit 100`;
 const history=i.invoice_id?await tx`select * from erp_private.invoice_steps(${i.invoice_id}::uuid)`:[];
 return {position:position(open,held),other_open:open.filter((x:any)=>x.id!==i.id),credits:held,attachments,history,
  withholdings:await withholdings(tx,tx`(w.invoice_id=${i.invoice_id}::uuid or w.prior_doc_id=${i.doc_id}::uuid)`),requests:await approvals(tx,tx`x.target_id=${i.id}`)};
}

// Once a firm has listed the accounts it is paid into, every receipt says which one the money reached.
async function receivingAccount(tx:any,firm:string,chosen:any){
 const list=await tx`select account_id from erp_private.firm_receiving_accounts where firm_id=${firm} and is_active`;if(!list.length)return null;
 if(!chosen)fail(400,'Choose the account that received the money.');const id=uuid(chosen);if(!list.some((x:any)=>x.account_id===id))fail(400,'Choose one of the accounts of this firm.');return id;
}
async function addReceipt(tx:any,a:any,p:any){
 const request=uuid(p.request_id),client=uuid(p.client_id),firm=uuid(p.firm_id);
 await tx`select pg_advisory_xact_lock(hashtextextended(${request},0))`;
 const [done]=await tx`select client_receipt_id from erp_private.client_receipts where request_id=${request}`;if(done)return readReceipt(tx,done.client_receipt_id);
 await mayWrite(tx,client,firm);
 const when=day(p.received_date),value=amount(p.amount),method=choice(p.method,PAYMENT_METHODS),proof=paymentEvidence(p);
 if(when>today())fail(400,'The date received cannot be in the future.');if(value<=0)fail(400,'Enter the amount received.');
 // Serialise receipts of one client and firm, so two people cannot pay the same invoice or use the same reference at once.
 await tx`select pg_advisory_xact_lock(hashtextextended(${client+firm+':receipt'},0))`;
 if(proof.reference)await tx`select pg_advisory_xact_lock(hashtextextended(${proof.reference.toUpperCase().replace(/\s/g,'')+':evidence'},0))`;
 const seen=await tx`select receipt_number,received_date::text received_date,amount from erp_private.payment_reference_matches(${firm}::uuid,${proof.type},${proof.reference},${proof.document_id}::uuid)`,why=String(p.duplicate_reason||'').trim();
 if(seen.length&&why.length<10)return {saved:false,duplicates:seen};
 const sent=Array.isArray(p.allocations)?p.allocations:[];if(sent.length>200)fail(400,'Share one receipt over at most 200 invoices.');
 const wanted=new Map<string,number>();for(const x of sent){const key=choice(x?.kind,['invoice','previous'])+':'+uuid(x?.id),v=amount(x.amount);if(wanted.has(key))fail(400,'An invoice is listed twice.');if(v>0)wanted.set(key,v);}
 const ids=[...wanted.keys()].filter(k=>k.startsWith('invoice:')).map(k=>k.slice(8)).sort();if(ids.length)await tx`select invoice_id from erp_private.invoices where invoice_id=any(${tx.array(ids)}::uuid[]) order by invoice_id for update`;
 const open=new Map((await openItems(tx,client,firm)).map((x:any)=>[x.kind+':'+x.id,x])),lines:any[]=[];
 for(const [key,v] of wanted){
  const x:any=open.get(key);if(!x)fail(400,'One of the invoices is not open for this client and firm. Reload the list and share the receipt again.');
  if(v>Number(x.balance))fail(400,`Only KES ${Number(x.balance).toFixed(2)} is still owed on ${x.reference}.`);
  if(when<x.doc_date)fail(400,`${x.reference} is dated after this money was received. Leave that part as client credit and apply it to the invoice afterwards.`);
  lines.push({...x,value:v});
 }
 const used=round(lines.reduce((s,x)=>s+x.value,0)),left=round(value-used);if(left<0)fail(400,`KES ${used.toFixed(2)} is shared out but only KES ${value.toFixed(2)} was received.`);
 const into=await receivingAccount(tx,firm,p.receiving_account_id),number=await nextNumber(tx,firm,'REC',when),reference=proof.reference||'Uploaded document';
 const r=one(await tx`insert into erp_private.client_receipts(request_id,client_id,firm_id,receipt_number,received_date,method,amount,evidence_type,evidence_reference,evidence_document_id,duplicate_reason,note,receiving_account_id,created_by)
  values(${request},${client},${firm},${number},${when},${method},${value},${proof.type},${proof.reference},${proof.document_id},${seen.length?text(why,500):null},${text(p.note||'',500,false)||null},${into},${a.staff_id}) returning client_receipt_id`);
 const several=lines.length+(left>0?1:0)>1;
 for(const [k,x] of lines.entries()){
  const n=several?`${number}/${k+1}`:number;
  if(x.kind==='invoice')await tx`insert into erp_private.payments(request_id,invoice_id,project_id,client_id,firm_id,receipt_number,payment_date,method,reference,amount,client_receipt_id,created_by) values(${crypto.randomUUID()},${x.id},${x.project_id},${client},${firm},${n},${when},${method},${reference},${x.value},${r.client_receipt_id},${a.staff_id})`;
  else await tx`insert into erp_private.prior_billing_receipts(request_id,doc_id,client_id,firm_id,receipt_number,payment_date,method,reference,amount,client_receipt_id,created_by) values(${crypto.randomUUID()},${x.id},${client},${firm},${n},${when},${method},${reference},${x.value},${r.client_receipt_id},${a.staff_id})`;
 }
 if(left>0)await tx`insert into erp_private.client_advances(request_id,client_id,firm_id,receipt_number,received_date,method,reference,amount,purpose,client_receipt_id,created_by) values(${crypto.randomUUID()},${client},${firm},${several?number+'/C':number},${when},${method},${reference},${left},${'Kept as client credit from '+number},${r.client_receipt_id},${a.staff_id})`;
 return readReceipt(tx,r.client_receipt_id);
}
async function readReceipt(tx:any,id:string){
 const r=one(await tx`select r.*,r.received_date::text received_date,r.reversed_on::text reversed_on,c.company_name,f.firm_code,d.file_name evidence_file,s.full_name created_by_name,x.label receiving_account from erp_private.client_receipts r join erp_private.clients c using(client_id) join erp_private.firms f using(firm_id) left join erp_private.firm_receiving_accounts x on x.account_id=r.receiving_account_id
  left join erp_private.documents d on d.document_id=r.evidence_document_id left join lateral (select erp_private.staff_name(r.created_by) full_name) s on true where r.client_receipt_id=${id}`);
 const lines=await tx`select 'invoice' kind,p.invoice_id id,i.invoice_number reference,p.receipt_number,p.amount from erp_private.payments p join erp_private.invoices i using(invoice_id) where p.client_receipt_id=${id} and p.reverses_id is null
  union all select 'previous',q.doc_id,d.reference,q.receipt_number,q.amount from erp_private.prior_billing_receipts q join erp_private.prior_billing_documents d using(doc_id) where q.client_receipt_id=${id} and q.reverses_id is null order by receipt_number`;
 const [credit]=await tx`select advance_id,receipt_number,amount,erp_private.advance_balance(advance_id) balance from erp_private.client_advances where client_receipt_id=${id}`;
 const [waiting]=await tx`select approval_id,requested_by from erp_private.billing_approvals where kind='Receipt reversal' and target_id=${id} and status='Requested'`;
 return {saved:true,receipt:r,allocations:lines,credit:credit||null,reversal_requested:!!waiting};
}
async function receiptFile(tx:any,a:any,id:string){
 const {receipt:r,allocations,credit}=await readReceipt(tx,id),lib=pdfLib();if(!lib)fail(500,'Receipt PDF generation is not available.');if(r.reversed_on)fail(400,'A reversed receipt has no active PDF.');
 const firm=one(await tx`select * from erp_private.firms where firm_id=${r.firm_id}`),client=one(await tx`select company_name,kra_pin from erp_private.clients where client_id=${r.client_id}`),[l]=await tx`select mime_type,data_base64 from erp_private.firm_logos where firm_id=${r.firm_id}`;
 const bytes=await receiptPdf({firm,logo:l?{mime_type:l.mime_type,bytes:Uint8Array.from(atob(l.data_base64),(c:string)=>c.charCodeAt(0))}:null,client:{name:client.company_name,pin:client.kra_pin},
  receipt:{...r,payment_date:r.received_date,reference:r.evidence_reference||'Document on file'},invoiceNumber:allocations.length===1?allocations[0].reference:allocations.length?`${allocations.length} invoices, listed below`:'Held as client credit',
  allocations:allocations.length+(credit?1:0)>1?[...allocations.map((x:any)=>({label:x.reference,amount:x.amount})),...(credit?[{label:'Kept as client credit',amount:credit.amount}]:[])]:[]},lib);
 let base='';for(let k=0;k<bytes.length;k+=16384)base+=String.fromCharCode(...bytes.subarray(k,k+16384));
 await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'client_receipts','RECEIPT_PDF',${id},${tx.json({receipt_number:r.receipt_number})})`;
 return {file_name:executiveFileName('RECEIPT','Receipt_'+r.receipt_number,client.company_name),mime_type:'application/pdf',base64:btoa(base)};
}
// Client credit used on an invoice from the previous system. On an invoice issued here, advance_apply does the same.
async function applyCredit(tx:any,a:any,p:any){
 const request=uuid(p.request_id);await tx`select pg_advisory_xact_lock(hashtextextended(${request},0))`;const [done]=await tx`select receipt_id,receipt_number from erp_private.prior_billing_receipts where request_id=${request}`;if(done)return done;
 const i=await theInvoice(tx,{doc_id:p.doc_id});await mayWrite(tx,i.client_id,i.firm_id);
 const adv=one(await tx`select *,erp_private.advance_balance(advance_id) balance from erp_private.client_advances where advance_id=${uuid(p.advance_id)}`),when=day(p.payment_date||today());
 if(adv.client_id!==i.client_id||adv.firm_id!==i.firm_id)fail(400,'Credit can only be used on an invoice of the same client and firm.');if(adv.project_id)fail(400,'This credit is earmarked for a project.');
 if(when>today()||when<i.date||when<dayOf(adv.received_date))fail(400,'Use a date on or after both the invoice and the credit, and not in the future.');
 const owed=Number(one(await tx`select erp_private.prior_billing_outstanding(${i.id}::uuid) o`).o),value=p.amount===undefined||p.amount===''?Math.min(owed,Number(adv.balance)):amount(p.amount);
 if(value<=0||value>owed)fail(400,'This is more than is owed on the invoice, or is zero.');if(value>Number(adv.balance))fail(400,`Only KES ${Number(adv.balance).toFixed(2)} of this credit is left.`);
 return one(await tx`insert into erp_private.prior_billing_receipts(request_id,doc_id,client_id,firm_id,receipt_number,payment_date,method,reference,amount,advance_id,created_by) values(${request},${i.id},${i.client_id},${i.firm_id},${await nextNumber(tx,i.firm_id,'REC',when)},${when},'Advance',${adv.receipt_number},${value},${adv.advance_id},${a.staff_id}) returning receipt_id,receipt_number`);
}

async function addWithholding(tx:any,a:any,p:any){
 const request=uuid(p.request_id);const [done]=await tx`select withholding_id,status from erp_private.client_withholdings where request_id=${request}`;if(done)return done;
 const i=await theInvoice(tx,p,true);await billing(tx,i,true);if(i.status!=='Posted')fail(400,'Record tax withheld on a posted invoice.');
 const number=String(p.certificate_number??'').trim();if(!number)fail(400,'Enter the withholding certificate number.');const kind=choice(p.tax_kind,['Income tax','VAT']);
 if((await tx`select 1 from erp_private.client_withholdings where firm_id=${i.firm_id} and client_id=${i.client_id} and tax_kind=${kind} and upper(btrim(certificate_number))=${number.toUpperCase()} and coalesce(invoice_id,prior_doc_id)=${i.id} and status in ('Submitted','Approved')`).length)fail(400,'This certificate is already recorded on this invoice.');
 const value=amount(p.amount);if(value<=0)fail(400,'Enter the tax withheld.');
 return one(await tx`insert into erp_private.client_withholdings(request_id,invoice_id,prior_doc_id,project_id,client_id,firm_id,tax_kind,amount,certificate_number,certificate_date,evidence_document_id,prepared_by)
  values(${request},${i.invoice_id},${i.doc_id},${i.project_id},${i.client_id},${i.firm_id},${kind},${value},${text(number,100)},${day(p.certificate_date)},${p.evidence_document_id?uuid(p.evidence_document_id):null},${a.staff_id}) returning withholding_id,status`);
}
async function decideWithholding(tx:any,a:any,p:any){
 const w=one(await tx`select * from erp_private.client_withholdings where withholding_id=${uuid(p.withholding_id)} for update`);
 if(p.action==='billing_withholding_reverse'){
  partner(a);if(w.status!=='Approved')fail(400,'Only approved tax withheld is reversed.');
  await tx`update erp_private.client_withholdings set status='Reversed',reversed_by=${a.staff_id},reversed_at=now(),reverse_reason=${long(p.reason,'Give the reason for the reversal (at least 10 characters).')} where withholding_id=${w.withholding_id}`;return {ok:true,status:'Reversed'};
 }
 if(w.status!=='Submitted')fail(409,`This record is already ${w.status.toLowerCase()}.`);
 const status=choice(p.decision,['Approve','Reject'])==='Approve'?'Approved':'Rejected',note=text(p.note||'',1000,false).trim();
 if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner approves tax withheld.');
 if(status==='Rejected'&&note.length<5)fail(400,'Give the reason for rejecting it.');
 let own=null;if(status==='Approved'&&w.prepared_by===a.staff_id){if(a.category_code!=='PARTNER')fail(403,'Another Manager or Partner must approve the tax withheld you recorded.');own=long(p.override_reason,'You recorded this. Give a reason of at least 10 characters for approving it yourself.');}
 await tx`update erp_private.client_withholdings set status=${status},decided_by=${a.staff_id},decided_at=now(),decision_note=${note||null},override_reason=${own} where withholding_id=${w.withholding_id}`;return {ok:true,status};
}
async function attach(tx:any,a:any,p:any){
 const i=await theInvoice(tx,p),doc=uuid(p.document_id);await billing(tx,i,true);
 const [old]=await tx`select attachment_id from erp_private.invoice_attachments where document_id=${doc} and (invoice_id=${i.invoice_id}::uuid or prior_doc_id=${i.doc_id}::uuid)`;if(old)return old;
 return one(await tx`insert into erp_private.invoice_attachments(invoice_id,prior_doc_id,document_id,label,created_by) values(${i.invoice_id},${i.doc_id},${doc},${text(p.label,200)},${a.staff_id}) returning attachment_id`);
}
