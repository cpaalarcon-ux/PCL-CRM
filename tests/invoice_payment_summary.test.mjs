import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {createRequire} from 'node:module';
import path from 'node:path';
import {invoicePaymentSummary,invoicePreviousOutstanding} from '../supabase/functions/staff-workspace-v12/invoice-payment-summary.mjs';
import {invoicePdf,executiveFileName} from '../supabase/functions/staff-workspace-v12/invoice-pdf.mjs';
const require=createRequire(import.meta.url);
let PDFLib;try{PDFLib=require('pdf-lib');}catch{PDFLib=require(path.resolve(import.meta.dirname,'..','supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));}
const extract=bytes=>{const buf=Buffer.from(bytes),raw=buf.toString('latin1'),parts=[];let at=0;
 for(;;){const a=raw.indexOf('stream',at);if(a<0)break;if(raw.slice(a-3,a)==='end'){at=a+6;continue;}let start=a+6;if(raw[start]==='\r')start++;if(raw[start]==='\n')start++;const end=raw.indexOf('endstream',start);if(end<0)break;let body=buf.subarray(start,end);try{body=zlib.inflateSync(body);}catch{}parts.push(body.toString('latin1'));at=end+9;}
 return parts.flatMap(x=>[...x.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map(m=>new TextDecoder('windows-1252').decode(Buffer.from(m[1],'hex')))).join('\n');};
const base={net_amount:862.07,vat_amount:137.93,status:'Posted',invoice_number:'INV/QA/00001',invoice_date:'2026-12-01',balance_as_of:'2026-12-17',lines:[{description:'Monthly professional services',net:862.07}]};
const firm={legal_name:'Fictional firm',firm_code:'QA',payment_instructions:'Pay through the approved account',phone:'0700000000',email:'billing@example.test'};
const client={name:'FICTIONAL CUSTOMER'};
test('invoice summaries keep current invoice VAT and totals distinct from live earlier balances',()=>{
 const a=invoicePaymentSummary({...base,brought_forward:4500,previous_outstanding:1000});
 assert.deepEqual([a.net,a.vat,a.total,a.currentDue,a.previousDue,a.totalDue],[862.07,137.93,1000,1000,1000,2000]);
 const b=invoicePaymentSummary({...base,previous_outstanding:0,net_amount:1293.10,vat_amount:206.90,original_total:1500,outstanding_balance:1500},true);
 assert.deepEqual([b.total,b.currentDue,b.previousDue,b.totalDue],[1500,1500,0,1500]);
 const c=invoicePaymentSummary({...base,previous_outstanding:220.01,paid_amount:250,credited_amount:150,written_off_amount:100.01});
 assert.deepEqual([c.currentDue,c.previousDue,c.totalDue],[499.99,220.01,720]);
 assert.equal(invoicePaymentSummary({...base,previous_outstanding:0,paid_amount:1000}).totalDue,0);
 const d=invoicePaymentSummary({...base,original_total:1000,outstanding_balance:300,previous_outstanding:200},true);
 assert.deepEqual([d.paid,d.currentDue,d.previousDue,d.totalDue],[700,300,200,500]);
});
test('unknown balances and embedded imported arrears do not create an unreliable total',()=>{
 const unknown=invoicePaymentSummary({...base,previous_outstanding:null,previous_balance_note:'Authorised review required'});
 assert.deepEqual([unknown.currentDue,unknown.previousDue,unknown.totalDue],[1000,null,null]);
 const embedded=invoicePaymentSummary({...base,original_total:1000,outstanding_balance:500,previous_outstanding:500,lines:[{description:'Balance B/F from November'}]},true);
 assert.equal(embedded.totalDue,null);assert.match(embedded.reason,/carried-forward arrears/);
});
test('shared read calculation binds client, issuing firm and date; duplicates and unavailable history fail closed',async()=>{
 let captured;
 const mock=output=>async(parts,...params)=>{captured={sql:parts.join('?'),params};return [output];};
 const i={client_id:'fictional-client',firm_id:'fictional-firm',invoice_date:new Date('2026-12-01T00:00:00Z'),invoice_number:'inv/qa/00001'};
 assert.deepEqual(await invoicePreviousOutstanding(mock({can_read_history:true,balance:'1000.00',duplicate_reference:false}),i),{amount:1000,reason:''});
 assert.deepEqual(captured.params,['fictional-client','fictional-firm','2026-12-01','fictional-client','fictional-firm','2026-12-01','INV/QA/00001','INV/QA/00001']);
 assert.match(captured.sql,/x\.invoice_date<\?::date/);assert.match(captured.sql,/d\.doc_date<\?::date/);
 assert.match(captured.sql,/invoice_credited\(x\.invoice_id\)/);assert.doesNotMatch(captured.sql,/invoice_written_off\(x\.invoice_id\)/,'invoice_credited includes recorded write-offs; never deduct a write-off twice');
 assert.match(captured.sql,/prior_billing_outstanding\(d\.doc_id\)/);assert.match(captured.sql,/x\.status='Posted'/);
 assert.equal((await invoicePreviousOutstanding(mock({can_read_history:false,balance:'1200',duplicate_reference:false}),i)).amount,null);
 assert.match((await invoicePreviousOutstanding(mock({can_read_history:true,balance:'1200',duplicate_reference:true}),i)).reason,/duplicate/);
});
test('download names preserve reference segments and client spaces without filesystem separators',()=>{
 assert.equal(executiveFileName('INVOICE','INV/QA/00001','Fictional Customer'),'INV-QA-00001-FICTIONAL CUSTOMER.pdf');
 assert.equal(executiveFileName('INVOICE','INV/QA/00001','  Fictional / Café : Ltd?  '),'INV-QA-00001-FICTIONAL CAFE LTD.pdf');
 assert.equal(executiveFileName('CREDIT_NOTE','CN/QA/00001','Fictional Customer'),'CN_QA_00001_FICTIONAL_CUSTOMER.pdf');
});
test('PDF renders both separately, keeps the official invoice number and fits one page',async()=>{
 const invoice={...base,previous_outstanding:1000};
 const bytes=await invoicePdf({firm,client,invoice},PDFLib),t=extract(bytes);
 assert.equal((await PDFLib.PDFDocument.load(bytes)).getPageCount(),1);
 for(const pair of ['INV/QA/00001','Total Invoice Amount (VAT Inclusive)\n1,000.00 KES','Current Invoice Balance\n1,000.00 KES','Previous Outstanding Balance\n1,000.00 KES','Total Amount Payable\n2,000.00 KES','Balances as at 17 Dec 2026'])assert.ok(t.includes(pair),pair);
 const old=extract(await invoicePdf({firm,client,historical:true,invoice:{...base,original_total:1000,outstanding_balance:1000,previous_outstanding:1000}},PDFLib));
 assert.match(old,/Total Amount Payable\n2,000\.00 KES/);
 const flagged=extract(await invoicePdf({firm,client,historical:true,invoice:{...base,original_total:1000,outstanding_balance:800,previous_outstanding:500,lines:[{description:'Balance B/F',net:862.07}]}},PDFLib));
 assert.match(flagged,/Previous Outstanding Balance\nReview required/);assert.doesNotMatch(flagged,/Total Amount Payable/);
});
