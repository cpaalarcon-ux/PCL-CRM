// The one-page client tax report as an A4 PDF, in the approved navy layout. It draws the same layout the screen previews, always on one page:
// the row height shrinks to fit a twelve-month record. No staff name is printed; the footer carries the reference and the confirmation.
import {safe,wrap} from './letter-pdf.mjs';
const W=595.28,H=841.89,M=34,TEXT=W-2*M,LABEL=178,COL=(TEXT-LABEL)/5;
export async function clientTaxReportPdf(page_,{PDFDocument,StandardFonts,rgb},{reference,fingerprint,mark='',confirmed=false,issuedAt=null}){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 const hex=h=>rgb(parseInt(h.slice(0,2),16)/255,parseInt(h.slice(2,4),16)/255,parseInt(h.slice(4,6),16)/255);
 const navy=hex('1F3864'),pale=hex('DCE6F1'),good=hex('D9EFDC'),warn=hex('FFE3B3'),white=rgb(1,1,1),amber=hex('9C5700');
 doc.setTitle(safe(`${page_.title} tax position report`));doc.setAuthor(safe(page_.firm||'PCL Nexus'));doc.setCreator('PCL Nexus');doc.setProducer('PCL Nexus');doc.setSubject(safe(`${reference}. Fingerprint ${String(fingerprint).slice(0,16)}`));
 if(issuedAt){const d=new Date(issuedAt);doc.setCreationDate(d);doc.setModificationDate(d);}
 const page=doc.addPage([W,H]);
 const right=(t,x,y,size,f,color=navy)=>{const s=safe(t);page.drawText(s,{x:x-f.widthOfTextAtSize(s,size),y,size,font:f,color});};
 // Text that is too long for its space is drawn smaller, never cut.
 const fit=(t,size,f,width)=>{let s=size;while(s>5&&f.widthOfTextAtSize(safe(t),s)>width)s-=0.25;return s;};
 let y=H-M-14;
 page.drawText(safe(page_.title),{x:M,y,size:fit(page_.title,15,bold,TEXT),font:bold,color:navy});y-=6;
 page.drawLine({start:{x:M,y},end:{x:W-M,y},thickness:0.8,color:navy});y-=12;
 page.drawText(safe(page_.subtitle),{x:M,y,size:10,font:bold,color:navy});
 if(mark)page.drawText(safe(mark),{x:M+LABEL,y,size:10,font:bold,color:amber});
 right(page_.firm||'',W-M,y,fit(page_.firm||'',8.5,font,170),font);y-=12.5;
 page_.facts.forEach(([k,v],i)=>{page.drawText(safe(k),{x:M,y,size:8.5,font,color:navy});page.drawText(safe(v),{x:M+LABEL,y,size:fit(v,8.5,bold,TEXT-LABEL-(i===2?78:0)),font:bold,color:navy});if(i===2)right('Amounts in KES',W-M,y,8.5,font);y-=12;});
 y+=3;
 const noteSize=6.8,notes=page_.notes.flatMap(n=>wrap(font,noteSize,n,TEXT)),rows=page_.sections.reduce((n,s)=>n+s.rows.length+1,0);
 const bottom=M+16,gap=5,room=y-bottom-notes.length*(noteSize+1.7)-6-page_.sections.length*gap;
 const R=Math.min(12.2,room/rows),size=Math.min(8.2,R*0.72),lift=(R-size*0.72)/2;
 for(const s of page_.sections){
  page.drawRectangle({x:M,y:y-R,width:TEXT,height:R,color:navy});
  page.drawText(safe(s.no),{x:M+3,y:y-R+lift,size,font:bold,color:white});page.drawText(safe(s.title),{x:M+20,y:y-R+lift,size,font:bold,color:white});
  s.heads.forEach((h,i)=>{if(h)right(h,M+LABEL+COL*(i+1)-3,y-R+lift,fit(h,size,bold,COL-4),bold,white);});y-=R;
  for(const r of s.rows){
   const f=r.total?bold:font;if(r.total)page.drawRectangle({x:M,y:y-R,width:TEXT,height:R,color:pale});
   r.cells.forEach((c,i)=>{const x=M+LABEL+COL*i;if(c.tone)page.drawRectangle({x,y:y-R,width:COL,height:R,color:c.tone==='good'?good:warn});if(c.text)right(c.text,x+COL-3,y-R+lift,fit(c.text,size,f,COL-5),f);});
   page.drawText(safe(r.label),{x:M+3,y:y-R+lift,size:fit(r.label,size,f,LABEL-4),font:f,color:navy});y-=R;
  }
  y-=gap;
 }
 y-=noteSize;for(const n of notes){page.drawText(n,{x:M,y,size:noteSize,font,color:navy});y-=noteSize+1.7;}
 page.drawText(safe(`Reference ${reference}   Fingerprint ${String(fingerprint).slice(0,16)}   Page 1 of 1`),{x:M,y:M-6,size:7,font,color:navy});
 right(confirmed?'Confirmed by a Manager or Partner':'Not yet confirmed',W-M,M-6,7,bold,confirmed?navy:amber);
 return await doc.save();
}
