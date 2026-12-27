import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {whatsappNumber,whatsappLink,mailtoLink,clientRecipients,financeSummary,shareMessage,receiptPdfDefinition,invoiceBalance} from '../staff-finance-records.mjs';

const money=n=>'KES '+Number(n).toFixed(2);

test('Kenyan phone numbers become WhatsApp numbers; anything unusable opens WhatsApp without a number',()=>{
 for(const raw of ['0712 345 678','712345678','+254 712 345 678','254-712-345-678','0112345678'])assert.match(whatsappNumber(raw),/^254(7|1)\d{8}$/,raw);
 assert.equal(whatsappNumber('+44 20 7946 0958'),'442079460958');
 assert.equal(whatsappNumber(''),'');assert.equal(whatsappNumber('12'),'');assert.equal(whatsappNumber('0000'),'');
 assert.equal(whatsappLink('0712345678','Invoice INV/1 & more'),'https://wa.me/254712345678?text=Invoice%20INV%2F1%20%26%20more');
 assert.equal(whatsappLink('','Hi'),'https://wa.me/?text=Hi');
});

test('Email link keeps only valid addresses and encodes subject and body',()=>{
 const link=mailtoLink(['a@example.invalid','bad','a@example.invalid','b@example.invalid'],'Invoice INV/1','Line 1\nLine 2');
 assert.equal(link,'mailto:a%40example.invalid,b%40example.invalid?subject=Invoice%20INV%2F1&body=Line%201%0ALine%202');
});

test('Billing contacts come first and contacts with no email or phone are left out',()=>{
 const list=clientRecipients([
  {contact_id:'1',client_id:'C',full_name:'Zed',role_in_decision:'Decision Maker',email_address:'z@x.invalid'},
  {contact_id:'2',client_id:'C',full_name:'Amy',role_in_decision:'Billing Contact',phone_number:'0712345678'},
  {contact_id:'3',client_id:'C',full_name:'No details'},
  {contact_id:'4',client_id:'OTHER',full_name:'Other',email_address:'o@x.invalid'},
  {contact_id:'5',client_id:'C',full_name:'Gone',email_address:'g@x.invalid',deleted_at:'2026-01-01'},
 ],'C');
 assert.deepEqual(list.map(c=>c.contact_id),['2','1']);
});

test('Summary counts only posted invoices as owed and separates overdue',()=>{
 const k=financeSummary({today:'2026-12-15',
  invoices:[
   {status:'Posted',total_amount:1000,paid_amount:200,credited_amount:0,due_date:'2026-12-01'},
   {status:'Posted',total_amount:500,paid_amount:0,credited_amount:100,due_date:'2026-12-31'},
   {status:'Posted',total_amount:300,paid_amount:300,due_date:'2026-11-01'},
   {status:'Draft',review_stage:'Submitted',total_amount:9999,paid_amount:0},
   {status:'Draft',review_stage:'Draft',total_amount:9999,paid_amount:0},
   {status:'Void',total_amount:9999,paid_amount:0},
  ],
  payments:[{payment_date:'2026-12-03',amount:200},{payment_date:'2026-11-30',amount:300}],
  creditNotes:[{status:'Submitted'},{status:'Issued'}]});
 assert.deepEqual(k,{outstanding:1200,openCount:2,overdue:800,overdueCount:1,received:200,awaitingCheck:2,drafts:1});
 assert.equal(invoiceBalance({total_amount:100,paid_amount:30,credited_amount:20}),50);
});

test('Messages name the document, amount and firm; payment details go with an invoice',()=>{
 const inv=shareMessage('invoice',{number:'INV/ACL/00341',clientName:'Client Ltd',contactName:'Jane',firmName:'Firm Ltd',amount:1160,dueDate:'31 Dec 2026',balance:1160,paymentInstructions:'Paybill 123',money});
 assert.equal(inv.subject,'Invoice INV/ACL/00341 from Firm Ltd');assert.match(inv.body,/^Dear Jane,/);assert.match(inv.body,/KES 1160\.00, due on 31 Dec 2026\./);assert.match(inv.body,/Paybill 123/);assert.doesNotMatch(inv.body,/balance still due/);
 assert.match(shareMessage('invoice',{number:'X',firmName:'F',amount:100,balance:40,money}).body,/balance still due on it is KES 40\.00/);
 assert.match(shareMessage('credit',{number:'CN/1',firmName:'F',amount:50,invoiceNumber:'INV/1',money}).body,/reduces invoice INV\/1/);
 const r=shareMessage('receipt',{number:'REC/1',firmName:'F',amount:50,date:'1 Dec 2026',invoiceNumber:'INV/1',method:'M-Pesa',reference:'QWE',money});
 assert.equal(r.subject,'Payment receipt REC/1 from F');assert.match(r.body,/received on 1 Dec 2026 against invoice INV\/1 by M-Pesa \(reference QWE\)/);
});

test('Receipt PDF layout carries the firm, the receipt and says it is not a tax invoice',()=>{
 const def=receiptPdfDefinition({firm:{legal_name:'Firm Ltd',kra_pin:'P000000000A'},receipt:{receipt_number:'REC/1',payment_date:'2026-12-01T00:00:00Z',method:'Bank',reference:'TT1',amount:500},clientName:'Client Ltd',invoiceNumber:'INV/1',money});
 const text=JSON.stringify(def.content);
 for(const s of ['Firm Ltd','PAYMENT RECEIPT','REC/1','2026-12-01','Client Ltd','INV/1','KES 500.00','not a tax invoice','P000000000A'])assert.ok(text.includes(s),s);
});

test('Finance screen: one list per record, detail views with send actions, rights and previous-system billing wired',()=>{
 const ui=fs.readFileSync(new URL('../staff-suite.mjs',import.meta.url),'utf8');
 assert.match(ui,/\['Invoices','invoice\.view'\],\['Client accounts','receipt\.view'\],\['Credit notes','creditnote\.view'\],\['Payments','receipt\.view'\]/);
 for(const a of ['invoice-email','invoice-whatsapp','invoice-print','credit-open','credit-email','prior-open','priordoc-whatsapp'])assert.match(ui,new RegExp(`'${a}':`),a);assert.match(ui,/button\('payment-open','Open'/);
 assert.match(ui,/action:'prior_billing_list'/);assert.match(ui,/channel,direction:'Outgoing'/);
 assert.match(ui,/button\('invoice-view','Open',i\.invoice_id\)/);
 const rights=fs.readFileSync(new URL('../staff-action-rights.mjs',import.meta.url),'utf8');assert.match(rights,/'prior_billing_list'/);
 assert.equal(rights,fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/staff-action-rights.mjs',import.meta.url),'utf8'));
});
