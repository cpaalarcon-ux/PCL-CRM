// Electronic evidence certificate for an issued letter (Evidence Act, section 106B). Nexus fills it in from its own records when the
// letter is issued; it has no effect until the named responsible person has read it, agrees with it and signs it.
import {safe,wrap} from './letter-pdf.mjs';

const when=v=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:'Africa/Nairobi'}).format(new Date(v))+' EAT';
const day=v=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(String(v).slice(0,10)+'T00:00:00Z'));

// Everything known at issue, kept with the letter so that later changes to staff or firm records do not alter it.
export function certificateRecord({letter,file,people,firm,issued_at,release}){
 const person=id=>{const p=people.find(x=>x.staff_id===id);return p?{name:p.full_name,role:p.role}:null;};
 return {
  prepared_at:issued_at,reference:letter.reference,version:letter.version,firm_name:firm.legal_name,letter_date:String(letter.letter_date).slice(0,10),
  record:{file_name:file.file_name,sha256:file.sha256,size_bytes:Number(file.file_size_bytes),pages:file.page_count,format:'PDF'},
  production:[
   {step:'Letter prepared in PCL Nexus',by:person(letter.prepared_by),at:letter.created_at},
   {step:letter.review_waived_reason?'Issued without a second reviewer, reason recorded':'Letter reviewed',by:person(letter.reviewed_by),at:letter.reviewed_at,...(letter.review_waived_reason?{note:letter.review_waived_reason}:{})},
   {step:'Signed PDF uploaded',by:person(file.uploaded_by),at:file.uploaded_at},
   {step:'Letter issued and locked',by:person(letter.issued_by),at:issued_at},
  ],
  signatory:person(letter.signatory_id),signing:file.checks?.signing||null,signed_on:letter.signed_on?String(letter.signed_on).slice(0,10):null,
  system:{name:'PCL Nexus',description:'The firm\'s practice management system: a web application with a PostgreSQL database and private file storage hosted by Supabase.',release:release||'not recorded',upload_device:file.device||'not recorded'},
 };
}

export async function certificatePdf(c,{signatory,fault,exported_at,exported_by,status},{PDFDocument,StandardFonts,rgb}){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 const at=new Date(exported_at);doc.setTitle(safe(`Certificate for ${c.reference}`));doc.setAuthor(safe(c.firm_name));doc.setCreator('PCL Nexus');doc.setProducer('PCL Nexus');doc.setCreationDate(at);doc.setModificationDate(at);
 const W=595.28,H=841.89,M=56,width=W-2*M,grey=rgb(0.35,0.35,0.35);let page=doc.addPage([W,H]),y=H-M,no=1;
 const foot=()=>page.drawText(safe(`${c.reference}, version ${c.version} · Certificate exported ${when(exported_at)} by ${exported_by} · Page ${no}`),{x:M,y:28,size:7.5,font,color:grey});
 const room=h=>{if(y-h<M){foot();page=doc.addPage([W,H]);no++;y=H-M;}};
 const para=(t,{size=10,f=font,gap=5,indent=0}={})=>{for(const ln of wrap(f,size,t,width-indent)){room(size+3);page.drawText(ln,{x:M+indent,y,size,font:f});y-=size+3;}y-=gap;};
 const head=t=>{room(48);y-=4;para(t,{size:11,f:bold,gap:3});};
 const who=p=>p?`${p.name}${p.role?', '+p.role:''}`:'not recorded';
 para('Certificate for an electronic record',{size:15,f:bold,gap:2});para('Evidence Act (Cap. 80), section 106B',{size:10,gap:10});
 head('1. The electronic record');
 para(`Letter ${c.reference}, version ${c.version}, dated ${day(c.letter_date)}, issued by ${c.firm_name}. Status on the day of export: ${status}.`);
 para(`File: ${c.record.file_name}, ${c.record.format}, ${c.record.pages} page(s), ${c.record.size_bytes} bytes.`);
 para('SHA-256 fingerprint of the file:',{gap:0});para(c.record.sha256,{size:9});
 para('This certificate covers the copy or printout of that file produced with it.');
 head('2. How the record was produced');
 for(const p of c.production)para(`${p.step}: ${who(p.by)}, ${p.at?when(p.at):'time not recorded'}.${p.note?' Reason recorded: '+p.note:''}`,{gap:2});
 y-=3;para(`Signatory of the letter: ${who(c.signatory)}.${c.signed_on?' Signed on '+day(c.signed_on)+'.':''}${c.signing?.method==='Digital certificate'?` Signed with a digital certificate (${c.signing.provider}); the signature covers the whole file.`:''}`);
 head('3. The system and device');
 para(`${c.system.name}. ${c.system.description} Release: ${c.system.release}.`);para(`Device used to upload the signed PDF, as its browser described itself: ${c.system.upload_device}.`);
 head('4. Statement of the responsible person');
 para('To the best of my knowledge and belief:',{gap:2});
 para('(a) the record was produced by PCL Nexus during a period in which the system was used regularly to store and process information for the firm\'s activities, by persons having lawful control over its use;',{indent:14,gap:2});
 para('(b) information of the kind contained in the record was regularly entered into the system in the ordinary course of those activities;',{indent:14,gap:2});
 para(fault?`(c) throughout the material part of that period the system was operating properly, except as follows, which did not affect the record or the accuracy of its contents: ${fault}`:'(c) throughout the material part of that period the system was operating properly;',{indent:14,gap:2});
 para('(d) the information in the record reproduces, or is derived from, information entered into the system in the ordinary course of those activities.',{indent:14});
 head('5. Signature');
 room(110);para(`Name: ${signatory.full_name}`,{gap:2});para(`Position: ${signatory.role}, responsible for the operation of PCL Nexus`,{gap:26});
 for(const label of ['Signature','Date','Place']){room(28);page.drawText(label+':',{x:M,y,size:10,font});page.drawLine({start:{x:M+62,y:y-2},end:{x:M+300,y:y-2},thickness:0.6,color:grey});y-=26;}
 para('Prepared by PCL Nexus from its records. It has no effect until signed. The person who signs must first confirm that every statement is true.',{size:8.5});
 foot();return await doc.save({useObjectStreams:false});
}
