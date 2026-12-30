import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import zlib from 'node:zlib';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..');
const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const PDFLib=require(path.join(root,'supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));
const v12='../supabase/functions/staff-workspace-v12/';
const {libraryAction,libraryFile,libraryUpload}=await import(v12+'library-actions.ts');
const {readPng,writePng,cleanPage,markedPage}=await import(v12+'page-image.mjs');
const id=()=>crypto.randomUUID();
const day=n=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date(Date.now()+n*864e5));
const sha=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
async function pdf(pages=2,change=()=>{}){const d=await PDFLib.PDFDocument.create();for(let i=0;i<pages;i++)d.addPage([300,300]).drawText('Fictional policy '+i);change(d);return new Uint8Array(await d.save());}
const picture=(w=300,h=400,colour=false)=>writePng({width:w,height:h,channels:colour?3:1,pixels:new Uint8Array(w*h*(colour?3:1)).map((_,i)=>colour&&i%3===0?200:255)});

test('page pictures are rebuilt from their pixels and carry the reader’s mark',()=>{
 // A browser canvas writes RGBA with any of the five row filters, and may add text chunks.
 const w=220,h=210,rgba=new Uint8Array(w*h*4).map((_,i)=>i%4===3?255:(i*7+(i>>9))&255),bpp=4,line=w*4,raw=new Uint8Array((line+1)*h);
 for(let y=0;y<h;y++){const f=y%5;raw[y*(line+1)]=f;for(let i=0;i<line;i++){const at=(yy,ii)=>yy<0||ii<0?0:rgba[yy*line+ii],a=at(y,i-bpp),b=at(y-1,i),c=i<bpp?0:at(y-1,i-bpp),p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);raw[y*(line+1)+1+i]=rgba[y*line+i]-(f===0?0:f===1?a:f===2?b:f===3?(a+b)>>1:pa<=pb&&pa<=pc?a:pb<=pc?b:c);}}
 const base=writePng({width:w,height:h,channels:3,pixels:new Uint8Array(w*h*3)}),chunk=(name,body)=>{const o=Buffer.alloc(body.length+12);o.writeUInt32BE(body.length,0);o.write(name,4,'latin1');Buffer.from(body).copy(o,8);return o;};
 const head=Buffer.from(base.slice(16,29));head[9]=6;const file=new Uint8Array(Buffer.concat([Buffer.from(base.slice(0,8)),chunk('IHDR',head),chunk('tEXt',Buffer.from('Comment hidden words')),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
 const got=readPng(file);assert.equal(got.channels,3);for(const i of [0,5,999,w*h-1])assert.deepEqual([...got.pixels.slice(i*3,i*3+3)],[...rgba.slice(i*4,i*4+3)]);
 const clean=cleanPage(file).bytes;assert.ok(!Buffer.from(clean).includes('hidden words'));assert.deepEqual(readPng(clean).pixels,got.pixels);
 const white=picture(),a=readPng(markedPage(white,'STAFF1 30 Dec 2026')).pixels,b=readPng(markedPage(white,'STAFF2 30 Dec 2026')).pixels;assert.ok(a.some(x=>x<255));assert.notDeepEqual(a,b,'each reader gets a different mark');
 for(const wrong of [new Uint8Array(80),file.slice(0,300),picture(300,400).slice(0,-20)])assert.throws(()=>cleanPage(wrong),/could not be read/);
 assert.throws(()=>cleanPage(writePng({width:100,height:100,channels:1,pixels:new Uint8Array(1e4)})),/wrong size/);
});

test('shared library: who may read, publish, download and see the record',async t=>{
 const db=new PGlite(),F=id(),F2=id(),actors={},files=new Map();t.after(()=>db.close());
 const make=run=>{const tx=async(parts,...v)=>(await run(parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),''),v)).rows;tx.json=x=>JSON.stringify(x);tx.savepoint=async fn=>{await db.exec('savepoint s');try{const r=await fn(tx);await db.exec('release savepoint s');return r;}catch(e){await db.exec('rollback to savepoint s');throw e;}};return tx;};
 const tx=make((q,v)=>db.query(q,v));
 const as=async(who,fn)=>{const a=actors[who];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}};
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name,physical_address) values(${F},'LIBA','Fictional Library Firm','Plot 1, Nairobi'),(${F2},'LIBB','Second Fictional Firm','Plot 2, Nairobi')`;
 const add=async(name,role,firms=[F],manager=null)=>{const a=actors[name]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role,full_name:'Fictional '+name};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before,manager_id) values(${a.staff_id},${a.auth_user_id},${name},${name.toLowerCase()},${a.full_name},${role},'Permanent','2030-12-31','Active',now()-interval '1 day',${manager&&actors[manager].staff_id})`;
  await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;for(const f of firms)await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${f},'Assigned')`;};
 await add('Partner','PARTNER',[F,F2]);await add('Manager','MANAGER');await add('Manager2','MANAGER');await add('Supervisor','SUPERVISOR',[F],'Manager');await add('Assistant','ASSISTANT',[F],'Supervisor');await add('Loose','ASSISTANT');await add('Intern','INTERN',[F],'Supervisor');await add('Outside','MANAGER',[F2]);await add('OutsideStaff','ASSISTANT',[F2]);await add('Admin','ADMIN');
 const S=n=>actors[n].staff_id;
 const storage={async upload(k,b){files.set(k,Uint8Array.from(b));return {error:null};},async download(k){return files.has(k)?{data:new Blob([files.get(k)])}:{error:{message:'missing'}};}};
 const call=(who,action,p={})=>as(who,a=>libraryAction(tx,a,{action:'library_'+action,...p}));
 const file=(who,action,p)=>as(who,a=>libraryFile(tx,a,{action:'library_'+action,...p},storage));
 const up=(who,fields)=>{const f=new FormData();for(const [k,v] of Object.entries(fields))f.set(k,v);return as(who,a=>libraryUpload(tx,a,f,storage,PDFLib,[],[]));};
 const vrow=async v=>(await tx`select * from erp_private.library_versions where version_id=${v}`)[0],rev=async v=>String((await vrow(v)).revision),irev=async i=>String((await tx`select revision from erp_private.library_items where item_id=${i}`)[0].revision);
 const base=(p={})=>({request_id:id(),firm_id:F,owner_id:S('Manager'),title:'Fictional leave policy',category:'Firm policies and procedures',classification:'Internal',version_label:'1.0',effective_on:day(0),review_on:day(365),audience:[{kind:'Firm',value:F}],no_personal_records:'on',...p});
 const fill=async(who,v,pages=2)=>{const bytes=await pdf(pages),r=await up(who,{version_id:v,file:new File([bytes],'policy.pdf')});for(let n=1;n<=pages;n++)await up(who,{version_id:v,part:'page',page_no:String(n),sha256:r.sha256,file:new File([picture()],'p.png')});return r;};
 const step=async(who,action,v,p={})=>call(who,action,{version_id:v,revision:await rev(v),...p});
 const readers=async(v,who='Partner')=>{const x=await vrow(v),i=(await tx`select firm_id from erp_private.library_items where item_id=${x.item_id}`)[0];return (await call(who,'recipients',{firm_id:i.firm_id,audience:x.audience})).total;};
 const publish=async(who,v,p={})=>step(who,'publish',v,{readers:await readers(v),...p});
 const make1=async(p,by='Manager',approver='Manager2')=>{const d=await call(by,'save',base(p));await fill(by,d.version_id);await step(by,'submit',d.version_id);await publish(approver,d.version_id);return d;};

 // Preparing: leaders only, and the rules on audience and personal records.
 await assert.rejects(()=>call('Supervisor','save',base()),/Manager or Partner/);await assert.rejects(()=>call('Admin','list'),/not part of your role/);
 await assert.rejects(()=>call('Manager','save',base({no_personal_records:''})),/client or personal staff record/);
 await assert.rejects(()=>call('Manager','save',base({classification:'Confidential',audience:[{kind:'All staff'}]})),/cannot go to all staff/);
 await assert.rejects(()=>call('Manager','save',base({category:'Restricted internal publications'})),/is Confidential/);
 await assert.rejects(()=>call('Outside','save',base({owner_id:S('Outside')})),e=>e.code==='42501');
 const rid=id(),d=await call('Manager','save',base({request_id:rid}));assert.equal((await call('Manager','save',base({request_id:rid}))).version_id,d.version_id,'a repeated save adds nothing');

 // The PDF: only a clean one, with one picture for each page.
 const V=d.version_id;await assert.rejects(()=>step('Manager','submit',V),/every page is ready/);
 await assert.rejects(()=>up('Manager',{version_id:V,file:new File(['%PDF-1.4 nothing'],'x.pdf')}),/could not be read/);
 await assert.rejects(async()=>up('Manager',{version_id:V,file:new File([await pdf(1,x=>x.addJavaScript('a','app.alert(1)'))],'x.pdf')}),/script, an attachment/);
 await assert.rejects(async()=>up('Manager',{version_id:V,file:new File([await pdf(1)],'x.txt')}),/Choose a PDF/);
 await assert.rejects(async()=>up('Manager2',{version_id:V,file:new File([await pdf(1)],'x.pdf')}),/not available|your own draft/);
 const first=await up('Manager',{version_id:V,file:new File([await pdf(2)],'policy.pdf')});assert.equal(first.page_count,2);
 await up('Manager',{version_id:V,part:'page',page_no:'1',sha256:first.sha256,file:new File([picture()],'p.png')});
 await assert.rejects(()=>step('Manager','submit',V),/every page is ready/);
 await assert.rejects(()=>up('Manager',{version_id:V,part:'page',page_no:'3',sha256:first.sha256,file:new File([picture()],'p.png')}),/does not exist/);
 await assert.rejects(()=>up('Manager',{version_id:V,part:'page',page_no:'2',sha256:'0'.repeat(64),file:new File([picture()],'p.png')}),/PDF of this draft changed/);
 await up('Manager',{version_id:V,part:'page',page_no:'2',sha256:first.sha256,file:new File([picture()],'p.png')});
 assert.equal((await call('Assistant','list')).total,0,'a draft is not visible');await step('Manager','submit',V);
 await assert.rejects(async()=>as('Manager',()=>tx`update erp_private.library_versions set title='Changed quietly' where version_id=${V}`),/Only a draft can be changed/);
 assert.equal((await call('Manager2','list')).waiting,1);assert.equal((await call('Manager','list')).waiting,0);

 // Publishing: another person, who has seen the readers.
 const people=(await call('Manager2','recipients',{firm_id:F,audience:[{kind:'Firm',value:F}]})).rows.map(x=>x.full_name);assert.ok(people.includes('Fictional Intern')&&!people.includes('Fictional Outside')&&!people.includes('Fictional Admin'));
 await assert.rejects(()=>publish('Manager',V),/Another Manager or a Partner/);await assert.rejects(()=>step('Manager2','publish',V,{readers:1}),/list of readers changed/);
 await assert.rejects(async()=>as('Manager',()=>tx`update erp_private.library_versions set status='Published',approved_by=${S('Manager')},published_at=now() where version_id=${V}`),/Another person publishes/);
 await step('Manager2','return',V,{note:'Add the leave form'});assert.equal((await vrow(V)).return_note,'Add the leave form');await step('Manager','submit',V);await publish('Manager2',V);

 // Reading: pictures only, marked, never the file reference; other firms see nothing.
 assert.deepEqual((await call('Intern','list')).rows.map(x=>x.title),['Fictional leave policy']);assert.equal((await call('Outside','list')).total,0);assert.equal((await call('OutsideStaff','list')).total,0);
 const open=await call('Assistant','open',{item_id:d.item_id});assert.equal(open.current_version_id,V);assert.ok(!('object_key' in open.versions[0]));assert.deepEqual(open.may,{download:false,print:false});assert.equal(open.grants.length,0);
 const pg=await file('Assistant','page',{version_id:V,page_no:1});assert.equal(pg.mime,'image/png');assert.notDeepEqual(readPng(pg.blob).pixels,readPng(picture()).pixels);
 await assert.rejects(()=>file('Assistant','page',{version_id:V,page_no:9}),/does not exist/);
 for(const who of ['Outside','OutsideStaff'])assert.match((await file(who,'page',{version_id:V,page_no:1})).library_refused,/not available/);
 assert.match((await file('OutsideStaff','page',{version_id:id(),page_no:1})).library_refused,/not available/);
 await assert.rejects(()=>call('Outside','open',{item_id:d.item_id}),/not available/);await assert.rejects(()=>file('Admin','page',{version_id:V,page_no:1}),/not part of your role/);
 await assert.rejects(async()=>as('Assistant',()=>tx`insert into erp_private.library_grants(item_id,staff_id,permission,reason,granted_by) values(${d.item_id},${S('Assistant')},'Download','Help myself',${S('Assistant')})`),e=>e.code==='42501');

 // Download and print: separate, from a Partner, until the day given.
 assert.match((await file('Assistant','download',{version_id:V})).library_refused,/Partner/);assert.match((await file('Partner','download',{version_id:V})).library_refused,/Partner/,'nobody downloads without a recorded permission');
 await assert.rejects(()=>call('Manager','grant',{item_id:d.item_id,staff_id:S('Assistant'),permission:'Download',reason:'Needed offline'}),/Partner decides/);
 await assert.rejects(()=>call('Partner','grant',{item_id:d.item_id,staff_id:S('OutsideStaff'),permission:'Download',reason:'Needed offline'}),/may not read/);
 await call('Partner','grant',{item_id:d.item_id,staff_id:S('Assistant'),permission:'Download',reason:'Needed offline',expires_on:day(5)});
 const got=await file('Assistant','download',{version_id:V});assert.equal(got.name,'policy.pdf');assert.equal(await sha(new Uint8Array(await got.blob.arrayBuffer())),first.sha256);
 assert.match((await file('Assistant','print',{version_id:V,page_no:1})).library_refused,/Printing needs/);
 const g=(await call('Partner','open',{item_id:d.item_id})).grants[0];await call('Partner','grant_end',{grant_id:g.grant_id});assert.match((await file('Assistant','download',{version_id:V})).library_refused,/Partner/);
 await db.exec('set session_replication_role=replica');await tx`insert into erp_private.library_grants(item_id,staff_id,permission,reason,expires_on,granted_by) values(${d.item_id},${S('Loose')},'Print','Old permission',${day(-1)},${S('Partner')})`;await db.exec('set session_replication_role=origin');
 assert.match((await file('Loose','print',{version_id:V,page_no:1})).library_refused,/Printing needs/,'a permission ends after its last day');

 // The record cannot be changed, and names refusals from outside the firm.
 const log=await call('Manager','history',{item_id:d.item_id,pages:true}),acts=log.rows.map(x=>x.action+':'+x.person);
 for(const x of ['Opened:Fictional · ASSISTANT','Page:Fictional · ASSISTANT','Downloaded:Fictional · ASSISTANT','Refused:Fictional · OUTSIDESTAFF'])assert.ok(acts.includes(x),x);
 await assert.rejects(()=>call('Manager2','history',{item_id:d.item_id}),/Partners and the owner/);await assert.rejects(()=>call('Assistant','history',{item_id:d.item_id}),/Manager or Partner/);
 await assert.rejects(()=>tx`update erp_private.library_events set action='Opened'`);await assert.rejects(()=>tx`delete from erp_private.library_events`);
 await assert.rejects(()=>as('Assistant',()=>tx`insert into erp_private.library_events(version_id,staff_id,action) values(${V},${S('Loose')},'Opened')`),e=>e.code==='42501');

 // A new version replaces the old one on its date; the old one stays readable until then.
 const later=await call('Manager','save',base({item_id:d.item_id,version_label:'2.0',effective_on:day(10),review_on:day(400)}));await assert.rejects(()=>call('Manager','save',base({item_id:d.item_id,version_label:'3.0'})),/already being prepared/);
 await fill('Manager',later.version_id,1);await step('Manager','submit',later.version_id);await publish('Manager2',later.version_id);
 assert.equal((await vrow(V)).status,'Superseded');let now=await call('Assistant','open',{item_id:d.item_id});assert.equal(now.current_version_id,V);assert.equal(now.versions.length,2);assert.equal((await call('Assistant','list')).rows[0].version_label,'1.0');
 await db.exec('set session_replication_role=replica');await tx`update erp_private.library_versions set effective_on=${day(0)} where version_id=${later.version_id}`;await db.exec('set session_replication_role=origin');
 now=await call('Assistant','open',{item_id:d.item_id});assert.deepEqual([now.current_version_id,now.versions.length],[later.version_id,1],'a replaced version closes for readers');assert.match((await file('Assistant','page',{version_id:V,page_no:1})).library_refused,/not available/);
 assert.equal((await call('Partner','open',{item_id:d.item_id})).versions.length,2,'Partners keep the history');

 // Audiences: a team follows the reporting line, a role stays inside the issuing firm, access ends with the person.
 const T=await make1({title:'Team note',audience:[{kind:'Team',value:S('Supervisor')}]});for(const [who,n] of [['Supervisor',1],['Assistant',1],['Intern',1],['Loose',0],['Outside',0]])assert.equal((await call(who,'list',{query:'Team note'})).total,n,who);
 await make1({title:'Role note',audience:[{kind:'Role',value:'ASSISTANT'}]});for(const [who,n] of [['Loose',1],['Assistant',1],['Intern',0],['OutsideStaff',0]])assert.equal((await call(who,'list',{query:'Role note'})).total,n,who);
 await make1({title:'Everyone note',classification:'General',audience:[{kind:'All staff'}]});assert.equal((await call('OutsideStaff','list',{query:'Everyone'})).total,1);
 await assert.rejects(async()=>step('Manager','readers',T.version_id,{audience:[{kind:'Person',value:S('Loose')}]}),/Partner decides/);
 await step('Partner','readers',T.version_id,{audience:[{kind:'Person',value:S('Loose')}]});assert.equal((await call('Assistant','list',{query:'Team note'})).total,0);assert.equal((await call('Loose','list',{query:'Team note'})).total,1);

 // Confidential: a Manager who is not a reader does not see it, and a Partner publishes, alone only with a reason.
 const c=await call('Partner','save',base({title:'Partner paper',category:'Restricted internal publications',classification:'Confidential',owner_id:S('Partner'),audience:[{kind:'Person',value:S('Supervisor')}]}));await fill('Partner',c.version_id,1);await step('Partner','submit',c.version_id);
 assert.equal((await call('Manager2','list',{view:'work'})).total,0);await assert.rejects(()=>step('Manager2','publish',c.version_id,{readers:2}),/not available/);
 await assert.rejects(()=>publish('Partner',c.version_id),/reason of at least 10/);await publish('Partner',c.version_id,{self_reason:'The only Partner in the firm'});assert.equal((await call('Supervisor','list',{query:'Partner paper'})).total,1);assert.equal((await call('Manager','list',{query:'Partner paper'})).total,0);

 // Archive, legal hold and withdrawal.
 await assert.rejects(async()=>call('Manager','hold',{item_id:d.item_id,revision:await irev(d.item_id),hold:true,reason:'Dispute'}),/Partner decides/);
 await call('Partner','hold',{item_id:d.item_id,revision:await irev(d.item_id),hold:true,reason:'Fictional dispute'});
 await assert.rejects(async()=>call('Manager','archive',{item_id:d.item_id,revision:await irev(d.item_id),reason:'No longer used'}),/legal hold/);await assert.rejects(()=>step('Partner','withdraw',later.version_id,{reason:'No longer used'}),/legal hold/);
 await call('Partner','hold',{item_id:d.item_id,revision:await irev(d.item_id),hold:false,reason:'Dispute closed'});await call('Manager','archive',{item_id:d.item_id,revision:await irev(d.item_id),reason:'No longer used'});
 assert.equal((await call('Assistant','list',{query:'leave policy'})).total,0);assert.match((await file('Assistant','page',{version_id:later.version_id,page_no:1})).library_refused,/not available/);assert.equal((await call('Manager','list',{view:'archived'})).total,1);
 await call('Manager','archive',{item_id:d.item_id,revision:await irev(d.item_id),restore:true,reason:'Needed again'});await step('Manager','withdraw',later.version_id,{reason:'Contains an error'});assert.equal((await call('Assistant','list',{query:'leave policy'})).total,0);
 await tx`update erp_private.staff_members set access_status='Suspended' where staff_id=${S('Loose')}`.catch(()=>tx`update erp_private.staff_members set access_status='Inactive' where staff_id=${S('Loose')}`);
 assert.equal((await tx`select erp_private.library_may_see(${S('Loose')},${T.version_id}) ok`)[0].ok,false,'access ends with the account');
});
