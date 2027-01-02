// The sales and purchases upload templates, built here so the blank files under /templates and the ones downloaded for a client are the same thing.
// For a client, the first row names the client, the KRA PIN and the period; the importer refuses the file for any other client.
export const LIGHT_GREEN='FFE2F0D9',LIGHT_RED='FFF8D7DA',YELLOW='FFFFF2CC',GREEN='FF0B3D2E',GREY='FFF1F5F4';
export const fill=argb=>({type:'pattern',pattern:'solid',fgColor:{argb}});
const MONTHS=['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
export const TEMPLATE_KINDS=['sales_net','sales_totals','purchases'];
// 50100 to 50150 are stock adjustments and cost of sales. They are never the account of a purchase, so the purchase lists leave them out.
export const stockAdjustment=code=>String(code)>='50100'&&String(code)<='50150';
export const TEMPLATE_VERSION='2027.1';
export const SALES_CATEGORIES=['16%','8%','0%','Exempt'];
export function templateMonths(start,end){
 const out=[];let [y,m]=String(start).slice(0,7).split('-').map(Number);const last=String(end).slice(0,7);
 while(out.length<18){const ym=`${y}-${String(m).padStart(2,'0')}`;if(ym>last)break;out.push(ym);m++;if(m>12){m=1;y++;}}
 return out;
}
export const monthLabel=ym=>`${MONTHS[Number(ym.slice(5,7))-1]} ${ym.slice(0,4)}`;
export const periodLabel=months=>months.length===1?monthLabel(months[0]):`${monthLabel(months[0])} TO ${monthLabel(months.at(-1))}`;
const clientLine=(client,months,label='')=>`${client.name} · PIN ${client.pin||'not recorded'} · ${label||periodLabel(months)} · template ${TEMPLATE_VERSION}`;
export const heading=c=>{c.font={name:'Arial',size:10,bold:true,color:{argb:'FFFFFFFF'}};c.fill=fill(GREEN);c.alignment={vertical:'middle',wrapText:true};};
export function readFirst(book,title,rows){
 const s=book.addWorksheet('Read first');s.columns=[{width:26},{width:110}];
 s.addRow([title]).getCell(1).font={name:'Arial',size:13,bold:true};s.addRow([]);
 for(const r of rows){const row=s.addRow(r);row.getCell(1).font={name:'Arial',size:10,bold:true};row.getCell(2).font={name:'Arial',size:10};row.getCell(2).alignment={wrapText:true,vertical:'top'};row.getCell(1).alignment={vertical:'top'};}
}
function salesBook(book,kind,months,client){
 const totals=kind==='sales_totals',heads=['Month','Sales category','Net sales',...(totals?['Output VAT','Gross amount','Credits','Credit notes net','Credit notes VAT']:[])];
 const s=book.addWorksheet('Sales Update');
 if(client){s.addRow([clientLine(client,months)]).getCell(1).font={name:'Arial',size:10,bold:true};}
 const head=s.addRow(heads);head.eachCell(heading);
 for(const ym of months)for(const rate of SALES_CATEGORIES){
  const row=s.addRow([ym,rate]);
  for(let c=1;c<=heads.length;c++){const cell=row.getCell(c);cell.font={name:'Arial',size:10};if(c<3){cell.fill=fill(GREY);cell.numFmt='@';}else{cell.fill=fill(YELLOW);cell.numFmt='#,##0.00';cell.protection={locked:false};}}
 }
 s.columns.forEach((c,i)=>{c.width=i===1?16:i?18:12;});s.views=[{state:'frozen',ySplit:head.number}];
 readFirst(book,totals?'Sales category totals':'Sales update, net sales',[
  ['Use','One row for each month and each VAT category. Fill the yellow cells only. The ERP stores totals; no individual sales invoices are created.'],
  ['No sales','Type Nil in Net sales. A blank cell means nobody has answered yet, so the ERP asks about it. You do not need to delete months: a month outside the period you upload is ignored while it is blank.'],
  ...(totals?[['Amounts','Output VAT must agree with the category rate, and Gross amount must equal Net sales plus Output VAT. Credit notes go in the three credit columns as positive amounts: Credits equals Credit notes net plus Credit notes VAT. Enter 0 where there were none.']]:[['VAT','The ERP calculates VAT from the category rate and marks it as calculated.']]),
  ['8%','Use this row only for supplies taxed at 8% in that month. The ERP checks the rate against the tax rules approved for the date.'],
  ['In the ERP','On Import sales update, choose one month or more than one month, then set the first and last day of the period.'],
  ['Version',TEMPLATE_VERSION]]);
 return s;
}
const PURCHASE_HEADS=['TYPE OF PURCHASE','PIN OF SUPPLIER','NAME OF SUPPLIER','INVOICE DATE','INVOICE NO.','DESCRIPTION OF GDS/SRVS','CUSTOM ENTRY NUMBER','TAXABLE VALUE','VAT AMOUNT','RELV INV NUMBER','RELV INV DATE','ROUTING CODE','T.B CODE','BUYER PIN','CU INVOICE NUMBER'];
const WIDTHS={'NEXUS NOTE':28,'NAME OF SUPPLIER':34,'DESCRIPTION OF GDS/SRVS':34,'INVOICE NO.':22,'CU INVOICE NUMBER':26,'RELV INV NUMBER':20};
const LAST=1002,ROUTE={1:'Inventory',2:'Expense',3:'PPE'};
const colName=n=>String.fromCharCode(64+n);
// accounts: [{code,name,category_code,route}] of the active chart. The two code lists feed the drop-downs.
// filled: {label,sheets:{'16%':[{heading:value}],…}} puts lines on the sheets already, with the two code columns empty or suggested (weekly eTIMS update).
const LEVEL_FILL={High:LIGHT_GREEN,Strong:YELLOW,Check:YELLOW,None:LIGHT_RED},CONFIDENCE={High:'High, reviewed',Strong:'Strong, not reviewed',Check:'Check this line',None:'No suggestion'};
function purchaseBook(book,months,client,accounts,filled=null){
 const suggested=Object.values(filled?.sheets||{}).flat().filter(l=>l._suggestion);
 const last=Math.max(LAST,...Object.values(filled?.sheets||{}).map(r=>r.length+202));
 const codes=[...accounts].filter(a=>a.category_code&&!stockAdjustment(a.code)).sort((a,b)=>String(a.category_code).localeCompare(String(b.category_code))||String(a.code).localeCompare(String(b.code)));
 const groups=[...new Set(codes.map(a=>a.category_code))];
 for(const rate of SALES_CATEGORIES){
  const taxed=rate==='16%'||rate==='8%',heads=PURCHASE_HEADS.filter(h=>taxed||!['VAT AMOUNT','CUSTOM ENTRY NUMBER'].includes(h)).concat(suggested.length?['NEXUS NOTE','NEXUS REF']:[]),s=book.addWorksheet(rate),at=h=>colName(heads.indexOf(h)+1);
  s.addRow([client?clientLine(client,months,filled?.label):'PERIOD (type the month, for example MARCH, or the week, for example WEEK 1 MARCH)']).getCell(1).font={name:'Arial',size:10,bold:true};
  s.addRow(heads).eachCell(heading);s.getRow(2).height=30;
  heads.forEach((h,i)=>{const c=s.getColumn(i+1);c.width=WIDTHS[h]||17;c.numFmt=['TAXABLE VALUE','VAT AMOUNT'].includes(h)?'#,##0.00':h.endsWith('DATE')?'dd/mm/yyyy':'@';});
  const list=(h,formula,prompt)=>s.dataValidations.add(`${at(h)}3:${at(h)}${last}`,{type:'list',allowBlank:true,formulae:[formula],showErrorMessage:true,errorTitle:'Choose from the list',error:prompt});
  list('TYPE OF PURCHASE','"Local,Import"','Choose Local or Import.');
  list('ROUTING CODE','ERPRoutingCodes','Choose a routing code from the list.');
  list('T.B CODE',`INDIRECT("R_"&$${at('ROUTING CODE')}3)`,'Choose the routing code first, then a TB code from the list.');
  for(const line of filled?.sheets?.[rate]||[]){const row=s.addRow(heads.map(h=>{const v=line[h];return v==null||v===''?null:h.endsWith('DATE')?new Date(v+'T00:00:00Z'):v;}));const x=line._suggestion;if(x)heads.forEach((h,i)=>{if(!['ROUTING CODE','T.B CODE','BUYER PIN','CU INVOICE NUMBER'].includes(h))row.getCell(i+1).fill=fill(h==='NEXUS NOTE'?LEVEL_FILL[x.level]:GREY);});for(const h of ['ROUTING CODE','T.B CODE'])row.getCell(heads.indexOf(h)+1).fill=fill(x?LEVEL_FILL[x.level]:YELLOW);}
  s.views=[{state:'frozen',ySplit:2}];
 }
 readFirst(book,'Purchases, four-sheet layout',[
  ...(filled?[['This file','Made by Nexus from the eTIMS export. It holds only the invoices Nexus did not have for this client. '+(suggested.length?'Check the ROUTING CODE and T.B CODE cells, fill the empty ones,':'Fill the yellow ROUTING CODE and T.B CODE cells,')+' correct the description where it helps, and upload the file in the same task. Do not paste other lines into it.']]:[]),
  ...(suggested.length?[['Suggested codes','Green: reviewed history for this supplier. Yellow: strong history nobody has reviewed yet, or a line to check. Red: no suggestion, choose the codes or leave both cells empty to carry the line as an exception. The NEXUS NOTE column says the same in words, and the Mapping suggestions sheet gives the reason for each line. You can change any code. A suggestion is not an approval.'],['After the upload','Nexus compares this file with its own copy. Only the codes and the description may change. Keep the NEXUS REF column. You then confirm the yellow codes you kept: once for each supplier with strong history, and line by line for the rest.']]:[]),
  ['Use','One sheet for each VAT category: 16%, 8%, 0% and Exempt. Fill the sheets that have purchases and leave the others empty. The ERP takes the VAT category from the sheet name.'],
  ['Rows 1 and 2','Row 1 names the client and the period. Row 2 holds the headings: do not change them. Purchases start on row 3.'],
  ['Imports','Choose Import as the type. A foreign supplier has no KRA PIN: leave PIN OF SUPPLIER blank and enter the full CUSTOM ENTRY NUMBER. Without that number the ERP refuses the row.'],
  ['Description','Say what was bought, for example cement or office rent. "eTIMS purchases" says only where the invoice came from.'],
  ['VAT amount','Copy the VAT from the invoice. If you leave it blank, the ERP calculates it from the taxable value and marks it as calculated. A difference of more than KES 0.99 from the category rate is refused.'],
  ['8%','Use the 8% sheet for supplies taxed at 8% on the invoice date, such as fuel. The ERP checks the rate against the tax rules approved for that date.'],
  ['Credit notes','Use a negative taxable value and fill RELV INV NUMBER and RELV INV DATE with the original invoice. Leave both blank for ordinary invoices.'],
  ['Buyer PIN (optional)','The PIN the supplier wrote on the invoice for the buyer. If it is not this client\'s PIN, the ERP refuses the row.'],
  ['CU invoice number (optional)','The control unit invoice number printed on the eTIMS or TIMS invoice. The same number on two different invoices is refused.'],
  ['Routing code and T.B code','Choose the routing code, then the TB code. A pair that matches a Partner-approved mapping maps by itself. Any other pair goes to review, and nothing is posted.'],
  ['Version',TEMPLATE_VERSION]]);
 if(suggested.length){
  const m=book.addWorksheet('Mapping suggestions'),nameOf=new Map(codes.map(a=>[String(a.code),a.name]));
  m.addRow(['For information only. The upload does not read this sheet.']).getCell(1).font={name:'Arial',size:10,bold:true};
  m.addRow(['Reference','VAT category','Supplier','Invoice','Net amount','Suggested routing code','Suggested T.B code','Account name','Confidence','Evidence basis','Reason']).eachCell(heading);
  for(const l of suggested){const x=l._suggestion,row=m.addRow([l['NEXUS REF']||null,x.rate,l['NAME OF SUPPLIER'],l['INVOICE NO.'],l['TAXABLE VALUE'],x.routing||null,x.code||null,x.code?nameOf.get(String(x.code))||null:null,CONFIDENCE[x.level],x.basis||null,x.reason]);row.getCell(9).fill=fill(LEVEL_FILL[x.level]);row.getCell(11).alignment={wrapText:true,vertical:'top'};}
  m.columns=[18,14,34,22,16,14,14,34,20,22,80].map(width=>({width}));m.getColumn(5).numFmt='#,##0.00';m.views=[{state:'frozen',ySplit:2}];
 }
 const s=book.addWorksheet('ERP account codes');s.addRow(['ERP TB item code','Account name','ERP routing code','Mapping route',null,'Routing codes']).eachCell(heading);
 codes.forEach((a,i)=>s.addRow([String(a.code),a.name,a.category_code,ROUTE[Number(a.route)]||'',null,groups[i]||null]));
 s.columns=[{width:18},{width:48},{width:18},{width:16},{width:4},{width:18}];s.views=[{state:'frozen',ySplit:1}];
 const names=book.definedNames;
 names.add(`'ERP account codes'!$F$2:$F$${Math.max(2,groups.length+1)}`,'ERPRoutingCodes');
 for(const g of groups){const first=codes.findIndex(a=>a.category_code===g)+2;names.add(`'ERP account codes'!$A$${first}:$A$${first+codes.filter(a=>a.category_code===g).length-1}`,'R_'+g);}
}
export async function buildPeriodTemplate(ExcelJS,{kind,months,client=null,accounts=[],filled=null}){
 if(!TEMPLATE_KINDS.includes(kind)||!months?.length)throw Error('Choose a template and a period.');
 const book=new ExcelJS.Workbook();book.creator='PCL Nexus';
 if(kind==='purchases')purchaseBook(book,months,client,accounts,filled);
 else{const s=salesBook(book,kind,months,client);await s.protect('',{selectLockedCells:true,selectUnlockedCells:true,formatColumns:true});}
 return new Uint8Array(await book.xlsx.writeBuffer());
}
