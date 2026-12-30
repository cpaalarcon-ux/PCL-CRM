// The printed P9 tax deduction card (KRA form P9A, Appendix 2A), one landscape page for one employee.
// It is drawn only from the kept card, with the release date as its date, so the same version always produces the same bytes. A change of layout needs a new layout code.
import {safe,wrap} from './letter-pdf.mjs';
import {P9_COLUMNS,MONTHS} from './p9-rules.mjs';
const n2=c=>c===null||c===undefined?'':(c/100).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const HEAD={A:'Basic salary',B:'Benefits (non-cash)',C:'Value of quarters',D:'Total gross pay',E1:'E1: 30% of pay',E2:'E2: actual',E3:'E3: fixed limit',E:'Lowest of E1, E2, E3',F:'Housing levy (AHL)',G:'SHIF',H:'Post-retire- ment medical',I:'Owner- occupied interest',J:'Total deductions E to I',K:'Chargeable pay (D-J)',L:'Tax charged',M:'Personal relief',N:'Insurance relief',O:'PAYE tax (L-M-N)'};
export async function p9Pdf({card,version,released_at},{PDFDocument,StandardFonts,rgb}){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),when=new Date(released_at);
 doc.setTitle(safe(`P9 ${card.year} ${card.name} version ${version}`));doc.setAuthor(safe(card.employer.name));doc.setCreator('PCL Nexus');doc.setProducer('PCL Nexus');doc.setCreationDate(when);doc.setModificationDate(when);
 const W=841.89,H=595.28,M=28,ink=rgb(0,0,0),shade=rgb(0.93,0.93,0.93),page=doc.addPage([W,H]);
 const put=(t,x,y,size,f=font)=>page.drawText(safe(t),{x,y,size,font:f,color:ink}),centre=(t,y,size,f)=>put(t,(W-f.widthOfTextAtSize(safe(t),size))/2,y,size,f);
 centre('KENYA REVENUE AUTHORITY',H-38,11,bold);centre('DOMESTIC TAXES DEPARTMENT',H-51,9,bold);centre(`TAX DEDUCTION CARD YEAR ${card.year}`,H-65,11,bold);put('P9A',W-M-22,H-38,11,bold);
 const fact=(label,value,x,y,w)=>{put(label,x,y,8.5);const at=x+font.widthOfTextAtSize(label,8.5)+5;let size=9;while(size>6&&bold.widthOfTextAtSize(safe(value),size)>x+w-at)size-=0.5;put(value,at,y,size,bold);};
 fact("Employer's name:",card.employer.name,M,H-88,500);fact("Employer's PIN:",card.employer.pin,560,H-88,250);
 fact("Employee's main name:",card.surname,M,H-103,500);fact("Employee's PIN:",card.pin,560,H-103,250);
 fact("Employee's other names:",card.other_names,M,H-118,500);
 const first=48,cw=(W-2*M-first)/P9_COLUMNS.length,top=H-130,headH=50,rowH=17.5,x=i=>M+first+i*cw,rows=[...MONTHS.map((m,i)=>[m,card.rows[i],false]),['TOTAL',card.totals,true]];
 page.drawRectangle({x:M,y:top-headH,width:W-2*M,height:headH,color:shade});page.drawRectangle({x:M,y:top-headH-13*rowH,width:W-2*M,height:rowH,color:shade});
 put('Month',M+3,top-14,7,bold);
 P9_COLUMNS.forEach(([l],i)=>{let y=top-9;for(const ln of wrap(font,6,HEAD[l],cw-4)){put(ln,x(i)+2,y,6);y-=7;}put(l,x(i)+cw/2-bold.widthOfTextAtSize(l,7.5)/2,top-headH+4,7.5,bold);});
 rows.forEach(([label,r,total],k)=>{const y=top-headH-(k+1)*rowH+5.5,f=total?bold:font;put(label,M+3,y,7,f);
  P9_COLUMNS.forEach(([l],i)=>{if(!r||total&&['E1','E3'].includes(l))return;const v=n2(r[l]);let size=7;while(size>4.5&&f.widthOfTextAtSize(v,size)>cw-4)size-=0.25;put(v,x(i)+cw-2-f.widthOfTextAtSize(v,size),y,size,f);});});
 const bottom=top-headH-13*rowH,line=(a,b,c,d,t=0.5)=>page.drawLine({start:{x:a,y:b},end:{x:c,y:d},thickness:t,color:ink});
 line(M,top,W-M,top);for(let k=0;k<=13;k++)line(M,top-headH-k*rowH,W-M,top-headH-k*rowH);line(M,top,M,bottom);line(W-M,top,W-M,bottom);for(let i=0;i<P9_COLUMNS.length;i++)line(x(i),top,x(i),bottom);
 let y=bottom-18;put('To be completed by employer at end of year',M,y,8.5,bold);y-=14;
 fact('Total chargeable pay (Col. K) KES:',n2(card.totals.K),M,y,330);fact('Total tax (Col. O) KES:',n2(card.totals.O),400,y,300);y-=18;
 const notes=['Amounts are in Kenya shillings. A blank month means the employee was not on that month\'s payroll. E is the defined contribution retirement scheme deduction.'];
 if(card.totals.I>0)notes.push('Owner-occupied interest (Col. I): attach the interest certificate from the lender and the employee\'s signed declaration.');
 if(version>1)notes.push(`Version ${version}. It replaces every earlier version of this card for ${card.year}.`);
 for(const n of notes)for(const ln of wrap(font,7.5,n,W-2*M)){put(ln,M,y,7.5);y-=10;}
 put(`Version ${version} · issued ${new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'Africa/Nairobi'}).format(when)} · from the confirmed payroll`,M,18,7);
 return await doc.save({useObjectStreams:false});
}
