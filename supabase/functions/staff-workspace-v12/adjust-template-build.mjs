// The Excel template for monthly adjustments: one row for each accrual, prepayment, loan or other repeating entry.
import {fill,heading,readFirst,YELLOW} from './period-template-build.mjs';
import {TEMPLATES,COLUMNS,SHEET,MAX_PLANS} from './month-adjust-rules.mjs';
export async function buildAdjustTemplate(ExcelJS,{client='',pin='',accounts=[]}){
 const book=new ExcelJS.Workbook(),s=book.addWorksheet(SHEET,{views:[{state:'frozen',ySplit:2}]}),widths=COLUMNS.map(([,,width])=>({width}));s.columns=widths;
 s.addRow([`${client} · PIN ${pin||'not recorded'} · monthly adjustments`]).getCell(1).font={name:'Arial',size:10,bold:true};
 s.addRow(COLUMNS.map(([,label])=>label)).eachCell(heading);
 for(let r=3;r<=MAX_PLANS+2;r++){const row=s.getRow(r);COLUMNS.forEach(([k],i)=>{const c=row.getCell(i+1);c.font={name:'Arial',size:10};c.fill=fill(YELLOW);c.numFmt=k==='amount'?'#,##0.00':k==='yearly_rate'?'0.00':'@';});
  row.getCell(1).dataValidation={type:'list',allowBlank:true,formulae:[`"${TEMPLATES.map(t=>t.key).join(',')}"`]};row.getCell(9).dataValidation={type:'list',allowBlank:true,formulae:['"Yes,No"']};}
 readFirst(book,'Monthly adjustments',[
  ['One row, one entry','Nexus makes the journal every month from the first month to the last month. Leave Last month blank when it goes on until you stop it.'],
  ...TEMPLATES.map(t=>[t.key,`${t.about} Amount: ${t.amount.toLowerCase()}.${t.debit?` Debit ${t.debit} when left blank.`:''}${t.credit?` Credit ${t.credit} when left blank.`:''}`]),
  ['Months','Type year and month, such as 2027-01.'],['Reverse next month','Yes or No. Blank means Yes for accrued expense and accrued income, and No for the others.'],
  ['Evidence','What supports the entry, such as the contract, the policy or the loan statement. At least 10 characters.'],
  ['Checking','Nexus checks every row before it saves. Each month’s journal is still submitted and approved by another person.']]);
 const codes=book.addWorksheet('Accounts');codes.columns=[{width:12},{width:60}];codes.addRow(['Code','Account']).eachCell(heading);for(const a of accounts)codes.addRow([String(a.code),a.name]).eachCell(c=>{c.font={name:'Arial',size:10};});
 return new Uint8Array(await book.xlsx.writeBuffer());
}
