// An import from a supplier without a KRA PIN is accepted on its customs entry number (Partner, 2 January 2027). Every name, number and amount is made up.
import test from 'node:test';import assert from 'node:assert/strict';
import {customsEntry,importWithoutPin,normalizePurchaseUpload,sameImport,validatedPurchaseRows} from '../supabase/functions/staff-workspace-v12/purchase-upload.mjs';
import {importOf,matchPurchases,parseKraCsv} from '../supabase/functions/staff-workspace-v12/kra-csv-rules.mjs';
import {claimHistory,claimLedger,looseKey,purchaseFindings,snapshotLines} from '../supabase/functions/staff-workspace-v12/vat-recon-rules.mjs';
import {vat3Schedules} from '../supabase/functions/staff-workspace-v12/vat3-rules.mjs';
import {notInExport} from '../supabase/functions/staff-workspace-v12/prefiling-rules.mjs';
import {whyHeld} from '../supabase/functions/staff-workspace-v12/month-vat-rules.mjs';
import {readLine} from '../supabase/functions/staff-workspace-v12/etims-week-rules.mjs';
const ENTRY='26ABCIM400000001',values=(o={})=>{const v=['Import','','Fictional Overseas Ltd','2026-06-18','INV-77','Fictional goods',ENTRY,1000,160,1160,'','','',''];for(const [k,x] of Object.entries(o))v[k]=x;return v;};
const issues=o=>normalizePurchaseUpload(values(o),'16%','2026-06-01','2026-06-30').issues;
test('an import without a PIN needs its customs entry number, and nothing else becomes easier',()=>{
 assert.deepEqual(issues(),[]);assert.deepEqual(issues({0:'imports'}),[]);
 for(const entry of ['','-','N/A','0','PENDING','123'])assert.match(issues({6:entry}).join(' '),/customs entry number in column G/,`"${entry}" is not a customs entry number`);
 assert.deepEqual(issues({0:'Local'}),['Column B: enter a valid supplier PIN.']);
 assert.deepEqual(issues({1:'P12'}),['Column B: enter a valid supplier PIN.'],'a wrong PIN is still refused');assert.match(issues({1:'N/A'}).join(' '),/Column B/);
 assert.deepEqual(issues({1:'P000000001A',6:''}),[],'an import with a PIN never needed the customs entry');
 const {rows}=validatedPurchaseRows([{source_row:3,values:values({8:null,9:null})}],'16%','2026-06-01','2026-06-30',[],[],'net-template',[],'P000000009Z');assert.deepEqual(rows[0].issues,[]);assert.equal(rows[0].row.vat,160);
});
test('the same import is found by its customs entry',()=>{
 const a=normalizePurchaseUpload(values(),'16%','2026-06-01','2026-06-30').row,b=o=>({...a,...o});
 assert.equal(customsEntry(' 26abc-im 400000001 '),ENTRY);assert.equal(importWithoutPin(a),true);
 assert.equal(sameImport(a,b({amount:5,vat:.8})),true,'same invoice, other amounts');assert.equal(sameImport(a,b({invoice:ENTRY})),true,'same amounts, other number');
 assert.equal(sameImport(a,b({party_pin:'P000000001A'})),true,'one side may have a PIN');assert.equal(sameImport(b({party_pin:'P000000001A'}),b({party_pin:'P000000001A'})),false,'two lines with a PIN keep their own rule');
 assert.equal(sameImport(a,b({invoice:'INV-78',amount:5,vat:.8})),false,'one entry can hold two invoices');assert.equal(sameImport(a,b({customs_entry:'26ABCIM400000002'})),false);assert.equal(sameImport(a,b({purchase_type:'Local'})),false);
});
const kraRow=(invoice=ENTRY)=>['Import','','Fictional Overseas Ltd','18/06/2026',invoice,'Fictional goods',ENTRY,'1000','160','',''];
test('the KRA file keeps the type and the customs entry, and finds the line under either number',()=>{
 const p=parseKraCsv({rows:[kraRow()],section:'F',month:'2026-06'});assert.deepEqual(p.blocking,[]);assert.equal(p.lines[0].customs_entry,ENTRY);assert.deepEqual(importOf('H',kraRow()),{});assert.deepEqual(importOf('F',['Local','','','','','','']),{});
 const register=[{row_id:'r1',invoice:'INV-77',party_pin:'',date:'2026-06-18',amount:1000,vat:160,vat_category:'16%',purchase_type:'Import',customs_entry:ENTRY}];
 const m=matchPurchases({uploaded:{F:{version:1,lines:p.lines}},rows:register,month:'2026-06'});assert.equal(m.matched,1);assert.deepEqual(m.differences,[]);
});
test('VAT reconciliation treats such an import as a purchase, not as a wrong PIN',()=>{
 const lines=parseKraCsv({rows:[kraRow()],section:'F',month:'2026-06'}).lines,filed=m=>({month:m,amendment_no:0,source:'Recorded',label:'Original return',confirmed:true,filed_on:'2026-07-18',claim_percentage:100,sections:{},sales:[],purchases:[]});
 const mine={invoice_no:'INV-77',party_pin:'',party_name:'Fictional Overseas Ltd',invoice_date:'2026-06-18',net:1000,vat:160,vat_category:'16%',document_type:'Invoice',purchase_type:'Import',customs_entry:ENTRY,decision:'Eligible',deductible_percentage:100};
 const run=(ls,books)=>{const by=new Map([['2026-06',filed('2026-06')]]);return purchaseFindings({month:'2026-06',lines:snapshotLines([{version:1,uploaded_on:'2026-07-25',lines:ls}]),claims:claimLedger(by),books:new Map(books.map(b=>[looseKey(b),[b]])),recorded:books,historyFor:m=>claimHistory(by,m,'2026-07-26'),ruleFor:()=>({limit_months:6,checkpoint_months:6}),today:'2026-07-26',clientPin:'P000000009Z',sectionsSeen:['F']}).findings;};
 const claim=run(lines,[mine]);assert.deepEqual(claim.map(f=>[f.rule,f.outcome,f.available]),[['P01','Claim',160]]);
 const missing=run(lines,[]);assert.equal(missing[0].rule,'P03');assert.match(missing[0].action,/customs entry/);
 const unseen=run([],[mine]);assert.equal(unseen[0].rule,'P03');assert.match(unseen[0].action,/customs documents/);
 const {customs_entry,purchase_type,...bare}=lines[0];assert.equal(run([bare],[])[0].rule,'P04','without a customs entry it is still a missing PIN');
 assert.equal(run([{...lines[0],party_pin:'P000000009Z'}],[])[0].rule,'P04','the client\'s own PIN is still wrong');
});
test('the schedules show the customs entry, and eTIMS checks do not ask for an eTIMS invoice',()=>{
 const n=normalizePurchaseUpload(values(),'16%','2026-06-01','2026-06-30').row,row={row_id:'x',dataset:'Purchases',decision:'Eligible',deductible_percentage:100,vat_rate_key:'KE_VAT_STANDARD',normalized:n,route:1,account_code:'10190',period_start:'2026-06-01'};
 const v=vat3Schedules({rows:[row],result:{output:0,eligible_input:160},inputs:{}});assert.deepEqual(v.issues,[]);
 const all=v.sheets.flatMap(([,head,lines])=>lines.filter(l=>l.includes(ENTRY)).map(l=>[head.indexOf('Customs entry number'),l.indexOf(ENTRY),head.length-l.length]));assert.equal(all.length,1);assert.equal(all[0][0],all[0][1]);assert.equal(all[0][2],0);
 assert.deepEqual(notInExport([row,{...row,normalized:{...n,customs_entry:''}}],[],['2026-06']).length,1,'only the line without a customs entry is missing');
 assert.match(whyHeld(row,new Map([['other',{}]])),/customs entry/);assert.match(readLine({sheet:'F',source_row:1,values:values()}).problem,/no eTIMS invoice/);
});
