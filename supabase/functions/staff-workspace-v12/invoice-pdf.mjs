// Invoice PDF: laid out by the ERP, not printed from the browser. Header with the firm's logo, name and contact line; invoice number
// and date; Bill To; a lines table; a totals block (net, VAT, this invoice, paid, balance brought forward, total due); payment
// instructions; and, once recorded, the eTIMS number and QR. A draft carries a DRAFT watermark. The same record gives the same bytes.
import {qrMatrix,safe,wrap} from './letter-pdf.mjs';
import {formatDay} from './suite-rules.mjs';
const money=v=>Number(v||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
export const ETIMS_WATERMARK='DRAFT - NOT A VALID KRA eTIMS TAX INVOICE';
export const ETIMS_CREDIT_WATERMARK='NOT YET RECORDED AS A KRA eTIMS CREDIT NOTE';
export const THANKS='Thank you for your continued trust and partnership. We truly appreciate your business.';
const priorBalanceLabel=/^\s*(?:balance\s+b\s*\/\s*f|balance brought forward|arrears from prior (?:billing )?period)\b/i;

function priorFeeAmounts(lines, originalCents) {
 const amounts=lines.map(line=>line.quantity==null||line.unit_price==null
  ? null : Math.round(Number(line.quantity)*Number(line.unit_price)*100));
 return amounts.every(Number.isFinite)&&amounts.reduce((sum,amount)=>sum+amount,0)===originalCents?amounts:null;
}

function priorInvoiceRows(invoice, totals, credit, broughtForward) {
 if(credit)return [['Net Amount',totals.net,false],['VAT',totals.vat,false],['Total Credit',invoice.original_total,true]];

 const rows=[];
 const originalCents=Math.round(Number(invoice.original_total)*100);
 const dueCents=Math.round(Number(invoice.outstanding_balance)*100);
 if(broughtForward>0&&broughtForward<=originalCents){
  rows.push(['Current Invoice Amount',(originalCents-broughtForward)/100,false],['Balance Brought Forward',broughtForward/100,false]);
 }
 rows.push(['Original Invoice Amount',invoice.original_total,true]);
 rows.push(['Less Amounts Applied',Math.max(0,originalCents-dueCents)/100,false]);
 rows.push(['Total Due',invoice.outstanding_balance,true]);
 return rows;
}

function priorServiceDates(description) {
 return description.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\s+to\s+(\d{1,2})\/(\d{1,2})\/(\d{4})\b/gi,(range,a,b,y,c,d,z)=>{
  const dayFirst=Number(a)>12||Number(c)>12;
  const monthFirst=Number(b)>12||Number(d)>12;
  if(dayFirst===monthFirst)return range;
  const iso=(x,m,year)=>`${year}-${m.padStart(2,'0')}-${x.padStart(2,'0')}`;
  const from=dayFirst?iso(a,b,y):iso(b,a,y);
  const to=dayFirst?iso(c,d,z):iso(d,c,z);
  const valid=value=>{const date=new Date(value+'T00:00:00Z');return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value;};
  return valid(from)&&valid(to)&&from<=to?`${formatDay(from)} to ${formatDay(to)}`:range;
 });
}

function priorDescription(value) {
 return priorServiceDates(String(value||'')
  .replace(/\b(?:historical copy|system[- ]generated|balance at import|(?:copy of the )?previous[- ]system record)\b/gi,'')
  .replace(/\bbalance\s+b\s*\/\s*f\b/gi,'Arrears from Prior Billing Period')
  .replace(/\btax compilation\s+(?:and|&)\s+compliance(?: services)?\b|\btax comp\b\.?(?![\w])/gi,'Tax Compilation & Compliance Services')
  .split(/\r?\n/).map(line=>line.trim().replace(/^[\s:|–—-]+|[\s:|–—-]+$/g,''))
  .filter(Boolean).join('\n'));
}
export function invoiceTotals(i){
 const net=Number(i.net_amount),vat=Number(i.vat_amount),total=Math.round((net+vat+Number.EPSILON)*100)/100,paid=Number(i.paid_amount||0),credited=Number(i.credited_amount||0),bf=Number(i.brought_forward||0);
 return {net,vat,total,paid,credited,brought_forward:bf,due:Math.round((total-paid-credited+bf+Number.EPSILON)*100)/100};
}
export async function invoicePdf(d,{PDFDocument,StandardFonts,rgb}){
 const i=d.invoice,cn=d.credit||null,docName=cn?'Credit note':'Invoice',t=invoiceTotals(i),historical=d.historical===true,feeNote=historical&&!cn,draft=i.status==='Draft',doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),italic=await doc.embedFont(StandardFonts.HelveticaBoldOblique);
 const when=new Date(String(i.invoice_date).slice(0,10)+'T00:00:00Z');doc.setTitle(safe(`${docName} ${i.invoice_number||'DRAFT'}`));doc.setAuthor(safe(d.firm.legal_name));doc.setCreator('PCL Nexus');doc.setProducer('PCL Nexus');doc.setCreationDate(when);doc.setModificationDate(when);
 const W=feeNote?612:595.28,H=feeNote?792:841.89,M=feeNote?54:36,CW=W-2*M,grey=rgb(.35,.35,.35),light=rgb(.85,.85,.85),pale=rgb(.94,.94,.94),blue=rgb(.12,.3,.5),ink=rgb(0,0,0);
 const green=rgb(39/255,60/255,24/255),softGreen=rgb(226/255,239/255,217/255),white=rgb(1,1,1);
 const firmContact=[d.firm.physical_address,d.firm.phone?'Tel: '+d.firm.phone:'',d.firm.email].filter(Boolean).join('  |  ');
 const sourceLines=Array.isArray(i.lines)?i.lines:[];
 const originalCents=Math.round(Number(i.original_total)*100);
 const feeAmounts=feeNote?priorFeeAmounts(sourceLines,originalCents):null;
 const broughtForward=feeAmounts?.reduce((sum,value,n)=>priorBalanceLabel.test(sourceLines[n].description)?sum+value:sum,0)??0;
 const hasBalanceSplit=broughtForward>0&&broughtForward<=originalCents;
 let logo=null;if(d.logo?.bytes?.length){try{logo=d.logo.mime_type==='image/png'?await doc.embedPng(d.logo.bytes):await doc.embedJpg(d.logo.bytes);}catch{logo=null;}}
 let page=doc.addPage([W,H]),y=H-M,pageNo=1;
 const centre=(txt,size,f,yy,color=ink)=>{const s=safe(txt);page.drawText(s,{x:(W-f.widthOfTextAtSize(s,size))/2,y:yy,size,font:f,color});};
 const right=(txt,size,f,xr,yy,color=ink)=>{const s=safe(txt);page.drawText(s,{x:xr-f.widthOfTextAtSize(s,size),y:yy,size,font:f,color});};
 // A draft says so. A posted invoice with no eTIMS number recorded says it is not a valid KRA eTIMS tax invoice; the mark goes once the number is recorded.
 const etimsMissing=!historical&&!draft&&i.status!=='Void'&&!d.etims?.etims_invoice_no;const mark=cn?ETIMS_CREDIT_WATERMARK:ETIMS_WATERMARK;
 const watermark=()=>{if(draft){page.drawText(safe('DRAFT — NOT ISSUED'),{x:95,y:290,size:44,font:bold,color:rgb(.88,.88,.88),rotate:{type:'degrees',angle:35}});}
  else if(etimsMissing){page.drawText(safe(mark),{x:50,y:110,size:22,font:bold,color:rgb(.86,.86,.86),rotate:{type:'degrees',angle:28}});}};
 const header=first=>{
  if(!first){page.drawText(safe(`${d.firm.legal_name} · ${docName} ${i.invoice_number||'DRAFT'} (continued)`),{x:M,y:H-M,size:9,font:bold,color:grey});y=H-M-24;return;}
  if(logo){const sc=Math.min(170/logo.width,56/logo.height,1),w=logo.width*sc,h=logo.height*sc;page.drawImage(logo,{x:(W-w)/2,y:y-h,width:w,height:h});y-=h+6;}
  for(const line of wrap(bold,14,String(d.firm.legal_name).toUpperCase(),CW)){centre(line,14,bold,y-12);y-=17;}
  y-=11;
  const pin=d.firm.kra_pin?'PIN: '+d.firm.kra_pin:'';
  const contact=feeNote?pin:[d.firm.physical_address,pin,d.firm.phone?'Tel: '+d.firm.phone:'',d.firm.email].filter(Boolean).join(' | ');
  for(const line of wrap(font,7.5,contact,CW)){if(line){centre(line,7.5,font,y,grey);y-=12;}}
  page.drawLine({start:{x:M,y:y-2},end:{x:W-M,y:y-2},thickness:.8,color:feeNote?green:ink});y-=18;
  const word=cn?'C R E D I T   N O T E':'I N V O I C E';centre(word,10.5,bold,y);y-=14;
 };
 const footer=()=>{
  if(!feeNote)return;
  page.drawLine({start:{x:M,y:53},end:{x:W-M,y:53},thickness:.6,color:green});
  centre(d.firm.legal_name,8.5,bold,40,green);
  wrap(font,7,firmContact,CW).slice(0,2).forEach((line,n)=>{if(line)centre(line,7,font,30-n*8,grey);});
 };
 const newPage=()=>{footer();page=doc.addPage([W,H]);pageNo++;header(false);watermark();};
 watermark();header(true);
 if(feeNote){
  const widths=[82,170,72,CW-324];
  const pairs=[
   ['Invoice No.',i.invoice_number,'Invoice Date',formatDay(i.invoice_date)],
   ['Client',d.client.name,'Client PIN',d.client.pin],
   ...(d.client.address||d.client.attention?[['Address',d.client.address,'Attn',d.client.attention]]:[]),
   ...(i.due_date?[['Due Date',formatDay(i.due_date),'','']]:[])
  ];
  for(const cells of pairs){
   const parts=cells.map((value,n)=>wrap(n%2?font:bold,9.5,value||'',widths[n]-12));
   const height=Math.max(22,parts.reduce((max,lines)=>Math.max(max,lines.length),0)*12+9);
   let x=M;
   parts.forEach((lines,n)=>{
    const label=n%2===0&&cells[n];const fill=label?softGreen:white;
    page.drawRectangle({x,y:y-height,width:widths[n],height,color:fill,borderColor:light,borderWidth:.5});
    lines.forEach((line,k)=>page.drawText(line,{x:x+6,y:y-14-k*12,size:9.5,font:label?bold:font,color:ink}));
    x+=widths[n];
   });
   y-=height;
  }
  y-=18;
 }else{
 // Number and date box
 page.drawRectangle({x:M,y:y-38,width:CW,height:38,borderColor:light,borderWidth:.8});
 page.drawText(cn?'Credit Note Number:':'Invoice Number:',{x:M+10,y:y-15,size:11.5,font:bold});page.drawText(safe(i.invoice_number||'DRAFT — NOT ISSUED'),{x:M+CW*.47,y:y-15,size:11.5,font:bold,color:blue});
 page.drawText(cn?'Credit Note Date:':'Invoice Date:',{x:M+10,y:y-31,size:11.5,font:bold});page.drawText(formatDay(i.invoice_date),{x:M+CW*.47,y:y-31,size:11.5,font});
 if(cn&&cn.against)right('Against invoice '+cn.against,9,font,W-M-8,y-31,grey);else if(i.due_date)right('Due: '+formatDay(i.due_date),9,font,W-M-8,y-31,grey);
 y-=50;
 // Bill to
 const bill=[d.client.name,d.client.pin?'KRA PIN: '+d.client.pin:''].filter(Boolean),bh=(historical?19:12)+bill.length*10.5;
 page.drawRectangle({x:M,y:y-bh,width:CW,height:bh,borderColor:light,borderWidth:.8});
 page.drawText('Bill To:',{x:M+8,y:y-11,size:8.5,font:bold});
 bill.forEach((l,n)=>page.drawText(safe(l),{x:M+8,y:y-22-n*10.5,size:n===0?9.5:8.5,font:n===0?bold:font}));
 y-=bh+10;
 }
 // Lines
 const colNo=M+4,colDesc=M+34,colAmt=W-M-6,descW=colAmt-colDesc-100;
 const divX=colDesc-6,vline=(y0,y1)=>page.drawLine({start:{x:divX,y:y0},end:{x:divX,y:y1},thickness:.5,color:light});
 const head=()=>{page.drawRectangle({x:M,y:y-20,width:CW,height:20,color:light});vline(y,y-20);page.drawText('#',{x:colNo+8,y:y-14,size:11,font:bold});centre('Description',11,bold,y-14);right(historical?'Net amount':'Amount',11,bold,colAmt,y-14);y-=20;};
 if(feeNote){
  const scopeX=M+158,amountX=W-M-101;
  const feeHead=()=>{
   page.drawRectangle({x:M,y:y-25,width:CW,height:25,color:green});
   page.drawText('Engagement Workstream',{x:M+7,y:y-16,size:9.5,font:bold,color:white});
   page.drawText('Scope of Professional Services',{x:scopeX+7,y:y-16,size:9.5,font:bold,color:white});
   right(feeAmounts?'Amount (KES)':'Net Amount (KES)',9.5,bold,W-M-7,y-16,white);
   y-=25;
  };
  feeHead();
  const feeLines=sourceLines.map((line,n)=>({line,amount:feeAmounts?feeAmounts[n]/100:line.total}))
   .filter(({line})=>!hasBalanceSplit||!priorBalanceLabel.test(line.description));
  for(const {line,amount} of feeLines.length?feeLines:[{line:{description:'No current charges'},amount:0}]){
   const [name,...scope]=priorDescription(line.description).split('\n');
   const service=feeLines.length===1&&amount!==0?d.service_name:null;
   if(service&&name&&service.toLowerCase()!==name.toLowerCase())scope.unshift(name);
   const workstream=wrap(bold,9.5,service||name||'Professional fees',scopeX-M-14);
   const details=scope.flatMap(part=>wrap(font,9.5,part,amountX-scopeX-14));
   const length=Math.max(workstream.length,details.length);
   for(let first=0;first<length;){
    const reserve=M+175;
    if(y-25<reserve){newPage();feeHead();}
    const count=Math.min(length-first,Math.floor((y-reserve-12)/12));
    const height=Math.max(25,count*12+12);
    page.drawRectangle({x:M,y:y-height,width:CW,height,borderColor:light,borderWidth:.6});
    for(const x of [scopeX,amountX])page.drawLine({start:{x,y},end:{x,y:y-height},thickness:.5,color:light});
    workstream.slice(first,first+count).forEach((part,k)=>page.drawText(part,{x:M+7,y:y-15-k*12,size:9.5,font:bold}));
    details.slice(first,first+count).forEach((part,k)=>page.drawText(part,{x:scopeX+7,y:y-15-k*12,size:9.5,font}));
    if(first===0&&amount!=null)right(money(amount),9.5,font,W-M-7,y-15);
    y-=height;
    first+=count;
   }
  }
 }else{
 head();
 if(!historical){page.drawRectangle({x:M,y:y-20,width:CW,height:20,color:pale});vline(y,y-20);page.drawText(cn?'Credit against our professional fees:':'To our professional fees:',{x:colDesc,y:y-14,size:11,font:bold});right('KShs.',11,bold,colAmt,y-14);y-=20;}
 const lines=Array.isArray(i.lines)?i.lines:[];
 lines.forEach((l,n)=>{
  let text=historical?(priorDescription(l.description)||'Invoice item'):String(l.description||'');if(l.line_type==='Disbursement')text+=' (disbursement, no VAT)';if(l.quantity!=null&&Number(l.quantity)!==1&&l.unit_price!=null)text+=` (${l.quantity} × ${money(l.unit_price)}${l.includes_vat?' incl. VAT':''})`;
  if(l.milestone)text+=` · ${l.milestone}`;
  const wrapped=(historical?text.split(/\r?\n/):[text]).flatMap(part=>wrap(font,9.5,part,descW)),h=Math.max(20,wrapped.length*12+8);
  if(y-h<M+230){newPage();head();}
  page.drawLine({start:{x:M,y:y-h},end:{x:W-M,y:y-h},thickness:.5,color:light});vline(y,y-h);page.drawLine({start:{x:M,y},end:{x:M,y:y-h},thickness:.5,color:light});page.drawLine({start:{x:W-M,y},end:{x:W-M,y:y-h},thickness:.5,color:light});
  page.drawText(String(n+1)+'.',{x:colNo+4,y:y-14,size:10,font:bold});wrapped.forEach((ln,k)=>page.drawText(ln,{x:colDesc,y:y-14-k*12,size:9.5,font}));
  if(l.total!=null)right(money(l.total)+' KSh',9.5,font,colAmt,y-14);y-=h;
 });
 }
 // Narration only when it adds to the lines
 const narr=String(i.description||'').trim();if(narr&&!sourceLines.some(l=>String(l.description||'').trim()===narr)&&!narr.includes('·')){const w=wrap(italic,8.5,narr,CW);for(const ln of w){if(y<M+215)newPage();page.drawText(ln,{x:M,y:y-12,size:8.5,font,color:grey});y-=11;}y-=6;}
 // Totals
 if(y-170<M)newPage();
 y-=6;const tx=feeNote?M+4:W-M-225,rows=historical?priorInvoiceRows(i,t,cn,broughtForward):cn?[['Net Amount',t.net,false],['VAT',t.vat,false],['Total Credit',t.total,true]]:[['Net Amount',t.net,false],['VAT',t.vat,false],['Current Invoice Amount',t.total,true],['Amount Paid',t.paid,false],...(t.credited>0?[['Credit Notes',t.credited,false]]:[]),['Balance Brought Forward',t.brought_forward,false],['Total Amount Due',t.due,true]];
 rows.forEach(([label,v,strong],n)=>{const last=n===rows.length-1;if(last)page.drawRectangle({x:tx-4,y:y-17,width:CW-(tx-M)+4,height:18,color:feeNote?softGreen:pale});page.drawLine({start:{x:tx-4,y:y+1},end:{x:W-M,y:y+1},thickness:.4,color:light});page.drawText(label,{x:tx,y:y-12,size:10.5,font:bold});right(money(v)+' KSh',10.5,strong?bold:font,W-M-4,y-12);page.drawLine({start:{x:tx-4,y:y+1},end:{x:tx-4,y:y-17},thickness:.5,color:light});y-=18;});
 page.drawLine({start:{x:tx-4,y:y+1},end:{x:W-M,y:y+1},thickness:.4,color:light});
 y-=14;
 if(historical&&!cn){
  right(`Original invoice tax breakdown: Net ${money(t.net)} KSh + VAT ${money(t.vat)} KSh`,8.5,font,W-M,y,grey);
  y-=16;
 }
 // Payment instructions and eTIMS
 if(historical&&!cn&&i.due_date){page.drawText(safe('Payment terms: Due '+formatDay(i.due_date)),{x:M,y,size:9,font:bold});y-=16;}
 const configuredPay=String(d.firm.payment_instructions||'').trim();
 const pay=cn?'':historical?configuredPay.replace(/https?:\/\/\S+/gi,'').trim():configuredPay;
 if(pay){page.drawText('Payment instructions',{x:M,y,size:9,font:bold});y-=12;for(const ln of wrap(font,8.5,pay,CW*.6)){if(y<M+60)newPage();page.drawText(ln,{x:M,y,size:8.5,font});y-=11;}y-=4;}
 if(d.etims?.etims_invoice_no){const label=`eTIMS ${cn?'credit note':'invoice'} no: ${d.etims.etims_invoice_no}${d.etims.etims_issued_on?' · '+formatDay(d.etims.etims_issued_on):''}`;page.drawText(safe(label),{x:M,y,size:8.5,font});y-=12;
  if(d.etims.qr_url){const m=qrMatrix(d.etims.qr_url),cell=Math.min(2.2,70/m.length),size=m.length*cell;if(y-size<M+30)newPage();m.forEach((row,r)=>row.forEach((dark,c)=>{if(dark)page.drawRectangle({x:W-M-size+c*cell,y:y-size+(m.length-1-r)*cell,width:cell,height:cell,color:ink});}));y-=size+4;}}
 // The thank-you line follows the content, as on the sample invoice, not the foot of the page.
 y-=6;if(y<M+30)newPage();
 page.drawLine({start:{x:M,y},end:{x:W-M,y},thickness:.4,color:light});
 centre(THANKS,7.5,italic,y-13);
 footer();
 // Page numbers only when the invoice runs to more than one page, as on the firm's sample invoice.
 if(doc.getPageCount()>1)doc.getPages().forEach((pg,n)=>pg.drawText(safe(`Page ${n+1} of ${doc.getPageCount()}`),{x:W-M-52,y:feeNote?12:22,size:7.5,font,color:grey}));
 return doc.save({useObjectStreams:false});
}
