import {choice,fail,text,uuid} from './validation.mjs';
import {amount,day,round,paymentEvidence,PAYMENT_METHODS} from './suite-rules.mjs';
import {billing,leader,one,today} from './suite-actions.ts';
import {askApproval} from './billing-approvals.ts';
// Previous System Reconciliation: compare one client and firm with the old system at a cut-off date, correct what is wrong, then lock the account.
// Every correction is a request a Partner approves. The database writes it once, from the request itself.
const ACTIONS=['billing_prior_accounts','billing_prior_compare','billing_prior_correct','billing_prior_reconcile','billing_prior_reopen'];
const money=(v:any,label:string,zero=false)=>{const raw=String(v??'').trim();if(!raw)fail(400,`Enter ${label}.`);const n=amount(raw);if(n<0||!zero&&n===0)fail(400,`Enter ${label}.`);return n;};
const why=(v:any)=>{const s=String(v??'').trim();if(s.length<10)fail(400,'Give the reason (at least 10 characters).');return text(s,1000);};
async function reader(tx:any){if(!(await tx`select erp_private.prior_billing_reader() ok`)[0].ok)fail(403,'You do not have access to previous-system billing.');}
export async function priorReconciliationAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 await reader(tx);
 if(p.action==='billing_prior_accounts')return accounts(tx,p);
 const client=uuid(p.client_id),firm=uuid(p.firm_id);await billing(tx,{project_id:null,client_id:client,firm_id:firm},p.action!=='billing_prior_compare');
 if(p.action==='billing_prior_compare')return compare(tx,client,firm,p.cutoff_date?day(p.cutoff_date):null);
 leader(a);
 const locked=(await tx`select erp_private.prior_account_locked(${client}::uuid,${firm}::uuid) ok`)[0].ok,ask={request_id:uuid(p.request_id),client_id:client,firm_id:firm};
 if(p.action==='billing_prior_reopen'){
  const r=one(await tx`select * from erp_private.prior_reconciliations where client_id=${client} and firm_id=${firm} and status='Locked'`);
  return askApproval(tx,a,p,{...ask,kind:'Reconciliation reopening',target_id:r.reconciliation_id,label:'Reopen reconciliation',amount:0,details:{},reason:why(p.reason)});
 }
 if(locked)fail(400,'This account is reconciled and locked. Ask a Partner to reopen it first.');
 if(p.action==='billing_prior_reconcile'){
  const cutoff=day(p.cutoff_date);if(cutoff>today())fail(400,'The cut-off date cannot be in the future.');
  const c=await compare(tx,client,firm,cutoff),sent=Array.isArray(p.lines)?p.lines:[];if(sent.length>2000)fail(400,'Too many invoices in one account.');
  const typed=new Map<string,number>(sent.map((x:any)=>[uuid(x?.doc_id),money(x.original,'the old-system balance',true)]));
  const lines=c.invoices.map((x:any)=>{const original=typed.has(x.doc_id)?typed.get(x.doc_id)!:fail(400,`Enter the old-system balance of ${x.reference}. Use 0 if it was settled.`);return {doc_id:x.doc_id,reference:x.reference,original,nexus:x.balance_at};});
  const original_balance=round(lines.reduce((s:number,x:any)=>s+x.original,0)),difference=round(original_balance-c.nexus_balance);
  if(difference!==0||lines.some((x:any)=>x.original!==x.nexus))fail(400,`The two systems still differ by KES ${difference.toFixed(2)}. Correct the invoices that differ, then send it for approval.`);
  return askApproval(tx,a,p,{...ask,kind:'Reconciliation',target_id:client,label:`Reconciled as at ${cutoff}`,amount:Math.max(0,original_balance),details:{cutoff_date:cutoff,original_balance,nexus_balance:c.nexus_balance,lines},reason:why(p.reason)});
 }
 return correct(tx,a,p,ask);
}
async function correct(tx:any,a:any,p:any,ask:any){
 const step=choice(p.step,['invoice','payment','credit','amounts','cancel','move','advance']),reason=why(p.reason),proof=paymentEvidence(p),date=day(p.date||today());if(date>today())fail(400,'The date cannot be in the future.');
 const details:any={step,date,evidence_type:proof.type,evidence_reference:proof.reference,evidence_document_id:proof.document_id},kind='Previous-system correction' as const;
 if(step==='invoice'){
  const reference=text(p.reference,60).trim(),total=money(p.total,'the invoice total'),owed=money(p.owed,'the amount still owed',true),due=p.due_date?day(p.due_date):null;
  if(reference.length<3)fail(400,'Enter the original invoice number.');if(owed>total)fail(400,'The amount owed cannot be more than the invoice total.');if(due&&due<date)fail(400,'The due date must be on or after the invoice date.');
  if((await tx`select 1 from erp_private.prior_billing_documents d where d.kind='Invoice' and upper(d.reference)=${reference.toUpperCase()} and erp_private.prior_billing_total(d.doc_id)>0`).length)fail(400,`Invoice ${reference} is already here. It is counted once.`);
  return askApproval(tx,a,p,{...ask,kind,target_id:ask.request_id,label:`Add invoice ${reference}`,amount:owed,details:{...details,reference,total,owed,due_date:due,before:0,after:owed},reason});
 }
 if(step==='advance'){
  const value=money(p.amount,'the unused credit'),reference=text(p.reference,60).trim();if(!reference)fail(400,'Enter the original receipt number.');
  return askApproval(tx,a,p,{...ask,kind,target_id:ask.request_id,label:`Add unused credit ${reference}`,amount:value,details:{...details,reference,amount:value,method:choice(p.method,PAYMENT_METHODS)},reason});
 }
 const d=one(await tx`select d.*,d.doc_date::text doc_date,erp_private.prior_billing_outstanding(d.doc_id) owed,erp_private.prior_billing_total(d.doc_id) total from erp_private.prior_billing_documents d where d.doc_id=${uuid(p.doc_id)} and d.kind='Invoice' and d.client_id=${ask.client_id} and d.firm_id=${ask.firm_id}`),before=Number(d.owed),total=Number(d.total);
 if(total<=0)fail(400,'This invoice was already cancelled or moved.');
 const send=(label:string,value:number,more:any)=>askApproval(tx,a,p,{...ask,kind,target_id:d.doc_id,label:`${d.reference}: ${label}`,amount:value,details:{...details,before,...more},reason});
 if(step==='payment'||step==='credit'){
  const value=money(p.amount,'the amount');if(date<d.doc_date)fail(400,'The date must be on or after the invoice date.');if(value>before)fail(400,`Only KES ${before.toFixed(2)} is still owed on ${d.reference}.`);
  const reference=text(p.reference||'',100,false).trim()||proof.reference||'Uploaded document';
  if(step==='payment'&&proof.reference&&String(p.duplicate_reason||'').trim().length<10){
   const seen=[...await tx`select receipt_number,received_date::text received_date,amount from erp_private.payment_reference_matches(${ask.firm_id}::uuid,${proof.type},${proof.reference},null::uuid)`,...await tx`select d.reference receipt_number,x.effective_date::text received_date,-x.owed_change amount from erp_private.prior_billing_adjustments x join erp_private.prior_billing_documents d using(doc_id) where x.kind='Historical payment' and x.firm_id=${ask.firm_id} and upper(x.reference)=${proof.reference.toUpperCase()}`];
   if(seen.length)return {saved:false,duplicates:seen};
  }
  return send(step==='payment'?'historical payment':'historical credit note',value,{amount:value,reference,method:step==='payment'?choice(p.method,PAYMENT_METHODS):null,after:round(before-value)});
 }
 if(step==='amounts'){
  const t=money(p.total,'the correct invoice total'),o=money(p.owed,'the correct amount owed',true);if(o>t)fail(400,'The amount owed cannot be more than the invoice total.');if(t===total&&o===before)fail(400,'Nothing changes.');
  return send('correct the amounts',Math.abs(round(o-before)),{total:t,owed:o,before_total:total,after:o});
 }
 if((await tx`select 1 from erp_private.client_withholdings where prior_doc_id=${d.doc_id} and status in ('Submitted','Approved')`).length||Number((await tx`select coalesce(sum(amount),0) n from erp_private.prior_billing_receipts where doc_id=${d.doc_id}`)[0].n)!==0)fail(400,'Money or tax withheld is recorded on this invoice. Reverse it first.');
 if(step==='cancel')return send('cancel (duplicate or withdrawn)',before,{after:0});
 const to=one(await tx`select c.client_id,c.company_name from erp_private.clients c join erp_private.client_firm_links l using(client_id) where c.client_id=${uuid(p.to_client_id)} and l.firm_id=${ask.firm_id}`);if(to.client_id===ask.client_id)fail(400,'Choose another client of the same firm.');
 return send('move to '+to.company_name,before,{to_client_id:to.client_id,after:0});
}
async function accounts(tx:any,p:any){
 const page=p.page??0,query=String(p.query??'').trim(),firm=p.firm_id?uuid(p.firm_id):null,show=choice(p.show||'All',['All','To reconcile','Locked']);if(!Number.isInteger(page)||page<0||page>10000||query.length>150)fail(400,'Invalid page or search.');
 const rows=await tx`select d.client_id,d.firm_id,c.company_name,f.firm_code,count(*)::int invoices,sum(erp_private.prior_billing_outstanding(d.doc_id)) owed,max(r.cutoff_date)::text locked_at_date,max(r.approved_at) locked_on,bool_or(r.reconciliation_id is not null) locked
  from erp_private.prior_billing_documents d join erp_private.clients c using(client_id) join erp_private.firms f on f.firm_id=d.firm_id left join erp_private.prior_reconciliations r on r.client_id=d.client_id and r.firm_id=d.firm_id and r.status='Locked'
  where d.kind='Invoice' and erp_private.firm_allowed(d.firm_id) and (${firm}::uuid is null or d.firm_id=${firm}::uuid) and (${query}='' or position(lower(${query}) in lower(c.company_name||' '||f.firm_code))>0) group by 1,2,3,4 order by c.company_name,f.firm_code`;
 const kept=rows.filter((r:any)=>show==='All'||r.locked===(show==='Locked'));
 return {rows:kept.slice(page*25,(page+1)*25),total:kept.length,locked:rows.filter((r:any)=>r.locked).length,accounts:rows.length,page,page_size:25,has_more:(page+1)*25<kept.length};
}
async function compare(tx:any,client:string,firm:string,at:string|null){
 const c=one(await tx`select c.company_name,f.firm_code,f.legal_name from erp_private.clients c,erp_private.firms f where c.client_id=${client} and f.firm_id=${firm}`);
 const [loaded]=await tx`select max((d.loaded_at at time zone 'Africa/Nairobi')::date)::text d from erp_private.prior_billing_documents d where d.client_id=${client} and d.firm_id=${firm} and d.batch_id is not null`;
 const cutoff=at||loaded?.d||today();if(cutoff>today())fail(400,'The cut-off date cannot be in the future.');
 const invoices=(await tx`select d.doc_id,d.reference,d.doc_date::text doc_date,d.due_date::text due_date,d.total_amount original_total,d.amount_due loaded_owed,erp_private.prior_billing_total(d.doc_id) total,erp_private.prior_billing_outstanding(d.doc_id) owed,erp_private.prior_balance_at(d.doc_id,${cutoff}::date) balance_at,
   (select count(*)::int from erp_private.prior_billing_documents x where x.kind='Invoice' and x.doc_id<>d.doc_id and x.client_id=d.client_id and x.total_amount=d.total_amount and x.doc_date=d.doc_date) twins
  from erp_private.prior_billing_documents d where d.kind='Invoice' and d.client_id=${client} and d.firm_id=${firm} and d.doc_date<=${cutoff}::date order by d.doc_date,d.reference limit 2000`).filter((x:any)=>Number(x.total)>0).map((x:any)=>({...x,original_total:Number(x.original_total),loaded_owed:Number(x.loaded_owed),total:Number(x.total),owed:Number(x.owed),balance_at:Number(x.balance_at)}));
 const changes=await tx`select x.adjustment_id,x.kind,d.reference invoice,x.reference,x.effective_date::text effective_date,x.total_change,x.owed_change,x.evidence_type,x.reason,x.created_at,s.full_name prepared_by_name,q.full_name approved_by_name,v.decided_at from erp_private.prior_billing_adjustments x join erp_private.prior_billing_documents d using(doc_id) join erp_private.billing_approvals v on v.approval_id=x.approval_id left join lateral (select erp_private.staff_name(x.created_by) full_name) s on true left join lateral (select erp_private.staff_name(v.decided_by) full_name) q on true where x.client_id=${client} and x.firm_id=${firm} order by x.created_at desc limit 200`;
 const past=await tx`select r.*,r.cutoff_date::text cutoff_date,s.full_name prepared_by_name,q.full_name approved_by_name from erp_private.prior_reconciliations r left join lateral (select erp_private.staff_name(r.prepared_by) full_name) s on true left join lateral (select erp_private.staff_name(r.approved_by) full_name) q on true where r.client_id=${client} and r.firm_id=${firm} order by r.approved_at desc limit 20`;
 const waiting=await tx`select x.approval_id,x.kind,x.target_label,x.amount,x.reason,x.requested_by,s.full_name requested_by_name,x.requested_at from erp_private.billing_approvals x left join lateral (select erp_private.staff_name(x.requested_by) full_name) s on true where x.client_id=${client} and x.firm_id=${firm} and x.status='Requested' and x.kind in ('Previous-system correction','Reconciliation','Reconciliation reopening') order by x.requested_at`;
 return {client_id:client,firm_id:firm,...c,cutoff_date:cutoff,invoices,nexus_balance:round(invoices.reduce((s:number,x:any)=>s+x.balance_at,0)),changes,reconciliations:past,locked:past.some((r:any)=>r.status==='Locked'),waiting};
}
