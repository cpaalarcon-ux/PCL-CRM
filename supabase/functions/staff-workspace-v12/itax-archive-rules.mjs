// One iTax VAT download, read once (2 Jan 2027). The ZIP KRA gives for a VAT return holds one CSV for each part of each section, and an empty return form.
// These rules say what is in it: lines and signed totals for each file, sales and purchases net of credit notes, what is missing, and which credit notes find their invoice.
// Amounts are before VAT, as KRA lists them. Nothing is divided by 1.16 and no credit note is taken off twice. Nothing here reads or writes the database.
import {fail} from './validation.mjs';
import {parseKraCsv,SALES_SECTIONS,PURCHASE_SECTIONS,SECTION_LABELS,RATE_OF} from './kra-csv-rules.mjs';
import {isSelfSupply} from './import-profiles.mjs';
import {purchaseReference} from './purchase-upload.mjs';
const clean=v=>String(v??'').trim(),up=v=>clean(v).toUpperCase(),cents=v=>Math.round(Number(v||0)*100),kes=c=>c/100;
const reference=v=>up(purchaseReference(v));
const base=name=>String(name||'').split(/[/\\]/).at(-1).trim();
const SECTION_FILE=/^SEC_([A-Z]\d?)_(.*)\.CSV$/i;
// {section,part} of one KRA file name, or null. Only the sections Nexus knows have a label.
export function sectionFile(name){
 const m=SECTION_FILE.exec(base(name));if(!m)return null;
 const section=m[1].toUpperCase(),rest=m[2].toUpperCase();
 return {section,known:!!SECTION_LABELS[section],self_supply:isSelfSupply(name),part:isSelfSupply(name)?'Self-supply':/WITHOUT/.test(rest)?'No PIN, or not registered for VAT':/WITH/.test(rest)?'With a PIN':'Other'};
}
// KRA writes the taxpayer's PIN in the name of the ZIP and of the return form. Returns the PINs found.
export const archivePins=names=>[...new Set(names.flatMap(n=>String(n).split(/[/\\]/)).flatMap(n=>/VAT/i.test(n)?[...n.toUpperCase().matchAll(/(?:^|[^A-Z0-9])([A-Z]\d{9}[A-Z])(?![A-Z0-9])/g)].map(m=>m[1]):[]))];
export function assertArchiveClient(names,clientPin){
 const pins=archivePins(names),own=up(clientPin);
 if(own&&pins.length&&!pins.includes(own))fail(400,`This iTax file is for KRA PIN ${pins[0]}, but this client is ${own}. Nothing was read. Choose the right client or the right file.`);
}
const monthOf=lines=>{const n=new Map();for(const l of lines)n.set(l.invoice_date.slice(0,7),(n.get(l.invoice_date.slice(0,7))||0)+1);return [...n].sort((a,b)=>b[1]-a[1]||b[0].localeCompare(a[0]));};
const sums=lines=>{const t={lines:lines.length,positive_lines:0,positive:0,credit_lines:0,credits:0,net:0};for(const l of lines){const c=cents(l.net);t.net+=c;if(c<0){t.credit_lines++;t.credits+=c;}else{t.positive_lines++;t.positive+=c;}}for(const k of ['positive','credits','net'])t[k]=kes(t[k]);return t;};
// entries: [{name,rows}] of the CSV members; kept: names of the members that are not read. null when the file is not an iTax section download.
export function readArchive(entries,kept=[]){
 const found=entries.map(e=>({...e,file:sectionFile(e.name)})).filter(e=>e.file);if(!found.length)return null;
 const files=[],lines=[],problems=[];
 for(const e of found){
  const {section,known,part,self_supply}=e.file,name=base(e.name);
  if(!known){files.push({name,section,part,label:'Kept, not read',lines:e.rows.length,net:null,read:false});continue;}
  const x=parseKraCsv({rows:e.rows,section,month:''}),side=SALES_SECTIONS.includes(section)?'Sales':'Purchases';
  const empty=!e.rows.some(r=>r.some(v=>clean(v)));
  if(x.blocking.length&&!empty)problems.push(`${name}: ${x.blocking.slice(0,2).join(' ')}`);
  const own=x.lines.map(({raw,...l})=>({...l,section,part,self_supply,side,file:name,ref:reference(l.invoice_no),original_ref:reference(l.original_invoice)||null,original_date:section==='F'||section==='G'?clean(raw[10]):['B','C'].includes(section)?clean(raw[9]):''}));
  lines.push(...own);files.push({name,section,part,side,self_supply,label:SECTION_LABELS[section],rate:RATE_OF[section],read:!x.blocking.length||empty,vat_blank:own.filter(l=>l.vat_derived).length,...sums(own)});
 }
 const months=monthOf(lines),of=side=>lines.filter(l=>l.side===side),present=new Set(files.map(f=>f.section));
 const repeated=side=>{const seen=new Map();let same=0,different=0;for(const l of of(side)){const k=`${side==='Purchases'?up(l.party_pin)+'|':''}${l.ref}|${l.section}`,f=`${l.net}|${l.invoice_date}`;if(seen.has(k))seen.get(k)===f?same++:different++;else seen.set(k,f);}return {same,different};};
 return {files,lines,problems,kept:kept.map(base),month:months[0]?.[0]||null,months:months.map(([month,n])=>({month,lines:n})),
  sales:{...sums(of('Sales')),self_supply:sums(of('Sales').filter(l=>l.self_supply)),repeated:repeated('Sales'),by_rate:SALES_SECTIONS.filter(s=>present.has(s)).map(s=>({rate:RATE_OF[s],...sums(lines.filter(l=>l.section===s))}))},
  purchases:{...sums(of('Purchases')),repeated:repeated('Purchases'),by_rate:PURCHASE_SECTIONS.filter(s=>present.has(s)).map(s=>({rate:RATE_OF[s],...sums(lines.filter(l=>l.section===s))}))},
  vat_blank:lines.filter(l=>l.vat_derived).length,
  absent:[...SALES_SECTIONS,...PURCHASE_SECTIONS].filter(s=>!present.has(s)).map(s=>SECTION_LABELS[s])};
}
// What one credit note says about the invoice it reduces. earlier: [{side,ref,date,pin,rate,net,credited}] from the records of this client, credited = credit notes already taken off it.
// 'Matched' needs the reference, the date, the customer or supplier, the VAT category and enough left of the invoice. It is a proposal: a person still accepts the credit note.
const isoDate=v=>{const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(clean(v));return m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:/^\d{4}-\d\d-\d\d/.test(clean(v))?clean(v).slice(0,10):null;};
export function matchCredits(lines,earlier=[]){
 const index=new Map(),put=x=>{const k=x.side+'|'+x.ref;index.set(k,[...(index.get(k)||[]),x]);};
 for(const l of lines)if(l.net>0)put({side:l.side,ref:l.ref,date:l.invoice_date,pin:up(l.party_pin),rate:l.vat_category,net:cents(l.net),used:0,where:'this file'});
 for(const e of earlier)if(!(index.get(e.side+'|'+reference(e.ref))||[]).some(x=>x.where==='this file'&&x.pin===up(e.pin)&&x.rate===e.rate))put({side:e.side,ref:reference(e.ref),date:e.date,pin:up(e.pin),rate:e.rate,net:cents(e.net),used:cents(e.credited),where:'earlier records'});
 const out=lines.filter(l=>l.net<0).map(l=>{
  const base={side:l.side,invoice:l.ref,party:l.party_name,pin:l.party_pin,date:l.invoice_date,net:l.net,original:l.original_ref,original_date:isoDate(l.original_date)},give=(status,reason,where=null)=>({...base,status,reason,where});
  if(!l.original_ref)return give('Missing','The file names no original invoice.');
  const all=index.get(l.side+'|'+l.original_ref)||[];
  if(!all.length)return give('Missing',`Original invoice ${l.original_ref} is not in this file or in the records of this client.`);
  const score=x=>(x.pin===up(l.party_pin)?4:0)+(x.rate===l.vat_category?2:0)+(x.date===base.original_date?1:0),best=[...all].sort((a,b)=>score(b)-score(a)),hit=best[0];
  if(best[1]&&score(best[1])===score(hit))return give('Check',`More than one invoice has the number ${l.original_ref}.`,hit.where);
  const why=[];
  if(hit.pin!==up(l.party_pin))why.push(l.side==='Purchases'?'the supplier PIN differs':!l.party_pin?`the invoice names customer ${hit.pin}, the credit note names none`:'the customer PIN differs');
  if(hit.rate!==l.vat_category)why.push(`the invoice is at ${hit.rate}, the credit note at ${l.vat_category}`);
  if(base.original_date&&hit.date!==base.original_date)why.push(`the invoice is dated ${hit.date}, the credit note says ${base.original_date}`);
  else if(!base.original_date)why.push('the credit note gives no date for the invoice');
  if(-cents(l.net)>hit.net-hit.used+1)why.push('it is more than what is left of the invoice');
  if(why.length)return give('Check',why.join('; ').replace(/^./,c=>c.toUpperCase())+'.',hit.where);
  hit.used+=-cents(l.net);return give('Matched',`Found in ${hit.where}.`,hit.where);
 });
 const count=(side,status)=>out.filter(x=>x.side===side&&x.status===status).length,part=side=>({matched:count(side,'Matched'),check:count(side,'Check'),missing:count(side,'Missing')});
 return {list:out,sales:part('Sales'),purchases:part('Purchases')};
}
