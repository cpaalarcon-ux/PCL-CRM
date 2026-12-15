// The two-page PDF of the tax planning status report. Page 1: the month beside the year to date. Page 2: next actions, the firm's position and the general explanation.
// No staff name is printed. The footer carries the reference and the first 16 characters of the fingerprint; the Tax Lead badge prints only "Confirmed" (the name stays in the register).
import {safe,wrap} from './letter-pdf.mjs';
const W=595.28,H=841.89,M=40,TEXT=W-2*M;
const money=v=>v===null||v===undefined?'-':(v<0?'(':'')+Math.abs(Math.round(v)).toLocaleString('en-US')+(v<0?')':'');
const ROWS=[
 ['INCOME TAX',null],['Income','income'],['Expenses','expenses'],['Profit','profit'],['Indicative corporate tax (30%)','indicative_tax'],
 ['VAT',null],['Output VAT','output_vat'],['Input VAT','input_vat'],['VAT payable / (carried forward)','vat_payable'],
 ['PAYROLL AND ITS TAXES',null],['Gross pay','gross_pay'],['PAYE','paye'],['SHIF','shif'],['Housing Levy','ahl'],['NSSF','nssf'],['NITA','nita'],['Net wages','net_wages'],['Total payroll remittances','payroll_remittances'],
 ['WITHHOLDING TAX',null],['WHT held','wht']
];
export async function taxStatusPdf(m,{PDFDocument,StandardFonts,rgb},{reference,fingerprint,confirmed=false,issuedAt=null}){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 doc.setTitle(safe(`${m.client.name} tax planning status as of ${m.as_of}`));doc.setAuthor('PCL Nexus');doc.setCreator('PCL Nexus');doc.setProducer('PCL Nexus');doc.setSubject(safe(`${reference}. Fingerprint ${String(fingerprint).slice(0,16)}`));
 if(issuedAt){const d=new Date(issuedAt);doc.setCreationDate(d);doc.setModificationDate(d);}
 const green=rgb(0.05,0.25,0.18),grey=rgb(0.35,0.35,0.35),red=rgb(0.7,0.1,0.1),light=rgb(0.9,0.94,0.92);
 let page,y;
 const footer=(p,no)=>{p.drawLine({start:{x:M,y:M+10},end:{x:W-M,y:M+10},thickness:0.5,color:grey});
  p.drawText(safe(`Reference ${reference}   Fingerprint ${String(fingerprint).slice(0,16)}   Page ${no} of 2`),{x:M,y:M-2,size:7.5,font,color:grey});
  const b=confirmed?'Tax Lead: Confirmed':'Tax Lead: not yet confirmed';p.drawText(b,{x:W-M-bold.widthOfTextAtSize(b,7.5),y:M-2,size:7.5,font:bold,color:confirmed?green:red});};
 const head=p=>{p.drawText(safe(m.client.name),{x:M,y:H-M+4,size:8,font:bold,color:green});const w=m.status_word.toUpperCase();p.drawText(w,{x:W-M-bold.widthOfTextAtSize(w,8),y:H-M+4,size:8,font:bold,color:m.is_final?green:red});p.drawLine({start:{x:M,y:H-M},end:{x:W-M,y:H-M},thickness:0.6,color:green});};
 const para=(t,{size=9,f=font,gap=3,color=undefined,indent=0}={})=>{for(const ln of wrap(f,size,t,TEXT-indent)){page.drawText(ln,{x:M+indent,y,size,font:f,color});y-=size+2.5;}y-=gap;};
 // page 1
 page=doc.addPage([W,H]);head(page);y=H-M-24;
 page.drawText('Tax planning status',{x:M,y,size:18,font:bold,color:green});y-=18;
 page.drawText(safe(`As of ${m.as_of}. Financial year ${m.period.starts_on} to ${m.period.ends_on}.${m.client.pin?'  KRA PIN '+m.client.pin:''}`),{x:M,y,size:9,font,color:grey});y-=20;
 const x1=M+250,x2=M+380,x3=W-M;
 page.drawRectangle({x:M,y:y-4,width:TEXT,height:16,color:light});page.drawText('Figures in KES',{x:M+4,y,size:8.5,font:bold});
 const h1=safe(`Month from ${m.month_from||''}`),h2='Year to date';page.drawText(h1,{x:x2-bold.widthOfTextAtSize(h1,8.5),y,size:8.5,font:bold});page.drawText(h2,{x:x3-bold.widthOfTextAtSize(h2,8.5),y,size:8.5,font:bold});y-=18;
 for(const [label,key] of ROWS){
  if(!key){y-=3;page.drawText(label,{x:M+4,y,size:8.5,font:bold,color:green});y-=13;continue;}
  const strong=['profit','vat_payable','payroll_remittances'].includes(key),f=strong?bold:font;
  page.drawText(safe(label),{x:M+10,y,size:9,font:f});
  for(const [col,xr] of [[m.month,x2],[m.ytd,x3]]){const s=money(col[key]);page.drawText(s,{x:xr-f.widthOfTextAtSize(s,9),y,size:9,font:f});}
  y-=13;
 }
 y-=6;page.drawText('Status',{x:M+4,y,size:8.5,font:bold,color:green});y-=13;
 for(const l of m.lights){page.drawText(safe(`${l.label}: ${l.state}`),{x:M+10,y,size:9,font:bold,color:l.state==='Pass'?green:red});y-=12;}
 footer(page,1);
 // page 2
 page=doc.addPage([W,H]);head(page);y=H-M-24;
 page.drawText('Next actions and the firm position',{x:M,y,size:14,font:bold,color:green});y-=20;
 page.drawText('Next actions',{x:M,y,size:10,font:bold});y-=14;
 if(m.next_actions.length)for(const a of m.next_actions)para('- '+a,{indent:6});else para('Nothing is open.',{indent:6});
 y-=4;page.drawText('Firm position',{x:M,y,size:10,font:bold});y-=14;for(const a of m.position)para(a,{indent:6});
 y-=4;page.drawText('Staff comments',{x:M,y,size:10,font:bold});y-=14;para('Reviewed against the ledger and the filing calendar. Figures are planning figures until the Tax Lead confirms them and the return is filed.',{indent:6});
 y-=4;page.drawText('General explanation',{x:M,y,size:10,font:bold});y-=14;for(const a of m.explanation)para(a,{indent:6,size:8.5,color:grey});
 footer(page,2);
 return await doc.save();
}
