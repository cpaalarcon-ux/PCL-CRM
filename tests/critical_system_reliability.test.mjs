import test from 'node:test';
import assert from 'node:assert/strict';
import {homeFinanceHtml,homeFinanceAllowed,homeFinanceRequest} from '../staff-home-finance.mjs';
import {parseWebhook} from '../supabase/functions/staff-workspace-v12/social-rules.mjs';
import {retrieveWhatsAppMedia} from '../supabase/functions/staff-workspace-v12/whatsapp-media.mjs';
import {complianceCalendar} from '../supabase/functions/staff-workspace-v12/tax-area-rules.mjs';
import {calendarHtml} from '../staff-tax-area.mjs';

test('Home finance uses Finance summary; missing data is unavailable rather than zero',()=>{
 const me={category_code:'MANAGER',allowed_areas:['billing_wip'],restricted_rights:[]};
 assert.equal(homeFinanceAllowed(me),true);
 assert.equal(homeFinanceAllowed({...me,category_code:'ASSISTANT'}),false);
 assert.equal(homeFinanceAllowed({...me,restricted_rights:['invoice.view']}),false);
 assert.deepEqual(homeFinanceRequest('fictional'),{action:'workspace_section',section:'finance_registers',kind:'invoice_page',page:0,query:'',firm_id:'fictional',summary_only:true});
 assert.match(homeFinanceHtml(null),/Loading/);
 assert.match(homeFinanceHtml({outstanding:0}),/unavailable/i);
 assert.match(homeFinanceHtml({postedGross:'58000',billedNetYtd:'50000',outstanding:'38000',overdue:'38000',overdueCount:1}),/38,000/);
 assert.match(homeFinanceHtml({postedGross:0,billedNetYtd:0,outstanding:0,overdue:0,overdueCount:0}),/0.00/);
 assert.match(homeFinanceHtml({postedGross:58000,billedNetYtd:null,outstanding:38000,overdue:0,overdueCount:0}),/Unavailable/);
});

test('Calendar chooses an effective newer obligation rather than an expired record',()=>{
 const o={obligation_code:'VAT',registered:'YES',applicable:'YES',client_status:'ACTIVE',is_selected:true};
 const c={client_id:'fictional',company_name:'Example',year_end_month:12,year_end_day:31,obligations:[{...o,effective_from:'2025-01-01',effective_to:'2025-12-31'},{...o,effective_from:'2026-01-01',effective_to:'2026-12-31'}],ledgerYears:[]};
 const cal=complianceCalendar({month:'2026-12',clients:[c],cases:[],filings:[],dues:[],declarations:[],today:'2026-12-22'});
 assert.equal(cal.rows.length,1);assert.equal(cal.totals.due,1);assert.equal(cal.totals.overdue,1);
 const html=calendarHtml({...cal,coverage:{total:1,rows:[{client_id:'other',company_name:'Another example',reason:'No verified profile'}]}});
 assert.match(html,/Calendar coverage review/);assert.match(html,/not counted as returns/);
});
test('signed webhook parsing retains document media IDs but not arbitrary URLs',()=>{
 const event=parseWebhook({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'12345'},messages:[{from:'254700000001',id:'fixture',type:'document',document:{id:'67890',filename:'example.pdf',mime_type:'application/pdf',sha256:'a'.repeat(64),url:'https://evil.invalid'}}]}}]}]})[0];
 assert.equal(event.media.id,'67890');assert.equal(event.media.filename,'example.pdf');assert.equal(event.media.url,undefined);
});
test('WhatsApp retrieval binds phone ID, rejects untrusted redirects, checks content and hash',async()=>{
 const bytes=new TextEncoder().encode('%PDF- fictional evidence');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const row={media_id:'67890',external_id:'12345',file_name:'example.pdf',expected_sha256:digest};
 const meta={id:'67890',mime_type:'application/pdf',file_size:bytes.length,sha256:digest,url:'https://lookaside.fbsbx.com/media'};
 const calls=[];
 const fetchImpl=async(url,opts)=>{calls.push([url,opts]);return calls.length===1?Response.json(meta):new Response(bytes);};
 const result=await retrieveWhatsAppMedia(row,{fetchImpl,token:'fictional-token',env:()=>undefined});
 assert.equal(result.sha,digest);assert.equal(result.name,'example.pdf');
 assert.match(calls[0][0],/phone_number_id=12345/);assert.equal(calls[1][1].redirect,'error');
 let count=0;
 await assert.rejects(retrieveWhatsAppMedia(row,{token:'fictional-token',env:()=>undefined,fetchImpl:async()=>{count++;return Response.json({...meta,url:'https://evil.invalid/media'});}}),/not trusted/);
 assert.equal(count,1);
 await assert.rejects(retrieveWhatsAppMedia({...row,expected_sha256:'0'.repeat(64)},{token:'fictional-token',env:()=>undefined,fetchImpl:async()=>Response.json(meta)}),/integrity reference/);
});

import {invoiceBalance} from '../staff-finance-records.mjs';
import {invoicePaymentSummary} from '../supabase/functions/staff-workspace-v12/invoice-payment-summary.mjs';
test('invoice detail and PDF deduct each separate credit note and write-off once',()=>{
 const invoice={total_amount:58000,net_amount:50000,vat_amount:8000,paid_amount:20000,credited_amount:8000,written_off_amount:3000};
 assert.equal(invoiceBalance(invoice),27000);
 assert.equal(invoicePaymentSummary(invoice).currentDue,27000);
});
