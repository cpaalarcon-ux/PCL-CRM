import {excelValue,excelDate,money} from './workspace-rules.mjs';
import {fail} from './validation.mjs';
import {classifyPurchasePair} from './routing-map-rules.mjs';
import {creditDateConflicts,priorPeriodCredit} from './purchase-credit-rules.mjs';

export const purchaseUploadId='PCL-PURCHASES-1';
export const purchaseUploadHeaders=['Type of purchases','Supplier PIN','Supplier name','Invoice date','Invoice number','Description','Customs entry number','Net amount','VAT amount','Gross amount','Original invoice number','Original invoice date','ERP routing code','ERP TB item code'];
export const purchaseUploadLegacyHeaders=purchaseUploadHeaders.slice(0,12);
export const purchaseUploadMap={purchase_type:1,party_pin:2,party:3,date:4,invoice:5,description:6,customs_entry:7,amount:8,vat:9,gross:10,original_invoice:11,original_invoice_date:12,routing_code:13,tb_code:14};
export const purchaseUploadRates=['16%','8%','0%','Exempt'];
export const itaxPurchaseRate='iTax source';
export const purchaseToleranceCents=99;
const clean=v=>String(v??'').trim(),norm=v=>clean(v).replace(/\s+/g,' ').toUpperCase();
export const purchaseReference=value=>clean(value).replace(/^\|/,'');
const cents=value=>Math.round(value*100);
const expectedVat=(net,rate)=>money(net*parseInt(rate,10)/100);
export function itaxPurchaseColumns(titles){
 const fields={party_pin:'seller_pin',party:'seller_name',date:'invoice_date',invoice:'invoice_no',amount:'taxable_amt',vat:'vat_amt',original_invoice:'rel_invoice_no',original_invoice_date:'rel_invoice_dt'};
 const headings=titles.map(v=>clean(v).toLowerCase());
 if(![...Object.values(fields),'cu_serial_no'].every(h=>headings.filter(v=>v===h).length===1))return null;
 return Object.fromEntries(Object.entries(fields).map(([key,h])=>[key,headings.indexOf(h)+1]));
}
// Two optional columns of the four-sheet layout: who the invoice was made out to, and the control unit's own number for it. They are read
// by their headings and never required, so files prepared before they existed read exactly as before.
const extraAliases={buyer_pin:['BUYER PIN','PIN OF BUYER'],cu_invoice:['CU INVOICE NUMBER','CONTROL UNIT INVOICE NUMBER','CU INVOICE NO.','CU INVOICE NO']};
const PIN=/^[A-Z]\d{9}[A-Z]$/;
// A foreign supplier has no KRA PIN. Such an import is identified by its customs entry number instead (Partner, 2 January 2027). A customs entry number is letters and digits; a dash, "N/A" or a zero is not one.
export const customsEntry=v=>{const s=clean(v).toUpperCase().replace(/[^A-Z0-9]/g,'');return s.length>=6&&(s.match(/\d/g)||[]).length>=4?s:'';};
export const importEntry=row=>/^IMPORT(?:S|ED)?$/.test(norm(row?.purchase_type))?customsEntry(row?.customs_entry):'';
export const importWithoutPin=row=>!clean(row?.party_pin)&&!!importEntry(row);
// One import, entered twice: the same customs entry with the same invoice number, or with the same net amount and VAT under another number. Two suppliers that both have a PIN are checked on the PIN, as before.
export const sameImport=(a,b)=>{const entry=importEntry(a);return !!entry&&entry===importEntry(b)&&(importWithoutPin(a)||importWithoutPin(b))&&(norm(purchaseReference(a.invoice))===norm(purchaseReference(b.invoice))||Number(a.amount)===Number(b.amount)&&Number(a.vat||0)===Number(b.vat||0));};
// A description that only repeats where the invoice came from says nothing about what was bought.
export const genericPurchaseDescription=v=>/^(?:E?TIMS|E?TIMS\s*\/\s*E?TIMS)\s+(?:PURCHASES?|SUPPLIERS?)$/.test(norm(v));
const optional=v=>/^(?:n\/?a|not applicable|—|-)$/i.test(clean(v))?'':v;
export const purchaseDate=v=>excelDate(typeof v==='string'&&/^\d{5}(?:\.0+)?$/.test(v.trim())?Number(v):v);
export const purchaseDisplayValues=values=>values.map((v,i)=>{if(![3,11].includes(i))return v;const d=purchaseDate(optional(v));return d?d.slice(8,10)+'/'+d.slice(5,7)+'/'+d.slice(0,4):optional(v);});
export const purchasePendingMatch=row=>Object.fromEntries(['purchase_type','party_pin','party','date','invoice','description','customs_entry','amount','vat','gross','vat_category','return_month'].map(k=>[k,row[k]]));
// The firm's source purchase layout (one layout for every VAT category): TYPE OF PURCHASE, PIN, NAME, INVOICE DATE, INVOICE NO.,
// DESCRIPTION, CUSTOM ENTRY NUMBER, TAXABLE VALUE, RELV INV NUMBER, RELV INV DATE, ROUTING CODE, T.B CODE. It has a title row above the
// headings and no VAT or gross columns. Columns are found by their headings, so the zero-rated and exempt variants (which drop or rename a
// column) read the same way. Missing taxable VAT stays open for review.
export const purchaseSourceLayoutId='PCL-PURCHASES-SOURCE-1';
const sourceAliases={purchase_type:['TYPE OF PURCHASE','TYPE OF SUPPLIER','TYPE'],party_pin:['PIN OF PURCHASER','PIN OF SUPPLIER','PIN OF SUPPLIERR','SUPPLIER PIN'],party:['NAME OF PURCHASER','NAME OF SUPPLIER','NAME OF SUPPLIERR','SUPPLIER NAME'],date:['INVOICE DATE'],invoice:['INVOICE NO.','INVOICE NO','INVOICE NUMBER'],description:['DESCRIPTION OF GDS/SRVS','DESCRIPTION OF GOODS/SERVICES','DESCRIPTION'],customs_entry:['CUSTOM ENTRY NUMBER','CUSTOM ENTRY NO.','CUSTOM ENTRY NO','CUSTOMS ENTRY NUMBER'],amount:['TAXABLE VALUE'],vat:['VAT AMOUNT','VAT AMOUNT (16%)','VAT AMOUNT (8%)'],gross:['GROSS AMOUNT','TOTAL INCLUSIVE OF VAT'],original_invoice:['RELV INV NUMBER'],original_invoice_date:['RELV INV DATE'],routing_code:['ROUTING CODE'],tb_code:['T.B CODE','TB CODE']};
// The VAT rate a line was filed under (its sheet). One supplier invoice can carry lines at 16% and 8% (fuel), and each is a separate line.
export const purchaseLineRate=row=>String(row.source_vat_category||(row.vat_category==='Unconfirmed'?'':row.vat_category)||'').trim();
export const purchaseDifferentRate=(a,b)=>{const x=purchaseLineRate(a),y=purchaseLineRate(b);return !!x&&!!y&&x!==y;};
// One supplier invoice may carry lines at several VAT rates, but only within one VAT period (the client VAT reporting month of the import).
export const purchaseMonthOf=v=>String(v instanceof Date?v.toISOString():v||'').slice(0,7);
export const purchaseSamePeriod=(prior,start)=>!prior._period_start||!start||purchaseMonthOf(prior._period_start)===purchaseMonthOf(start);
export function purchaseSourceLayout(sheet){
 for(let r=1;r<=Math.min(3,sheet.rowCount);r++){
  const titles=Array.from({length:Math.min(sheet.columnCount,20)},(_,j)=>norm(excelValue(sheet.getRow(r).getCell(j+1).value))),cols={};
  for(const [key,names] of Object.entries(sourceAliases)){const hits=titles.map((v,i)=>names.includes(v)?i+1:0).filter(Boolean);if(hits.length===1)cols[key]=hits[0];}
  if(['party_pin','party','date','invoice','amount'].every(k=>cols[k])){
   const extra={};for(const [key,names] of Object.entries(extraAliases)){const hits=titles.map((v,i)=>names.includes(v)?i+1:0).filter(Boolean);if(hits.length===1)extra[key]=hits[0];}
   return {header_row:r,cols,...(Object.keys(extra).length?{extra}:{})};
  }
 }
 return null;
}
// A template downloaded from Nexus names its client's PIN above the headings. Returns the first PIN written there, or ''.
export function templateClientPin(sheet,headerRow){
 for(let r=1;r<headerRow;r++)for(let c=1;c<=Math.min(sheet.columnCount,20);c++){const hit=String(excelValue(sheet.getRow(r).getCell(c).value)??'').toUpperCase().match(/\b[A-Z]\d{9}[A-Z]\b/);if(hit)return hit[0];}
 return '';
}
export function assertTemplateClient(sheet,headerRow,clientPin){
 const pin=templateClientPin(sheet,headerRow),own=clean(clientPin).toUpperCase();
 if(pin&&own&&pin!==own)fail(400,`This template was made for the client with PIN ${pin}, but the selected client is ${own}. Nothing was imported. Choose the right client, or download a template for this one.`);
}
// The templates with headings in row 1 name the client on their "Read first" sheet instead. read(name) returns that worksheet.
export async function assertReadFirstClient(sheets,read,clientPin){
 if(!(sheets||[]).some(s=>String(s?.name??s)==='Read first'&&!s?.unsupported))return;
 const guide=await read('Read first');
 for(let r=1;r<=Math.min(guide.rowCount,40);r++){
  if(clean(excelValue(guide.getRow(r).getCell(1).value))!=='Client')continue;
  const pin=(String(excelValue(guide.getRow(r).getCell(2).value)??'').toUpperCase().match(/PIN ([A-Z]\d{9}[A-Z])\b/)||[])[1],own=clean(clientPin).toUpperCase();
  if(pin&&own&&pin!==own)fail(400,`This template was made for the client with PIN ${pin}, but the selected client is ${own}. Nothing was imported. Choose the right client, or download a template for this one.`);
 }
}
export const purchaseUploadValues=(sheet,i,layout)=>{
 if(!layout)return Array.from({length:14},(_,j)=>excelValue(sheet.getRow(i).getCell(j+1).value));
 const at=k=>layout.cols[k]?excelValue(sheet.getRow(i).getCell(layout.cols[k]).value):'';
 if(layout.itax)return Object.keys(layout.cols).some(k=>clean(at(k)))?['Local',at('party_pin'),at('party'),at('date'),at('invoice'),'iTax purchase','',at('amount'),at('vat'),'',at('original_invoice'),at('original_invoice_date'),'','']:Array(14).fill('');
 return [at('purchase_type'),at('party_pin'),at('party'),at('date'),at('invoice'),at('description'),at('customs_entry'),at('amount'),at('vat'),at('gross'),at('original_invoice'),at('original_invoice_date'),at('routing_code'),at('tb_code')];
};
export function purchaseUploadProfile(sheet,required=false){
 const titles=purchaseUploadValues(sheet,1),matches=titles.filter((v,i)=>norm(v)===norm(purchaseUploadHeaders[i])).length;
 const itax=itaxPurchaseColumns(Array.from({length:sheet.columnCount},(_,i)=>excelValue(sheet.getRow(1).getCell(i+1).value)));
 if(itax)return {recognised:true,id:purchaseUploadId,name:'iTax Income Tax Transactions purchases',dataset:'Purchases',header_row:1,column_map:purchaseUploadMap,fixed_columns:true,version:4,source_layout:true,layout:{cols:itax,itax:true},rates:[itaxPurchaseRate],amounts:'itax'};
 if(matches<6){const layout=purchaseSourceLayout(sheet);if(layout){
  const sheetRate=sheet.name.split(' :: ').at(-1).trim();
  const template=purchaseUploadRates.includes(sheetRate)&&layout.header_row===2;
  return {recognised:true,id:purchaseUploadId,name:'Purchase source layout (net amounts, all VAT categories)',dataset:'Purchases',header_row:layout.header_row,column_map:purchaseUploadMap,fixed_columns:true,version:3,source_layout:true,layout,derive_vat:true,amounts:template?'net-template':true,...(template?{rates:[sheetRate]}:{})};
 }}
 if(!required&&matches<6&&!/^Purchase Upload$/i.test(sheet.name.split(' :: ').at(-1)))return null;
 const legacy=sheet.columnCount<=12&&purchaseUploadLegacyHeaders.every((h,i)=>norm(titles[i])===norm(h));
 if(sheet.columnCount>14)fail(400,'The standard purchase template has 14 columns, A–N. Remove columns after N.');
 const expected=legacy?purchaseUploadLegacyHeaders:purchaseUploadHeaders;
 for(let i=0;i<expected.length;i++)if(norm(titles[i])!==norm(expected[i]))fail(400,`Column ${String.fromCharCode(65+i)} must be "${expected[i]}" in row 1. Download the standard purchase template and do not move columns.`);
 if(!legacy&&sheet.columnCount<14)fail(400,'The standard purchase template needs all 14 columns, A–N. Download the updated template.');
 return {recognised:true,id:purchaseUploadId,name:'Standard purchase upload',dataset:'Purchases',header_row:1,column_map:purchaseUploadMap,fixed_columns:true,version:legacy?1:2};
}
export function purchaseUploadRows(sheet,profile){
 const rows=[],layout=profile?.layout||null;let ignored=0;
 for(let i=(profile?.header_row||1)+1;i<=sheet.rowCount;i++){
  const values=purchaseUploadValues(sheet,i,layout);
  if(!values.slice(0,12).some(v=>clean(v))){ignored++;continue;}
  const extra=layout?.extra?Object.fromEntries(Object.entries(layout.extra).map(([k,c])=>[k,clean(excelValue(sheet.getRow(i).getCell(c).value)).toUpperCase()]).filter(([,v])=>v&&optional(v)!=='')):null;
  rows.push({source_row:i,values,...(extra&&Object.keys(extra).length?{extra}:{})});
 }
 if(rows.length>10000)fail(400,`This file contains ${rows.length.toLocaleString('en-US')} populated purchase rows. The limit is 10,000 per upload. Split the transactions into separate files, each keeping row 1 as the header.`);
 return {rows,ignored,derive_vat:!!layout};
}
export function normalizePurchaseUpload(values,rate,start,end,accounts=[],clientMappings,amounts=false){
 const itax=amounts==='itax',netTemplate=amounts==='net-template';
 if(itax?rate!==itaxPurchaseRate:!purchaseUploadRates.includes(rate))fail(400,'Select the VAT category supported by this source.');
 const raw=Object.fromEntries(purchaseUploadHeaders.map((h,i)=>[`${i+1}: ${h}`,values[i]??'']));
 const missingSourceVat=!clean(values[8]),taxable=['16%','8%'].includes(rate);
 const vatMissing=missingSourceVat&&(itax||taxable&&!netTemplate);
 const calculatedVat=missingSourceVat&&taxable&&netTemplate;
 if(amounts){
  values=[...values];const net=money(values[7]);
  if(calculatedVat&&net!==null)values[8]=expectedVat(net,rate);
  else if(missingSourceVat&&!vatMissing)values[8]=0;
  const vat=money(values[8]);
  if(!clean(values[9])&&net!==null&&vat!==null)values[9]=(Math.round(net*100)+Math.round(vat*100))/100;
 }
 const row={},issues=[],pending=[],rounded=[];
 for(const [key,col] of Object.entries(purchaseUploadMap)){const value=[7,11,12,13,14].includes(col)?optional(values[col-1]??''):values[col-1]??'';row[key]=['amount','vat','gross'].includes(key)?money(value):['date','original_invoice_date'].includes(key)?purchaseDate(value):clean(value);}
 row.party_pin=row.party_pin.toUpperCase();row.invoice=purchaseReference(row.invoice);row.original_invoice=purchaseReference(row.original_invoice);
 row.vat_category=vatMissing||itax?'Unconfirmed':rate;row.source_profile=purchaseUploadId;row.return_month=start;
 row.vat_basis=vatMissing?'VAT amount missing from source':calculatedVat?'Calculated from net and template VAT category':amounts&&missingSourceVat?'Zero VAT from the selected category':'Supplied';
 if(vatMissing&&!itax)row.source_vat_category=rate;
 if(itax){
  row.source_contract='iTax Income Tax Transactions';
  if(row.amount!==null&&row.vat!==null&&row.vat!==0){
   const candidates=['16%','8%'].filter(r=>Math.abs(cents(row.vat)-cents(expectedVat(row.amount,r)))<=purchaseToleranceCents);
   if(candidates.length===1)row.vat_category=candidates[0];
  }
 }
 if(!['LOCAL','IMPORT','IMPORTS','IMPORTED'].includes(norm(row.purchase_type)))issues.push('Column A: choose Local or Import.');
 if(!PIN.test(row.party_pin)&&!importWithoutPin(row))issues.push(row.party_pin||!/^IMPORT/.test(norm(row.purchase_type))?'Column B: enter a valid supplier PIN.':'Column B: the supplier PIN is blank. For an import from a supplier without a KRA PIN, enter the full customs entry number in column G.');
 if(!row.party)issues.push('Column C: supplier name is required.');
 if(!row.date||row.date>end)issues.push('Column D: enter a valid document date no later than the selected period end.');
 for(const [key,col] of [['invoice',5],['original_invoice',11]])if(typeof values[col-1]==='number')issues.push(`Column ${String.fromCharCode(64+col)}: paste invoice references as text to preserve leading zeros.`);
 if(!row.invoice)issues.push('Column E: invoice or credit-note number is required.');
 if(!row.description)issues.push('Column F: purchase description is required.');
 row.routing_code=row.routing_code?String(row.routing_code).trim():'';row.tb_code=row.tb_code?String(row.tb_code).trim():'';
 // A routing code on its own (column M) is a valid key: the client's approved routing map chooses the account. A TB item code on its own is not.
 if(!row.routing_code&&row.tb_code)row.mapping_suggestion_issue='Enter the ERP routing code (M) with the ERP TB item code (N), or leave both blank.';
 else if(row.routing_code&&!row.tb_code){const routingCode=row.routing_code.toUpperCase();if(!/^[A-Z][A-Z0-9_]{1,29}$/.test(routingCode))row.mapping_suggestion_issue='Column M must be a routing code such as EXP01.';else row.routing_code=routingCode;}
 else if(row.routing_code||row.tb_code){
  const routingCode=String(row.routing_code).trim().toUpperCase(),code=String(row.tb_code).trim();
  if(!/^[A-Z][A-Z0-9]{1,9}$/.test(routingCode)||!/^\d{5}$/.test(code))row.mapping_suggestion_issue='Columns M and N must contain an ERP routing category code and a five-digit TB item code.';
  else {const activeAccount=accounts.find(x=>String(x.code)===code&&x.status==='Active'&&!x.is_legacy&&[1,2,3].includes(Number(x.route))),account=activeAccount&&String(activeAccount.category_code||'').toUpperCase()===routingCode?activeAccount:null;
   // M/N are ERP-controlled routing and TB codes. If both match the active
   // master account, keep them as a suggestion for explicit staff confirmation.
   // Client source-account mappings remain a separate control for opening TBs.
   if(account)row.mapping_suggestion={route:Number(account.route),category_code:account.category_code,account_code:account.code,confirmed:false};
   else if(activeAccount)row.mapping_suggestion_issue=`Routing code ${routingCode} does not match ERP TB item code ${code}. This TB account uses routing code ${activeAccount.category_code}; correct column M or N.`;
   else row.mapping_suggestion_issue='The uploaded routing code and TB item code do not match an active ERP account. Select a valid account in the mapping screen.';
  }
 }
 for(const [key,col,index] of [['amount','H',7],['vat','I',8],['gross','J',9]])if(row[key]===null&&!(vatMissing&&key!=='amount'&&!clean(values[index])))issues.push(`Column ${col}: enter a valid ${key==='amount'?'net amount':key+' amount'}. Use an explicit zero where applicable.`);
 if(row.amount===0)issues.push('Column H: net amount cannot be zero.');
 if(row.vat!==null&&['0%','Exempt'].includes(rate)&&row.vat!==0)issues.push('Column I: VAT must be zero for the selected zero-rated or exempt category.');
 if(row.amount!==null&&row.vat!==null&&row.amount*row.vat<0)issues.push('Columns H and I: net and VAT must have the same sign.');
 if(row.amount!==null&&row.vat!==null){
  const expected=(Math.round(row.amount*100)+Math.round(row.vat*100))/100;
  row.calculated_gross=expected;row.gross_difference=row.gross===null?null:(Math.round(row.gross*100)-Math.round(expected*100))/100;
  if(row.gross_difference&&Math.abs(cents(row.gross_difference))>purchaseToleranceCents)issues.push(`Column J: gross ${row.gross.toFixed(2)} differs from net plus VAT ${expected.toFixed(2)} by more than KES 0.99.`);
  else if(row.gross_difference)rounded.push('gross');
  const compareRate=itax?row.vat_category:rate;
  if(['16%','8%'].includes(compareRate)){
   const difference=cents(row.vat)-cents(expectedVat(row.amount,compareRate));
   if(Math.abs(difference)>purchaseToleranceCents)issues.push('Column I: VAT differs from the selected category by more than KES 0.99. Check the source and category.');
   else if(difference){row.vat_difference=difference/100;rounded.push('vat');}
  }
 }
 const credit=row.amount<0;row.document_type=credit?'Credit note':'Invoice';
 if(credit&&!row.original_invoice)pending.push('Column K: original invoice number is missing.');
 if(credit&&!clean(optional(values[11])))pending.push('Column L: original invoice date is missing.');
 else if(clean(optional(values[11]))&&!row.original_invoice_date)issues.push('Column L: enter a valid original invoice date.');
 if(row.original_invoice_date&&row.date&&row.original_invoice_date>row.date)issues.push('Column L: original invoice date cannot be later than the credit-note date.');
 if(!credit&&(row.original_invoice||row.original_invoice_date))issues.push('Columns K and L: leave blank for an ordinary invoice; credit notes use negative amounts.');
 for(const [key,col] of [['amount',7],['vat',8],['gross',9]])if(row[key]!==null&&Math.abs(Number(String(values[col]).replace(/,/g,''))-row[key])>1e-9)rounded.push(key);
 row.rounded_fields=[...new Set(rounded)];
 const line=[row.description,row.customs_entry,row.purchase_type].map(norm).join('|');
 const key=JSON.stringify([norm(row.invoice),norm(row.party_pin)||norm(row.party),line,purchaseLineRate(row)]);
 return {raw,row,issues,pending,key,route:null,category_code:null,narration:row.description||null};
}
// Buyer PIN: an invoice made out to someone else is not this client's purchase. CU number: one number belongs to one supplier invoice.
function checkInvoiceIdentity(rows,clientPin){
 const own=clean(clientPin).toUpperCase(),byCu=new Map();
 for(const n of rows){
  const x=n.extra;if(!x)continue;
  for(const [k,label] of [['buyer_pin','Buyer PIN'],['cu_invoice','CU invoice number']])if(x[k]){n.row[k]=x[k];n.raw[label]=x[k];}
  if(x.buyer_pin&&!PIN.test(x.buyer_pin))n.issues.push('Buyer PIN: enter a valid KRA PIN, or leave it blank.');
  else if(x.buyer_pin&&own&&x.buyer_pin!==own)n.issues.push(`Buyer PIN: this invoice is made out to ${x.buyer_pin}, not to this client (${own}).`);
  if(!x.cu_invoice)continue;
  const invoice=norm(n.row.invoice)+'|'+n.row.party_pin,seen=byCu.get(x.cu_invoice);
  if(seen&&seen!==invoice)n.issues.push('CU invoice number: the same number is already used by a different invoice in this file.');
  else byCu.set(x.cu_invoice,invoice);
 }
}
export function validatedPurchaseRows(records,rate,start,end,accounts=[],clientMappings,amounts=false,priorInvoices=[],clientPin=''){
 const rows=records.map(({source_row,values,extra})=>({source_row,...(extra?{extra}:{}),...normalizePurchaseUpload(values,rate,start,end,accounts,clientMappings,amounts)}));
 checkInvoiceIdentity(rows,clientPin);
 const checked=rows.filter(n=>!n.issues.length);
 const conflicts=creditDateConflicts(checked,[...checked.map(n=>n.row),...priorInvoices]);
 const byRow=new Map(checked.map(n=>[n.source_row,n]));
 for(const conflict of conflicts){
  byRow.get(conflict.row).pending.push(conflict.reason||`Original invoice date ${conflict.recorded_date} conflicts with the matching purchase date(s): ${conflict.invoice_dates.join(', ')}.`);
 }
 return {rows,conflicts};
}
export function purchaseUploadSummary(records,rate,start,end,accounts=[],clientMappings,amounts=false,routingMap=[],priorInvoices=[],clientPin=''){
 const out={source_count:records.length,valid_count:0,rejected_count:0,pending_count:0,missing_vat_count:0,credit_count:0,rounded_count:0,mapping_hint_count:0,mapping_issue_count:0,mapping_issues:[],auto_map_count:0,suggested_count:0,review_count:0,review_rows:[],net:0,vat:0,gross:0,source_totals:{net:0,vat:0,gross:0,complete:true},pending_totals:{net:0,vat:0,gross:0},issues:[],pending_issues:[]};
 const figures={purchases:0,credits:0,adjusted:0};
 const {rows,conflicts}=validatedPurchaseRows(records,rate,start,end,accounts,clientMappings,amounts,priorInvoices,clientPin),prior=[];
 out.unconfirmed_vat_count=0;out.calculated_vat_count=0;out.generic_description_count=0;
 for(const n of rows){const {source_row}=n;if(n.row.amount<0)out.credit_count++;if(n.row.rounded_fields.length)out.rounded_count++;if(n.row.mapping_suggestion)out.mapping_hint_count++;if(n.row.mapping_suggestion_issue){out.mapping_issue_count++;if(out.mapping_issues.length<100)out.mapping_issues.push({row:source_row,reason:n.row.mapping_suggestion_issue});}
  for(const k of ['net','vat','gross']){const amount=n.row[k==='net'?'amount':k];if(amount===null)out.source_totals.complete=false;else out.source_totals[k]+=Math.round(amount*100);}
  if(n.issues.length){out.rejected_count++;if(out.issues.length<100)out.issues.push({row:source_row,reason:n.issues.join(' ')});continue;}
  if(priorPeriodCredit('Purchases',n.row,start))prior.push({row:source_row,invoice:n.row.invoice,original_date:n.row.original_invoice_date});
  const net=Math.round(n.row.amount*100);
  figures[net<0?'credits':'purchases']+=net;
  figures.adjusted+=net;
  // The ERP routing code (M) and TB item code (N) are the only classifier. A pair that exactly matches a Partner-approved mapping for the invoice date maps by itself; a valid pair with no approved
  // mapping is a suggestion for a Partner to approve once; a row with a blank, half-filled or invalid pair is marked Review. Nothing is guessed from the supplier or description, and nothing is posted.
  const found=classifyPurchasePair(n.row,accounts,routingMap);
  if(found.status==='mapped')out.auto_map_count++;
  else if(found.status==='suggested')out.suggested_count++;
  else{out.review_count++;if(out.review_rows.length<100)out.review_rows.push({row:source_row,code:found.code,reason:found.reason});}
  if(n.pending.length){out.pending_count++;if(out.pending_issues.length<100)out.pending_issues.push({row:source_row,invoice:n.row.invoice,reason:n.pending.join(' ')});for(const k of ['net','vat','gross'])out.pending_totals[k]+=Math.round(n.row[k==='net'?'amount':k]*100);continue;}
  out.valid_count++;
  if(genericPurchaseDescription(n.row.description))out.generic_description_count++;
  if(n.row.vat===null)out.missing_vat_count++;
  else if(n.row.vat_category==='Unconfirmed')out.unconfirmed_vat_count++;
  if(n.row.vat_basis==='Calculated from net and template VAT category')out.calculated_vat_count++;
  for(const k of ['net','vat','gross']){const amount=n.row[k==='net'?'amount':k];if(amount!==null)out[k]+=Math.round(amount*100);}
 }
 for(const k of ['net','vat','gross']){out[k]/=100;out.source_totals[k]/=100;out.pending_totals[k]/=100;}
 return {...out,adjusted_purchases:{purchases:figures.purchases/100,credits:figures.credits/100,adjusted:figures.adjusted/100},prior_credit_count:prior.length,prior_credits:prior.slice(0,100),credit_date_conflict_count:conflicts.length,credit_date_conflicts:conflicts.slice(0,100)};
}
export function importRowRange({header,first,last,rowCount,block}){
 if(!Number.isInteger(first)||!Number.isInteger(last))fail(400,'First and last data rows must be whole numbers.');
 if(first<=header)fail(400,`The first data row must be after header row ${header}.`);
 if(last<first)fail(400,'The last data row is before the first data row.');
 if(last>rowCount)fail(400,`The last data row is ${last}, but the selected worksheet ends at row ${rowCount}. Refresh the worksheet preview.`);
 if(block&&(first<block.first_row||last>block.last_row))fail(400,`The selected monthly section covers rows ${block.first_row}–${block.last_row}. Refresh that section before importing.`);
 if(last-first+1>10000)fail(400,`The selected range contains ${last-first+1} rows. Select at most 10,000 rows per upload.`);
 return {first,last};
}
