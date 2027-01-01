// The pure rules and the screen of Before filing (version 3.3). Every name and figure is made up.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
const F='../supabase/functions/staff-workspace-v12/',R=await import(F+'prefiling-rules.mjs'),{copySheet,compareReturn}=await import(F+'it2c-rules.mjs'),{prefilingPack}=await import(F+'prefiling-pack.mjs'),{createBeforeFilingUI}=await import('../staff-before-filing.mjs');
const root=path.resolve(import.meta.dirname,'..');
test('a casual worker converts after 30 calendar days in a row or 90 expected days, never by days worked alone',()=>{
 const s=(r,m='2026-05',h)=>R.casualStatus({employee_id:'1',...r},m,h);
 assert.equal(s({work_from:'2026-05-02'}).status,'Converted to term','2 to 31 May is 30 days');assert.equal(s({work_from:'2026-05-03'}).status,'True casual','29 days');
 assert.equal(s({work_from:'2026-05-01',work_to:'2026-05-29',days_worked:26}).status,'True casual');assert.equal(s({expected_days:90}).status,'Converted to term');assert.equal(s({expected_days:89}).status,'True casual');
 const full=s({days_worked:26});assert.equal(full.status,'True casual');assert.ok(full.review);assert.match(full.risk,/date the work started/);
 const third=s({days_worked:10},'2026-05',new Map([['1',{months:['2026-03','2026-04'],converted:null}]]));assert.deepEqual([third.status,third.review],['True casual',true]);
 assert.equal(s({work_to:'2026-05-10'},'2026-05',new Map([['1',{months:['2026-04'],converted:null,from:'2026-04-11'}]])).status,'Converted to term','the start is carried from last month');
 assert.equal(s({},'2026-05',new Map([['1',{months:[],converted:'2026-02'}]])).isNew,false);
});
test('the unsold part leaves the add-back only while it is approved for the same stock',()=>{
 const a={total:500,stock_total:300,lines:[]},v=x=>{const r=R.afterSplit(a,x);return [r.net,r.unsold,r.split_state];};
 assert.deepEqual(v(null),[500,0,'None']);assert.deepEqual(v({status:'Waiting',stock_total:300,unsold:100}),[500,0,'Waiting']);assert.deepEqual(v({status:'Approved',stock_total:300,unsold:100}),[400,100,'Approved']);assert.deepEqual(v({status:'Approved',stock_total:200,unsold:100}),[500,0,'Changed']);
});
test('only lines without support are added back; a credit note and an approved ground are not',()=>{
 const bases=new Map([['G',{status:'Active',effective_from:'2026-01-01'}],['T',{status:'Testing'}]]),row=(id,dataset,amount,x={})=>({row_id:id,revision:1,dataset,normalized:{amount,date:'2026-03-01'},...x});
 const r=R.addBack([row('a','Purchases',100,{route:1}),row('b','Purchases',50),row('c','Purchases',-20),row('d','Non-eTIMS',70,{review_details:{basis_code:'G'}}),row('e','Non-eTIMS',30,{review_details:{basis_code:'T'}}),row('f','Purchases',9,{income_treatment:'Disallowable'})],bases,new Map([['a',1],['b',2],['c',1],['f',1]]));
 assert.deepEqual([r.total,r.stock_total,r.lines.map(l=>l.row_id)],[130,100,['a','e']],'b changed after the comparison');
});
const facts=x=>({ends:'2026-12-31',today:'2027-01-15',project_id:'P',months:['2026-12'],covered:['2026-12'],exports:1,held:0,not_recorded:0,in_nexus_only:0,unmapped:0,addback:{total:0,stock_total:0,lines:[],net:0,split_state:'None'},paper_waiting:0,sales_open:[],warnings:[],notes:[],holds_stock:false,stock_approved:false,wip:0,margin:{percent:25,low:20,high:30,warning:'',note:''},pay_open:0,pay_owed:0,casual_warnings:[],case:{status:'Locked'},accepted:true,sheet:null,pack_state:'Approved',pilot:{result:'Accepted'},override:null,...x});
const open=x=>{const f=facts(x);return R.filingGate(f,R.steps(f)).filter(g=>!g.met).map(g=>g.key);};
test('the filing conditions: each client’s own year end, the pilot or an override, and nothing waived by the override',()=>{
 assert.deepEqual(open({}),[]);assert.deepEqual(open({today:'2026-12-31'}),['year'],'filing opens the day after');assert.deepEqual(open({ends:'2026-06-30',today:'2026-07-01'}),[]);
 assert.deepEqual(open({pilot:{result:'None'}}),['pilot']);assert.deepEqual(open({pilot:{result:'None'},override:{override_id:'x'}}),[]);assert.deepEqual(open({pilot:{result:'None'},override:{override_id:'x'},accepted:false,pack_state:'None',unmapped:2}),['client','reconcile','partner']);
 assert.deepEqual(open({pilot:{result:'None',state:'Prepared',project_id:'P'}}),[],'the pilot itself');assert.deepEqual(open({pilot:{result:'Rejected',state:'Rejected',project_id:'P'}}),['pilot']);
 assert.deepEqual(open({margin:{percent:50,low:20,high:30,warning:'High',note:''}}),['reconcile']);assert.deepEqual(open({margin:{percent:50,low:20,high:30,warning:'High',note:''},notes:[{item:'margin',note:'Explained by a new price list'}]}),[]);
 assert.deepEqual(open({pay_open:3}),[],'a 2026 shortfall is listed and does not stop');assert.deepEqual(open({ends:'2027-12-31',today:'2028-01-02',pay_open:3,pilot:{result:'None'}}),['shortfall'],'from 2027 it does, and the pilot is for 2026 only');
 assert.deepEqual(R.filingGate(facts({ends:'2025-12-31'}),[]),[]);
});
test('copy sheet: periodic and perpetual stock both agree with the ledger, and a stock posting that does not agree is shown',()=>{
 const r=(code,opening,net)=>({code:String(code),name:'Fictional',opening,net});
 for(const tb of [[r(10190,100,150),r(40000,0,-900),r(50000,0,500),r(50100,0,-50),r(61000,0,60)],[r(10190,100,150),r(40000,0,-900),r(50100,0,450),r(61000,0,60)]]){const s=copySheet(tb);assert.deepEqual([s.profit,s.ledger_profit,s.difference],[390,390,0]);}
 assert.notEqual(copySheet([r(10190,100,150),r(40000,0,-900),r(50000,0,500),r(50100,0,-80)]).difference,0);
 assert.deepEqual(compareReturn(copySheet([r(40000,0,-900)]),{'1.1':900}),[]);
});
const sample=x=>({project_id:'P',client_name:'TEST <b>One</b> Limited',entity_type:'Limited company',starts_on:'2026-01-01',ends_on:'2026-12-31',year_of_income:2026,strict:true,rows:[['1.1','Turnover'],['5.1','Advertisement']],documents:[{document_id:'d1',file_name:'Count.pdf'},{document_id:'d2',file_name:'export.csv'}],exports:[],support_check:null,edits:[],changes:[],notes:[],leader:true,partner:true,case:{kind:'Company',status:'Locked',prepared_by_name:'A'},margin:{range:null},
 steps:R.steps(facts({})),gate:R.filingGate(facts({pilot:{result:'None'}}),R.steps(facts({}))),addback:{total:500,stock_total:300,net:400,unsold:100,split_state:'Approved',more:0,lines:[{date:'2026-03-01',party:'<i>S</i>',dataset:'Purchases',source_row:2,invoice:'X-1',amount:500,reason:'Not in the client’s eTIMS export.'}]},
 split:{split_id:'s1',status:'Waiting',unsold:100,stock_total:300,explanation:'Counted',file_name:'Count.pdf',can_decide:true},sheet:{version:'17.0.12',profit:900,ledger_profit:900,difference:0,rows:[{row:'1.1',label:'Turnover',amount:900,accounts:[]}]},
 payments:[{month:'2026-03',head:'nssf',label:'NSSF',due:200,paid:50,shortfall:150,state:'Shortfall waiting',record:{payment_id:'p1'},can_decide:true},{month:'2026-04',head:'nssf',label:'NSSF',due:200,paid:0,shortfall:200,state:'Not recorded',record:null}],
 pack:{state:'None',fingerprint:'f',can_approve:true,blocked:[]},pilot:{result:'None',state:'None',fit:[{text:'Casual workers',met:true}],tests:[{test_id:'t1',test_type:'Made-up',status:'Flagged',kra_response:'Fictional',can_review:true}],override:null,can_choose:true,made_up:false,can_override:true},...x});
test('the page: every tab opens, text from records is escaped, and decisions show only to those who may take them',()=>{
 const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),ui=createBeforeFilingUI({esc}),page=(tab,x)=>{ui._test.set({project:'P',tab,read:sample(x),list:{today:'2027-01-20',clients:[{project_id:'P',client_name:'TEST One',year_end_month:12,year_end_day:31}]}});return ui._test.html();};
 const all=['steps','etims','return','payroll','pack','pilot'].map(t=>page(t)).join('');assert.doesNotMatch(all,/undefined|NaN|\[object|<b>One|<i>S/);
 assert.match(page('steps'),/cannot be filed yet: 1 of 7/);assert.match(page('etims'),/data-bf-split-decide="s1"/);assert.doesNotMatch(page('etims',{split:null}),/data-bf-split-decide/);
 assert.match(page('return'),/section M, Part I[^<]*<b>KES 400\.00/);assert.match(page('payroll'),/data-bf-decide="p1"/);assert.match(page('pack'),/DRAFT, NOT FOR FILING[\s\S]*data-bf-approve/);
 assert.match(page('pilot'),/data-bf-test-start="Real pilot"[\s\S]*data-bf-override/);const staff=page('pilot',{pilot:{...sample().pilot,can_choose:false,can_override:false,tests:[]}});assert.doesNotMatch(staff,/data-bf-test-start|data-bf-override/);
 assert.match(page('pilot',{pilot:{...sample().pilot,amend:true}}),/opens an amendment/);assert.match(page('pilot',{pilot:null}),/for 2026 returns/);
});
test('the pack is marked DRAFT until a Partner approves it',()=>{
 const f=facts({}),x=sample(),m=s=>prefilingPack({client:{name:'T',pin:'P'},starts_on:'2026-01-01',ends_on:'2026-12-31',steps:R.steps(f),gate:[],sheet:x.sheet,addback:x.addback,split:null,sales:[],payments:x.payments,margin:f.margin,notes:[],taxCase:x.case,pack:{state:s},pilot:f.pilot,override:null,facts:f}).status;
 assert.deepEqual(m('None'),{word:'DRAFT - NOT FOR FILING',watermark:'DRAFT - NOT FOR FILING'});assert.equal(m('Changed').watermark,'DRAFT - NOT FOR FILING');assert.equal(m('Approved').watermark,'');
});
test('wiring: every action has a right, the twin files are the same, and the page is reachable',()=>{
 const rd=f=>fs.readFileSync(path.join(root,f),'utf8'),fn='supabase/functions/staff-workspace-v12/',src=rd(fn+'prefiling-actions.ts');
 for(const f of ['staff-action-rights.mjs','staff-rights-catalog.mjs'])assert.equal(rd(f),rd(fn+f));
 const actions=[...new Set(src.match(/const ACTIONS=\[([^\]]+)\]/)[1].match(/prefiling_\w+/g))],rights=rd('staff-action-rights.mjs');assert.equal(actions.length,18);for(const a of actions)assert.ok(rights.includes(`'${a}'`),a);
 assert.match(rd(fn+'index.ts'),/prefilingAction\(tx,a,p/);assert.match(rd('staff-pilot.mjs'),/data-before-filing/);assert.match(rd('staff-month-work.mjs'),/data-mw-prefiling/);
});

test('bulk approval holds back a payroll with casual workers from before the rule, or with a worker to check',async()=>{
 const {heldReasons}=await import('../supabase/functions/staff-workspace-v12/catch-up-rules.mjs'),pay=e=>heldReasons({kind:'Payroll',payload:{calculated:[{}],employees:[{employment_type:'Casual',...e}]}});
 const ok={casual_status:'True casual',nssf_applies:false,shif_applies:true};
 assert.deepEqual(pay(ok),[]);assert.match(pay({}).join(),/before the rule for casual workers changed/);assert.match(pay({...ok,casual_review:'Third month in a row'}).join(),/needs a Manager/);
});

test('from 2026 an insurance premium without an eTIMS invoice is added back, whatever ground was chosen',()=>{
 const bases=new Map([['G',{status:'Active'}]]),line=(code,date,dataset='Non-eTIMS')=>R.unsupportedReason({row_id:'i',revision:1,dataset,route:2,account_code:code,normalized:{amount:100,date},review_details:{basis_code:'G'}},bases);
 for(const code of ['60090','61080'])assert.match(line(code,'2026-04-01'),/insurance premium needs an eTIMS invoice/);
 assert.equal(line('61000','2026-04-01'),'','other costs keep their approved ground');assert.equal(line('61080','2025-12-31'),'','2025 stays as it was');assert.equal(line('61080','2026-04-01','Purchases'),'','a premium with its invoice is allowed');
});
