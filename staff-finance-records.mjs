// Finance & Billing records: one list per record type (invoices, credit notes, receipts), a detail view per record
// and four ways out of it: print, download PDF, email and WhatsApp. The ERP does not send email or WhatsApp itself:
// it prepares the message and the PDF, opens the staff member's own email or WhatsApp, and records the send in
// Communications once the staff member confirms it went. Nothing here changes an invoice, credit note or receipt.

const round=n=>Math.round(Number(n||0)*100)/100;
const day=v=>String(v||'').slice(0,10);

// Kenyan numbers are kept in many shapes (0712…, 712…, +254 712…, 254-712…). WhatsApp wants 2547XXXXXXXX.
export function whatsappNumber(raw){
 const digits=String(raw||'').replace(/\D/g,'');
 if(!digits)return '';
 if(digits.length===10&&/^0[17]/.test(digits))return '254'+digits.slice(1);
 if(digits.length===9&&/^[17]/.test(digits))return '254'+digits;
 if(digits.length===12&&digits.startsWith('254'))return digits;
 if(digits.length>=8&&digits.length<=15&&!digits.startsWith('0'))return digits;
 return '';
}

export function whatsappLink(phone,text){
 const number=whatsappNumber(phone);
 return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

export function mailtoLink(emails,subject,body){
 const to=[...new Set((Array.isArray(emails)?emails:[emails]).map(e=>String(e||'').trim()).filter(e=>/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(e)))];
 return `mailto:${to.map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// Billing contacts first, then anyone else on the client who has an email or phone.
export function clientRecipients(contacts,clientId){
 const order={'Billing Contact':0,'Decision Maker':1,'Day-to-Day Contact':2,'Influencer':3};
 return (contacts||[]).filter(c=>c.client_id===clientId&&!c.deleted_at&&(c.email_address||c.phone_number))
  .sort((a,b)=>(order[a.role_in_decision]??4)-(order[b.role_in_decision]??4)||String(a.full_name).localeCompare(String(b.full_name)));
}

export const invoiceBalance=i=>round(Number(i.total_amount)-Number(i.paid_amount||0)-Number(i.credited_amount||0)-Number(i.written_off_amount||0)-Number(i.withheld_amount||0));

// Figures shown above the lists. Only posted invoices count towards what clients owe.
export function financeSummary({invoices=[],payments=[],creditNotes=[],today}){
 const now=day(today),month=now.slice(0,7),posted=invoices.filter(i=>i.status==='Posted');
 const open=posted.filter(i=>invoiceBalance(i)>0),overdue=open.filter(i=>day(i.due_date)&&day(i.due_date)<now);
 return {
  outstanding:round(open.reduce((t,i)=>t+invoiceBalance(i),0)),openCount:open.length,
  overdue:round(overdue.reduce((t,i)=>t+invoiceBalance(i),0)),overdueCount:overdue.length,
  received:round(payments.filter(p=>day(p.payment_date).slice(0,7)===month).reduce((t,p)=>t+Number(p.amount||0),0)),
  awaitingCheck:invoices.filter(i=>i.status==='Draft'&&i.review_stage==='Submitted').length+creditNotes.filter(c=>c.status==='Submitted').length,
  drafts:invoices.filter(i=>i.status==='Draft'&&(i.review_stage||'Draft')==='Draft').length,
 };
}

// What the client sees in the email body or WhatsApp message. The PDF itself is attached or shared separately.
export function shareMessage(kind,{number,clientName,contactName,firmName,amount,dueDate,balance,invoiceNumber,date,method,reference,paymentInstructions,period,provisional,money}){
 const greeting=`Dear ${contactName||clientName||'Client'},`;
 const sign=`\n\nKind regards,\n${firmName||''}`.trimEnd();
 if(kind==='invoice'){
  const subject=`Invoice ${number} from ${firmName}`;
  const pay=paymentInstructions?`\n\nPayment details:\n${String(paymentInstructions).trim()}`:'';
  return {subject,body:`${greeting}\n\nPlease find attached invoice ${number} for ${money(amount)}${dueDate?`, due on ${dueDate}`:''}.${Number(balance)!==Number(amount)?` The balance still due on it is ${money(balance)}.`:''}${pay}${sign}`};
 }
 if(kind==='credit'){
  const subject=`Credit note ${number} from ${firmName}`;
  return {subject,body:`${greeting}\n\nPlease find attached credit note ${number} for ${money(amount)}${invoiceNumber?`, which reduces invoice ${invoiceNumber}`:''}.${sign}`};
 }
 if(kind==='taxreport'){
  const subject=`Tax position report from ${firmName}`;
  return {subject,body:`${greeting}\n\nPlease find attached your tax position report ${number}. Period covered: ${period}.${provisional?' The figures are provisional and may change when the period is completed.':''} It shows your stock and profit, VAT, payroll taxes and what is still to be filed or paid.${sign}`};
 }
 if(kind==='statement')return {subject:`Statement of account from ${firmName}`,body:`${greeting}\n\nPlease find attached your statement of account to ${date}. If you have already paid an amount that is not shown, please send us the payment reference.${sign}`};
 const subject=`Payment receipt ${number} from ${firmName}`;
 return {subject,body:`${greeting}\n\nThank you for your payment of ${money(amount)}${date?` received on ${date}`:''}${invoiceNumber?` against invoice ${invoiceNumber}`:''}${method?` by ${method}`:''}${reference?` (reference ${reference})`:''}. Your receipt ${number} is attached.${sign}`};
}

// A receipt PDF is built in the browser: the server keeps no receipt layout. Same pdfmake tools as list downloads.
export function receiptPdfDefinition({firm,receipt,clientName,invoiceNumber,money,formatDate=v=>v}){
 const lines=[['Receipt number',receipt.receipt_number],['Date received',formatDate(day(receipt.payment_date))],['Received from',clientName],['Against invoice',invoiceNumber||'—'],['Method',receipt.method||'—'],['Reference',receipt.reference||'—']];
 return {
  info:{title:`Receipt ${receipt.receipt_number}`},pageSize:'A4',pageMargins:[48,48,48,56],defaultStyle:{fontSize:10,color:'#18232c'},
  content:[
   {text:firm?.legal_name||'',style:'firm'},
   {text:[firm?.physical_address,firm?.email,firm?.phone].filter(Boolean).join(' · '),color:'#5b6670',margin:[0,2,0,0]},
   firm?.kra_pin?{text:`KRA PIN: ${firm.kra_pin}`,color:'#5b6670'}:'',
   {canvas:[{type:'line',x1:0,y1:8,x2:499,y2:8,lineWidth:1.5,lineColor:'#123f31'}],margin:[0,4,0,14]},
   {text:'PAYMENT RECEIPT',style:'title'},
   {table:{widths:[140,'*'],body:lines.map(([k,v])=>[{text:k,bold:true,color:'#123f31'},String(v??'')])},layout:'lightHorizontalLines',margin:[0,10,0,16]},
   {table:{widths:['*',160],body:[[{text:'Amount received',bold:true,fillColor:'#edf3f0'},{text:money(receipt.amount),bold:true,alignment:'right',fillColor:'#edf3f0'}]]},layout:'noBorders'},
   {text:'This receipt confirms money received. It is not a tax invoice.',color:'#5b6670',margin:[0,24,0,0],fontSize:9},
  ],
  styles:{firm:{fontSize:16,bold:true,color:'#123f31'},title:{fontSize:13,bold:true,letterSpacing:1}},
 };
}

export function pdfFromBase64(x){
 const bytes=Uint8Array.from(atob(x.base64),ch=>ch.charCodeAt(0));
 return {blob:new Blob([bytes],{type:x.mime_type||'application/pdf'}),fileName:x.file_name||'document.pdf'};
}

export function downloadBlob(blob,fileName){
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=fileName;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

// Print the real PDF (with the firm's logo and payment details), not the on-screen preview.
export function printBlob(blob){
 const url=URL.createObjectURL(blob),frame=document.createElement('iframe');
 frame.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0';frame.src=url;
 frame.onload=()=>{try{frame.contentWindow.focus();frame.contentWindow.print();}catch{window.open(url,'_blank','noopener');}setTimeout(()=>{frame.remove();URL.revokeObjectURL(url);},60000);};
 document.body.append(frame);
}

// Phones and some desktops can hand the PDF straight to WhatsApp, Gmail or Outlook.
export function canSharePdf(){
 try{return typeof navigator!=='undefined'&&!!navigator.canShare&&navigator.canShare({files:[new File(['%PDF-'],'x.pdf',{type:'application/pdf'})]});}catch{return false;}
}
export async function sharePdf(blob,fileName,{title,text}){
 const file=new File([blob],fileName,{type:'application/pdf'});
 await navigator.share({files:[file],title,text});
}
