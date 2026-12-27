import {qrMatrix,safe,wrap} from './letter-pdf.mjs';
import {formatDay} from './suite-rules.mjs';
import {invoicePaymentSummary} from './invoice-payment-summary.mjs';

const COLORS={white:'#FFFFFF',tint:'#F3F4F6',callout:'#F9FAFB',ink:'#111827',secondary:'#6B7280',footer:'#4B5563',border:'#D1D5DB'};
const money=value=>Number(value||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const hexColor=(rgb,hex)=>rgb(parseInt(hex.slice(1,3),16)/255,parseInt(hex.slice(3,5),16)/255,parseInt(hex.slice(5,7),16)/255);
const safeDate=value=>{try{return value?formatDay(value):'';}catch{return String(value||'');}};
const textValue=value=>String(value??'').trim();
function placeText(page,value,x,y,size,font,color,lib){
 const s=safe(textValue(value));if(!s)return;
 page.drawText(s,{x,y,size,font,color:hexColor(lib.rgb,color)});
}
function placeRight(page,value,rightX,y,size,font,color,lib){
 const s=safe(textValue(value));if(!s)return;
 page.drawText(s,{x:rightX-font.widthOfTextAtSize(s,size),y,size,font,color:hexColor(lib.rgb,color)});
}
function wrapped(value,font,size,width){return wrap(font,size,textValue(value),width).filter(Boolean);}
function historicalServiceDates(description){
 return description.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\s+to\s+(\d{1,2})\/(\d{1,2})\/(\d{4})\b/gi,(range,a,b,y,c,d,z)=>{
  const dayFirst=Number(a)>12||Number(c)>12,monthFirst=Number(b)>12||Number(d)>12;
  if(dayFirst===monthFirst)return range;
  const iso=(x,m,year)=>year+'-'+m.padStart(2,'0')+'-'+x.padStart(2,'0');
  const from=dayFirst?iso(a,b,y):iso(b,a,y),to=dayFirst?iso(c,d,z):iso(d,c,z);
  const valid=value=>{const date=new Date(value+'T00:00:00Z');return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value;};
  return valid(from)&&valid(to)&&from<=to?formatDay(from)+' to '+formatDay(to):range;
 });
}
function historicalDescription(value){
 return historicalServiceDates(String(value||'')
  .replace(/\b(?:historical copy|system[- ]generated|balance at import|(?:copy of the )?previous[- ]system record)\b/gi,'')
  .replace(/\bbalance\s+b\s*\/\s*f\b/gi,'')
  .replace(/\btax compilation\s+(?:and|&)\s+compliance(?: services)?\b|\btax comp\b\.?(?![\w])/gi,'Tax Compilation & Compliance Services')
  .split(/\r?\n/).map(line=>line.trim().replace(/^[\s:|–—-]+|[\s:|–—-]+$/g,''))
  .filter(Boolean).join('\n'));
}
function wrappedHeight(value,font,size,width,leading=11){return wrapped(value,font,size,width).length*leading;}
function drawWrapped(page,value,x,y,width,size,font,color,lib,leading=11){
 const lines=wrapped(value,font,size,width);
 lines.forEach((line,index)=>placeText(page,line,x,y-index*leading,size,font,color,lib));
 return y-lines.length*leading;
}
function filePart(value){
 return textValue(value).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,80)||'CLIENT';
}
function fileName(kind,number,client,from,to){
 // Keep legal invoice references untouched; only the Windows-safe download name changes.
 if(kind==='INVOICE'){
  const ref=filePart(number).replace(/_/g,'-');
  const name=textValue(client).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9 -]+/g,' ').replace(/\s+/g,' ').trim().slice(0,80).trim()||'CLIENT';
  return ref+'-'+name+'.pdf';
 }
 const base=kind==='STATEMENT'?'STATEMENT_'+filePart(client)+'_'+filePart(from)+'_'+filePart(to):filePart(number)+'_'+filePart(client);
 return base.replace(/_+/g,'_')+'.pdf';
}
async function embedLogo(doc,logo){
 if(!logo?.bytes?.length)return null;
 try{return logo.mime_type==='image/png'?await doc.embedPng(logo.bytes):await doc.embedJpg(logo.bytes);}catch{return null;}
}
function issuerPaymentText(firm,terms){
 const parts=[];
 if(firm?.payment_instructions)parts.push(String(firm.payment_instructions).trim());
 if(firm?.bank_details)parts.push('Bank details: '+String(firm.bank_details).trim());
 if(firm?.bank_name||firm?.bank_account_name||firm?.bank_account_number){
  const bank=[firm.bank_name,firm.bank_branch,firm.bank_account_name?'Account name: '+firm.bank_account_name:'',firm.bank_account_number?'Account no.: '+firm.bank_account_number:'',firm.bank_swift?'SWIFT: '+firm.bank_swift:''].filter(Boolean).join(' | ');
  if(bank&&!parts.some(part=>part.includes(bank)))parts.push(bank);
 }
 if(firm?.mpesa_paybill||firm?.mpesa_till||firm?.mpesa_account){
  parts.push(['M-PESA',firm.mpesa_paybill?'Paybill: '+firm.mpesa_paybill:'',firm.mpesa_till?'Till: '+firm.mpesa_till:'',firm.mpesa_account?'Account no.: '+firm.mpesa_account:''].filter(Boolean).join(' | '));
 }
 if(terms||firm?.payment_terms)parts.push('Terms: '+String(terms||firm.payment_terms).trim());
 return parts.filter(Boolean);
}
function drawHeader(page,profile,lib){
 const {W,H,M,CW,font,bold}=profile;
 const ink=hexColor(lib.rgb,COLORS.ink),secondary=hexColor(lib.rgb,COLORS.secondary);
 page.drawRectangle({x:0,y:H-3,width:W,height:3,color:ink});
 const firm=profile.firm||{},logo=profile.logo,issuer=firm.legal_name||profile.issuerLabel||'PCL NEXUS';
 const acl=firm.firm_code?firm.firm_code==='ACL':/^ALARCON CONSULTANTS (LTD\.?|LIMITED)$/i.test(issuer.trim());
 // The ACL invoice logo includes the legal name. Keep a text fallback if embedding fails.
 const wordmark=profile.title==='INVOICE'&&acl&&logo;
 if(logo){
  const scale=wordmark?Math.min((CW-205)/logo.width,67.5/logo.height):Math.min(60/logo.width,46/logo.height,1);
  page.drawImage(logo,{x:M,y:wordmark?H-12-logo.height*scale:H-58,width:logo.width*scale,height:logo.height*scale});
 }
 const nameX=logo&&!wordmark?M+70:M,nameWidth=logo&&!wordmark?CW-285:CW-205;
 const nameLines=wordmark?[]:wrapped(issuer,bold,11.5,Math.max(120,nameWidth));
 nameLines.slice(0,2).forEach((line,index)=>placeText(page,line,nameX,H-27-index*13,11.5,bold,COLORS.ink,lib));
 let leftY=wordmark?H-94:H-(logo?56:48)-nameLines.slice(0,2).length*13;
 const pin=firm.kra_pin?'KRA PIN: '+firm.kra_pin:'';
 if(pin){placeText(page,pin,nameX,leftY,8.5,bold,COLORS.secondary,lib);leftY-=12;}
 const address=firm.physical_address||firm.postal_address||firm.po_box||'';
 const contact=[firm.phone?'TEL: '+firm.phone:'',firm.email?'EMAIL: '+firm.email:''].filter(Boolean).join(' | ');
 const leftWidth=Math.max(130,nameWidth);
 const addressLines=wrapped(address,font,8.2,leftWidth).slice(0,2);
 addressLines.forEach((line,index)=>placeText(page,line,nameX,leftY-index*10,8.2,font,COLORS.secondary,lib));
 leftY-=addressLines.length*10;
 if(contact)drawWrapped(page,contact,nameX,leftY,leftWidth,8.2,font,COLORS.secondary,lib,10);
 const rightX=W-M-200;
 const titleLines=wrapped(profile.title,bold,profile.titleSize||20,200).slice(0,2);
 titleLines.forEach((line,index)=>placeText(page,line,rightX,H-32-index*22,profile.titleSize||20,bold,COLORS.ink,lib));
 let metaY=H-73-titleLines.length*4;
 for(const item of profile.meta||[]){
  if(!item?.[1])continue;
  placeText(page,String(item[0]).toUpperCase(),rightX,metaY,8.5,bold,COLORS.secondary,lib);
  placeText(page,item[1],rightX,metaY-13,10.5,font,COLORS.ink,lib);
  metaY-=31;
 }
 page.drawLine({start:{x:M,y:H-167},end:{x:W-M,y:H-167},thickness:1,color:hexColor(lib.rgb,COLORS.border)});
}
function drawClient(page,client,y,profile,lib){
 const {M,W,font,bold}=profile;
 placeText(page,'BILL TO',M,y,8.5,bold,COLORS.secondary,lib);
 placeText(page,client?.name||client?.company_name||'',M,y-17,11.5,bold,COLORS.ink,lib);
 const pin=client?.pin||client?.kra_pin||'';
 if(pin){
  placeText(page,'CLIENT KRA PIN',M+300,y,8.5,bold,COLORS.secondary,lib);
  placeText(page,pin,M+300,y-17,10.5,font,COLORS.ink,lib);
 }
 let next=y-34;
 const extra=[client?.address,client?.attention].filter(Boolean);
 for(const line of extra){next=drawWrapped(page,line,M,next,W-2*M,8.5,font,COLORS.ink,lib,10)-2;}
 return Math.min(next,y-42);
}
function drawFooter(pages,profile,lib,closing){
 const {W,M,font,bold}=profile,company=profile.firm?.legal_name||profile.issuerLabel||'PCL NEXUS';
 const details=[profile.firm?.postal_address||profile.firm?.physical_address||profile.firm?.po_box,profile.firm?.phone?'TEL: '+profile.firm.phone:'',profile.firm?.email?'EMAIL: '+profile.firm.email:''].filter(Boolean).join(' | ');
 pages.forEach((page,index)=>{
  if(index===pages.length-1&&closing)placeText(page,closing,M,73,8.5,font,COLORS.footer,lib);
  page.drawLine({start:{x:M,y:63},end:{x:W-M,y:63},thickness:1,color:hexColor(lib.rgb,COLORS.border)});
  const line1=(profile.title==='INVOICE'?details:company+' | '+details).toUpperCase();
  drawWrapped(page,line1,M,50,W-2*M-55,7.1,font,COLORS.footer,lib,9);
  if(pages.length>1)(profile.title==='INVOICE'?placeText:placeRight)(page,'Page '+(index+1)+' of '+pages.length,profile.title==='INVOICE'?M:W-M,22,7.2,font,COLORS.footer,lib);
 });
}
function setDocumentInfo(doc,title,firm,when){
 doc.setTitle(safe(title));doc.setAuthor(safe(firm?.legal_name||'PCL Nexus'));doc.setCreator('PCL Nexus');doc.setProducer('PCL Nexus');
 const date=new Date(String(when||'').slice(0,10)+'T00:00:00Z');
 if(Number.isFinite(date.valueOf())){doc.setCreationDate(date);doc.setModificationDate(date);}
}
// Use a shared left edge for invoice amounts and totals.
function invoiceAmount(page,value,y,font,profile,lib){
 const size=Math.min(9.2,90/font.widthOfTextAtSize(value,1));
 placeText(page,value,profile.W-profile.M-98,y,size,font,COLORS.ink,lib);
}
function drawTableHeader(page,y,profile,lib){
 const {M,CW,font,bold}=profile,widths=[122,CW-242,120],xs=[M,M+122,M+CW-120],h=34;
 page.drawRectangle({x:M,y:y-h,width:CW,height:h,color:hexColor(lib.rgb,COLORS.tint)});
 page.drawLine({start:{x:M,y},end:{x:M+CW,y},thickness:1.5,color:hexColor(lib.rgb,COLORS.ink)});
 page.drawLine({start:{x:M,y:y-h},end:{x:M+CW,y:y-h},thickness:1.5,color:hexColor(lib.rgb,COLORS.ink)});
 drawWrapped(page,'ENGAGEMENT WORKSTREAM',xs[0]+6,y-13,widths[0]-12,7.8,bold,COLORS.ink,lib,9);
 drawWrapped(page,'SCOPE OF PROFESSIONAL SERVICES',xs[1]+6,y-13,widths[1]-12,7.8,bold,COLORS.ink,lib,9);
 const amountLines=wrapped('AMOUNT (KES - VAT EXCL.)',bold,7.4,profile.title==='INVOICE'?90:widths[2]-10);
 amountLines.forEach((line,index)=>(profile.title==='INVOICE'?placeText:placeRight)(page,line,profile.title==='INVOICE'?xs[2]+22:xs[2]+widths[2]-6,y-13-index*9,7.4,bold,COLORS.ink,lib));
 return y-h;
}
function drawTableRow(page,item,y,profile,lib){
 const {M,CW,font,bold}=profile,widths=[122,CW-242,120],xs=[M,M+122,M+CW-120];
 const work=wrapped(item.workstream,bold,9.2,widths[0]-12);
 const scope=wrapped(item.scope,font,9.2,widths[1]-12);
 const lines=Math.max(1,work.length,scope.length);
 const h=Math.max(25,lines*12+12);
 page.drawLine({start:{x:M,y:y-h},end:{x:M+CW,y:y-h},thickness:.65,color:hexColor(lib.rgb,COLORS.border)});
 work.forEach((line,index)=>placeText(page,line,xs[0]+6,y-14-index*12,9.2,bold,COLORS.ink,lib));
 scope.forEach((line,index)=>placeText(page,line,xs[1]+6,y-14-index*12,9.2,font,COLORS.ink,lib));
 if(profile.title==='INVOICE')invoiceAmount(page,money(item.amount),y-14,font,profile,lib);
 else placeRight(page,money(item.amount),xs[2]+widths[2]-7,y-14,9.2,font,COLORS.ink,lib);
 return y-h;
}
function drawSummary(page,rows,x,topY,width,profile,lib,finalLabel){
 const {font,bold}=profile,rowH=24,height=rows.length*rowH;
 let y=topY;
 rows.forEach((row,index)=>{
  const bottom=y-rowH,last=index===rows.length-1;
  if(last)page.drawRectangle({x,y:bottom,width,height:rowH,color:hexColor(lib.rgb,COLORS.tint)});
  page.drawLine({start:{x,y},end:{x:x+width,y},thickness:last?2:0.5,color:hexColor(lib.rgb,last?COLORS.ink:COLORS.border)});
  placeText(page,row[0],x+8,y-16,9.2,row[2]?bold:font,COLORS.ink,lib);
  if(profile.title==='INVOICE')invoiceAmount(page,row[1],y-16,row[2]?bold:font,profile,lib);
  else placeRight(page,row[1],x+width-8,y-16,9.2,row[2]?bold:font,COLORS.ink,lib);
  y=bottom;
 });
 page.drawLine({start:{x,y},end:{x:x+width,y},thickness:.5,color:hexColor(lib.rgb,COLORS.border)});
 return height;
}
function drawPaymentCard(page,all,topY,x,width,profile,lib,continued=false){
 const {font,bold}=profile;
 if(!all.length)return 0;
 const h=Math.max(110,42+all.length*11);
 page.drawRectangle({x,y:topY-h,width,height:h,color:hexColor(lib.rgb,COLORS.callout)});
 page.drawRectangle({x,y:topY-h,width:3,height:h,color:hexColor(lib.rgb,COLORS.ink)});
 placeText(page,continued?'PAYMENT INSTRUCTIONS (CONTINUED)':'PAYMENT INSTRUCTIONS',x+12,topY-20,8.5,bold,COLORS.secondary,lib);
 all.forEach((line,index)=>placeText(page,line,x+12,topY-38-index*11,8.5,font,COLORS.ink,lib));
 return h;
}
function wrapQr(page,url,x,topY,maxSize,lib){
 if(!url)return 0;
 try{
  const matrix=qrMatrix(url),cell=Math.min(maxSize/matrix.length,2.2),size=matrix.length*cell;
  matrix.forEach((row,r)=>row.forEach((dark,c)=>{if(dark)page.drawRectangle({x:x+c*cell,y:topY-size+(matrix.length-1-r)*cell,width:cell,height:cell,color:hexColor(lib.rgb,COLORS.ink)});}));
  return size;
 }catch{return 0;}
}
function profileBase(doc,lib,opts){
 const W=595.28,H=841.89,M=36,CW=W-2*M,font=doc.__font,bold=doc.__bold;
 return {doc,lib,W,H,M,CW,font,bold,firm:opts.firm||null,logo:opts.logo||null,title:opts.title||'',titleSize:opts.titleSize||20,meta:opts.meta||[],issuerLabel:opts.issuerLabel||''};
}
async function documentFonts(lib,title,firm,when){
 const doc=await lib.PDFDocument.create(),font=await doc.embedFont(lib.StandardFonts.Helvetica),bold=await doc.embedFont(lib.StandardFonts.HelveticaBold);
 doc.__font=font;doc.__bold=bold;setDocumentInfo(doc,title,firm,when);return {doc,font,bold};
}
function firstPage(profile,pages){
 const page=profile.doc.addPage([profile.W,profile.H]);pages.push(page);drawHeader(page,profile,profile.lib);return page;
}
function nextPage(profile,pages){
 const page=profile.doc.addPage([profile.W,profile.H]);pages.push(page);drawHeader(page,profile,profile.lib);return page;
}
function pdfName(kind,number,client,from,to){return fileName(kind,number,client,from,to);}

export async function executiveInvoicePdf(d,lib){
 const i=d.invoice||{},credit=d.credit||null,firm=d.firm||{},client=d.client||{},name=client.name||client.company_name||'Client';
 const title=credit?'CREDIT NOTE':'INVOICE',number=i.invoice_number||'DRAFT',invoiceTotals=invoicePaymentSummary(i,!!d.historical);
 const {doc,font,bold}=await documentFonts(lib,title+' '+number,firm,i.invoice_date),logo=await embedLogo(doc,d.logo);
 const profile=profileBase(doc,lib,{firm,logo,title,meta:[[credit?'CREDIT NOTE NO.':'INVOICE NO.',number],[credit?'CREDIT NOTE DATE':'INVOICE DATE',safeDate(i.invoice_date)],[credit?'ORIGINAL INVOICE':'DUE DATE',credit?(credit.against||''):(i.due_date?safeDate(i.due_date):'')]]});
 const pages=[];let page=firstPage(profile,pages),y=drawClient(page,client,profile.H-184,profile,lib)-9;
 const startTable=()=>{y=drawTableHeader(page,y,profile,lib);};
 startTable();
 const lines=Array.isArray(i.lines)?i.lines:[];
 for(const line of lines){
  let scope=String(line.description||'Professional services');
  if(d.historical)scope=historicalDescription(scope);
  if(line.line_type==='Disbursement')scope+=' (disbursement, no VAT)';
  if(line.quantity!=null&&Number(line.quantity)!==1&&line.unit_price!=null)scope+=' ('+line.quantity+' x KES '+money(line.unit_price)+(line.includes_vat?' incl. VAT':'')+')';
  if(line.milestone)scope+=' | '+line.milestone;
  const rawAmount=line.net!=null?line.net:(line.total!=null?line.total:(Number(line.quantity||1)*Number(line.unit_price||0)));
  const item={workstream:line.engagement_workstream||line.workstream||d.service_name||'Professional services',scope,amount:Number(rawAmount||0)};
  const rowHeight=Math.max(25,Math.max(wrapped(item.workstream,bold,9.2,110).length,wrapped(item.scope,font,9.2,profile.CW-254).length)*12+12);
  if(y-rowHeight<106){page=nextPage(profile,pages);y=profile.H-184;startTable();}
  y=drawTableRow(page,item,y,profile,lib);
 }
 if(!lines.length){
  if(y-36<106){page=nextPage(profile,pages);y=profile.H-184;startTable();}
  y=drawTableRow(page,{workstream:d.service_name||'Professional services',scope:i.description||'No line item details provided',amount:invoiceTotals.net},y,profile,lib);
 }
 y-=13;
 const summaryWidth=credit?264:288,summaryX=profile.W-profile.M-summaryWidth,cardX=profile.M,cardWidth=credit?242:218;
 // Historic imports can mix taxable and non-taxable lines without a per-line VAT breakdown.
 // Preserve the posted amount and only label a uniform rate when the figures support it.
 const vatLabel=invoiceTotals.net>0 && !lines.some(line=>line.line_type==='Disbursement') &&
  Math.round(invoiceTotals.net*16)===Math.round(invoiceTotals.vat*100) ? 'VAT (16%)' : 'VAT (as recorded)';
 const summaryRows=credit?
  [['Original Invoice',credit.against||'-',false],['Subtotal (VAT Exclusive)',money(invoiceTotals.net)+' KES',false],[vatLabel,money(invoiceTotals.vat)+' KES',false],['Total Credit Note Amount',money(invoiceTotals.total)+' KES',true]]:
  [['Subtotal (VAT Exclusive)',money(invoiceTotals.net)+' KES',false],[vatLabel,money(invoiceTotals.vat)+' KES',false],['Total Invoice Amount (VAT Inclusive)',money(invoiceTotals.total)+' KES',true],['Less: Payments / Credits Applied',money(invoiceTotals.paid+invoiceTotals.credited)+' KES',false],
   ...(invoiceTotals.withheld>0?[['Less: Tax withheld',money(invoiceTotals.withheld)+' KES',false]]:[]),
   ...(invoiceTotals.writtenOff>0?[['Less: Write-offs',money(invoiceTotals.writtenOff)+' KES',false]]:[]),
   ['Current Invoice Balance',money(invoiceTotals.currentDue)+' KES',true],
   ['Previous Outstanding Balance',invoiceTotals.previousDue==null?'Review required':money(invoiceTotals.previousDue)+' KES',false],
   ...(invoiceTotals.totalDue==null?[]:[['Total Amount Payable',money(invoiceTotals.totalDue)+' KES',true]])];
 const instructions=issuerPaymentText(firm,i.payment_terms),cardLines=instructions.flatMap(line=>wrapped(line,font,8.5,cardWidth-22));
 const signatory=firm.invoice_signatory_name||firm.signatory_name||'';
 const signatoryLines=signatory?wrapped('Authorised signatory: '+signatory,font,8.5,cardWidth-22):[];
 const balanceNote=credit?'':invoiceTotals.reason|| (i.balance_as_of?'Balances as at '+safeDate(i.balance_as_of)+'. Earlier invoices only; later invoices are excluded.':'Previous balance excludes later invoices.');
 const noteHeight=balanceNote?wrappedHeight(balanceNote,font,8.2,profile.CW,11)+10:0;
 const remaining=[...cardLines,...signatoryLines],summaryHeight=summaryRows.length*24;
 const maxLines=Math.floor((profile.H-184-105-42)/11);
 const cardHeight=remaining.length?Math.max(110,42+Math.min(remaining.length,maxLines)*11):0;
 if(y-Math.max(cardHeight,summaryHeight)-noteHeight<105){page=nextPage(profile,pages);y=profile.H-184;}
 if(remaining.length)drawPaymentCard(page,remaining.splice(0,maxLines),y,cardX,cardWidth,profile,lib);
 drawSummary(page,summaryRows,summaryX,y,summaryWidth,profile,lib,'Total Amount Payable');
 y-=Math.max(cardHeight,summaryHeight)+15;
 if(balanceNote){if(y-noteHeight<105){page=nextPage(profile,pages);y=profile.H-184;}
  y=drawWrapped(page,balanceNote,profile.M,y,profile.CW,8.2,font,COLORS.secondary,lib,11)-8;
 }
 while(remaining.length){
  page=nextPage(profile,pages);y=profile.H-184;
  y-=drawPaymentCard(page,remaining.splice(0,maxLines),y,cardX,cardWidth,profile,lib,true)+15;
 }
 if(d.etims?.etims_invoice_no){
  if(y<148){page=nextPage(profile,pages);y=profile.H-186;}
  const etimsLabel='eTIMS '+(credit?'credit note':'invoice')+' no: '+d.etims.etims_invoice_no+(d.etims.etims_issued_on?' | '+safeDate(d.etims.etims_issued_on):'');
  placeText(page,etimsLabel,profile.M,y,8.2,font,COLORS.footer,lib);
  const qrSize=wrapQr(page,d.etims.qr_url,profile.M,y-7,54,lib);if(qrSize)y-=qrSize+9;else y-=15;
 }
 const draft=i.status==='Draft',missingEtims=!d.historical&&!draft&&i.status!=='Void'&&!d.etims?.etims_invoice_no;
 if(draft||missingEtims){
  const mark=draft?'DRAFT - NOT ISSUED':credit?'NOT YET RECORDED AS A KRA eTIMS CREDIT NOTE':'DRAFT - NOT A VALID KRA eTIMS TAX INVOICE';
  pages.forEach(pg=>pg.drawText(safe(mark),{x:70,y:335,size:22,font:bold,color:hexColor(lib.rgb,'#E5E7EB'),rotate:{type:'degrees',angle:28}}));
 }
 drawFooter(pages,profile,lib,'Thank you for your continued trust and partnership.');
 return doc.save({useObjectStreams:false});
}

export async function receiptPdf(d,lib){
 const receipt=d.receipt||{},firm=d.firm||{},client=d.client||{},name=client.name||client.company_name||'Client';
 const number=receipt.receipt_number||'DRAFT',title='PAYMENT RECEIPT';
 const {doc,font,bold}=await documentFonts(lib,title+' '+number,firm,receipt.payment_date),logo=await embedLogo(doc,d.logo);
 const profile=profileBase(doc,lib,{firm,logo,title,titleSize:21,meta:[['RECEIPT NO.',number],['DATE RECEIVED',safeDate(receipt.payment_date)],['CURRENCY','KES']]});
 const pages=[],page=firstPage(profile,pages);let y=drawClient(page,client,profile.H-184,profile,lib)-8;
 const details=[['RECEIVED FROM',name],['AGAINST INVOICE',d.invoiceNumber||'-'],['PAYMENT METHOD',receipt.method||'-'],['REFERENCE',receipt.reference||'-']];
 const x=profile.M,width=profile.CW,rowH=35;
 details.forEach(([label,value])=>{
  page.drawLine({start:{x,y:y-rowH},end:{x:x+width,y:y-rowH},thickness:.6,color:hexColor(lib.rgb,COLORS.border)});
  placeText(page,label,x+8,y-14,8.5,bold,COLORS.secondary,lib);
  placeText(page,value,x+190,y-14,9.5,font,COLORS.ink,lib);
  y-=rowH;
 });
 // One receipt over several invoices lists what each one got; the table continues on another page when it is long.
 let sheet=page;const parts=d.allocations||[];
 if(parts.length){
  const head=()=>{placeText(sheet,'APPLIED TO',x+8,y-14,8.5,bold,COLORS.secondary,lib);placeRight(sheet,'AMOUNT (KES)',x+width-8,y-14,8.5,bold,COLORS.secondary,lib);y-=22;};
  y-=8;head();
  for(const part of parts){
   if(y<150){sheet=firstPage(profile,pages);y=profile.H-190;head();}
   placeText(sheet,part.label||'-',x+8,y-12,9.5,font,COLORS.ink,lib);placeRight(sheet,money(part.amount),x+width-8,y-12,9.5,font,COLORS.ink,lib);
   sheet.drawLine({start:{x,y:y-19},end:{x:x+width,y:y-19},thickness:.4,color:hexColor(lib.rgb,COLORS.border)});y-=20;
  }
 }
 y-=18;
 const boxWidth=300,boxX=profile.W-profile.M-boxWidth,summaryRows=[['AMOUNT RECEIVED',money(receipt.amount)+' KES',true]];
 drawSummary(sheet,summaryRows,boxX,y,boxWidth,profile,lib);
 y-=56;
 placeText(sheet,'This receipt confirms money received. It is not a tax invoice.',profile.M,y,9,font,COLORS.footer,lib);
 if(firm?.invoice_signatory_name)drawWrapped(sheet,'Authorised signatory: '+firm.invoice_signatory_name,profile.M,y-25,profile.CW,8.5,font,COLORS.ink,lib);
 drawFooter(pages,profile,lib,'Thank you for your payment.');
 return doc.save({useObjectStreams:false});
}

export async function statementPdf(d,lib){
 const statement=d.statement||{},firm=d.firm||null,issuers=d.issuers||[],client=d.client||{},name=client.name||client.company_name||'Client';
 const from=safeDate(d.from),to=safeDate(d.to),list=statement.list===true,title=list?String(statement.view||'').toUpperCase():'STATEMENT OF ACCOUNT';
 const issuerLabel=firm?.legal_name||(issuers.length>1?'MULTI-ISSUER STATEMENT':'');
 const {doc,font,bold}=await documentFonts(lib,title+' '+name,firm||issuers[0],d.to),logo=firm?await embedLogo(doc,d.logo):null;
 const profile=profileBase(doc,lib,{firm:firm||null,issuerLabel,logo,title,titleSize:19,meta:[list&&from===to?['BALANCES AS AT',to]:['STATEMENT PERIOD',from+' - '+to],['CURRENCY','KES'],['CLIENT',name]]});
 const pages=[];let page=firstPage(profile,pages),y=drawClient(page,client,profile.H-184,profile,lib)-7;
 if(issuers.length>1){
  placeText(page,'ISSUING FIRMS',profile.M,y,8.5,bold,COLORS.secondary,lib);y-=14;
  y=drawWrapped(page,issuers.map(item=>item.legal_name+' | KRA PIN: '+(item.kra_pin||'-')).join(' | '),profile.M,y,profile.CW,8.2,font,COLORS.ink,lib,10)-8;
 }
 const combined=!!statement.combined||issuers.length>1,words=list?['INVOICED','SETTLED','BALANCE']:['DEBIT','CREDIT','BALANCE'],headers=combined?['DATE','FIRM','REFERENCE','DESCRIPTION',...words]:['DATE','REFERENCE','DESCRIPTION',...words];
 const widths=combined?[48,65,70,150,63,63,64]:[52,91,190,65,65,60],xs=[];let x=profile.M;for(const w of widths){xs.push(x);x+=w;}
 const drawHead=()=>{
  const h=30;page.drawRectangle({x:profile.M,y:y-h,width:profile.CW,height:h,color:hexColor(lib.rgb,COLORS.tint)});
  page.drawLine({start:{x:profile.M,y},end:{x:profile.W-profile.M,y},thickness:1.5,color:hexColor(lib.rgb,COLORS.ink)});
  page.drawLine({start:{x:profile.M,y:y-h},end:{x:profile.W-profile.M,y:y-h},thickness:1.5,color:hexColor(lib.rgb,COLORS.ink)});
  headers.forEach((label,index)=>{
   const amountColumn=index>=(combined?4:3);
   if(amountColumn)placeRight(page,label,xs[index]+widths[index]-4,y-18,7.1,bold,COLORS.ink,lib);
   else placeText(page,label,xs[index]+4,y-18,7.1,bold,COLORS.ink,lib);
  });
  y-=h;
 };
 drawHead();
 const opening='Opening balance';
 const rowList=list?(statement.rows||[]).map(r=>({...r,description:(r.description||'')+(r.due_date?' | due '+safeDate(r.due_date):'')+(r.days_overdue?' | '+r.days_overdue+' days overdue':''),debit:r.total,credit:r.settled})):[{date:'',firm_code:'',reference:'',description:opening,debit:0,credit:0,balance:statement.opening},...(statement.rows||[])];
 for(const row of rowList){
  const values=combined?[row.date?safeDate(row.date):'',row.firm_code||'',row.reference||'',row.description||'',money(row.debit),money(row.credit),money(row.balance)]:[row.date?safeDate(row.date):'',row.reference||'',row.description||'',money(row.debit),money(row.credit),money(row.balance)];
  const cells=values.map((value,index)=>{
   const amountColumn=index>=(combined?4:3);return {lines:wrapped(value,font,7.6,widths[index]-8),amountColumn};
  });
  const rowHeight=Math.max(23,Math.max(...cells.map(cell=>cell.lines.length))*10+8);
  if(y-rowHeight<105){page=nextPage(profile,pages);y=profile.H-184;drawHead();}
  page.drawLine({start:{x:profile.M,y:y-rowHeight},end:{x:profile.W-profile.M,y:y-rowHeight},thickness:.55,color:hexColor(lib.rgb,COLORS.border)});
  cells.forEach((cell,index)=>cell.lines.forEach((line,lineIndex)=>{
   const yy=y-13-lineIndex*9;
   if(cell.amountColumn)placeRight(page,line,xs[index]+widths[index]-4,yy,7.6,font,COLORS.ink,lib);
   else placeText(page,line,xs[index]+4,yy,7.6,font,COLORS.ink,lib);
  }));
  y-=rowHeight;
 }
 y-=12;
 const summaryRows=list?[['TOTAL INVOICED',money(statement.invoiced)+' KES',false],['TOTAL OWED',money(statement.closing)+' KES',true]]:[['OPENING BALANCE',money(statement.opening)+' KES',false],['CLOSING BALANCE',money(statement.closing)+' KES',true]];
 if(Number(statement.advances_held||0)!==0){
  summaryRows.push(['ADVANCES HELD',money(statement.advances_held)+' KES',false]);
  summaryRows.push(['NET AFTER ADVANCES',money(statement.net_after_advances)+' KES',true]);
 }
 const summaryWidth=270,summaryX=profile.W-profile.M-summaryWidth,height=summaryRows.length*24;
 if(y-height<104){page=nextPage(profile,pages);y=profile.H-184;}
 drawSummary(page,summaryRows,summaryX,y,summaryWidth,profile,lib);
 y-=height+14;
 if((statement.advances||[]).length){
  if(y<140){page=nextPage(profile,pages);y=profile.H-184;}
  placeText(page,'ADVANCES RECEIVED',profile.M,y,8.5,bold,COLORS.secondary,lib);y-=15;
  (statement.advances||[]).forEach(advance=>{
   if(y<105){page=nextPage(profile,pages);y=profile.H-184;}
   placeText(page,safeDate(advance.received_date)+' | '+(advance.receipt_number||'')+' | '+(advance.method||''),profile.M,y,8.2,font,COLORS.ink,lib);
   placeRight(page,money(advance.amount)+' KES',profile.W-profile.M,y,8.2,font,COLORS.ink,lib);y-=13;
  });
 }
 if(firm?.invoice_signatory_name && !combined){
  if(y<145){page=nextPage(profile,pages);y=profile.H-184;}
  drawWrapped(page,'Authorised signatory: '+firm.invoice_signatory_name,profile.M,y-10,profile.CW,8.5,font,COLORS.ink,lib);
 }
 // How to pay, on anything that shows an amount owed to one firm.
 const pay=String(firm?.payment_instructions||'').trim();
 if(pay&&!combined&&Number(statement.closing)>0){
  if(y<165){page=nextPage(profile,pages);y=profile.H-184;}else if(firm?.invoice_signatory_name)y-=26;
  placeText(page,'PAYMENT DETAILS',profile.M,y-8,8.5,bold,COLORS.secondary,lib);
  drawWrapped(page,pay.split(/\n+/).join(' | '),profile.M,y-22,profile.CW,8.2,font,COLORS.ink,lib,10);
 }
 drawFooter(pages,profile,lib,'Thank you for your business.');
 return doc.save({useObjectStreams:false});
}

export const executiveFileName=pdfName;

