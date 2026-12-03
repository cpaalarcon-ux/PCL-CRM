// Safety checks for files sent in Messenger: up to 25 MB (the Gmail attachment limit), any ordinary document type, no programs.
// Pure functions: the server runs them on the bytes it receives, tests run them on small samples.
export const MAX_BULK_BYTES=25*1024*1024;
export const BLOCKED_EXTENSIONS=new Set(['exe','msi','bat','cmd','com','scr','pif','js','mjs','jse','vbs','vbe','wsf','wsh','ps1','psm1','sh','bash','jar','class','dll','sys','apk','ipa','app','dmg','iso','img','lnk','reg','hta','cpl','msc','msp','gadget','appx','msix','deb','rpm','bin','run','swf','chm','xll','xlam','docm','xlsm','pptm','dotm','xltm']);
const ARCHIVE_EXTENSIONS=new Set(['zip','rar','7z','tar','gz','tgz','bz2','xz','cab']);
const MIME={pdf:'application/pdf',csv:'text/csv',txt:'text/plain',rtf:'application/rtf',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',xls:'application/vnd.ms-excel',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',doc:'application/msword',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',ppt:'application/vnd.ms-powerpoint',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',zip:'application/zip',eml:'message/rfc822',odt:'application/vnd.oasis.opendocument.text',ods:'application/vnd.oasis.opendocument.spreadsheet'};
export const BULK_MIME_TYPES=[...new Set([...Object.values(MIME),'application/octet-stream'])];
const extOf=name=>(String(name).toLowerCase().split('.').pop()||'');
const err=m=>{const e=new Error(m);e.status=400;return e;};
const startsWith=(b,sig)=>sig.every((x,i)=>b[i]===x);
const isProgram=b=>startsWith(b,[0x4d,0x5a])||startsWith(b,[0x7f,0x45,0x4c,0x46])||startsWith(b,[0xcf,0xfa,0xed,0xfe])||startsWith(b,[0xfe,0xed,0xfa,0xce])||startsWith(b,[0xca,0xfe,0xba,0xbe])||(b[0]===0x23&&b[1]===0x21);
// Names in a ZIP, read from its central directory (no unpacking). Returns {names,encrypted,total}.
export function zipEntries(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 let eocd=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-22-65535);i--){if(v.getUint32(i,true)===0x06054b50){eocd=i;break;}}
 if(eocd<0)throw err('This ZIP file could not be read. Create it again.');
 const count=v.getUint16(eocd+10,true);let p=v.getUint32(eocd+16,true);const names=[];let encrypted=false,total=0;
 if(count>2000)throw err('This ZIP holds too many files (limit 2,000). Split it into smaller ZIP files.');
 for(let i=0;i<count;i++){
  if(p+46>bytes.length||v.getUint32(p,true)!==0x02014b50)throw err('This ZIP file could not be read. Create it again.');
  const flags=v.getUint16(p+8,true),size=v.getUint32(p+24,true),n=v.getUint16(p+28,true),x=v.getUint16(p+30,true),c=v.getUint16(p+32,true);
  if(flags&1)encrypted=true;total+=size;names.push(new TextDecoder().decode(bytes.slice(p+46,p+46+n)));p+=46+n+x+c;
 }
 return {names,encrypted,total};
}
// Checks a file for Messenger. Returns {mime,ext}. Throws an error with a plain message and status 400.
export function checkBulkFile(name,bytes){
 if(bytes.length<5||bytes.length>MAX_BULK_BYTES)throw err('Send a file up to 25 MB.');
 const parts=String(name).toLowerCase().split('.');const ext=extOf(name);
 if(parts.slice(1).some(x=>BLOCKED_EXTENSIONS.has(x)))throw err('Programs and macro-enabled files cannot be sent here. Send the document without macros, or share it another way.');
 if(isProgram(bytes))throw err('This file is a program, not a document, so it cannot be sent here.');
 if(ext==='pdf'&&!startsWith(bytes,[0x25,0x50,0x44,0x46]))throw err('This file is not a real PDF.');
 if(ext==='png'&&!startsWith(bytes,[137,80,78,71]))throw err('This file is not a real PNG picture.');
 if((ext==='jpg'||ext==='jpeg')&&!startsWith(bytes,[255,216,255]))throw err('This file is not a real JPEG picture.');
 if(['xlsx','docx','pptx','zip','odt','ods'].includes(ext)&&!startsWith(bytes,[0x50,0x4b,3,4]))throw err('This file does not match its type. Open and save it again.');
 if(ext==='zip'){
  const z=zipEntries(bytes);
  if(z.encrypted)throw err('This ZIP is password-protected, so it cannot be checked. Send it without a password.');
  if(z.total>250*1024*1024)throw err('This ZIP expands to more than 250 MB. Send smaller parts.');
  for(const n of z.names){
   if(n.startsWith('/')||n.split('/').includes('..')||/^[a-z]:/i.test(n))throw err('This ZIP has an unsafe file path inside it.');
   const inner=n.toLowerCase().split('/').pop().split('.');
   if(inner.slice(1).some(x=>BLOCKED_EXTENSIONS.has(x)))throw err(`This ZIP contains a program or macro file (${n.split('/').pop()}), so it cannot be sent here.`);
   if(inner.length>1&&ARCHIVE_EXTENSIONS.has(inner.pop()))throw err('This ZIP contains another archive, which cannot be checked. Unpack it and send the files in one ZIP.');
  }
 }
 return {mime:MIME[ext]||'application/octet-stream',ext};
}
