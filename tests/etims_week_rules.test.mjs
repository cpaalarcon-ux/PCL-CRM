import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {JSDOM} from 'jsdom';
import {annualWarnings,classify,coverage,lineIdentity,oldVat,pairIdentity,readLine,suppliersToChoose,templateLines} from '../supabase/functions/staff-workspace-v12/etims-week-rules.mjs';
import {choicesFor,coverageLine,createEtimsWeekUI} from '../staff-etims-week.mjs';
import {isEtimsTask} from '../staff-task-workspace.mjs';
const {areaForStaffAction}=await import('../supabase/functions/staff-workspace-v12/staff-access-control.mjs');
const rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
const PIN='P051234567A',OTHER='P051234567B';
const line=(x={})=>readLine({sheet:'s',source_row:2,rate:x.rate||null,values:['Local',x.pin??PIN,x.party??'Fictional Supplies','date' in x?x.date:'03/02/2027',x.invoice??'|0012','','',x.net??1000,x.vat??160,'',x.original??'',x.original_date??'','','']});
const rec=(x={})=>({party_pin:PIN,party:'Fictional Supplies',invoice:'0012',date:'2027-02-03',amount:1000,vat:160,vat_category:'16%',_period_start:'2027-02-01',_row_id:'r1',...x});
const window={start:'2027-02-01',end:'2027-02-07',month_start:'2027-02-01'},one=(l,x={})=>classify({lines:[l],recorded:[],window,...x})[0];
test('reading a line: leading zeros stay, the rate comes from the VAT, and nothing is guessed',()=>{
 assert.deepEqual([line().invoice,line().band,line({vat:80}).band,line({vat:0}).band],['0012','16%','8%','No VAT']);
 for(const [x,why] of [[{invoice:12},/saved as a number/],[{pin:'X'},/PIN/],[{date:'soon'},/date/],[{net:0},/zero/],[{vat:''},/VAT amount is blank/],[{vat:50},/neither 16% nor 8%/],[{vat:-160},/different signs/],[{party:''},/name/]])assert.match(line(x).problem,why);
 assert.equal(line({original:'9',original_date:'01/02/2027'}).original_invoice,'','an ordinary invoice carries no original invoice');assert.equal(line({net:-100,vat:-16,original:'9'}).original_invoice,'9');
});
test('an invoice is the PIN, the number and the VAT rate: two lines of one invoice are both kept',()=>{
 const out=classify({lines:[line(),line({net:400,vat:0}),line(),line({net:900,vat:144})],recorded:[],window});assert.deepEqual(out.map(l=>l.status),['NEW','NEW','REPEATED','PROBLEM']);
 assert.equal(one(line({net:400,vat:0}),{recorded:[rec()]}).status,'NEW','the untaxed line of a recorded invoice is still missing');
});
test('each line against the records',()=>{
 assert.equal(one(line(),{recorded:[rec()]}).status,'EXISTING');assert.equal(one(line({vat:160.5}),{recorded:[rec()]}).status,'EXISTING','rounding is not a difference');
 assert.equal(one(line(),{recorded:[rec({vat:null,vat_category:'Unconfirmed'})]}).status,'EXISTING');
 assert.equal(one(line({net:1100,vat:176}),{recorded:[rec()]}).status,'CHANGED');assert.match(one(line({net:1000,vat:0}),{recorded:[rec()]}).reason,/same net amount under 16%/);
 assert.match(one(line({net:400,vat:0}),{recorded:[rec({_period_start:'2027-01-01'})]}).reason,/two VAT months/);
 assert.equal(one(line(),{recorded:[rec({party_pin:OTHER})]}).status,'SAME_NUMBER');assert.equal(one(line(),{others:new Set([0])}).status,'OTHER_CLIENT');
 assert.deepEqual([line({date:'08/02/2027'}),line({date:'31/01/2027'})].map(l=>one(l).status),['LATER','EARLIER_MONTH']);
 assert.equal(one(line(),{window:{start:'2027-02-08',end:'2027-02-14',month_start:'2027-02-01'}}).status,'LATE','a late invoice is not lost');
});
test('a decision holds for the same line and the same record only',()=>{
 const l=line({net:1100,vat:176}),d=(decision,status)=>one(l,{recorded:[rec()],decisions:new Map([[pairIdentity(l,'r1'),{decision,status}]])}).status;
 assert.deepEqual([d('Ignore','Done'),d('Not a duplicate','Waiting'),d('Not a duplicate','Approved'),d('Correct','Waiting')],['IGNORED','CHANGED','NEW','CHANGED']);
 const later=line({net:1200,vat:192});assert.notEqual(lineIdentity(l),lineIdentity(later));assert.equal(one(later,{recorded:[rec()],decisions:new Map([[pairIdentity(l,'r1'),{decision:'Ignore',status:'Done'}]])}).status,'CHANGED');
});
test('the template needs a choice for every untaxed supplier and leaves held lines out',()=>{
 const list=classify({lines:[line(),line({invoice:'0013',net:400,vat:0}),line({invoice:'0014',net:5,vat:.8}),line({invoice:'0015',date:'30/01/2027'})],recorded:[rec({invoice:'0014'})],window});
 assert.deepEqual(suppliersToChoose(list).map(s=>[s.pin,s.lines,s.net]),[[PIN,1,400]]);assert.deepEqual(templateLines(list).missing,['Fictional Supplies']);
 const t=templateLines(list,{[PIN]:'Exempt'});assert.deepEqual([t.lines,t.sheets['16%'].length,t.sheets.Exempt.length],[2,1,1]);assert.equal(t.sheets['16%'][0]['INVOICE NO.'],'0012');assert.equal('ROUTING CODE' in t.sheets['16%'][0],false);
 assert.equal(templateLines(list,{[PIN]:'0%'},true).lines,3);
 const c=coverage(list,[{label:'Week 1',start:'2027-02-01',end:'2027-02-07',status:'Open'}]);assert.deepEqual([c.to_import.lines,c.weeks[0].in_file,c.weeks[0].missing],[2,3,3]);
});
test('the database, the rights and the screen are wired',()=>{
 for(const a of ['etims_week_read','etims_week_check','etims_week_template','etims_week_filled','etims_week_resolve','etims_week_approve','etims_week_suggestions']){assert.equal(areaForStaffAction(a),'projects',a);assert.ok(rd('staff-action-rights.mjs').includes(`'${a}'`),a);}
 for(const f of ['staff-action-rights.mjs','staff-rights-catalog.mjs'])assert.equal(rd(f),rd('supabase/functions/staff-workspace-v12/'+f));
 assert.match(rd('supabase/functions/staff-workspace-v12/index.ts'),/etimsWeekAction\(tx,a,p,admin\.storage\.from\(BUCKET\)\)/);assert.match(rd('staff-pilot.mjs'),/staff-etims-week\.mjs\?v=/);
});
const COUNTS={NEW:1,LATE:0,EARLIER_MONTH:0,LATER:0,EXISTING:4,IGNORED:0,REPEATED:0,CHANGED:1,SAME_NUMBER:0,OTHER_CLIENT:1,PROBLEM:0};
const read=(x={})=>({task_id:'t',project_id:'p',client_id:'c',firm_id:'f',client_name:'Mlima <Fictional>',client_pin:PIN,kind:'Week',week_no:3,starts:'2027-02-15',ends:'2027-02-21',open:true,why:null,run:null,waiting:[],events:[],reviewer:false,alone:false,...x});
const cover={file_from:'2027-02-01',file_to:'2027-02-20',counts:COUNTS,to_import:{lines:1,net:100,vat:16},weeks:[1,2,3].map(n=>({label:'Week '+n,start:'2027-02-01',end:'2027-02-07',status:n<3?'Cleared':'Open',in_file:2,recorded:n<3?2:0,missing:n<3?0:2}))};
const held=[{index:0,status:'CHANGED',invoice:'0012',party:'S',pin:PIN,date:'2027-02-03',net:1,vat:0,reason:'Differs',recorded:{row_id:'r1',date:'2027-02-03',net:2,vat:0,rate:'16%',state:'Open'},decision:null},{index:1,status:'OTHER_CLIENT',invoice:'0077',party:'S',pin:PIN,date:'2027-02-03',net:1,vat:0,reason:'Elsewhere',recorded:null,decision:null}];
const result=(x={})=>({ok:true,run_id:'run',document_id:'d',coverage:cover,held,held_total:2,problems:[],suppliers:[{pin:PIN,party:'S',lines:1,net:5,open:true,last:'Exempt'}],...x});
test('the screen says what is covered and offers only what is allowed',()=>{
 assert.equal(coverageLine(cover),'Weeks 1 and 2 already confirmed. This file runs from 1 Feb 2027 to 20 Feb 2027 and covers Week 1, Week 2 and Week 3. 1 line not in Nexus yet will be added.');
 assert.deepEqual(choicesFor(held[0]).map(c=>c[0]),['Ignore','Correct','Delete earlier','Not a duplicate']);assert.deepEqual(choicesFor(held[1]),[]);
 const at=state=>choicesFor({...held[0],recorded:{...held[0].recorded,state}}).map(c=>c[0]);assert.deepEqual(at('Week confirmed'),['Ignore','Correct','Not a duplicate']);assert.deepEqual(at('Posted'),['Ignore','Not a duplicate']);
 const ui=createEtimsWeekUI({esc:s=>String(s??'').replace(/</g,'&lt;')})._test;
 ui.set({read:read({open:false,why:'This week is cleared.'})});assert.match(ui.html(),/This week is cleared/);assert.doesNotMatch(ui.html(),/ewRaw/);
 const w={decision_id:'x',decision:'Correct',reason:'Wrong amount typed',line:held[0],recorded:held[0].recorded,decided_by_name:'A',decided_at:'2027-02-20T08:00:00Z',mine:false};
 ui.set({read:read({waiting:[w]})});assert.doesNotMatch(ui.html(),/data-ew-review/);assert.doesNotMatch(ui.html(),/<Fictional>/);
 ui.set({read:read({waiting:[w],reviewer:true})});assert.match(ui.html(),/data-ew-review/);ui.set({read:read({waiting:[{...w,mine:true}],reviewer:true})});assert.doesNotMatch(ui.html(),/data-ew-review/);
});
test('upload, compare, choose, download, upload the filled file: each step sends what the server expects',async()=>{
 const dom=new JSDOM('<div id="body"></div>'),doc=dom.window.document,calls=[],opened=[],notes=[];globalThis.FormData=dom.window.FormData;
 const request=async(p,o)=>{if(o?.file){calls.push(['upload',p.get('task_id'),p.get('category')]);return {document_id:'doc'+calls.length};}calls.push(p);return p.action==='etims_week_read'?read({run:calls.some(c=>c.action==='etims_week_check')?{run_id:'run',document_id:'d',file_name:'a.csv',uploaded_at:'2027-02-20T08:00:00Z'}:null}):p.action==='etims_week_filled'?{done:!!p.codes_checked,review:{counts:{Kept:2,Changed:1,Filled:0,Empty:0,'Left out':0},problems:[],problem_count:0,notes:[],empty:[],suppliers:[{key:'P|61030',supplier:'Fictional',code:'61030',lines:1,net:5,reason:'r'}],check:[{line_no:4,supplier:'F',invoice:'I',date:'2027-02-10',net:5,code:'61030',reason:'r'}]}}:p.action==='etims_week_template'?{codes:{high:1,strong:0,check:0,none:0},lines:1,base64:btoa('x'),mime_type:'x',file_name:'t.xlsx'}:result({decided:'Done'});};
 const ui=createEtimsWeekUI({document:doc,esc:s=>String(s??''),modal:(t,h)=>{doc.querySelector('#body').innerHTML=h;},request,notice:m=>notes.push(m),importWorkbook:async(...a)=>opened.push(a),openMonth:()=>{}});
 const $=s=>doc.querySelector(s),tick=()=>new Promise(r=>setTimeout(r,5)),submit=async s=>{$(s).onsubmit({preventDefault(){},target:$(s),submitter:null});await tick();},file=(sel,name)=>Object.defineProperty($(sel),'files',{value:[new dom.window.File(['x'],name)],configurable:true});
 const real=dom.window.FormData;globalThis.FormData=class extends real{constructor(f){super(f);const i=f?.querySelector('[type=file]');if(i?.files?.[0]?.name)this.set('file',i.files[0]);}};
 URL.createObjectURL=()=>'blob:x';URL.revokeObjectURL=()=>{};
 await ui.open('t');assert.ok($('#ewRaw'));file('#ewRaw [type=file]','a.csv');$('#ewRaw [name=mine]').checked=true;await submit('#ewRaw');
 assert.deepEqual(calls[1],['upload','t','Import Sources']);assert.equal(calls[2].confirmed_client_id,'c');assert.match($('#ewSummary').textContent,/1 line not in Nexus/);assert.equal(doc.querySelectorAll('[data-ew-decide]').length,1);
 $('#ewLast').onclick();assert.equal($('[data-ew-rate]').value,'Exempt');
 $('#ewTemplate').onclick({target:$('#ewTemplate')});await tick();assert.deepEqual(calls.at(-1).choices,{[PIN]:'Exempt'});
 $('[data-ew-decide] select').value='Ignore';$('[data-ew-decide] input').value='Same invoice, typed late';await submit('[data-ew-decide]');assert.ok(calls.some(c=>c.action==='etims_week_resolve'&&c.row_id==='r1'&&c.decision==='Ignore'));
 file('#ewFilled [type=file]','t.xlsx');await submit('#ewFilled');assert.equal(opened.length,0,'the codes are confirmed first');assert.match($('#ewReturn').textContent,/2 suggested codes kept, 1 changed/);assert.equal(doc.querySelectorAll('#ewConfirm [required]').length,3);
 for(const i of doc.querySelectorAll('#ewConfirm [type=checkbox]'))i.checked=true;await submit('#ewConfirm');const sent=calls.filter(c=>c.action==='etims_week_filled').at(-1);assert.deepEqual([sent.task_id,sent.codes_checked,sent.suppliers,sent.lines],['t',true,['P|61030'],[4]]);assert.deepEqual(opened[0][1],{selected_dataset:'Purchases',period_kind:'Week',week_start:'2027-02-15'});
});

const M=(i,x={})=>({start:`2026-${String(i).padStart(2,'0')}-01`,end:`2026-${String(i).padStart(2,'0')}-28`,open:false,label:`M${i}`,state:'VAT filed',vat:'Filed',duties:['VAT','PAYE'],cost:4,unmapped:0,vat_open:0,sales:'In',payroll:'In',bank:'In',none:[],...x});
const Y=(dec={},x={})=>({profile:true,holds_stock:true,stock_approved:true,assets_waiting:0,matches_waiting:0,year_end:'2026-12-31',last_month:true,months:[...Array.from({length:11},(_,i)=>M(i+1)),M(12,dec)],...x});
test('annual return: only what is really open is a warning',()=>{
 assert.deepEqual(annualWarnings(Y()),[]);const keys=y=>annualWarnings(y).map(x=>x.key);
 assert.deepEqual(annualWarnings(Y({vat:null,vat_open:1})).map(x=>x.text),['VAT return not filed or locked in Nexus: Dec 2026.','1 line with VAT not confirmed.']);
 assert.deepEqual(keys(Y({vat:null,payroll:null,duties:[]},{holds_stock:false,stock_approved:false})),[]);assert.deepEqual(keys(Y({sales:null,bank:null,none:['sales','bank']})),[]);
 assert.deepEqual(keys(Y({sales:'Waiting',cost:0},{stock_approved:false,assets_waiting:2,matches_waiting:1})),['sales_waiting','purchases','matches','stock','assets']);
 const l=classify({lines:[line({date:'10/07/2026'}),line({invoice:'2',date:'10/06/2026'}),line({invoice:'3',date:'10/06/2026',vat:0})],recorded:[],window:{start:'2027-01-01',end:'2027-01-31',month_start:'2026-01-01'}});assert.equal(oldVat(l,'2027-01-01'),1);
});
test('the update opens from weeks, month ends, VAT months and annual tax tasks only',()=>{
 const T=(task_name,period_start,period_end,template_key)=>isEtimsTask({task_name,period_start,period_end,template_key});
 assert.ok(T('Week 2 compliance (8 to 14 Jan)'));assert.ok(T('VAT December 2026','2026-12-01','2026-12-31'));assert.ok(T('x','2027-02-01','2027-02-28','monthly-vat'));assert.ok(T('Annual Income Tax 2026','2026-01-01','2026-12-31'));
 assert.ok(!T('VAT December 2026'));assert.ok(!T('VAT quarter','2026-10-01','2026-12-31'));assert.ok(!T('Income tax instalment','2026-12-01','2026-12-31'));assert.ok(!T('File PAYE','2026-12-01','2026-12-31'));
});
test('the VAT and annual screens',()=>{
 const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;'),u=createEtimsWeekUI({esc,openMonth(){}})._test,base={client_name:'Fictional',open:true,run:null,waiting:[],events:[],warnings:[],starts:'2026-12-01',ends:'2026-12-31',record_month:'2026-12'};
 u.set({read:{...base,kind:'VAT',year:Y()}});assert.match(u.html(),/final month of the 2026 financial year/);assert.doesNotMatch(u.html(),/ewBack|Record the missing/);
 const y=Y({vat:null,open:true,state:'Nothing recorded'});u.set({read:{...base,kind:'Income tax',starts:'2026-01-01',year:y,warnings:annualWarnings(y)}});assert.match(u.html(),/do not stop the return/);assert.match(u.html(),/<option value="2026-12" selected>M12<\/option><\/select>/);assert.equal(u.html().match(/<option/g).length,1);
 u.set({read:{...base,kind:'Income tax',open:false,why:'Every month is filed.',year:Y()}});assert.match(u.html(),/Every month is filed\./);assert.match(u.html(),/Compare with Nexus/);assert.doesNotMatch(u.html(),/Download the template|Nexus has for the year<\/h3><\/section>/);
 const wk=(label,status)=>({label,status,in_file:1}),c={file_from:'2026-01-01',file_to:'2026-06-30',to_import:{lines:1},weeks:[wk('Jan','VAT filed'),wk('Feb','VAT locked'),wk('Mar','Nothing recorded'),wk('Apr','VAT filed')]};
 assert.match(coverageLine(c,'VAT'),/^VAT filed or locked for Jan to Feb, Apr\. .* will be added\.$/);assert.match(coverageLine(c,'Income tax',false),/need an amended return\.$/);
});
