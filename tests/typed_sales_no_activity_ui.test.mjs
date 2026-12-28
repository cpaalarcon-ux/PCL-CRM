import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const F='../supabase/functions/staff-workspace-v12/',rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
const {areaForStaffAction}=await import(F+'staff-access-control.mjs'),{salesEntryAction}=await import(F+'sales-entry-actions.ts'),{noActivityAction}=await import(F+'no-activity-actions.ts');
const {buildEntry,lastFigure,coverageOf,amount,CATEGORIES}=await import(F+'sales-entry-rules.mjs'),{periodLines,yearMonths}=await import(F+'no-activity-rules.mjs');
const {createSalesEntryUI}=await import('../staff-sales-entry.mjs'),{createNoActivityUI}=await import('../staff-no-activity.mjs');
const esc=x=>String(x??'').replace(/</g,'&lt;');
test('the actions are wired, sit in the projects area and are listed as rights',async()=>{
 for(const a of ['sales_entry_read','sales_entry_save','sales_certificate_add','sales_certificate_in_sales','sales_certificate_void','no_activity_read','no_activity_check','no_activity_prepare','no_activity_withdraw','no_activity_decide','no_activity_end']){assert.equal(areaForStaffAction(a),'projects',a);assert.ok(rd('staff-action-rights.mjs').includes(`'${a}'`),a);}
 assert.equal(await salesEntryAction(null,{},{action:'other'}),undefined);assert.equal(await noActivityAction(null,{},{action:'other'}),undefined);
 const index=rd('supabase/functions/staff-workspace-v12/index.ts');assert.match(index,/salesEntryAction\(tx,a,p\)/);assert.match(index,/noActivityAction\(tx,a,p\)/);
});
const summary=(x,groups)=>({import_id:x.import_id||'i',status:'Confirmed',starts_on:'2026-03-01',ends_on:'2026-03-07',payload:{groups},...x});
test('the last figure adds the reviewed summaries of the month and a typed one builds on it',()=>{
 const g=(net,vat,month='2026-03')=>({month,vat_category:'16%',net,vat,credit_net:1,credit_vat:0});
 const last=lastFigure([summary({import_id:'b'},[g(100,16.01)]),summary({import_id:'a',ends_on:'2026-03-14'},[g(50,8),g(9,9,'2026-02')]),summary({status:'Draft'},[g(999,1)])],'2026-03');
 assert.deepEqual([last.rows['16%'].net,last.rows['16%'].vat,last.as_of,last.import_ids],[150,24.01,'2026-03-14',['a','b']]);
 const e=buildEntry({month:'2026-03',last,given:{'16%':{added:'1,000'}}});assert.deepEqual(e.issues,[]);assert.equal(e.groups[0].vat,184.01,'the cents of the last figure stay');assert.equal(e.groups.length,CATEGORIES.length);
 assert.match(buildEntry({month:'2026-03',last,given:{'16%':{added:'abc'}}}).issues[0],/numbers/);assert.match(buildEntry({month:'2026-03',last,given:{'16%':{added:'-5'}}}).issues[0],/zero or more/);
 assert.equal(amount(' 1,250.505 '),1250.51);assert.equal(amount(''),null);
 assert.deepEqual([coverageOf('2026-03','2026-03-14','2026-04-02'),coverageOf('2026-03','2026-03-31','2026-03-31'),coverageOf('2026-03','2026-03-31','2026-04-01')],['MONTH_TO_DATE','MONTH_FINAL','HISTORICAL']);
});
test('a choice becomes one line per client, record and ended period',()=>{
 assert.deepEqual([yearMonths(2026,6)[0],yearMonths(2026,6).at(-1)],['2025-07','2026-06']);
 const c=[{project_id:'p',year_end_month:6},{project_id:'q',year_end_month:12}],y=periodLines({period:'year',year:'2026'},['sales'],c,'2026-03-10').lines;
 assert.deepEqual(['p','q'].map(id=>y.filter(l=>l.project_id===id).length),[8,2],'months that have not ended are left for later');
 assert.deepEqual(periodLines({period:'weeks',month:'2026-02',weeks:[4]},['bank'],[c[0]],'2026-03-10').lines,[{project_id:'p',source:'bank',grain:'Week',from:'2026-02-22',to:'2026-02-28'}]);
 assert.match(periodLines({period:'weeks',month:'2026-02',weeks:[1]},['payroll'],c,'2026-03-10').problem,/monthly/);assert.match(periodLines({period:'months',from:'2025-01',to:'2026-02'},['sales'],c,'2026-03-10').problem,/12 months/);
 assert.match(periodLines({period:'months',from:'2025-01',to:'2025-12'},['sales','bank'],Array(70).fill(c[0]),'2026-03-10').problem,/at most 1500/);
});
const zero={net:0,vat:0,credit_net:0,credit_vat:0},cert=(id,x={})=>({line_id:id,certificate_id:id,sale_date:'2026-12-10',net:200,vat_category:'16%',tax_withheld:4,kind:'VAT',certificate_no:'C'+id,certificate_date:'2026-12-12',customer_pin:'P051999999Z',customer_name:'<b>Fictional',credit_status:'PENDING',state:'No eTIMS invoice',detail:'',counted_in:null,...x});
const read=(x={})=>({client_name:'Fictional client',month:'2026-12',month_end:'2026-12-31',today:'2026-12-28',weeks:[7,14,21,28].map((e,i)=>({week_no:i+1,starts_on:'2026-12-01',ends_on:'2026-12-'+String(e).padStart(2,'0')})),categories:CATEGORIES,basis:['Other'],problem:'',last:{as_of:'2026-12-07',import_ids:['i1'],certificates:[],rows:{'16%':{...zero,net:1000},'8%':zero,'0%':zero,Exempt:zero}},draft:null,history:[],certificates:[cert('1'),cert('2',{detail:'eTIMS invoice X has the same amount.'})],documents:[],activities:[],me:{staff_id:'a',category_code:'ASSISTANT'},...x});
test('the sales page starts from the last figure and ticks only certificates that raise no doubt',()=>{
 const ui=createSalesEntryUI({esc,modal(){},request(){},notice(){}})._test,st=ui.set({read:read()}),h=ui.html();
 assert.equal(st.ends,'2026-12-14','the next week is offered');assert.match(h,/Last updated sales:<\/strong> up to 7 Dec 2026, KES 1,000\.00/);assert.match(h,/KES 1,200\.00/);assert.deepEqual(ui.payload().certificates,['1']);assert.doesNotMatch(h,/<b>Fictional/);
 assert.doesNotMatch(h,/Whole month/,'a month that is running cannot be closed');
 ui.set({read:read({problem:'The sales wait for review.'})});assert.doesNotMatch(ui.html(),/data-se-save/);
 ui.set({read:read(),tab:'certificates'});assert.doesNotMatch(ui.html(),/data-sc-void/);ui.set({read:read({me:{staff_id:'m',category_code:'MANAGER'}}),tab:'certificates'});assert.match(ui.html(),/data-sc-void/);
});
test('a list of periods is approved only by the people the server names',()=>{
 const batch={batch_id:'b',reason:'Fictional reason',confirmed_by_name:'Someone',confirmed_on:'2026-12-01',status:'Waiting',lines:[{line_id:'l',source_key:'sales',grain:'Month',starts_on:'2026-11-01',ends_on:'2026-11-30',state:'Waiting',client_name:'Fictional'}]},base={clients:[],sources:[['sales','Sales']],today:'2026-12-28',me:{}};
 const ui=createNoActivityUI({esc,modal(){},request(){},notice(){}})._test,show=x=>{ui.set({read:{...base,batches:[{...batch,...x}]},tab:'lists'});return ui.html();};
 assert.match(show({can_decide:true}),/data-na-decide="Approved"/);assert.doesNotMatch(show({can_withdraw:true}),/data-na-decide="Approved"/);assert.match(show({}),/November 2026/);
});
