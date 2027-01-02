// The other upload templates (opening balances, single-sheet purchases, one-month sales, payroll, bank, exceptions, client import), built in one style:
// yellow cells are filled in, grey cells are fixed or calculated, green cells are headings, and "Read first" explains the file and carries its version.
// Headings and their positions are what the importers read, so they never change here. For a client's own copy, "Read first" names the client and the PIN and the importer
// refuses the file for any other client.
import {TEMPLATE_VERSION,stockAdjustment,SALES_CATEGORIES,YELLOW,GREY,fill,heading,readFirst,periodLabel} from './period-template-build.mjs';
import {MONTHS,ADJUSTMENTS} from './bank-totals-rules.mjs';
export const FORM_KINDS=['opening_tb','purchase_single','sales_month','non_etims','payroll','payroll_map','bank_statement','bank_totals','client_import'];
// The ones offered on the client's own download form. A client's own opening TB file comes from the ledger, with its accounts already listed.
export const CLIENT_FORM_KINDS=['non_etims','payroll','bank_statement','bank_totals'];
const MONEY='#,##0.00',DAY='dd/mm/yyyy',TEXT='@';
const font={name:'Arial',size:10};
const colName=n=>{let s='';while(n){s=String.fromCharCode(65+(n-1)%26)+s;n=Math.floor((n-1)/26);}return s;};
// cols: [heading, width, format, {list, prompt, fixed}]. The style sits on the column, so an unused row stays truly empty for the importer.
function dataSheet(book,name,cols,{headerRow=1,last=600,freezeCols=0}={}){
 const s=book.addWorksheet(name);
 cols.forEach(([,width,format=TEXT,o={}],i)=>{const c=s.getColumn(i+1);c.width=width;c.style={font,numFmt:format,fill:fill(o.fixed?GREY:YELLOW)};});
 for(let r=1;r<headerRow;r++)cols.forEach((_,i)=>{const c=s.getRow(r).getCell(i+1);c.fill={type:'pattern',pattern:'none'};c.numFmt='General';});
 cols.forEach(([h],i)=>{const c=s.getRow(headerRow).getCell(i+1);c.numFmt='General';c.value=h;heading(c);});s.getRow(headerRow).height=30;
 cols.forEach(([h,,format,o={}],i)=>{
  const at=`${colName(i+1)}${headerRow+1}:${colName(i+1)}${last}`,add=v=>s.dataValidations.add(at,{allowBlank:true,showErrorMessage:true,...v});
  if(o.fixed)return;
  if(o.list)add({type:'list',formulae:[Array.isArray(o.list)?`"${o.list.join(',')}"`:o.list],errorTitle:'Choose from the list',error:o.prompt||`Choose ${h} from the list.`});
  else if(format===DAY)add({type:'date',operator:'greaterThan',formulae:[36526],errorTitle:'Enter a date',error:'Enter a date as day/month/year.'});
  else if(format===MONEY)add({type:'decimal',operator:'between',formulae:[-999999999999,999999999999],errorTitle:'Enter an amount',error:'Enter a number without KES or spaces.'});
 });
 s.views=[{state:'frozen',ySplit:headerRow,xSplit:freezeCols}];return s;
}
const guide=(book,title,rows,ctx)=>readFirst(book,title,[...rows,
 ...(ctx.client?[['Client',`${ctx.client.name} · PIN ${ctx.client.pin||'not recorded'}`],['Period',ctx.months?.length?periodLabel(ctx.months):'']]:[]),
 ['Colours','Yellow cells are yours to fill. Grey cells are fixed or calculated: leave them. Do not rename, add or move a column.'],['Version',TEMPLATE_VERSION]]);
const BLANK=['Blank cells','Leave a cell blank when there is no value. Do not type N/A.'];

function openingTb(book,ctx){
 const accounts=ctx.accounts||[],last=Math.max(5,accounts.length+4),range=`'ERP account codes'!$A$5:$C$${last}`;
 const s=dataSheet(book,'Opening TB',[['Source account code',20],['Source account name',42],['ERP routing code',18,'General',{fixed:true}],['ERP TB item code',18,TEXT,{list:'ERP_TB_Item_Codes',prompt:'Choose an ERP TB item code from the list.'}],['Debit (KES)',18,MONEY],['Credit (KES)',18,MONEY]],{last:501});
 for(let r=2;r<=501;r++)s.getCell(`C${r}`).value={formula:`IF(D${r}="","",IFERROR(VLOOKUP(D${r},${range},3,FALSE),"CHECK CODE"))`};
 guide(book,'Opening trial balance',[
  ['Use','Enter the closing balances of the year just before, as finally approved. The ERP period supplies the opening date and the client.'],
  ['Source account code and name','Copy both from the prior-year trial balance. Leave the code blank only if the source has none.'],
  ['ERP TB item code','Choose the matching active ERP account code. The ERP routing code fills by itself and is checked against the account.'],
  ['Debit and credit','Enter a positive amount in one column and 0 in the other. Leave totals out. Include any “Difference in Books” row: the ERP checks it but does not post it.'],
  ['Upload evidence','In the ERP, enter the source workbook and the approval reference once, then confirm it is the final approved prior-year trial balance. The ERP keeps each Excel row number.'],
  ['Control','Debits and credits must agree. Clear any “Difference in Books” before approval. The ERP never adds a suspense or balancing amount.'],
  ['Approval','The upload makes a draft. A different Manager or Partner checks and posts it.'],
  ['Blank cells','Do not type N/A. Leave the source account code blank only when the source has no code. Enter 0 in the unused debit or credit side.']],ctx);
 const c=book.addWorksheet('ERP account codes');c.getCell('A1').value='ERP chart of accounts';c.getCell('A1').font={...font,size:13,bold:true};
 c.getCell('A2').value='Choose the ERP TB item code on the Opening TB sheet. The routing code follows from it.';
 ['ERP TB item code','Account name','Routing code','Account group','Statement'].forEach((h,i)=>{const x=c.getRow(4).getCell(i+1);x.value=h;heading(x);});
 accounts.forEach((a,i)=>{c.getRow(i+5).values=[String(a.code),a.name,a.category_code||null,a.group||null,a.statement||null];});
 c.columns.forEach((x,i)=>{x.width=[18,48,18,28,32][i]||14;});c.views=[{state:'frozen',ySplit:4}];
 book.definedNames.add(`'ERP account codes'!$A$5:$A$${last}`,'ERP_TB_Item_Codes');
}
const ROUTE={1:'Inventory',2:'Expense',3:'PPE'};
function purchaseSingle(book,ctx){
 const codes=[...(ctx.accounts||[])].filter(a=>a.category_code&&!stockAdjustment(a.code)).sort((a,b)=>String(a.category_code).localeCompare(String(b.category_code))||String(a.code).localeCompare(String(b.code))),groups=[...new Set(codes.map(a=>a.category_code))];
 dataSheet(book,'Purchase Upload',[['Type of purchases',16,TEXT,{list:['Local','Import']}],['Supplier PIN',16],['Supplier name',34],['Invoice date',14,DAY],['Invoice number',22],['Description',34],['Customs entry number',20],['Net amount',16,MONEY],['VAT amount',16,MONEY],['Gross amount',16,MONEY],['Original invoice number',22],['Original invoice date',16,DAY],['ERP routing code',18,TEXT,{list:'ERPRoutingCodes'}],['ERP TB item code',18,TEXT,{list:'INDIRECT("R_"&$M2)',prompt:'Choose the routing code first, then a TB item code from the list.'}]],{last:501});
 guide(book,'Purchases, one sheet',[
  ['Use','The older single-sheet purchases file, for one VAT category at a time. The four-sheet template under Resources covers all categories in one file.'],
  ['Headings','Keep all 14 standard headers in columns A-N, in the same order. Purchases start on row 2.'],
  ['Type of purchases','Choose Local or Import. For an import from a supplier without a KRA PIN, leave the PIN blank and enter the full customs entry number.'],
  ['Supplier and invoice','Supplier PIN and invoice number are text, so leading zeros stay. Dates are day/month/year.'],
  ['Net, VAT and gross','Copy the amounts on the invoice. Gross must equal net plus VAT. Credit notes are negative.'],
  ['VAT category','Choose 16%, 8%, 0% or Exempt in the ERP when you upload. One upload is one VAT category.'],
  ['Credit notes','Enter the original invoice number and date in columns K and L. If either is missing, the ERP holds the credit note as Pending information.'],
  ['Routing code and TB item code','Choose the ERP routing code in M first, then the ERP TB item code in N. These two codes are the only classifier. A pair that matches a Partner-approved mapping maps by itself. Any other pair, or a blank, is marked Review, and nothing is posted.'],
  ['Size','Up to 10,000 purchase rows in one upload.'],BLANK],ctx);
 const s=book.addWorksheet('ERP account codes');['ERP TB item code','Account name','ERP routing code','Mapping route',null,'Routing codes'].forEach((h,i)=>{if(h){const c=s.getRow(1).getCell(i+1);c.value=h;heading(c);}});
 codes.forEach((a,i)=>{s.getRow(i+2).values=[String(a.code),a.name,a.category_code,ROUTE[Number(a.route)]||'',null,groups[i]||null];});
 s.columns.forEach((c,i)=>{c.width=[18,48,18,16,4,18][i]||12;});s.views=[{state:'frozen',ySplit:1}];
 book.definedNames.add(`'ERP account codes'!$F$2:$F$${Math.max(2,groups.length+1)}`,'ERPRoutingCodes');
 for(const g of groups){const first=codes.findIndex(a=>a.category_code===g)+2;book.definedNames.add(`'ERP account codes'!$A$${first}:$A$${first+codes.filter(a=>a.category_code===g).length-1}`,'R_'+g);}
}
function salesMonth(book,ctx){
 dataSheet(book,'Sales Update',[['Month',12],['Sales category',16,TEXT,{list:SALES_CATEGORIES}],...['Net sales','Output VAT','Gross amount','Credits','Credit notes net','Credit notes VAT'].map(h=>[h,18,MONEY])].map(c=>c[0]==='Net sales'?[c[0],c[1],MONEY,{free:true}]:c),{last:500});
 // Net sales also accepts the word Nil, so it carries no number check.
 const v=book.getWorksheet('Sales Update').dataValidations.model;delete v['C2:C500'];
 guide(book,'Sales category totals, one month',[
  ['Use','Four rows for the month, one for each VAT category. The ERP stores totals; no individual sales invoices are created.'],
  ['Month','Year and month, for example 2027-01.'],
  ['No sales','Type Nil in Net sales. A blank cell means nobody has answered yet, so the ERP asks about it.'],
  ['Amounts','Output VAT must agree with the category rate, and Gross amount must equal Net sales plus Output VAT.'],
  ['Credit notes','Positive amounts in the three credit columns: Credits equals Credit notes net plus Credit notes VAT. Enter 0 where there were none.'],
  ['8%','Use it only for supplies taxed at 8% in that month. The ERP checks the rate against the tax rules approved for the date.'],
  ['Only net sales?','Use the Sales update (net only) template. The ERP then calculates the VAT.']],ctx);
}
const D09_CATEGORIES=['Payroll / wages','Bank charge','Interest','Import','Passenger ticket','Financial-institution fee','Buyer-issued invoice','Final withholding-tax expense','Other supported exception'];
function nonEtims(book,ctx){
 const s=dataSheet(book,'D09 Non-eTIMS Expenditure',[['Month incurred',16],['Payee / supplier',30],['PIN / country',16],['Date',14,DAY],['Document reference',22],['Description',34],['Legal non-eTIMS category',26,TEXT,{list:'NonEtimsCategories'}],['Gross amount',16,MONEY],['Input VAT (not used)',16,MONEY,{fixed:true}],['Legal basis / evidence',34],['Return code',18,TEXT,{list:['01-COGS','02-OPEX','03-PPE','04-BANK','05-PAYROLL','06-CASUAL','07-PROF-WHT','08-IMPORT','09-EXCEPTION']}],['TB code',14],['Tax treatment',26,TEXT,{list:['Allowable subject to evidence','No input VAT','Review / no automatic claim','Non-deductible']}],['Reviewer',18,TEXT,{fixed:true}],['Evidence file / reference',28],['Review status',18,TEXT,{fixed:true}]],{headerRow:4,last:500});
 s.getCell('A1').value='D09 — NON-eTIMS EXPENDITURE & EXCEPTIONS';s.getCell('A1').font={...font,size:13,bold:true};
 s.getCell('A2').value='For supported exceptions only. Every row needs a legal basis and evidence. No VAT applies. Month incurred can be a date or a month name such as JANUARY.';s.getCell('A2').font=font;
 guide(book,'Expenditure without an eTIMS invoice',[
  ['Use','Only for supported exceptions: wages, bank charges, interest, imports, passenger tickets, financial-institution fees, buyer-issued invoices, final withholding tax and other supported exceptions. An ordinary purchase needs an eTIMS invoice and goes in the purchases template.'],
  ['Month incurred','A date, or a month name such as JANUARY or January 2027. A month outside the period you import into is refused.'],
  ['Evidence','Every row needs a legal basis / evidence and an evidence reference. Rows without them are held, not posted.'],
  ['Tax treatment','Choose what the evidence supports. A different Manager or Partner decides the final treatment in the ERP.'],
  ['Input VAT, Reviewer, Review status','Not read from the file. This expenditure carries no VAT, so nothing is claimed, and the review is done in the ERP.'],BLANK],ctx);
 const l=book.addWorksheet('Lists');D09_CATEGORIES.forEach((c,i)=>{l.getCell(`A${i+1}`).value=c;});l.getColumn(1).width=34;l.state='hidden';
 book.definedNames.add(`Lists!$A$1:$A$${D09_CATEGORIES.length}`,'NonEtimsCategories');
}
function payroll(book,ctx){
 dataSheet(book,'Payroll',[['Employee name',28],['KRA PIN',16],['ID number',16],['Residency',15,TEXT,{list:['Resident','Non-Resident']}],['Employment type',16,TEXT,{list:['Permanent','Casual','Contract']}],['Phone number',16],['Date paid',14,DAY],['Days worked',13,MONEY],['Daily rate',13,MONEY],['Expected days',14,MONEY],['Work started',14,DAY],['Work ended',14,DAY],['Casual status',18,TEXT,{list:['True casual','Converted to term']}],...['Basic pay','Allowances','Taxable benefits','Gross pay','Taxable pay (source)','PAYE (source)','NSSF employee','NSSF employer','SHIF employee','Housing levy employee','Housing levy employer','NITA employer','Other deductions','Net pay'].map(h=>[h,15,MONEY])],{last:600,freezeCols:2});
 guide(book,'Monthly payroll',[
  ['Use','One row for each employee for the month. The ERP calculates PAYE, NSSF, SHIF and housing levy itself, and keeps your figures beside its own so that differences show.'],
  ['Gross pay','Cash gross pay for the month: basic pay plus allowances. Do not add a totals row.'],
  ['Employment type','Permanent, Casual or Contract. A blank type is flagged.'],
  ['Casual staff','They need an ID number, a phone number, a date paid, the days worked, the daily rate and the date the work started. Housing levy and NITA always apply, PAYE when the pay is taxable, NSSF and SHIF after 30 calendar days of work in a row or when the work is expected to take 90 days or more. Before that a Manager decides NSSF and SHIF in the ERP.'],
  ['Casual status','Leave it blank and the ERP works it out. Choose Converted to term when you know the work has become a term contract.'],
  ['KRA PIN','Required for permanent and contract staff. PIN, ID and phone numbers are text, so leading zeros stay.'],
  ['Check before you upload','Net pay equals gross pay less PAYE, NSSF, SHIF, housing levy and other deductions of the employee. The employer columns are not deducted from pay.'],
  ['Due date','PAYE and the other payroll returns are due on the 9th of the next month.'],BLANK],ctx);
}
function payrollMap(book,ctx){
 const codes=ctx.payrollCodes||[],last=codes.length+1;
 const s=dataSheet(book,'Payroll routing map',[['Payroll code',24,TEXT,{fixed:true}],['Description',32,TEXT,{fixed:true}],['Direction',12,TEXT,{fixed:true}],['Client TB account code',22],['Client TB account name',34],['Effective from',14,DAY],['Effective to',14,DAY],['Approval status',16,TEXT,{list:['Not proposed','Proposed','Approved','Ended','Withdrawn']}],['Approver',22],['Approval date',14,DAY]],{last,freezeCols:2});
 codes.forEach((c,i)=>c.forEach((v,j)=>{s.getRow(i+2).getCell(j+1).value=v;}));
 guide(book,'Payroll routing map',[
  ['What this is','A worksheet for proposing which of the client\'s accounts each payroll code posts to. The Engagement Manager fills it in and an independent Partner approves.'],
  ['Who fills what','The Engagement Manager proposes the client TB account code and name. The Partner who approves records the status, the approver and the date, here and in the ERP under Settings, Client routing map.'],
  ['Direction','Fixed by the payroll code: Debit for costs, Credit for deductions, liabilities and the bank payment.'],
  ['Effective dates','Effective from is the first date the account applies. Leave Effective to blank unless the mapping ends.'],
  ['Approval','Only a Partner who did not propose a mapping can approve it. Until then the ERP leaves that payroll code unmapped and does not prepare the journal.'],
  ['Nothing guessed','The ERP never fills an account for you. A blank account means the code is not mapped yet.'],
  ['Example (not data)','GROSS_SALARY, Debit, 61000, Salaries and wages, from 01/01/2027, Proposed. The account code is only an illustration: use the client\'s own chart.']],ctx);
}
function bankStatement(book,ctx){
 dataSheet(book,'Bank Statement',[['Date',14,DAY],['Reference',22],['Description',46],['Debit',16,MONEY],['Credit',16,MONEY],['Balance',18,MONEY]],{last:5000});
 guide(book,'Bank statement',[
  ['Use','Paste or type the statement lines, one bank account in a file. A bank\'s own Excel or CSV export also works: you match its columns on screen.'],
  ['Debit and credit','One positive amount in a row: money out in Debit, money in in Credit.'],
  ['Balance','The running balance lets the ERP prove the statement. Enter the opening and closing balances of the statement in the ERP: opening, plus money in, less money out, must equal closing.'],
  ['Period','Cover the whole month, first to last day. Do not leave out lines, and do not add totals.'],BLANK],ctx);
}
export const BANK_TOTAL_ROWS=120;
function bankTotals(book,ctx){
 const s=book.addWorksheet('BANK INPUTS'),W=[14,16,26,22,20,18,24,24,26,28];W.forEach((w,i)=>{s.getColumn(i+1).width=w;});
 const title=(r,v,size=11)=>{const c=s.getCell(`A${r}`);c.value=v;c.font={...font,size,bold:true};};
 const heads=(r,list)=>list.forEach((h,i)=>{const c=s.getRow(r).getCell(i+1);c.value=h;heading(c);});
 const cells=(from,to,formats)=>{for(let r=from;r<=to;r++)formats.forEach((f,i)=>{const c=s.getRow(r).getCell(i+1);c.fill=fill(f===null?GREY:YELLOW);c.font=font;c.numFmt=f||TEXT;});};
 const list=(range,formula,error)=>s.dataValidations.add(range,{type:'list',allowBlank:true,formulae:[formula],showErrorMessage:true,errorTitle:'Choose from the list',error});
 title(1,'BANK INPUTS · MONTHLY TOTALS',13);s.getCell('A2').value='A review working. It proves bank receipts and finance costs month by month; it never posts to the ledger or a tax return.';s.getCell('A2').font=font;
 s.getCell('A4').value='Client / firm';s.getCell('B4').value=ctx.client?.name||null;s.getCell('D4').value='Financial year';s.getCell('E4').value=ctx.months?.length?Number(ctx.months[0].slice(0,4)):null;for(const a of ['B4','E4'])s.getCell(a).fill=fill(YELLOW);
 title(7,'1  Bank accounts (up to 10)');heads(8,['Account code','Bank / account name','Account reference (last 4)','Active?','Currency','Notes']);
 const reg=[9,18],tot=[22,21+BANK_TOTAL_ROWS],adj=[tot[1]+4,tot[1]+303];
 cells(reg[0],reg[1],[TEXT,TEXT,TEXT,TEXT,TEXT,TEXT]);
 for(let i=0;i<5;i++){s.getCell(`A${9+i}`).value='BANK'+(i+1);s.getCell(`D${9+i}`).value='Yes';s.getCell(`E${9+i}`).value='KES';}
 title(20,'2  Monthly totals for each account, from the bank statements');heads(21,['Month','Account code','Bank name (linked)','Gross bank credits (KES)','Bank charges (KES)','Loan interest (KES)','Excise on bank fees (KES)','Other finance costs (KES)','Statement debit total (optional)','Statement ref / notes']);
 cells(tot[0],tot[1],[TEXT,TEXT,null,MONEY,MONEY,MONEY,MONEY,MONEY,MONEY,TEXT]);
 for(let i=0;i<BANK_TOTAL_ROWS;i++){const r=tot[0]+i;if(i<60){s.getCell(`A${r}`).value=MONTHS[Math.floor(i/5)];s.getCell(`B${r}`).value='BANK'+(i%5+1);}s.getCell(`C${r}`).value={formula:`IFERROR(INDEX($B$${reg[0]}:$B$${reg[1]},MATCH(B${r},$A$${reg[0]}:$A$${reg[1]},0))&"","")`};}
 title(adj[0]-2,'3  Adjustments: money in that is not trade income, bounced cheques and corrections');heads(adj[0]-1,['Month','Account code','Date','Bank reference','Narration / source','Direction','Adjustment category','Amount (KES)','Evidence / document','Review status']);
 cells(adj[0],adj[1],[TEXT,TEXT,DAY,TEXT,TEXT,TEXT,TEXT,MONEY,TEXT,null]);
 list(`D${reg[0]}:D${reg[1]}`,'"Yes,No"','Choose Yes or No.');
 for(const [a,b] of [tot,adj]){list(`A${a}:A${b}`,'BankMonths','Choose the month.');list(`B${a}:B${b}`,`$A$${reg[0]}:$A$${reg[1]}`,'Choose an account code from section 1.');}
 list(`F${adj[0]}:F${adj[1]}`,'"Credit,Debit"','Choose Credit or Debit.');list(`G${adj[0]}:G${adj[1]}`,'BankAdjustments','Choose an adjustment category.');
 const q="'BANK INPUTS'!",rg=(col,[a,b])=>`${q}$${col}$${a}:$${col}$${b}`,r=book.addWorksheet('BANK RECONCILIATION');
 r.getCell('A1').value='BANK RECONCILIATION · calculated from BANK INPUTS';r.getCell('A1').font={...font,size:13,bold:true};
 ['Month','Bank credits','Less money in that is not trade','Less bounced cheques','Corrections','Trade receipts','Charges, interest and other finance costs'].forEach((h,i)=>{const c=r.getRow(3).getCell(i+1);c.value=h;heading(c);r.getColumn(i+1).width=i?24:14;});r.getRow(3).height=30;
 const sum=(m,cat,dir)=>`SUMIFS(${rg('H',adj)},${rg('A',adj)},${m},${rg('F',adj)},"${dir}"${cat})`,not=`,${rg('G',adj)},"<>Trade receipt correction (+)"`,is=c=>`,${rg('G',adj)},"${c}"`;
 MONTHS.forEach((m,i)=>{const n=i+4,a=`$A${n}`,row=r.getRow(n);row.getCell(1).value=m;
  [`SUMIFS(${rg('D',tot)},${rg('A',tot)},${a})`,sum(a,not,'Credit'),sum(a,is('Bounced cheque reversal'),'Debit'),`${sum(a,is('Trade receipt correction (+)'),'Credit')}-${sum(a,is('Trade receipt correction (-)'),'Debit')}`,`B${n}-C${n}-D${n}+E${n}`,['E','F','G','H'].map(c=>`SUMIFS(${rg(c,tot)},${rg('A',tot)},${a})`).join('+')].forEach((f,j)=>{const c=row.getCell(j+2);c.value={formula:f};c.numFmt=MONEY;});});
 const t=r.getRow(16);t.getCell(1).value='Total';for(let j=2;j<=7;j++){const c=t.getCell(j),L=colName(j);c.value={formula:`SUM(${L}4:${L}15)`};c.numFmt=MONEY;}
 for(let n=4;n<=16;n++)for(let j=1;j<=7;j++){const c=r.getRow(n).getCell(j);c.fill=fill(GREY);c.font={...font,bold:n===16};}
 r.views=[{state:'frozen',ySplit:3}];
 guide(book,'Bank monthly totals',[
  ['Use','Section 1 lists the bank accounts, section 2 the statement totals of each month, and section 3 only the lines that need explaining. BANK RECONCILIATION adds them up.'],
  ['Bank accounts','Five codes are ready. Type the name beside each one you use and ignore the others. For more accounts, add a code such as BANK6 and use the free rows under section 2.'],
  ['Gross bank credits','The total of the statement\'s credit column for the month. Do not add the opening balance. Enter 0 for a month with no money in; a blank means it is not done yet.'],
  ['Adjustments','Loans, capital, transfers between own accounts, deposits and refunds come off trade receipts. Bounced cheques are debits. Name the evidence for each one.'],
  ['Review only','These totals are a check. They do not post a journal and they do not change a return.'],
  ['Account number','Give the last four digits only.']],ctx);
 const l=book.addWorksheet('Lists');MONTHS.forEach((m,i)=>{l.getCell(`A${i+1}`).value=m;});Object.keys(ADJUSTMENTS).forEach((m,i)=>{l.getCell(`B${i+1}`).value=m;});l.state='hidden';
 book.definedNames.add('Lists!$A$1:$A$12','BankMonths');book.definedNames.add(`Lists!$B$1:$B$${Object.keys(ADJUSTMENTS).length}`,'BankAdjustments');
}
const SECTORS=['Agribusiness','Construction','Education','Energy','Financial Services','Healthcare','Hospitality & Tourism','Information Technology','Legal','Manufacturing','Mining & Quarrying','NGO','Professional Services','Public Sector','Real Estate','SME/Startup','Transport & Logistics','Wholesale & Retail'];
const EVIDENCE_HEADS=['Client name *','KRA PIN','Document type *','Form *','Document reference (number on the document) *','Date on document *','Expiry date','Physical location (cabinet / file) *','Copy type *','Sighted by (staff name) *','Sighted on *','Online source *','Online reference *','Checked by *','Checked on *','Notes'];
function clientImport(book,ctx){
 const yes={list:['Yes','No']},pin=['client_kra_pin',18],name=['client_name',34],last=1500;
 guide(book,'Client import',[
  ['Use','Add many clients at once. Every row is checked first; one mistake stops the whole file and nothing is saved. A Supervisor, Manager or Partner then checks and approves the proposals.'],
  ['1 Client Import','One row for each client: name, KRA PIN, sector and category. This sheet is required.'],
  ['2 Client Details','One row for each client: trading name, kind of entity and year end. The kind of entity is needed for a new client.'],
  ['3 Contacts, Branches, Industry & Activities','Several rows for a client are fine. Mark one branch as primary. Use the client\'s KRA PIN on every row.'],
  ['4 Beneficial Owners','Loaded with Import owners. The shares of each client must add up to 100%. Do not type identity-document numbers.'],
  ['5 KYC Evidence','Loaded with Load KYC evidence by a Manager or Partner: documents seen on paper and checks made online. Scanned files are attached on the client\'s KYC file.'],
  ['Not in this file','Regulators, tax obligations, KYC risk review and engagements are entered on the client\'s own pages.'],
  ['Clients already in the ERP','They are left alone unless you tick “update existing clients”. A blank cell never clears a recorded value.'],
  ['Limits','Up to 200 clients in a file. Keep a completed file in the firm\'s approved folder only.'],BLANK],ctx);
 dataSheet(book,'Client Import',[['company_name',40],['kra_pin',18],['primary_sector',24,TEXT,{list:'ClientSectors'}],['client_category',20,TEXT,{list:['Corporate','Non-Profit','Public Entity','Individual']}]],{last:201});
 dataSheet(book,'Client Details',[['company_name',40],['kra_pin',18],['trading_name',34],['legal_entity_type',22,TEXT,{list:['Limited company','Partnership','Sole proprietor']}],['year_end_month',16,'0'],['year_end_day',14,'0']],{last:201});
 dataSheet(book,'Contacts',[pin,name,['full_name',30],['job_title',24],['email_address',30],['phone_number',18],['role_in_decision',24,TEXT,{list:['Decision Maker','Influencer','Day-to-Day Contact','Billing Contact']}]],{last});
 dataSheet(book,'Branches',[pin,name,['branch_location',20,TEXT,{list:['Nairobi','Bungoma','Kisii','Other']}],['branch_name_or_address',36],['is_primary',12,TEXT,yes],['notes',34]],{last});
 dataSheet(book,'Industry & Activities',[pin,name,['activity_code',20,TEXT,{list:'ClientActivities'}],['activity_name',32],['effective_from',16,DAY],['evidence',36]],{last:201});
 dataSheet(book,'Beneficial Owners',[pin,name,['full_name',30],['identity_reference',24,TEXT,{list:['Director','Shareholder','Director and shareholder','Partner','Sole proprietor','Owner','Trustee','Other controller']}],['owner_kra_pin',18],['ownership_percentage',20,'0.00'],['control_basis',24,TEXT,{list:['Direct ownership','Indirect ownership','Voting rights','Other control']}],['identity_type',16,TEXT,{list:['National ID','Passport','Alien ID']}],['nationality',18],['direct_or_indirect',16,TEXT,{list:['Direct','Indirect']}],['is_pep',12,TEXT,{list:['Yes','No','Unknown']}]],{last});
 const opt={'Form *':{list:['physical','online']},'Copy type *':{list:['Original','Certified copy']}};
 dataSheet(book,'KYC Evidence',EVIDENCE_HEADS.map(h=>[h,/name|reference|location|source|Notes/i.test(h)?28:18,/\bon\b.*\*$|date/i.test(h)&&!/name/i.test(h)?DAY:TEXT,opt[h]||{}]),{last:1200,freezeCols:1});
 const l=book.addWorksheet('Lists');SECTORS.forEach((x,i)=>{l.getCell(`A${i+1}`).value=x;});(ctx.activityCodes||[]).forEach((x,i)=>{l.getCell(`B${i+1}`).value=x;});l.state='hidden';
 book.definedNames.add(`Lists!$A$1:$A$${SECTORS.length}`,'ClientSectors');book.definedNames.add(`Lists!$B$1:$B$${Math.max(1,(ctx.activityCodes||[]).length)}`,'ClientActivities');
}
const BUILD={opening_tb:openingTb,purchase_single:purchaseSingle,sales_month:salesMonth,non_etims:nonEtims,payroll,payroll_map:payrollMap,bank_statement:bankStatement,bank_totals:bankTotals,client_import:clientImport};
export async function buildFormTemplate(ExcelJS,kind,ctx={}){
 if(!FORM_KINDS.includes(kind))throw Error('Choose a template.');
 const book=new ExcelJS.Workbook();book.creator='PCL Nexus';BUILD[kind](book,ctx);
 return new Uint8Array(await book.xlsx.writeBuffer());
}
