import test from 'node:test';import assert from 'node:assert/strict';
import {checkBulkFile,MAX_BULK_BYTES,zipEntries} from '../supabase/functions/staff-workspace-v12/bulk-file-rules.mjs';
const enc=s=>new TextEncoder().encode(s);
function zip(entries,{flags=0,size=10}={}){
 const parts=[],cd=[];let off=0;
 for(const n of entries){const nb=enc(n),lh=new Uint8Array(30+nb.length);const lv=new DataView(lh.buffer);lv.setUint32(0,0x04034b50,true);lv.setUint16(26,nb.length,true);lh.set(nb,30);parts.push(lh);
  const c=new Uint8Array(46+nb.length),cv=new DataView(c.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(8,flags,true);cv.setUint32(24,size,true);cv.setUint16(28,nb.length,true);cv.setUint32(42,off,true);c.set(nb,46);cd.push(c);off+=lh.length;}
 const cdLen=cd.reduce((s,x)=>s+x.length,0),e=new Uint8Array(22),ev=new DataView(e.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);ev.setUint32(12,cdLen,true);ev.setUint32(16,off,true);
 const all=[...parts,...cd,e],out=new Uint8Array(all.reduce((s,x)=>s+x.length,0));let p=0;for(const x of all){out.set(x,p);p+=x.length;}return out;
}
const bad=(n,b,re)=>assert.throws(()=>checkBulkFile(n,b),re);
test('ordinary documents pass, with the right type',()=>{
 assert.equal(checkBulkFile('a.pdf',enc('%PDF-1.7 hello')).mime,'application/pdf');
 assert.equal(checkBulkFile('notes.txt',enc('plain notes')).mime,'text/plain');
 assert.equal(checkBulkFile('deck.pptx',zip(['ppt/slide1.xml'])).ext,'pptx');
 assert.equal(checkBulkFile('mystery.dat',enc('some data here')).mime,'application/octet-stream');
 assert.equal(checkBulkFile('photos.zip',zip(['a/1.jpg','a/2.png','report.pdf'])).mime,'application/zip');
});
test('size limit is 25 MB',()=>{
 assert.equal(MAX_BULK_BYTES,26214400);
 bad('big.pdf',new Uint8Array(MAX_BULK_BYTES+1),/up to 25 MB/);bad('tiny.pdf',enc('%P'),/up to 25 MB/);
});
test('programs and macro files are refused by name, double extension and content',()=>{
 bad('setup.exe',enc('MZ....'),/Programs/);bad('invoice.pdf.exe',enc('%PDF-1'),/Programs/);bad('budget.xlsm',zip(['x']),/macro/);
 bad('notes.txt',new Uint8Array([0x4d,0x5a,1,2,3,4]),/program/);bad('readme.txt',enc('#!/bin/sh\nrm -rf /'),/program/);bad('script.sh',enc('echo hi there'),/Programs/);
 bad('fake.pdf',enc('not a pdf at all'),/real PDF/);bad('fake.jpg',enc('GIF89a....'),/real JPEG/);
});
test('ZIP contents are checked without unpacking',()=>{
 bad('x.zip',zip(['docs/ok.pdf','tools/run.exe']),/contains a program/);
 bad('x.zip',zip(['../evil.txt']),/unsafe/);bad('x.zip',zip(['/abs.txt']),/unsafe/);
 bad('x.zip',zip(['inner.zip']),/another archive/);
 bad('x.zip',zip(['a.txt'],{flags:1}),/password/);
 bad('x.zip',zip(['a.txt'],{size:300*1024*1024}),/250 MB/);
 bad('x.zip',enc('PK\x03\x04 broken'),/could not be read/);
 assert.deepEqual(zipEntries(zip(['a.txt','b/c.pdf'])).names,['a.txt','b/c.pdf']);
});
