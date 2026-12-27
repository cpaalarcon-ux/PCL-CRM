// Release 1, clean data: templates that name their client, Nil against blank, VAT against the category rate, and the purchase check before final reports.
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {buildPeriodTemplate,templateMonths} from '../supabase/functions/staff-workspace-v12/period-template-build.mjs';
import {readWorkbookSheet} from '../supabase/functions/staff-workspace-v12/workbook-reader.mjs';
import {detectImportProfile,salesTotals,salesVatIssue} from '../supabase/functions/staff-workspace-v12/import-profiles.mjs';
import {purchaseUploadProfile,purchaseUploadRows,purchaseUploadSummary,validatedPurchaseRows,assertTemplateClient,templateClientPin,genericPurchaseDescription} from '../supabase/functions/staff-workspace-v12/purchase-upload.mjs';
import {purchaseCheck} from '../supabase/functions/staff-workspace-v12/purchase-check-rules.mjs';
import {reportGate} from '../supabase/functions/staff-workspace-v12/report-gate-rules.mjs';
const require=createRequire(import.meta.url),ExcelJS=require(require.resolve('exceljs',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const PIN='P000000001A',OTHER='P000000002B',client={name:'Example Hardware Ltd',pin:PIN};
const accounts=[{code:'50000',name:'Purchases',category_code:'STOCK',route:1},{code:'61000',name:'Office expense',category_code:'EXP02',route:2},{code:'61010',name:'Stationery',category_code:'EXP02',route:2}];
const sheet=rows=>({name:'Sales Update',rowCount:rows.length,columnCount:Math.max(...rows.map(r=>r.length)),getRow:i=>({getCell:c=>({value:rows[i-1]?.[c-1]??null})})});
const TOTALS=['Month','Sales category','Net sales','Output VAT','Gross amount','Credits','Credit notes net','Credit notes VAT'];
const sales=(rows,start,end)=>{const s=sheet(rows);return salesTotals([{sheet:s,profile:detectImportProfile(s)}],start,end);};
const four=(ym,first)=>[[ym,'16%',...first],...['8%','0%','Exempt'].map(r=>[ym,r,'Nil'])];

test('a template covers every month of the period, across a year end',()=>{
 assert.deepEqual(templateMonths('2026-11-01','2027-02-28'),['2026-11','2026-12','2027-01','2027-02']);
 assert.equal(templateMonths('2026-07-01','2027-06-30').length,12);
});
test('a client sales template is read by the importer and belongs to that client only',async()=>{
 for(const [kind,id] of [['sales_net','SALES-NET-ONLY-v1'],['sales_totals','SALES-CATEGORIES-v3']]){
  const bytes=await buildPeriodTemplate(ExcelJS,{kind,months:['2026-12','2027-01'],client}),s=(await readWorkbookSheet(bytes,'Sales Update')).sheet,p=detectImportProfile(s);
  assert.equal(p.id,id);assert.equal(p.header_row,2);assert.equal(s.rowCount,10);
  assert.equal(templateClientPin(s,p.header_row),PIN);assert.doesNotThrow(()=>assertTemplateClient(s,p.header_row,PIN));
  assert.throws(()=>assertTemplateClient(s,p.header_row,OTHER),/made for the client with PIN P000000001A/);
  const out=salesTotals([{sheet:s,profile:p}],'2026-12-01','2026-12-31');assert.equal(out.issues.length,1);assert.match(out.issues[0],/^2026-12: no figures for 16% \(row 3\)/,'only the month being uploaded is asked about');
 }
});
test('a client purchases template keeps the four sheets, the drop-down lists and the new columns',async()=>{
 const bytes=await buildPeriodTemplate(ExcelJS,{kind:'purchases',months:['2026-10'],client,accounts}),wb=new ExcelJS.Workbook();await wb.xlsx.load(bytes);
 assert.deepEqual(wb.worksheets.map(w=>w.name),['16%','8%','0%','Exempt','Read first','ERP account codes']);
 for(const rate of ['16%','8%','0%','Exempt']){
  const w=wb.getWorksheet(rate);w.addRow([]);const v={'TYPE OF PURCHASE':'Local','PIN OF SUPPLIER':OTHER,'NAME OF SUPPLIER':'Supplier','INVOICE DATE':'2026-10-03','INVOICE NO.':'A1','DESCRIPTION OF GDS/SRVS':'Cement','TAXABLE VALUE':1000,'VAT AMOUNT':rate==='16%'?160:80,'BUYER PIN':PIN,'CU INVOICE NUMBER':'CU/1'};
  w.getRow(2).eachCell((c,i)=>{if(v[c.value]!==undefined)w.getRow(3).getCell(i).value=v[c.value];});
  assert.equal(w.getRow(2).values.includes('VAT AMOUNT'),['16%','8%'].includes(rate));
 }
 const filled=new Uint8Array(await wb.xlsx.writeBuffer());
 for(const rate of ['16%','8%','0%','Exempt']){
  const s=(await readWorkbookSheet(filled,rate)).sheet,p=purchaseUploadProfile(s),data=purchaseUploadRows(s,p);
  assert.equal(p.amounts,'net-template');assert.equal(templateClientPin(s,p.header_row),PIN);assert.equal(data.rows.length,1);assert.deepEqual(data.rows[0].extra,{buyer_pin:PIN,cu_invoice:'CU/1'});
  const {rows}=validatedPurchaseRows(data.rows,rate,'2026-10-01','2026-10-31',[],undefined,p.amounts,[],PIN);assert.deepEqual(rows[0].issues,[],rate);assert.equal(rows[0].row.vat_category,rate);
  if(rate==='16%'){assert.equal(rows[0].row.vat_basis,'Supplied');assert.equal(rows[0].row.vat,160);}
 }
 const names=wb.definedNames.model.map(n=>n.name);for(const n of ['ERPRoutingCodes','R_STOCK','R_EXP02'])assert.ok(names.includes(n),n);
});
test('an invoice made out to another PIN is refused, and a repeated CU number on a different invoice is refused',()=>{
 const base=['Local',OTHER,'Supplier','2026-10-03','A1','Cement','',100,16,116,'','','',''],rec=(row,invoice,extra)=>{const v=[...base];v[4]=invoice;return {source_row:row,values:v,...(extra?{extra}:{})};};
 const run=recs=>validatedPurchaseRows(recs,'16%','2026-10-01','2026-10-31',[],undefined,false,[],PIN).rows;
 assert.match(run([rec(3,'A1',{buyer_pin:OTHER})])[0].issues.join(' '),/made out to P000000002B, not to this client/);
 assert.match(run([rec(3,'A1',{buyer_pin:'12345'})])[0].issues.join(' '),/enter a valid KRA PIN/);
 const twice=run([rec(3,'A1',{cu_invoice:'CU/1'}),rec(4,'A1',{cu_invoice:'CU/1'}),rec(5,'B2',{cu_invoice:'CU/1'})]);
 assert.deepEqual([twice[0].issues,twice[1].issues],[[],[]],'one invoice may have several lines');assert.match(twice[2].issues.join(' '),/already used by a different invoice/);
 const plain=run([rec(3,'A1')])[0];assert.deepEqual(plain.issues,[]);assert.ok(!('buyer_pin' in plain.row)&&!('cu_invoice' in plain.row),'files without the columns are stored as before');
});
test('Nil means no sales, blank is asked about, and blank months outside the period are ignored',()=>{
 const ok=sales([TOTALS,...four('2026-10',[1000,160,1160,0,0,0]),['2026-11','16%']],'2026-10-01','2026-10-31');assert.deepEqual(ok.issues,[]);assert.equal(ok.groups.length,4);assert.equal(ok.groups.find(g=>g.vat_category==='8%').net,0);
 const gap=sales([TOTALS,...four('2026-10',[1000,160,1160,0,0,0]).slice(0,3),['2026-10','Exempt']],'2026-10-01','2026-10-31');assert.equal(gap.issues.length,1);assert.match(gap.issues[0],/2026-10: no figures for Exempt \(row 5\).*type Nil/);
 const empty=sales([TOTALS,['2026-10','16%']],'2026-10-01','2026-10-31');assert.match(empty.issues.join(' '),/no figures for 16%/);
 const zeros=sales([TOTALS,...['16%','8%','0%','Exempt'].map(r=>['2026-10',r,0,0,0,0,0,0])],'2026-10-01','2026-10-31');assert.deepEqual(zeros.issues,[],'files that already use zeros are still accepted');
});
test('sales VAT must agree with the category rate, with room for rounding across many invoices',()=>{
 assert.match(sales([TOTALS,...four('2026-10',[10000,500,10500,0,0,0])],'2026-10-01','2026-10-31').issues.join(' '),/output VAT 500\.00 does not agree with 16%/);
 assert.equal(salesVatIssue(10000,1600,'16%'),'');assert.equal(salesVatIssue(10000,1607.9,'16%'),'');assert.notEqual(salesVatIssue(10000,1609,'16%'),'');
 assert.equal(salesVatIssue(1000,80,'8%'),'','8% on fuel is accepted');assert.equal(salesVatIssue(-1000,-160,'16%'),'');
});
test('descriptions that only name eTIMS are counted, not refused',()=>{
 for(const v of ['ETIMS/TIMS PURCHASES','etims / tims purchases','ETIMS purchase','TIMS SUPPLIERS'])assert.equal(genericPurchaseDescription(v),true,v);
 for(const v of ['Cement','NON ETIMS/TIMS PURCHASES','ETIMS/TIMS purchases - cement',''])assert.equal(genericPurchaseDescription(v),false,v);
 const s=purchaseUploadSummary([{source_row:2,values:['Local',OTHER,'Supplier','2026-10-03','A1','ETIMS/TIMS PURCHASES','',100,16,116,'','','','']}],'16%','2026-10-01','2026-10-31');assert.equal(s.valid_count,1);assert.equal(s.generic_description_count,1);
});
test('a final report waits for unconfirmed VAT and pending credit notes, never for descriptions',()=>{
 const clean=purchaseCheck({unconfirmed:0,no_vat:0,pending:0,generic:12});assert.equal(clean.ok,true);assert.equal(clean.warnings.length,1);
 const bad=purchaseCheck({unconfirmed:643,no_vat:600,pending:27});assert.equal(bad.ok,false);assert.match(bad.detail,/643 purchase lines have unconfirmed VAT \(600 with no VAT amount/);assert.match(bad.detail,/27 credit note/);
 const g=c=>reportGate({purchases:c}).checks.find(x=>x.code==='PURCHASES');assert.equal(g(clean).ok,true);assert.equal(g(bad).ok,false);
});
