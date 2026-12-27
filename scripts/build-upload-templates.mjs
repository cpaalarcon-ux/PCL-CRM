// Rebuilds the blank sales and purchases templates under /templates with the same builder the ERP uses for a client's own copy.
// Usage: node scripts/build-upload-templates.mjs [year]. The account codes are read from the current purchases template.
import fs from 'node:fs/promises';import {createRequire} from 'node:module';
import {buildPeriodTemplate} from '../supabase/functions/staff-workspace-v12/period-template-build.mjs';
const require=createRequire(new URL('../supabase/functions/staff-workspace-v6/package.json',import.meta.url)),ExcelJS=require('exceljs');
const year=process.argv[2]||String(new Date().getFullYear()),dir=new URL('../templates/',import.meta.url),months=Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`);
const file=new URL('Purchases_Monthly_Four_Sheet_Template.xlsx',dir),old=new ExcelJS.Workbook();await old.xlsx.load(await fs.readFile(file));
const accounts=[],route={Inventory:1,Expense:2,PPE:3};
old.getWorksheet('ERP account codes').eachRow((r,i)=>{if(i>1&&r.getCell(1).value)accounts.push({code:String(r.getCell(1).value),name:String(r.getCell(2).value),category_code:String(r.getCell(3).value),route:route[r.getCell(4).value]||2});});
await fs.writeFile(file,await buildPeriodTemplate(ExcelJS,{kind:'purchases',months:[months[0]],accounts}));
await fs.writeFile(new URL('Sales_Update_Net_Only_Template.xlsx',dir),await buildPeriodTemplate(ExcelJS,{kind:'sales_net',months}));
await fs.writeFile(new URL('Sales_Multi_Month_Template.xlsx',dir),await buildPeriodTemplate(ExcelJS,{kind:'sales_totals',months}));
console.log(`Templates written for ${year}, ${accounts.length} account codes.`);
