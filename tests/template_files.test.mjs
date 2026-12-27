// Build 2801: every template under Resources is a real, clean file that the matching ERP importer recognises.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import ExcelJS from '../supabase/functions/staff-workspace-v6/node_modules/exceljs/excel.js';
import {readWorkbookSheet} from '../supabase/functions/staff-workspace-v12/workbook-reader.mjs';
import {detectImportProfile,payrollRows} from '../supabase/functions/staff-workspace-v12/import-profiles.mjs';
import {purchaseUploadProfile} from '../supabase/functions/staff-workspace-v12/purchase-upload.mjs';
import {detectTemplate} from '../supabase/functions/staff-workspace-v12/workbook-templates.mjs';
import {readBankInputs,computeBankTotals} from '../supabase/functions/staff-workspace-v12/bank-totals-rules.mjs';
import {buildFormTemplate,CLIENT_FORM_KINDS} from '../supabase/functions/staff-workspace-v12/form-template-build.mjs';
import {TEMPLATE_VERSION} from '../supabase/functions/staff-workspace-v12/period-template-build.mjs';
import {assertReadFirstClient} from '../supabase/functions/staff-workspace-v12/purchase-upload.mjs';
import {headKey,COLUMNS} from '../supabase/functions/staff-workspace-v12/kyc-evidence-batch-rules.mjs';
import {sectorForActivity} from '../supabase/functions/staff-workspace-v12/activity-sectors.ts';
import {TEMPLATES} from '../staff-resources.mjs';
import JSZip from '../supabase/functions/staff-workspace-v6/node_modules/jszip/lib/index.js';
const root=path.resolve(import.meta.dirname,'..'),bytes=async f=>new Uint8Array(await fs.readFile(path.join(root,f)));
const sheetNames=async b=>[...(await (await JSZip.loadAsync(b)).file('xl/workbook.xml').async('string')).matchAll(/<sheet [^>]*?name="([^"]+)"/g)].map(m=>m[1].replace(/&amp;/g,'&'));
const byLabel=l=>TEMPLATES.find(t=>t.label===l).file;
test('every template listed under Resources exists, opens, has a purpose, and holds no client data',async()=>{
 assert.ok(TEMPLATES.length>=10);const areas=new Set(TEMPLATES.map(t=>t.area));for(const a of ['Opening balances','Sales','Purchases','Payroll','Bank','Clients'])assert.ok(areas.has(a),a);
 assert.equal(new Set(TEMPLATES.map(t=>t.file)).size,TEMPLATES.length,'no template is listed twice');
 for(const t of TEMPLATES){
  assert.match(t.file,/^\/(templates\/)?[A-Za-z0-9_]+\.xlsx$/);assert.ok(t.about.length>20,t.label);
  const b=await bytes(t.file),names=await sheetNames(b);assert.ok(names.length>=1,t.file);
  for(const n of names){const {sheet}=await readWorkbookSheet(b,n);for(let r=1;r<=Math.min(sheet.rowCount,700);r++)for(let c=1;c<=sheet.columnCount;c++){const v=sheet.getRow(r).getCell(c).value;if(typeof v==='string')assert.doesNotMatch(v,/\bP\d{9}[A-Z]\b|STEPEX|FICTIONAL|DEMO ONLY|AFRICA REAGE/i,`${t.file} ${n} r${r}c${c} carries sample or client data`);}}
 }
});
test('sales templates are recognised: net only (calculated VAT) and category totals',async()=>{
 const n=(await readWorkbookSheet(await bytes(byLabel('Sales update (net only)')),'Sales Update')).sheet;assert.equal(detectImportProfile(n).id,'SALES-NET-ONLY-v1');
 const c=(await readWorkbookSheet(await bytes(byLabel('Sales category totals (one month)')),'Sales Update')).sheet;assert.equal(detectImportProfile(c).id,'SALES-CATEGORIES-v3');
 const m=(await readWorkbookSheet(await bytes(byLabel('Sales category totals (more than one month)')),'Sales Update')).sheet;assert.equal(detectImportProfile(m).id,'SALES-CATEGORIES-v3');
 assert.equal(m.rowCount-1,48,'twelve months with all four VAT categories each');
});
test('purchase templates: the firm\'s four-sheet layout (16%, 8%, 0%, Exempt) and the older 14-column file still read',async()=>{
 const std=(await readWorkbookSheet(await bytes('/Purchase_Upload_Template.xlsx'),'Purchase Upload')).sheet;assert.equal(purchaseUploadProfile(std,true).id,'PCL-PURCHASES-1');
 const f=byLabel('Purchases (four sheets: 16%, 8%, 0%, Exempt)');assert.equal(f,'/templates/Purchases_Monthly_Four_Sheet_Template.xlsx');
 const names=await sheetNames(await bytes(f));assert.deepEqual(names.slice(0,5),['16%','8%','0%','Exempt','Read first']);
 for(const name of ['16%','8%','0%','Exempt']){
  const s=(await readWorkbookSheet(await bytes(f),name)).sheet,p=purchaseUploadProfile(s,false);
  assert.equal(p.source_layout,true,name);assert.equal(p.header_row,2,name);assert.equal(p.derive_vat,true);
  for(const k of ['routing_code','tb_code'])assert.ok(p.column_map[k]!==undefined,name+' '+k);
 }
 const z=await JSZip.loadAsync(await bytes(f)),wbx=await z.file('xl/workbook.xml').async('string');assert.match(wbx,/ERPRoutingCodes/);
 const d=(await readWorkbookSheet(await bytes(byLabel('Non-eTIMS expenditure (D09)')),'D09 Non-eTIMS Expenditure')).sheet,t=detectTemplate(d);assert.equal(t.kind,'D09');assert.equal(t.blocks[0].header_row,4);
});
test('payroll template: the ERP reads its source and statutory columns, and PIN-less casuals still need their details',async()=>{
 const s=(await readWorkbookSheet(await bytes(byLabel('Monthly payroll')),'Payroll')).sheet,p=detectImportProfile(s);
 assert.equal(p.id,'PAYROLL-BREAKDOWN-v1');for(const k of ['taxable','paye','employee_nssf','employer_nssf','shif','employee_ahl','employer_ahl','employer_nita','resident','employment_type','phone','date_paid'])assert.ok(p.column_map[k],k);
 assert.equal(payrollRows(s,p).rows.length,0,'a blank template has no employees');
});
test('bank templates: the monthly totals workbook is blank, adds itself up, and reads as BANK INPUTS',async()=>{
 const b=await bytes(byLabel('Bank monthly totals and adjustments'));
 assert.deepEqual(await sheetNames(b),['BANK INPUTS','BANK RECONCILIATION','Read first','Lists']);
 const s=(await readWorkbookSheet(b,'BANK INPUTS')).sheet,r=readBankInputs(s);assert.equal(r.recognised,true);assert.deepEqual(r.issues,[]);
 assert.equal(r.adjustments.length,0);assert.equal(r.year,null,'the financial year is entered by the user');
 assert.equal(r.banks.length,5);assert.ok(r.banks.every(x=>x.code&&!x.name));
 assert.match(computeBankTotals(r,{year:2026}).issues.join(' '),/No monthly bank totals/i);
 // Only an account with figures needs a name, and a sixth account may be added.
 const filled=structuredClone(r);filled.months[0].credits=1000;filled.months[0].raw[0]='1000';
 assert.deepEqual(computeBankTotals(filled,{year:2026}).issues,[`Bank register row ${filled.banks[0].row}: enter the bank name for BANK1.`]);
 filled.banks[0].name='Fictional Bank';filled.banks.push({row:14,code:'BANK6',name:'Sixth Bank',last4:'',active:true});filled.months.push({...filled.months[0],row:82,bank:'BANK6'});
 const out=computeBankTotals(filled,{year:2026});assert.deepEqual(out.issues,[]);assert.equal(out.totals.credits,2000);
});
test('client import template: only the sheets the ERP loads, with their headings, and no client in any of them',async()=>{
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(await bytes(byLabel('Client import')));
 assert.deepEqual(wb.worksheets.map(w=>w.name),['Read first','Client Import','Client Details','Contacts','Branches','Industry & Activities','Beneficial Owners','KYC Evidence','Lists']);
 for(const w of wb.worksheets.slice(1,-1)){let filled=0;w.eachRow((row,i)=>{if(i>1)row.eachCell(c=>{if(c.value!==null&&c.value!==''&&c.value!==undefined)filled++;});});assert.equal(filled,0,w.name+' holds data');}
 const heads=n=>wb.getWorksheet(n).getRow(1).values.slice(1);
 for(const h of ['company_name','kra_pin','primary_sector','client_category'])assert.ok(heads('Client Import').includes(h),h);
 for(const h of ['trading_name','legal_entity_type','year_end_month','year_end_day'])assert.ok(heads('Client Details').includes(h),h);
 assert.deepEqual(heads('KYC Evidence').map(headKey),COLUMNS);
 // Every activity offered is one the ERP knows.
 const codes=wb.getWorksheet('Lists').getColumn(2).values.filter(Boolean);assert.deepEqual([...codes].sort(),Object.keys(sectorForActivity).sort());
});
test('every template carries its version, and a client copy is refused for another client',async()=>{
 for(const t of [...TEMPLATES,{file:'/Purchase_Upload_Template.xlsx'}]){
  const g=(await readWorkbookSheet(await bytes(t.file),'Read first')).sheet;let version='';for(let r=1;r<=g.rowCount;r++)if(g.getRow(r).getCell(1).value==='Version')version=String(g.getRow(r).getCell(2).value);assert.equal(version,TEMPLATE_VERSION,t.file);
 }
 for(const kind of CLIENT_FORM_KINDS){
  const b=await buildFormTemplate(ExcelJS,kind,{client:{name:'Fictional Mlima Hardware',pin:'P000000001A'},months:['2027-01']}),list=(await readWorkbookSheet(b,'Read first')).sheets,read=async n=>(await readWorkbookSheet(b,n)).sheet;
  await assertReadFirstClient(list,read,'P000000001A');await assert.rejects(assertReadFirstClient(list,read,'P000000002B'),/made for the client with PIN P000000001A/,kind);
 }
});
