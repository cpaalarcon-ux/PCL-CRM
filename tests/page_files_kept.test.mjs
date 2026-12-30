// The browser may keep page files (code and styles) until the next release. It must never keep a page, release-info.json,
// the notification worker or the public letter pages, and a new release must ask for every file under a new address.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {build,builtHeaders,PAGE_FILE_CACHE} from '../scripts/build-site.mjs';
const root=path.resolve(import.meta.dirname,'..');
const source=fs.readFileSync(path.join(root,'_headers'),'utf8');

// Cloudflare Pages: rules run in file order, "! Name" takes off what earlier rules set, and a header set twice is joined.
function served(headers,url){
 const got={};
 for(const block of headers.trim().split(/\n\n+/)){
  const [rule,...lines]=block.split('\n');
  const match=new RegExp('^'+rule.replace(/[.+?^${}()|[\]\\]/g,'\\$&').replace('*','.*')+'$');
  if(!match.test(url))continue;
  const set=lines.map(l=>l.trim());
  for(const l of set.filter(l=>l.startsWith('! ')))delete got[l.slice(2)];
  for(const l of set.filter(l=>!l.startsWith('! '))){const i=l.indexOf(': '),k=l.slice(0,i),v=l.slice(i+2);got[k]=got[k]?got[k]+', '+v:v;}
 }
 return got;
}
const builds=[['production','/staff'],['staging','/staff-pilot']];

test('only page files are kept, and every address has one clear keep rule',()=>{
 for(const [env,page] of builds){
  const h=builtHeaders(source,page),cache=url=>served(h,url)['Cache-Control'];
  for(const f of ['/staff-pilot.mjs','/staff-pilot-auth.js','/staff-pilot.css','/staff-nav.mjs','/staff-session.mjs','/staff-suite.mjs','/vendor/pdfmake-0.2.20.min.js'])
   assert.equal(cache(f),PAGE_FILE_CACHE,env+' '+f);
  for(const f of [page,page+'.html','/verify','/verify.mjs','/verify.css','/letter','/letter.html','/letter.mjs','/release-info.json'])
   assert.equal(cache(f),'no-store',env+' '+f);
  for(const f of ['/staff-sw.js','/staff-app.webmanifest'])assert.equal(cache(f),'no-cache',env+' '+f);
 }
 assert.match(PAGE_FILE_CACHE,/^private, max-age=\d+, stale-while-revalidate=\d+$/);
 assert.ok(Number(PAGE_FILE_CACHE.match(/max-age=(\d+)/)[1])<=300,'a wrong copy is checked again within minutes');
});

test('the page keeps all its security headers in both builds',()=>{
 const staff=source.split('\n\n')[0].split('\n').slice(1).map(l=>l.trim()).filter(l=>!l.startsWith('Cache-Control'));
 for(const [,page] of builds)for(const url of [page,page+'.html']){
  const got=served(builtHeaders(source,page),url);
  for(const l of staff){const i=l.indexOf(': ');assert.equal(got[l.slice(0,i)],l.slice(i+2),url+' '+l.slice(0,i));}
 }
});

test('source files, which carry no release in their address, are still never stored',()=>{
 assert.match(source,/^\/staff-pilot\*\n  Cache-Control: no-store/);
});

test('a new release asks for every page file under a new address',()=>{
 const refs=commit=>{
  const name='dist-kept-test-'+process.pid+commit[0];
  try{
   const {out}=build({env:'production',out:name,commit}),found=new Set();
   for(const f of fs.readdirSync(out).filter(f=>/^(?!verify|letter).*\.(html|mjs|js|css)$/.test(f))){
    // Comments name files too; a real reference is a quoted address.
    for(const m of fs.readFileSync(path.join(out,f),'utf8').matchAll(/(?:from\s*|import\s*\(?\s*|src=|href=|new URL\()["'`]([^"'`\s]+\.(?:mjs|js|css)(?:\?[^"'`]*)?)["'`]/g)){
     if(!/^https:/.test(m[1])){assert.ok(m[1].endsWith('?release='+commit),f+' asks for '+m[1]);found.add(m[1]);}
    }
   }
   return found;
  }finally{fs.rmSync(path.join(root,name),{recursive:true,force:true});}
 };
 const first=refs('a'.repeat(40)),second=refs('b'.repeat(40));
 assert.ok(first.size>150);assert.equal(first.size,second.size);
 for(const url of second)assert.ok(!first.has(url));
});

test('when the workspace files cannot open, the kept copies are fetched again before the next try',()=>{
 const auth=fs.readFileSync(path.join(root,'staff-pilot-auth.js'),'utf8');
 assert.match(auth,/catch\(cause\) \{ await renewPageFiles\(\); throw Object\.assign\(new Error\('Workspace module failed'/);
 assert.match(auth,/fetch\(url,\{cache:'reload'/);
});
