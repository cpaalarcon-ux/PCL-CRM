// Checks on a PDF before it is kept as the final signed letter. This refuses files that can run something or carry
// another file: it is not an antivirus and does not claim to be. pdf-lib is passed in by the caller.
import {fail} from './validation.mjs';

const ACTIONS=new Set(['JavaScript','Launch','ImportData','SubmitForm','GoToE','Rendition','Movie','Sound','RichMediaExecute']);
const KEYS=new Set(['JS','JavaScript','EmbeddedFile','EmbeddedFiles','RichMedia','RichMediaContent','XFA']);
const TYPES=new Set(['EmbeddedFile','FileAttachment','RichMedia','Movie','Sound','Screen','3D']);

export async function checkFinalPdf(bytes,lib,what='letter'){
 if(!lib)fail(500,'PDF checking is not available.');
 const {PDFDocument,PDFDict,PDFArray,PDFName,PDFRawStream,PDFStream,PDFInvalidObject}=lib;
 let doc,pages;
 try{doc=await PDFDocument.load(bytes,{updateMetadata:false});pages=doc.getPageCount();}
 catch(e){fail(400,/encrypt/i.test(String(e?.message))?'This PDF is password protected. Save it without a password and upload it again.':`This PDF could not be read. Print the ${what} to PDF again and upload the new file.`);}
 if(!pages)fail(400,'This PDF has no pages.');
 const refuse=()=>fail(400,`This PDF contains a script, an attachment or an automatic action. Print the ${what} to PDF again and upload the new file.`);
 const name=v=>v instanceof PDFName?v.decodeText():null;
 const walk=(v,depth)=>{
  if(depth>60)refuse();
  if(v instanceof PDFInvalidObject)fail(400,`Part of this PDF could not be read. Print the ${what} to PDF again and upload the new file.`);
  if(v instanceof PDFStream||v instanceof PDFRawStream)v=v.dict;
  if(v instanceof PDFDict){
   for(const [k,x] of v.entries()){
    const key=name(k);
    if(KEYS.has(key)||(key==='S'&&ACTIONS.has(name(x)))||((key==='Type'||key==='Subtype')&&TYPES.has(name(x)))||(key==='AA'))refuse();
    walk(x,depth+1);
   }
  }else if(v instanceof PDFArray)for(let i=0;i<v.size();i++)walk(v.get(i),depth+1);
 };
 for(const [,object] of doc.context.enumerateIndirectObjects())walk(object,0);
 return {pages,...signed(bytes,doc,lib)};
}
// Digital signatures inside the PDF: how many, and whether the last one covers the file to its final byte. This shows that nothing was
// added after signing. It does not check who holds the certificate; a PDF reader or the certificate provider does that.
function signed(bytes,doc,{PDFDict,PDFArray,PDFName,PDFNumber}){
 let signatures=0,covers_all=false;
 for(const [,o] of doc.context.enumerateIndirectObjects()){
  const dicts=o instanceof PDFDict?[o,o.lookup(PDFName.of('V'))]:[];
  for(const d of dicts){
   const range=d instanceof PDFDict&&d.get(PDFName.of('Contents'))?d.lookup(PDFName.of('ByteRange')):null;if(!(range instanceof PDFArray)||range.size()!==4||(d!==o&&o.get(PDFName.of('V'))!==d))continue;
   const n=[0,1,2,3].map(i=>{const x=range.lookup(i);return x instanceof PDFNumber?x.asNumber():NaN;});signatures++;
   if(n[0]===0&&n[1]>0&&n[2]>n[1]&&n[2]+n[3]===bytes.length)covers_all=true;
  }
 }
 return {signatures,covers_all};
}
