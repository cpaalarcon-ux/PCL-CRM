// Rebuilds every blank upload template with the same builders the ERP uses for a client's own copy.
// Usage: node scripts/build-upload-templates.mjs [year]. The account codes are read from the current purchases template.
import fs from 'node:fs/promises';import {createRequire} from 'node:module';
import {buildPeriodTemplate} from '../supabase/functions/staff-workspace-v12/period-template-build.mjs';
import {PAYROLL_CODES} from '../supabase/functions/staff-workspace-v12/routing-map-rules.mjs';
import {sectorForActivity} from '../supabase/functions/staff-workspace-v12/activity-sectors.ts';
import {buildFormTemplate} from '../supabase/functions/staff-workspace-v12/form-template-build.mjs';
const require=createRequire(new URL('../supabase/functions/staff-workspace-v6/package.json',import.meta.url)),ExcelJS=require('exceljs');
const year=process.argv[2]||String(new Date().getFullYear()),dir=new URL('../templates/',import.meta.url),months=Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`);
const file=new URL('Purchases_Monthly_Four_Sheet_Template.xlsx',dir),old=new ExcelJS.Workbook();await old.xlsx.load(await fs.readFile(file));
const accounts=[],route={Inventory:1,Expense:2,PPE:3};
old.getWorksheet('ERP account codes').eachRow((r,i)=>{if(i>1&&r.getCell(1).value)accounts.push({code:String(r.getCell(1).value),name:String(r.getCell(2).value),category_code:String(r.getCell(3).value),route:route[r.getCell(4).value]||2});});
await fs.writeFile(file,await buildPeriodTemplate(ExcelJS,{kind:'purchases',months:[months[0]],accounts}));
await fs.writeFile(new URL('Sales_Update_Net_Only_Template.xlsx',dir),await buildPeriodTemplate(ExcelJS,{kind:'sales_net',months}));
await fs.writeFile(new URL('Sales_Multi_Month_Template.xlsx',dir),await buildPeriodTemplate(ExcelJS,{kind:'sales_totals',months}));
// The other templates. The opening TB chart is read from the current file, like the purchase codes above.
const root=new URL('../',import.meta.url),opening=new URL('Opening_TB_Upload_Template.xlsx',root),tb=new ExcelJS.Workbook();await tb.xlsx.load(await fs.readFile(opening));
const chart=[];tb.getWorksheet('ERP account codes').eachRow((r,i)=>{if(i>4&&r.getCell(1).value)chart.push({code:String(r.getCell(1).value),name:r.getCell(2).value,category_code:r.getCell(3).value,group:r.getCell(4).value,statement:r.getCell(5).value});});
const payrollCodes=PAYROLL_CODES.map(c=>[c.code,c.label,c.side]);
const activityCodes=Object.keys(sectorForActivity).sort();
const write=async(url,kind,ctx={})=>fs.writeFile(url,await buildFormTemplate(ExcelJS,kind,ctx));
await write(opening,'opening_tb',{accounts:chart});
await write(new URL('Purchase_Upload_Template.xlsx',root),'purchase_single',{accounts});
for(const [name,kind,ctx] of [['Sales_Category_Totals_Template','sales_month'],['Non_eTIMS_Manual_Template','non_etims'],['Payroll_Monthly_Template','payroll'],['Payroll_Routing_Map_Template','payroll_map',{payrollCodes}],['Bank_Statement_Template','bank_statement'],['Bank_Monthly_Totals_Workbook','bank_totals'],['Client_Import_Template','client_import',{activityCodes}]])await write(new URL(name+'.xlsx',dir),kind,ctx);
console.log(`Templates written for ${year}, ${accounts.length} account codes.`);
