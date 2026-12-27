import {choice,fail,text,uuid} from './validation.mjs';
import {day,round,amount,PAYMENT_METHODS} from './suite-rules.mjs';
import {one,leader,today,dayOf,nextNumber,holdSchedules} from './suite-actions.ts';
// Reversing a receipt, refunding a client and cancelling a posted invoice: a Manager or Partner asks, a Partner approves, and only then does
// the money move. A Partner acting alone does both in one step with a recorded reason. The database refuses any of the three without the approval.
export type Ask={request_id:string,kind:'Receipt reversal'|'Refund'|'Invoice cancellation'|'Previous-system correction'|'Reconciliation'|'Reconciliation reopening',target_id:string,label:string,amount:number,client_id:string,firm_id:string,details:any,reason:string};
const PRIOR=['Previous-system correction','Reconciliation','Reconciliation reopening'];
const longReason=(v:any,what:string)=>{const why=String(v??'').trim();if(why.length<10)fail(400,`Give the reason for the ${what} (at least 10 characters).`);return text(why,1000);};

export async function askApproval(tx:any,a:any,p:any,ask:Ask):Promise<any>{
 leader(a);
 let [row]=await tx`select * from erp_private.billing_approvals where request_id=${ask.request_id}`;
 if(row)return row.status==='Approved'?{...await recorded(tx,row),approval_id:row.approval_id}:{requested:row.status==='Requested',approval_id:row.approval_id,status:row.status};
 const [open]=await tx`select s.full_name from erp_private.billing_approvals x left join lateral (select erp_private.staff_name(x.requested_by) full_name) s on true where x.kind=${ask.kind} and x.target_id=${ask.target_id} and x.status='Requested'`;
 if(open)fail(400,`A request for this is already waiting for a Partner (sent by ${open.full_name||'a colleague'}).`);
 row=one(await tx`insert into erp_private.billing_approvals(request_id,kind,client_id,firm_id,target_id,target_label,amount,details,reason,requested_by)
  values(${ask.request_id},${ask.kind},${ask.client_id},${ask.firm_id},${ask.target_id},${ask.label},${ask.amount},${tx.json(ask.details)},${ask.reason},${a.staff_id}) returning *`);
 if(a.category_code!=='PARTNER'||p.ask_only===true||p.ask_only==='true')return {requested:true,approval_id:row.approval_id};
 return approve(tx,a,row,String(p.override_reason||'').trim()||ask.reason,'');
}
// The same request sent twice gets the first answer back.
async function recorded(tx:any,row:any){
 const [x]=row.kind==='Refund'?await tx`select movement_id,voucher_number from erp_private.advance_movements where approval_id=${row.approval_id}`:row.details.source==='payment'?await tx`select payment_id,receipt_number from erp_private.payments where approval_id=${row.approval_id}`:row.details.source==='prior_receipt'?await tx`select receipt_id,receipt_number from erp_private.prior_billing_receipts where approval_id=${row.approval_id}`:[];
 return x||{ok:true};
}
async function approve(tx:any,a:any,row:any,why:string,note:string){
 const done=await tx`update erp_private.billing_approvals set status='Approved',decided_by=${a.staff_id},decided_at=now(),decision_note=${note||null},override_reason=${row.requested_by===a.staff_id?why:null} where approval_id=${row.approval_id} returning *`;
 return {...await carryOut(tx,a,one(done)),approval_id:row.approval_id};
}
export async function decideApproval(tx:any,a:any,p:any):Promise<any>{
 const row=one(await tx`select * from erp_private.billing_approvals where approval_id=${uuid(p.approval_id)} for update`);
 if(row.status!=='Requested')fail(409,`This request is already ${row.status.toLowerCase()}.`);
 const decision=choice(p.decision,['Approve','Reject','Withdraw']),note=text(p.note||'',1000,false).trim();
 if(decision==='Withdraw'){
  if(row.requested_by!==a.staff_id)fail(403,'Only the person who sent a request can withdraw it.');
  await tx`update erp_private.billing_approvals set status='Withdrawn',decided_by=${a.staff_id},decided_at=now(),decision_note=${note||null} where approval_id=${row.approval_id}`;return {ok:true,status:'Withdrawn'};
 }
 if(a.category_code!=='PARTNER')fail(403,'A Partner approves this request.');
 if(decision==='Reject'){
  if(note.length<5)fail(400,'Give the reason for rejecting the request.');
  await tx`update erp_private.billing_approvals set status='Rejected',decided_by=${a.staff_id},decided_at=now(),decision_note=${note} where approval_id=${row.approval_id}`;return {ok:true,status:'Rejected'};
 }
 const why=row.requested_by===a.staff_id?longReason(p.override_reason,'approval, because you sent this request yourself'):'';
 return {ok:true,status:'Approved',...await approve(tx,a,row,why,note)};
}

// ---- What each approval does. Checked again here, because the account may have changed since the request was sent. ----
async function carryOut(tx:any,a:any,row:any):Promise<any>{
 if(PRIOR.includes(row.kind))return {saved:true,...one(await tx`select erp_private.prior_request_apply(${row.approval_id}::uuid) r`).r};
 if(row.kind==='Refund')return refund(tx,a,row);
 if(row.kind==='Invoice cancellation')return cancelInvoice(tx,a,row);
 return row.details.source==='client_receipt'?reverseReceipt(tx,a,row):row.details.source==='prior_receipt'?reversePrior(tx,a,row):reversePayment(tx,a,row);
}
const insertReversal=(tx:any,a:any,row:any,x:any,number:string,request:string,when:string)=>tx`insert into erp_private.payments(request_id,invoice_id,project_id,client_id,firm_id,receipt_number,payment_date,method,reference,amount,reverses_id,reason,advance_id,client_receipt_id,approval_id,created_by)
 values(${request},${x.invoice_id},${x.project_id},${x.client_id},${x.firm_id},${number},${when},${x.method},${x.reference},${-Number(x.amount)},${x.payment_id},${row.reason},${x.advance_id},${x.client_receipt_id},${row.approval_id},${a.staff_id}) returning payment_id,receipt_number`;
const insertPriorReversal=(tx:any,a:any,row:any,x:any,number:string,request:string,when:string)=>tx`insert into erp_private.prior_billing_receipts(request_id,doc_id,client_id,firm_id,receipt_number,payment_date,method,reference,amount,reverses_id,reason,advance_id,client_receipt_id,approval_id,created_by)
 values(${request},${x.doc_id},${x.client_id},${x.firm_id},${number},${when},${x.method},${text('Reversal of '+x.receipt_number,200)},${-Number(x.amount)},${x.receipt_id},${row.reason},${x.advance_id},${x.client_receipt_id},${row.approval_id},${a.staff_id}) returning receipt_id,receipt_number`;
async function reversePayment(tx:any,a:any,row:any){
 const x=one(await tx`select p.*,i.invoice_number from erp_private.payments p join erp_private.invoices i using(invoice_id) where p.payment_id=${row.target_id} for update of i`);
 if((await tx`select 1 from erp_private.payments where reverses_id=${x.payment_id}`).length)fail(400,'This payment was already reversed.');
 const when=row.details.date,number=x.invoice_number+'/REV/'+(await nextNumber(tx,x.firm_id,'REC',when)).split('/').slice(-1)[0];
 return one(await insertReversal(tx,a,row,x,number,row.request_id,when));
}
async function reversePrior(tx:any,a:any,row:any){
 const x=one(await tx`select * from erp_private.prior_billing_receipts where receipt_id=${row.target_id}`);
 if((await tx`select 1 from erp_private.prior_billing_receipts where reverses_id=${x.receipt_id}`).length)fail(400,'This receipt is already reversed.');
 return one(await insertPriorReversal(tx,a,row,x,await nextNumber(tx,x.firm_id,'REC',row.details.date),row.request_id,row.details.date));
}
async function reverseReceipt(tx:any,a:any,row:any){
 const r=one(await tx`select * from erp_private.client_receipts where client_receipt_id=${row.target_id} for update`);if(r.reversed_on)fail(400,'This receipt is already reversed.');
 const when=row.details.date,paid=await tx`select * from erp_private.payments where client_receipt_id=${r.client_receipt_id} and reverses_id is null order by receipt_number`,prior=await tx`select * from erp_private.prior_billing_receipts where client_receipt_id=${r.client_receipt_id} and reverses_id is null order by receipt_number`;
 for(const x of paid)await insertReversal(tx,a,row,x,x.receipt_number+'/REV',crypto.randomUUID(),when);
 for(const x of prior)await insertPriorReversal(tx,a,row,x,x.receipt_number+'/REV',crypto.randomUUID(),when);
 const [adv]=await tx`select *,erp_private.advance_balance(advance_id) balance from erp_private.client_advances where client_receipt_id=${r.client_receipt_id}`;
 if(adv){
  if(Number(adv.balance)!==Number(adv.amount))fail(400,`Part of this receipt was kept as credit (${adv.receipt_number}) and has been used. Reverse that use first.`);
  await takeBackCredit(tx,a,adv,when,r.receipt_number+'/REV',row.reason,row.approval_id);
 }
 await tx`update erp_private.client_receipts set reversed_on=${when},reversal_approval_id=${row.approval_id} where client_receipt_id=${r.client_receipt_id}`;
 return {client_receipt_id:r.client_receipt_id,receipt_number:r.receipt_number,reversed:true};
}
export const takeBackCredit=(tx:any,a:any,adv:any,when:string,voucher:string,reason:string,approval:string|null)=>tx`insert into erp_private.advance_movements(request_id,advance_id,client_id,firm_id,kind,amount,movement_date,voucher_number,reference,reason,approval_id,created_by)
 values(${crypto.randomUUID()},${adv.advance_id},${adv.client_id},${adv.firm_id},'Reversal',${adv.amount},${when},${voucher},${adv.receipt_number},${reason},${approval},${a.staff_id})`;
async function refund(tx:any,a:any,row:any){
 const adv=one(await tx`select *,erp_private.advance_balance(advance_id) balance from erp_private.client_advances where advance_id=${row.target_id}`),d=row.details;
 if(Number(row.amount)>Number(adv.balance))fail(400,`Only KES ${Number(adv.balance).toFixed(2)} of this advance is left.`);
 return one(await tx`insert into erp_private.advance_movements(request_id,advance_id,client_id,firm_id,kind,amount,movement_date,voucher_number,method,reference,reason,approval_id,created_by)
  values(${row.request_id},${adv.advance_id},${adv.client_id},${adv.firm_id},'Refund',${row.amount},${d.date},${await nextNumber(tx,adv.firm_id,'RFD',d.date)},${d.method},${d.reference},${row.reason},${row.approval_id},${a.staff_id}) returning movement_id,voucher_number`);
}
async function cancelInvoice(tx:any,a:any,row:any){
 const i=one(await tx`select * from erp_private.invoices where invoice_id=${row.target_id} for update`);await cancellable(tx,i);
 await tx`update erp_private.invoices set status='Void',void_reason=${row.reason} where invoice_id=${i.invoice_id}`;await holdSchedules(tx,a,i,'Cancelled','The invoice that started this fee was voided.');return {ok:true,cancelled:true};
}
export async function cancellable(tx:any,i:any){
 if(i.status==='Void')fail(400,'This invoice is already void.');
 if(Number(one(await tx`select coalesce(sum(amount),0) paid from erp_private.payments where invoice_id=${i.invoice_id}`).paid)!==0)fail(400,'Reverse allocated payments before voiding this invoice.');
 if((await tx`select 1 from erp_private.client_withholdings where invoice_id=${i.invoice_id} and status in ('Submitted','Approved')`).length)fail(400,'Tax withheld is recorded on this invoice. Reject or reverse it first.');
 if(Number(one(await tx`select erp_private.invoice_credited(${i.invoice_id}) as c`).c)>0||(await tx`select 1 from erp_private.invoice_credit_notes where invoice_id=${i.invoice_id} and status='Issued' and deleted_at is null`).length)fail(400,'This invoice has an issued credit note. Void the credit note before voiding the invoice.');
}

// ---- Asking -------------------------------------------------------------------------------------------------------
const reversalDate=(v:any,from:any)=>{const when=v?day(v):today();if(when>today())fail(400,'The reversal date cannot be in the future.');if(when<dayOf(from))fail(400,'A reversal cannot be dated before the receipt.');return when;};
export async function askReversal(tx:any,a:any,p:any,source:'payment'|'prior_receipt'|'client_receipt',id:string){
 const request_id=uuid(p.request_id);
 const x=source==='payment'?one(await tx`select p.*,p.payment_id target,p.payment_date on_date from erp_private.payments p where payment_id=${id}`)
  :source==='prior_receipt'?one(await tx`select r.*,r.receipt_id target,r.payment_date on_date from erp_private.prior_billing_receipts r where receipt_id=${id}`)
  :one(await tx`select r.*,r.client_receipt_id target,r.received_date on_date,null reverses_id from erp_private.client_receipts r where client_receipt_id=${id}`);
 if(x.reverses_id)fail(400,source==='payment'?'A reversal cannot be reversed. Record a new payment instead.':'A reversal cannot itself be reversed.');
 // A line of a shared receipt goes back with the whole receipt: the client paid once.
 if(source!=='client_receipt'&&x.client_receipt_id)return askReversal(tx,a,p,'client_receipt',x.client_receipt_id);
 const [done]=source==='payment'?await tx`select 1 from erp_private.payments where reverses_id=${id} and request_id<>${request_id}`:source==='prior_receipt'?await tx`select 1 from erp_private.prior_billing_receipts where reverses_id=${id} and request_id<>${request_id}`:x.reversed_on?[1]:[];
 if(done)fail(400,source==='payment'?'This payment was already reversed.':'This receipt is already reversed.');
 const reason=longReason(p.reason,'reversal'),date=reversalDate(p.payment_date,x.on_date);
 return askApproval(tx,a,p,{request_id,kind:'Receipt reversal',target_id:x.target,label:x.receipt_number,amount:round(Number(x.amount)),client_id:x.client_id,firm_id:x.firm_id,details:{source,date},reason});
}
export async function askRefund(tx:any,a:any,p:any){
 leader(a);const adv=one(await tx`select *,erp_private.advance_balance(advance_id) balance from erp_private.client_advances where advance_id=${uuid(p.advance_id)}`),date=day(p.movement_date||today());
 if(date>today())fail(400,'The date cannot be in the future.');if(date<dayOf(adv.received_date))fail(400,'A refund cannot be dated before the advance was received.');
 const value=amount(p.amount);if(value<=0)fail(400,'Enter the amount.');if(value>Number(adv.balance))fail(400,`Only KES ${Number(adv.balance).toFixed(2)} of this advance is left.`);
 const reason=longReason(p.reason,'refund'),reference=text(p.reference,200).trim();if(!reference)fail(400,'Record how the money moved (bank, M-Pesa or cheque reference, or the signed voucher).');
 return askApproval(tx,a,p,{request_id:uuid(p.request_id),kind:'Refund',target_id:adv.advance_id,label:adv.receipt_number,amount:value,client_id:adv.client_id,firm_id:adv.firm_id,details:{date,method:choice(p.method,PAYMENT_METHODS),reference},reason});
}
export async function askCancellation(tx:any,a:any,p:any,i:any){
 await cancellable(tx,i);
 return askApproval(tx,a,p,{request_id:p.request_id?uuid(p.request_id):crypto.randomUUID(),kind:'Invoice cancellation',target_id:i.invoice_id,label:i.invoice_number,amount:round(Number(i.total_amount)),client_id:i.client_id,firm_id:i.firm_id,details:{},reason:longReason(p.reason,'cancellation')});
}
