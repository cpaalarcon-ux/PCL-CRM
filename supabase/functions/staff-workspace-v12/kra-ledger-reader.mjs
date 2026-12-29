// Reads the general ledger a client downloads from KRA's iTax. KRA gives it as an old Excel file (.xls: an OLE container with a BIFF8 workbook), which nothing else in
// Nexus reads. This reader returns the text of the first sheet that holds the ledger and nothing more: no formulas, macros, links or formatting are followed.
import {fail} from './validation.mjs';
const MAX_BYTES=8*1024*1024,MAX_ROWS=20000,MAX_COLUMNS=40,NOT_READ='This Excel file could not be read. Download the general ledger from iTax again and upload it without opening or saving it.';
const OLE=[0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1],END=0xfffffffe,FREE=0xffffffff;
export const isOle=b=>b.length>=512&&OLE.every((x,i)=>b[i]===x);
// The workbook stream of the container. Every chain is limited by the size of the file, so a damaged or hostile file ends in a message and not in a loop.
function workbookStream(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),shift=v.getUint16(30,true),miniShift=v.getUint16(32,true);
 if(![9,12].includes(shift)||miniShift!==6)fail(400,NOT_READ);
 const size=1<<shift,perSector=size/4,total=Math.ceil(bytes.length/size),at=n=>(n+1)*size,u32=o=>o+4<=bytes.length?v.getUint32(o,true):fail(400,NOT_READ);
 const fatSectors=[];for(let i=0;i<109;i++){const s=u32(76+i*4);if(s<END-3)fatSectors.push(s);}
 for(let s=u32(68),n=0;s<END-3;n++){if(n>total)fail(400,NOT_READ);for(let i=0;i<perSector-1;i++){const x=u32(at(s)+i*4);if(x<END-3)fatSectors.push(x);}s=u32(at(s)+(perSector-1)*4);}
 if(fatSectors.length>total)fail(400,NOT_READ);
 const fat=[];for(const s of fatSectors)for(let i=0;i<perSector;i++)fat.push(at(s)+i*4+4<=bytes.length?u32(at(s)+i*4):FREE);
 const chain=start=>{const out=[];for(let s=start;s<END-3;s=fat[s]??END){if(out.length>total)fail(400,NOT_READ);out.push(s);}return out;};
 const join=(sectors,length,from,unit,src)=>{const out=new Uint8Array(sectors.length*unit);let n=0;for(const s of sectors){const part=src.subarray(from(s),from(s)+unit);out.set(part,n);n+=unit;}return length==null?out:out.subarray(0,length);};
 const read=start=>join(chain(start),null,at,size,bytes),dir=read(u32(48)),dv=new DataView(dir.buffer,dir.byteOffset,dir.byteLength),entries=[];
 for(let o=0;o+128<=dir.length;o+=128){const len=dv.getUint16(o+64,true);if(len<2||len>64)continue;let name='';for(let i=0;i<len-2;i+=2)name+=String.fromCharCode(dv.getUint16(o+i,true));entries.push({name,type:dir[o+66],start:dv.getUint32(o+116,true),size:dv.getUint32(o+120,true)});}
 const book=entries.find(e=>e.type===2&&/^(workbook|book)$/i.test(e.name));if(!book)fail(400,'This file is not an Excel workbook. Upload the general ledger as KRA gave it.');
 if(book.size>MAX_BYTES)fail(400,NOT_READ);
 if(book.size>=u32(56))return read(book.start).subarray(0,book.size);
 const root=entries.find(e=>e.type===5);if(!root)fail(400,NOT_READ);
 const small=read(root.start),miniFat=read(u32(60)),mv=new DataView(miniFat.buffer,miniFat.byteOffset,miniFat.byteLength),sectors=[];
 for(let s=book.start;s<END-3;s=s*4+4<=miniFat.length?mv.getUint32(s*4,true):END){if(sectors.length>small.length/64)fail(400,NOT_READ);sectors.push(s);}
 return join(sectors,book.size,s=>s*64,64,small);
}
function* records(b){for(let o=0;o+4<=b.length;){const id=b[o]|b[o+1]<<8,len=b[o+2]|b[o+3]<<8;if(o+4+len>b.length)return;yield {id,at:o,data:b.subarray(o+4,o+4+len)};o+=4+len;}}
// The shared strings can run over from one record to the next in the middle of a word; each new record then says again how its letters are stored.
function sharedStrings(parts){
 let p=0,o=0;const out=[],more=()=>{while(p<parts.length&&o>=parts[p].length){p++;o=0;}return p<parts.length;},byte=()=>more()?parts[p][o++]:fail(400,NOT_READ),u16=()=>byte()|byte()<<8,u32=()=>(u16()|u16()<<16)>>>0,skip=n=>{while(n>0){if(!more())fail(400,NOT_READ);const k=Math.min(n,parts[p].length-o);o+=k;n-=k;}};
 u32();const count=u32();if(count>400000)fail(400,NOT_READ);
 for(let i=0;i<count;i++){
  let left=u16(),flags=byte();const runs=flags&8?u16():0,extra=flags&4?u32():0;let s='',wide=flags&1;
  while(left>0){if(o>=parts[p].length){p++;o=0;if(p>=parts.length)fail(400,NOT_READ);wide=parts[p][o++]&1;}s+=String.fromCharCode(wide?u16():byte());left--;}
  skip(runs*4+extra);out.push(s);
 }
 return out;
}
const rk=n=>{let v;if(n&2)v=n>>2;else{const d=new DataView(new ArrayBuffer(8));d.setUint32(0,(n&0xfffffffc)>>>0);v=d.getFloat64(0);}return n&1?v/100:v;};
function xlsSheets(bytes){
 const b=workbookStream(bytes),sheets=[];let strings=[],sst=null,current=null,seen=false;
 const starts=new Map(),flush=()=>{if(sst){strings=sharedStrings(sst);sst=null;}};
 for(const r of records(b)){
  const d=r.data,v=new DataView(d.buffer,d.byteOffset,d.byteLength);
  if(r.id===0x3c){if(sst)sst.push(d);continue;}
  flush();
  if(r.id===0x2f)fail(400,'This Excel file is locked with a password. Upload the general ledger as KRA gave it.');
  if(r.id===0x809){if(!seen){seen=true;if(d.length<2||v.getUint16(0,true)!==0x600)fail(400,NOT_READ);}else current=starts.get(r.at)||(current&&!current.done?current:null);continue;}
  if(r.id===0xa){if(current)current.done=true;continue;}
  if(r.id===0x85&&d.length>=8){const wide=d[7]&1,n=d[6];let name='';for(let i=0;i<n;i++)name+=String.fromCharCode(wide?d[8+i*2]|d[9+i*2]<<8:d[8+i]);const s={name,rows:[],done:false};starts.set(v.getUint32(0,true),s);sheets.push(s);continue;}
  if(r.id===0xfc){sst=[d];continue;}
  if(!current||current.done||d.length<6)continue;
  const row=v.getUint16(0,true),col=v.getUint16(2,true),put=(c,x)=>{if(c>=MAX_COLUMNS||x==='')return;if(row>=MAX_ROWS)fail(400,`This ledger has more than ${MAX_ROWS} rows. Download it for one year at a time.`);(current.rows[row]||=[])[c]=x;};
  if(r.id===0xfd&&d.length>=10)put(col,strings[v.getUint32(6,true)]??'');
  else if(r.id===0x204&&d.length>=9){const n=v.getUint16(6,true),wide=d[8]&1;let s='';for(let i=0;i<n&&9+i*(wide?2:1)<d.length;i++)s+=String.fromCharCode(wide?v.getUint16(9+i*2,true):d[9+i]);put(col,s);}
  else if(r.id===0x203&&d.length>=14)put(col,v.getFloat64(6,true));
  else if(r.id===0x27e&&d.length>=10)put(col,rk(v.getInt32(6,true)));
  else if(r.id===0xbd)for(let i=0;4+i*6+6<=d.length-2;i++)put(col+i,rk(v.getInt32(4+i*6+2,true)));
 }
 return sheets.map(s=>({name:s.name,rows:Array.from(s.rows,x=>Array.from(x||[],y=>y??''))}));
}
// Rows of every sheet as plain values. A ledger that staff saved again as .xlsx or .csv is read by the ordinary reader, which is handed in by the caller.
export async function ledgerSheets(bytes,name,readOther){
 if(!(bytes instanceof Uint8Array)||bytes.length<16)fail(400,'Choose the general ledger file.');if(bytes.length>MAX_BYTES)fail(400,'The file is larger than 8 MB. Download the ledger for one year at a time.');
 if(isOle(bytes))return xlsSheets(bytes);
 if(/\.(xlsx|csv)$/i.test(name)&&readOther)return await readOther(bytes,name);
 if(/^\s*</.test(new TextDecoder('latin1').decode(bytes.subarray(0,64))))fail(400,'This file holds a web page and not the ledger. Sign in to iTax and download the general ledger again.');
 fail(400,'Upload the general ledger as KRA gave it (.xls), or the same file saved as .xlsx or .csv.');
}
