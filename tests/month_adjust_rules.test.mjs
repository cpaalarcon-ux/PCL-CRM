import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const R=await import('../supabase/functions/staff-workspace-v12/month-adjust-rules.mjs');
const accounts=new Map(['10020','10070','10090','20010','20040','21000','40050','61000','61080','62000'].map(code=>[code,{code,name:'x'}]));
const plan=x=>R.readPlan({template:'Accrued expense',title:'Audit fee',debit_account:'61000',amount:'1,000',first_month:'2027-01',evidence:'Engagement letter 2027',...x},accounts);
test('a plan is read with its usual account and reversal, and the common mistakes are named',()=>{
 const a=plan();assert.deepEqual(a.issues,[]);assert.deepEqual([a.plan.credit_account,a.plan.amount,a.plan.reverse_next_month,a.plan.last_month],['20010',1000,true,null]);
 assert.equal(plan({reverse:'No'}).plan.reverse_next_month,false);assert.equal(plan({debit_account:'61000 Rent - business premises'}).plan.debit_account,'61000');
 for(const [x,why] of [[{template:'Loan'},/Choose the type/],[{amount:'0'},/above zero/],[{first_month:'soon'},/First month/],[{last_month:'2026-12'},/before the first/],[{debit_account:'10020'},/bank account/],[{debit_account:'21000'},/VAT account/],[{debit_account:'99999'},/not an active/],[{debit_account:'20010'},/same account/],
  [{debit_account:'10090'},/debit is an expense/],[{debit_account:'40050'},/debit is an expense/],[{yearly_rate:'5'},/only loan interest/],[{evidence:'x'},/evidence/],[{template:'Prepayment',debit_account:'61080'},/last month is needed/],[{template:'Loan interest'},/Yearly rate/],[{template:'Deferred income',debit_account:'',credit_account:'61000',last_month:'2027-03'},/credit is an income/]])assert.match(plan(x).issues.join(' '),why,JSON.stringify(x));
 assert.equal(R.readMonth('03/2027'),'2027-03');assert.equal(R.readMonth(new Date('2027-04-01')),'2027-04');assert.equal(R.readMonth('2027-05-15'),'2027-05');
});
test('a shared total adds up to the cent, interest follows the balance, and nothing is entered outside the months',()=>{
 const p={template:'Prepayment',amount:1000,first_month:'2027-01-01',last_month:'2027-03-01'},m=['2027-01','2027-02','2027-03'].map(x=>R.planCents(p,x));assert.deepEqual(m,[33333,33333,33334]);assert.equal(R.planCents(p,'2027-04'),0);assert.equal(R.planCents(p,'2026-12'),0);
 assert.equal(R.planCents({template:'Loan interest',amount:1200000,yearly_rate:14,first_month:'2027-01'},'2027-06'),1400000);
});
test('a month is entered once; a reversal waits for the posted entry and turns round what was posted',()=>{
 const p={plan_id:'p',status:'Active',template:'Accrued expense',title:'Audit',debit_account:'61000',credit_account:'20010',amount:500,first_month:'2026-12',last_month:null,reverse_next_month:true},claim=x=>({plan_id:'p',month:'2026-12',part:'entry',status:'Posted',reversed:false,total:400,reference:'ADJ-1',lines:[{account_code:'61000',debit:400,credit:0},{account_code:'20010',debit:0,credit:400}],...x}),at=(c,m='2027-01')=>R.monthEntries([p],c,m).map(e=>e.part+':'+e.state+':'+e.cents);
 assert.deepEqual(at([]),['entry:Ready:50000']);assert.deepEqual(at([claim({status:'Submitted'})]),['entry:Ready:50000','reversal:Waiting:40000']);
 const back=R.monthEntries([p],[claim()],'2027-01')[1];assert.equal(back.state,'Ready','the year end does not stop it');assert.deepEqual(R.entryLines(back).map(l=>[l.account_code,l.debit,l.credit]),[['61000',0,400],['20010',400,0]]);
 assert.deepEqual(at([claim({reversed:true})]),['entry:Ready:50000'],'an entry reversed by hand is not reversed again');assert.deepEqual(at([claim(),claim({month:'2027-01',part:'reversal',reference:'REV-1'})]),['entry:Ready:50000','reversal:Drafted:40000']);
 assert.deepEqual(R.monthEntries([{...p,status:'Stopped'}],[claim()],'2027-01').map(e=>e.part),['reversal'],'a stopped plan still reverses its last entry');
});
test('the Excel template round trip: what is filled in is read back, and a wrong row is named',async()=>{
 const ExcelJS=require(require.resolve('exceljs',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]})),{buildAdjustTemplate}=await import('../supabase/functions/staff-workspace-v12/adjust-template-build.mjs');
 const bytes=await buildAdjustTemplate(ExcelJS,{client:'Fictional client',pin:'P051234567A',accounts:[{code:'61000',name:'Rent'}]}),book=new ExcelJS.Workbook();await book.xlsx.load(bytes);const s=book.getWorksheet('Adjustments');
 s.getRow(3).values=['Prepayment','Insurance 2027','61080','',12000,'','2027-01','2027-12','','Policy 77 Fictional Insurers'];s.getRow(4).values=['Loan interest','Term loan','','',600000,14,'2027-01','','','Loan statement January'];s.getRow(5).values=['Accrued expense','Audit','61000','','abc','','2027-01','','','Engagement letter'];
 const got=R.readPlanSheet(s,accounts);assert.deepEqual(got.rows.map(r=>[r.row,r.issues.length]),[[3,0],[4,0],[5,1]]);assert.equal(got.rows[0].plan.credit_account,'10090');assert.equal(got.rows[1].plan.debit_account,'62000');
 assert.match(R.readPlanSheet(book.getWorksheet('Read first'),accounts).problem,/columns/);
});
const row=(x={},dataset='Purchases')=>({dataset,normalized:{date:'2027-01-05',invoice:'INV-1',party:'Fictional Supplier',party_pin:'P051234567A',description:'Goods',amount:1000,vat:160,vat_category:'16%',...x}}),period={start:'2027-01-01',end:'2027-01-31'},fix=(r,v)=>R.readCorrection(r,v,period);
test('a correction keeps only what differs and holds the amounts to the VAT rate',()=>{
 const ok=fix(row(),{invoice:'INV-1',amount:'2,000.00',vat:'320',description:' Goods '});assert.deepEqual(ok,{after:{amount:2000,vat:320},issues:[]});
 for(const [r,v,why] of [[row(),{invoice:'INV-1'},/Nothing was changed/],[row(),{amount:'2000'},/VAT is not 16%/],[row(),{vat_category:'Exempt'},/VAT must be zero/],[row(),{amount:'-1000',vat:'-160'},/credit note/],[row(),{amount:'0',vat:'0'},/cannot be zero/],[row(),{amount:''},/enter the amount/],[row(),{party_pin:'P05'},/valid PIN/],[row(),{invoice:''},/invoice number/],
  [row(),{date:'2027-02-01'},/after the period/],[row(),{date:'2025-01-01'},/too long before/],[row({party_pin:''}),{party:'Renamed'},/KRA PIN as well/]])assert.match(fix(r,v).issues.join(' '),why,JSON.stringify(v));
 assert.deepEqual(fix(row({vat:null,vat_category:'Unconfirmed'}),{vat:'160',vat_category:'16%'}).issues,[]);
 assert.deepEqual(fix(row({},'Sales'),{invoice:'NEW',party_pin:'P051234567B',party:'New name'}).after,{party:'New name'},'a sales invoice keeps its number and PIN');
});
