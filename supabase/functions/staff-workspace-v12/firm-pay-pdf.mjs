// Payslips and payment confirmations. Each is drawn only from the kept record, so the same record always gives the same page.
import {safe,wrap} from './letter-pdf.mjs';
const money=v=>Number(v||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const when=v=>new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'Africa/Nairobi'}).format(new Date(String(v instanceof Date?v.toISOString():v).slice(0,10)+'T09:00:00Z'));
async function sheet({title,firm,date},{PDFDocument,StandardFonts,rgb}){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),at=new Date(date);
 doc.setTitle(safe(title));doc.setAuthor(safe(firm));doc.setCreator('PCL Nexus');doc.setProducer('PCL Nexus');doc.setCreationDate(at);doc.setModificationDate(at);
 const W=595.28,M=48,page=doc.addPage([W,841.89]),ink=rgb(.1,.12,.16),soft=rgb(.38,.42,.48),band=rgb(.94,.95,.97);let y=788;
 const put=(t,x,size=9.5,f=font,color=ink)=>page.drawText(safe(t),{x,y,size,font:f,color}),right=(t,size=9.5,f=font,edge=W-M)=>put(t,edge-f.widthOfTextAtSize(safe(t),size),size,f);
 const api={doc,gap:n=>{y-=n;},
  head(name,sub){put(firm,M,13,bold);y-=20;put(name,M,16,bold);if(sub)right(sub,11,bold);y-=8;page.drawLine({start:{x:M,y},end:{x:W-M,y},thickness:1,color:ink});y-=18;},
  facts(rows){for(const [k,v] of rows.filter(r=>r[1])){put(k,M,9,font,soft);for(const [i,l] of wrap(font,9.5,String(v),W-2*M-150).entries()){if(i)y-=12;put(l,M+150);}y-=15;}},
  section(t){y-=6;page.drawRectangle({x:M,y:y-5,width:W-2*M,height:17,color:band});put(t,M+6,9.5,bold);y-=20;},
  line(t,v,strong=false){const f=strong?bold:font;let first=true;for(const l of wrap(f,9.5,t,W-2*M-120)){put(l,M+6,9.5,f);if(first)right(money(v),9.5,f,W-M-6);first=false;y-=14;}},
  note(t){for(const l of wrap(font,8.5,t,W-2*M)){put(l,M,8.5,font,soft);y-=11.5;}y-=3;}};
 return api;
}
export async function payslipPdf({slip,firm,month,payment_date,revision_no,approved_at},lib){
 const label=new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z')),p=await sheet({title:`Payslip ${month} ${slip.name}`,firm:firm.name,date:approved_at},lib);
 p.head('Payslip',label);p.facts([['Employee',slip.name],['Payroll number',slip.payroll_number],['Job title',slip.job_title],['KRA PIN',slip.kra_pin],['NSSF number',slip.nssf_number],['SHA number',slip.sha_number],['Employer PIN',firm.pin],['Payment date',when(payment_date)],['Paid to',slip.paid_to]]);
 p.section('Earnings (KES)');for(const e of slip.earnings)p.line(e.name,e.amount);p.line('Gross pay',slip.gross,true);
 p.section('Deductions (KES)');for(const d of slip.deductions)p.line(d.name,d.amount);p.line('Total deductions',slip.deductions.reduce((s,d)=>s+Math.round(d.amount*100),0)/100,true);
 p.section('Net pay (KES)');p.line('Paid to you',slip.net,true);
 p.section('How PAYE was worked out (KES)');if(slip.benefits)p.line('Taxable benefits, not paid in cash',slip.benefits);p.line('Taxable pay',slip.taxable);p.line('Tax relief',slip.relief);
 p.section('Paid by the employer on top of your pay (KES)');for(const e of slip.employer)p.line(e.name,e.amount);
 p.gap(8);if(revision_no>1)p.note(`Revision ${revision_no}. It replaces the earlier payslip for ${label}.`);p.note('Private and confidential. Ask the person who approves the payroll about anything that looks wrong.');
 return p.doc.save({useObjectStreams:false});
}
export async function feePdf({fee,firm},lib){
 const cur=fee.currency,p=await sheet({title:`Payment confirmation ${fee.invoice_number}`,firm:firm.name,date:fee.confirmed_at},lib),day=v=>v?when(v):'';
 p.head('Payment confirmation',day(fee.paid_on));p.facts([['Paid to',fee.consultant_name],['PIN or tax number',fee.consultant_pin],['Contract',fee.contract_reference],['Invoice',`${fee.invoice_number}, ${day(fee.invoice_date)}`],['eTIMS invoice',fee.etims_number],['Services',`${fee.description} (${day(fee.period_from)} to ${day(fee.period_to)})`],['Payer PIN',firm.pin],['Payment reference',fee.paid_reference]]);
 p.section(`Amounts (${cur})`);p.line('Fee before VAT',fee.fee);if(Number(fee.vat))p.line('VAT',fee.vat);
 if(Number(fee.wht))p.line(`Withholding tax: ${Number(fee.wht_rate)}% of ${money(fee.wht_base)}`,-fee.wht);if(Number(fee.adjustment))p.line(fee.adjustment_reason,-fee.adjustment);p.line('Amount paid',fee.net,true);
 p.gap(8);if(!Number(fee.wht)&&fee.wht_basis)p.note(`No withholding tax: ${fee.wht_basis}`);
 p.note('This page confirms a payment. It is not a KRA withholding tax certificate. '+(Number(fee.wht)?(fee.certificate_number?`KRA issued certificate ${fee.certificate_number} for the tax withheld.`:'KRA issues the certificate after the tax is paid; it is available on iTax.'):''));
 return p.doc.save({useObjectStreams:false});
}
