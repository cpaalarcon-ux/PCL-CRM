// The firm's rule of 2 Jan 2027: an iTax VAT ZIP is not kept. Its data is picked up while it is uploaded, into one Excel workbook that is stored in the client's working area.
// The ZIP itself is deleted when a person confirms it, and 12 hours after the upload at the latest (itax-zip-actions.ts). The workbook holds every line of every KRA section file as KRA gave it, one sheet for each file, and a first sheet that says what was in the ZIP.
import JSZip from 'jszip';
import {fail} from './validation.mjs';
import {archiveMembers,sourceEntries} from './source-reader.mjs';
import {archivePins,readArchive,sectionFile} from './itax-archive-rules.mjs';
export const ITAX_WORKBOOK=/^iTax_VAT_[\w-]+\.xlsx$/;
export const isItaxFile=name=>/\.zip$/i.test(String(name||''))||ITAX_WORKBOOK.test(String(name||''));
const XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',DAY=new Date(Date.UTC(2027,0,1));
const esc=v=>String(v??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const col=n=>{let s='';for(;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
const base=name=>String(name||'').split(/[/\\]/).at(-1).trim();
// Every value stays text, so leading zeros, dates and amounts are exactly what KRA wrote. The size of the sheet is written too, because empty last columns are part of the KRA layout.
const sheetXml=rows=>{const cols=rows.reduce((n,r)=>Math.max(n,r.length),1);return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${col(cols)}${Math.max(1,rows.length)}"/><sheetFormatPr defaultColWidth="20" defaultRowHeight="15"/><sheetData>${rows.map((r,i)=>`<row r="${i+1}">${r.map((v,j)=>v===''||v==null?'':`<c r="${col(j+1)}${i+1}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;};
// The same sheets always give the same bytes, so a repeated upload is recognised as the same file.
export async function buildWorkbook(sheets){
 const zip=new JSZip(),put=(path,text)=>zip.file(path,text,{date:DAY,createFolders:false}),all=f=>sheets.map((s,i)=>f(s,i+1)).join('');
 put('[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${all((s,n)=>`<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)}</Types>`);
 put('_rels/.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
 put('xl/workbook.xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${all((s,n)=>`<sheet name="${esc(s.name)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`);
 put('xl/_rels/workbook.xml.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${all((s,n)=>`<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`)}</Relationships>`);
 sheets.forEach((s,i)=>put(`xl/worksheets/sheet${i+1}.xml`,sheetXml(s.rows)));
 return zip.generateAsync({type:'uint8array',compression:'DEFLATE',platform:'DOS'});
}
// null when the ZIP is not an iTax VAT download: such a file is stored as before. strict: an import source, where a ZIP that mixes iTax files with others is refused, never half read.
export async function unpackItax(bytes,name,{digest='',strict=false}={}){
 let entries;try{entries=await sourceEntries(bytes,name);}catch(e){if(strict&&/SEC_[A-Z]\d?_/.test(new TextDecoder('latin1').decode(bytes)))throw e;return null;}
 const m=await archiveMembers(bytes,name,entries),archive=readArchive(m.entries,m.kept);if(!archive)return null;
 // KRA puts its return form beside the section files. It is the only other member a pure iTax download has.
 const strange=[...m.entries.filter(e=>!sectionFile(e.name)),...m.kept.map(n=>({name:n}))].map(e=>base(e.name)).filter(n=>!/VAT.*\.(xls|xlsx|ods)$/i.test(n));
 if(strange.length){if(strict)fail(400,`This ZIP holds other files beside the iTax ones: ${strange.slice(0,5).join(', ')}. Upload those on their own, and the iTax ZIP as KRA gave it.`);return null;}
 if(!archive.lines.length)fail(400,`No transactions were found in this iTax ZIP, so there is nothing to pick up and it was not kept.${archive.problems.length?' '+archive.problems.slice(0,3).join(' '):''}`);
 const pins=archivePins(m.names);if(pins.length>1)fail(400,`This ZIP names more than one KRA PIN (${pins.join(', ')}). Upload one client at a time.`);
 const used=new Set(['Summary']),sheets=m.entries.map(e=>{
  const f=sectionFile(e.name),kind=f.self_supply?'SELF_SUPPLY':/WITHOUT/i.test(base(e.name))?'WITHOUT_PIN':/WITH/i.test(base(e.name))?'WITH_PIN':'OTHER';
  let n=1,title;do title=`SEC_${f.section}_${kind}${n>1?'_'+n:''}.CSV`;while(used.has(title)&&++n);used.add(title);return {name:title,source:base(e.name),rows:e.rows};});
 const money=n=>n==null?'':Number(n).toFixed(2),of=new Map(archive.files.map(f=>[f.name,f]));
 const summary={name:'Summary',rows:[['iTax VAT download'],['KRA PIN in the file',pins[0]||'Not named'],['Month',archive.months.map(x=>`${x.month} (${x.lines} lines)`).join(', ')],['Original file',name],['Fingerprint of the original (SHA-256)',digest],[],
  ['Amounts are before VAT, as KRA lists them. The original ZIP is deleted within 12 hours of the upload.'],[],['Sheet','File in the ZIP','Section','Group','Lines','Invoices KES','Credit notes KES','Net KES'],
  ...sheets.map(s=>{const f=of.get(s.source);return [s.name,s.source,f.label,f.part,String(f.lines),money(f.positive),money(f.credits),money(f.net)];}),
  ['All sales','','','',String(archive.sales.lines),money(archive.sales.positive),money(archive.sales.credits),money(archive.sales.net)],['All purchases','','','',String(archive.purchases.lines),money(archive.purchases.positive),money(archive.purchases.credits),money(archive.purchases.net)],
  ...(m.kept.length?[[],['Not copied: '+m.kept.map(base).join(', ')]]:[])]};
 const file_name=`iTax_VAT_${pins[0]||'no-PIN'}_${archive.month}.xlsx`;
 const count=(n,w)=>`${n} ${w}${n===1?'':'s'}`,kes=n=>Number(n).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
 // The confirmation on the screen: what was picked up and where it is.
 const message=`Data picked up: ${count(archive.lines.length,'line')} for ${archive.month} (${count(archive.sales.lines,'sales line')}, net KES ${kes(archive.sales.net)}; ${count(archive.purchases.lines,'purchase line')}, net KES ${kes(archive.purchases.net)}). Saved with this client's files as ${file_name}.${m.kept.length?` Not copied: ${m.kept.map(base).join(', ')}.`:''}${archive.problems.length?` Check: ${archive.problems.join(' ')}`:''}`;
 return {bytes:await buildWorkbook([summary,...sheets]),name:file_name,mime:XLSX,names:m.names,
  picked:{message,file_name,original:name,month:archive.month,lines:archive.lines.length,sales:{lines:archive.sales.lines,net:archive.sales.net},purchases:{lines:archive.purchases.lines,net:archive.purchases.net},not_copied:m.kept.map(base)}};
}
