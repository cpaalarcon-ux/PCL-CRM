import test from 'node:test';import assert from 'node:assert/strict';
import {withheldVat,ruleOn,agentLineIssues,certificateState,certificateLineIssues,scheduleSheets,RATE_KEY,headKey,fileDate,readTemplate,invoiceKey,purchaseInvoices,matchLine,rowCodes,payBy,monthPositions,exactRemittances,journalLines,TEMPLATE_HEADS} from '../supabase/functions/staff-workspace-v12/wht-vat-rules.mjs';
test('withholding VAT arithmetic is exact: cents in the ledger, whole shillings (rounded up) in the KRA layout',()=>{
 assert.deepEqual(withheldVat(1000,2),{exact:20,whole:20});
 assert.deepEqual(withheldVat(333.33,2),{exact:6.67,whole:7});
 assert.deepEqual(withheldVat(100.5,2),{exact:2.01,whole:3});
 assert.deepEqual(withheldVat(0.01,2),{exact:0,whole:1},'a fraction of a cent still rounds up to a shilling in the layout, as CEILING does');
 assert.deepEqual(withheldVat(1234567890.12,5.625),{exact:69444443.82,whole:69444444},'no floating-point drift on large amounts or three-decimal rates');
 assert.deepEqual(withheldVat(0,2),{exact:0,whole:0});
});
test('the rate comes only from the rule in force on the payment date',()=>{
 const rule=(from,to,rate,extra={})=>({rate_key:RATE_KEY,effective_from:from,effective_to:to,parameters:{rate},label:'rule',...extra});
 assert.match(ruleOn([],'2026-11-05').error,/no approved withholding VAT rate covering 2026-11-05/);
 assert.equal(ruleOn([rule('2026-01-01','2026-12-31',2)],'2026-11-05').rate,2);
 assert.equal(ruleOn([rule(new Date('2026-01-01'),new Date('2026-12-31'),2)],'2026-12-31').rate,2,'dates read from the database are accepted');
 assert.ok(ruleOn([rule('2026-01-01','2026-12-31',2)],'2027-01-01').error);
 assert.match(ruleOn([rule('2026-01-01','2026-12-31',2),rule('2026-06-01','2026-12-31',3)],'2026-07-01').error,/More than one/);
 assert.match(ruleOn([rule('2026-01-01','2026-12-31',0)],'2026-07-01').error,/no usable rate/);
 assert.ok(ruleOn([{...rule('2026-01-01','2026-12-31',2),rate_key:'KE_OTHER'}],'2026-07-01').error,'another rule is never borrowed');
});
test('line checks follow the KRA workbook validations',()=>{
 const ok={supplier_pin:'P000000001A',supplier_name:'Fictional Supplier',invoice_no:'0001',invoice_net:100,invoice_date:'2026-10-01',payment_date:'2026-11-05'};
 assert.deepEqual(agentLineIssues(ok,{clientPin:'P051234567Z',month:'2026-11'}),[]);
 assert.ok(agentLineIssues({...ok,supplier_pin:'P051234567Z'},{clientPin:'P051234567Z'}).some(x=>/own PIN/.test(x)));
 assert.ok(agentLineIssues({...ok,invoice_no:'x'.repeat(41)}).some(x=>/40 characters/.test(x)));
 assert.ok(agentLineIssues({...ok,payment_date:'2026-09-30'}).some(x=>/cannot be after the payment date/.test(x)));
 assert.ok(agentLineIssues(ok,{month:'2026-12'}).some(x=>/not in 2026-12/.test(x)));
 assert.ok(certificateLineIssues({withholder_pin:'bad',certificate_no:'',invoice_no:'1',invoice_net:1,vat_withheld:0}).length>=4);
});
test('a certificate counts only when its invoice lines add up to the credit',()=>{
 const credit={erp_amount:480};
 assert.equal(certificateState(credit,[],[]).complete,false);
 assert.match(certificateState(credit,[],[]).problems[0],/No sales invoices/);
 const part=certificateState(credit,[{vat_withheld:200,invoice_no:'000123'}],['000123']);assert.equal(part.difference,280);assert.equal(part.complete,false);
 const full=certificateState(credit,[{vat_withheld:200,invoice_no:'000123'},{vat_withheld:280,invoice_no:'000999'}],['000123']);
 assert.equal(full.complete,true);assert.deepEqual(full.not_in_sales_csv,['000999']);assert.equal(full.csv_checked,true);
 assert.equal(certificateState(credit,[{vat_withheld:480,invoice_no:'1'}],[]).csv_checked,false);
});
test('the schedule workbook has sections A and B, voided lines left out, and says what it cannot know',()=>{
 const lines=[{status:'Active',supplier_pin:'P000000001A',invoice_no:'0001',invoice_date:'2026-10-06',invoice_net:1000,payment_date:'2026-11-05',rate:2,vat_withheld:20},
  {status:'Active',supplier_pin:'P000000002B',invoice_no:'0002',invoice_date:'2026-10-07',invoice_net:333.33,payment_date:'2026-11-06',rate:2,vat_withheld:6.67},
  {status:'Voided',supplier_pin:'P000000003C',invoice_no:'0003',invoice_date:'2026-10-07',invoice_net:999,payment_date:'2026-11-06',rate:2,vat_withheld:19.98}];
 const s=scheduleSheets({lines,client:{kra_pin:'P051234567Z'},month:'2026-11'});
 assert.deepEqual(s.sheets.map(x=>x[0]),['A_Basic_Info','B_VAT_WHT_Dtls']);
 assert.deepEqual(s.sheets[0][2].map(r=>r[1]),['P051234567Z','VAT','Withholding - VAT','Self Assessment Tax']);
 const b=s.sheets[1][2];assert.deepEqual(b[0],['P000000001A','0001','06/10/2026',1000,'05/11/2026',2,20]);assert.deepEqual(b[1].slice(-1),[7]);
 assert.equal(b.length,2+4);assert.equal(s.totals.withheld_whole,27);assert.equal(s.totals.withheld_exact,26.67);
 assert.ok(s.issues.some(x=>/vouchers the ERP does not hold/.test(x)));
 assert.ok(scheduleSheets({lines:[],client:{kra_pin:'P1'},month:'2026-11'}).issues.some(x=>/at least one/.test(x)));
 assert.ok(scheduleSheets({lines:[{...lines[0],payment_date:'2026-12-02'},lines[1]],client:{kra_pin:'P051234567Z'}}).issues.some(x=>/more than one month/.test(x)));
});

const buy=(id,o={})=>({row_id:id,invoice_key:invoiceKey(o.invoice??'0001'),is_credit:!!o.credit,taxable:o.taxable!==false,net:o.net??1000,archived:false,normalized:{party_pin:o.pin??'P000000001A',party:'Fictional',invoice:o.invoice??'0001',date:o.date??'2026-10-06'}});
const line=(o={})=>({supplier_pin:'P000000001A',invoice_no:'1',invoice_date:'2026-10-06',invoice_net:1000,payment_date:'2026-11-05',file_rate:null,file_withheld:null,...o}),want={rate:2,whole:20};
test('the KRA headings are recognised, codes in the file are never read',()=>{
 assert.deepEqual(TEMPLATE_HEADS.map(headKey),['supplier_pin','supplier_name','invoice_no','invoice_date','invoice_net','payment_date','file_rate','file_withheld']);
 assert.deepEqual(['Routing code','T.B Item Code','TB code','Remarks'].map(headKey),['codes','codes','codes','']);
 assert.deepEqual([fileDate('5/1/2026'),fileDate('2026-01-05'),fileDate('31/02/2026'),fileDate(new Date('2026-01-05'))],['2026-01-05','2026-01-05','','2026-01-05']);
 const r=readTemplate([['KRA'],[...TEMPLATE_HEADS,'Routing code'],['p000000001a','X','0001','06/10/2026','1,000.00','05/11/2026',0.02,20,'STOCK'],[],['Total','','','','','','',20]],{today:'2026-12-01'});
 assert.deepEqual([r.errors,r.problem,r.codes_ignored,r.lines.length],[[],'',true,1]);assert.deepEqual([r.lines[0].source_row,r.lines[0].supplier_pin,r.lines[0].invoice_net,r.lines[0].file_rate],[3,'P000000001A',1000,2]);assert.equal('codes' in r.lines[0],false);
 assert.match(readTemplate([['PIN of Withholdee','Invoice Number']]).problem,/missing the column "Invoice Date"/);
});
test('a line is recorded only from one purchase that agrees with it',()=>{
 const one=purchaseInvoices([buy('a'),buy('b',{net:500,taxable:false})]);assert.equal(one.length,1);assert.equal(one[0].taxable,1000);
 const m=(l,inv,rec=[],o={})=>matchLine(line(l),inv,rec,{expected:want,...o});
 assert.equal(m({},one).state,'Recorded');assert.equal(m({invoice_no:'9'},one).state,'Held');assert.equal(m({supplier_pin:'P000000009Z'},one).state,'Held');
 assert.equal(m({invoice_date:'2026-10-07'},one).code,'DATE_DIFFERS');assert.equal(m({invoice_date:'2026-10-07'},one,[],{chosen:['a','b']}).state,'Recorded');assert.equal(m({},one,[],{chosen:['a']}).code,'PURCHASE_CHANGED');
 assert.equal(m({},purchaseInvoices([buy('a'),buy('b',{date:'2025-10-06'})])).state,'Recorded','the date decides between two');assert.equal(m({invoice_date:'2026-01-01'},purchaseInvoices([buy('a'),buy('b',{date:'2025-10-06'})])).code,'SEVERAL');
 assert.equal(m({},purchaseInvoices([buy('a',{pin:''})])).code,'PIN_MISSING');assert.equal(m({},purchaseInvoices([buy('a',{taxable:false})])).code,'NO_VAT');
 assert.equal(m({file_rate:3},one).code,'RATE_DIFFERS');assert.equal(m({file_withheld:16},one).code,'AMOUNT_DIFFERS');assert.equal(m({file_withheld:21},one).state,'Recorded','a shilling of rounding is not a difference');
 const paid=[{supplier_pin:'P000000001A',invoice_no:'0001',invoice_net:600,payment_date:'2026-11-05',purchase_row_ids:['a','b']}];
 assert.equal(m({invoice_net:600},one,paid).state,'Duplicate');assert.equal(m({invoice_net:500},one,paid).code,'SAME_DAY');assert.equal(m({invoice_net:400,payment_date:'2026-11-09'},one,paid).state,'Recorded');assert.equal(m({invoice_net:401,payment_date:'2026-11-09'},one,paid).code,'PASSES_INVOICE');
 const credited=purchaseInvoices([buy('a'),buy('c',{credit:true,net:-400})]);assert.equal(credited[0].taxable,600);assert.equal(m({},credited).code,'PASSES_INVOICE','a credit note reduces what is withheld on');
});
test('codes come from the purchase; missing and conflicting ones are named, never invented',()=>{
 const r={...buy('a'),account_code:'50000',category_code:'STOCK'},account={code:'50000',name:'Purchases',category_code:'STOCK',status:'Active'};
 assert.deepEqual([rowCodes(r,{account}).state,rowCodes(r,{account}).tb_code],['Inherited','50000']);assert.equal(rowCodes(r,{account:{...account,category_code:'EXP01'}}).state,'Conflict');assert.equal(rowCodes(r,{account:{...account,status:'Inactive'}}).state,'Conflict');
 const bare={...buy('a')},hint={category_code:'EXP01',account_code:'61010',account_name:'Fuel'};const c=rowCodes(bare,{check:{status:'exception',reason:'No codes.'},hint});assert.deepEqual([c.state,c.suggestion.tb_code],['Missing','61010']);
 assert.equal(rowCodes({...bare,normalized:{...bare.normalized,routing_code:'STOCK',tb_code:'63060'}},{check:{status:'exception',reason:'Differs.'}}).state,'Conflict');
});
test('what is owed to KRA: five working days, oldest first, and an exact payment is linked only when nothing else fits',()=>{
 assert.equal(payBy('2026-11-05'),'2026-11-12');assert.equal(payBy('2026-11-07'),'2026-11-13');
 const lines=[{line_id:'1',payment_date:'2026-11-05',vat_whole:20},{line_id:'2',payment_date:'2026-11-20',vat_whole:30},{line_id:'3',payment_date:'2026-12-01',vat_whole:7}];
 const p=monthPositions(lines,[{period_month:'2026-11-01',amount:25}],'2026-11-26');assert.deepEqual(p.map(x=>[x.month,x.withheld,x.remitted,x.balance,x.overdue,x.next_due]),[['2026-11',50,25,25,0,'2026-11-27'],['2026-12',7,0,7,0,'2026-12-08']]);
 assert.equal(monthPositions(lines,[],'2026-11-26')[0].overdue,20);
 const bank=[{row_id:'x',date:'2026-11-27',unlinked:25},{row_id:'y',date:'2026-12-04',unlinked:7}];assert.equal(exactRemittances(p,bank).length,2);assert.deepEqual(exactRemittances(p,[...bank,{row_id:'z',date:'2026-12-04',unlinked:7}]).map(x=>x.month),['2026-11']);assert.equal(exactRemittances(p,[{row_id:'x',date:'2027-03-01',unlinked:25}]).length,0);
});
test('the example of the specification: 100,000 before VAT gives 2,000 from 20000 to 21030, and nothing else',()=>{
 const j=journalLines([{line_id:'1',purchase_row_ids:['a'],vat_whole:withheldVat(100000,2).whole,invoice_no:'0001',supplier_name:'Fictional',payment_date:'2026-11-05'}],'2026-11');
 assert.deepEqual(j.map(x=>[x.line_no,x.account_code,x.debit,x.credit,x.source_reference]),[[1,'20000',2000,0,'a'],[2,'21030',0,2000,'WHTVAT-2026-11']]);
});
