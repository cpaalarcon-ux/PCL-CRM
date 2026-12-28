// The monthly pack (28 Dec 2026): 14 sections worked out from the records, KES 1 allowed on a return only, and one decision.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const {packSections,packCount,PACK_SECTIONS}=await import('../supabase/functions/staff-workspace-v12/month-pack-rules.mjs');
const {packPane}=await import('../staff-month-pack.mjs');const {areaForStaffAction}=await import('../supabase/functions/staff-workspace-v12/staff-access-control.mjs');
const done=(key,detail='x')=>({key,state:'Complete',detail}),J=(kind,x={})=>({journal_id:kind,kind,reference:kind+'-1',status:'Posted',tie:{ok:true},...x});
const bridge=d=>({checks:[{label:'Output VAT — posted',expected:800,actual:800+d,difference:d},{label:'Claimable input VAT — posted',expected:160,actual:160,difference:0}]});
const good=x=>({control:[done('sales'),done('purchases'),done('bank'),done('payroll'),done('stock'),done('depreciation')],journals:{open:true,groups:[],journals:[J('Sales'),J('Purchases'),J('Stock'),J('Payroll'),J('Depreciation')],changes:[]},
 sources:[{dataset:'Purchases',n:2,net:1000,posted:2,posted_net:1000,unmapped:0,open_vat:0},{dataset:'Expenditure',n:1,net:50,posted:1,posted_net:50,unmapped:0,open_vat:0}],lines:[{account_code:'40000',debit:0,credit:5000},{account_code:'50000',debit:1000,credit:0}],
 balance:{debit:9000,credit:9000,posted:8,unassigned:0,opening:true},vat:{status:'Submitted',bridge:bridge(0)},bank_items:[],debtors:{balance:100,difference:0,used:true},creditors:{balance:0,used:false,reason:''},cases:[],obligations:['VAT','Company'],year_end:'2026-12-31',month_end:'2026-11-30',report:{reference:'CTR-1',confirmed:false,stale:false},risks:[],holds_stock:true,...x});
const of=(x,k)=>packSections(good(x)).find(s=>s.key===k);
test('all 14 sections are always there, each with a state and a reason',()=>{
 const s=packSections(good());assert.equal(s.length,14);assert.deepEqual(s.map(x=>x.key),PACK_SECTIONS.map(x=>x[0]));assert.ok(s.every(x=>['Ready','Not ready','Not applicable'].includes(x.state)&&x.reason));
 assert.deepEqual(s.filter(x=>x.state!=='Ready').map(x=>[x.key,x.state]),[['income_tax','Not applicable']]);
 const empty=packSections({});assert.equal(empty.length,14);assert.ok(empty.every(x=>x.reason));assert.equal(packCount(empty).ready,0);
});
test('the ledger agrees to the cent; only a return may differ, by KES 1',()=>{
 const p=of({sources:[{dataset:'Purchases',n:2,net:1000.01,posted:2,posted_net:1000,unmapped:0,open_vat:0}]},'purchases');assert.equal(p.state,'Not ready');assert.match(p.reason,/differ by KES 0\.01/);
 assert.match(of({sources:[{dataset:'Purchases',n:3,net:1100,posted:2,posted_net:1000,unmapped:1,open_vat:1}]},'purchases').reason,/1 line not mapped\. 1 line with VAT not confirmed\. 1 line not posted, KES 100\.00/);
 assert.equal(of({vat:{status:'Submitted',bridge:bridge(1)}},'vat').state,'Ready');assert.equal(of({vat:{status:'Submitted',bridge:bridge(-1)}},'vat').state,'Ready');assert.equal(of({vat:{status:'Submitted',bridge:bridge(1.01)}},'vat').state,'Not ready');
 assert.equal(of({balance:{debit:9000,credit:8999.99,posted:8,opening:true}},'tb').state,'Not ready');
 assert.match(of({journals:{open:true,groups:[],journals:[J('Sales',{tie:{ok:false,source:10,journal:9}})],changes:[]}},'sales').reason,/differs from its records/);
});
test('without a stock count, gross profit reads Not available with the reason',()=>{
 const s=of({control:good().control.filter(x=>x.key!=='stock').concat({key:'stock',state:'Not started',detail:'Awaiting the stock count.'})},'stock');
 assert.equal(s.state,'Not ready');assert.deepEqual(s.figures,[['Gross profit',null,'Not available: the closing stock is not counted.']]);assert.match(packPane({count:packCount([s]),sections:[s],opened:true,close:null},String),/Not available: the closing stock is not counted/);
 assert.equal(of({holds_stock:false},'stock').figures[0][1],4000);
});
test('what does not apply says so, and what is missing is named',()=>{
 assert.equal(of({obligations:['Company'],vat:null},'vat').state,'Not applicable');assert.match(of({vat:null},'vat').reason,/not prepared yet/);
 assert.match(of({year_end:'2026-11-30'},'income_tax').reason,/Company return is not prepared yet/);assert.equal(of({obligations:['TOT'],cases:[{kind:'TOT',status:'Filed'}]},'income_tax').state,'Ready');
 assert.match(of({report:{reference:'CTR-1',stale:true}},'tax_report').reason,/posted after/);assert.match(of({report:null},'tax_report').reason,/not generated/);
 assert.match(of({risks:[{reason:''},{reason:'given'}]},'changes').reason,/1 high-risk item without/);assert.match(of({debtors:{balance:1,difference:-5,used:true}},'parties').reason,/differ by KES 5\.00/);
 assert.equal(of({debtors:{balance:0,difference:0},creditors:{balance:0}},'parties').state,'Not applicable');assert.match(of({bank_items:['Fictional Bank differs from the ledger by KES 3.00']},'bank').reason,/differs from the ledger/);
});
test('one decision, shown only to the person who may take it',()=>{
 const s=packSections(good()),r=x=>({sections:s,count:packCount(s),opened:true,filed:false,close:{task_id:'t',status:'Submitted',outstanding:[],can:null,...x}}),esc=x=>String(x??'').replace(/</g,'&lt;');
 assert.doesNotMatch(packPane(r({}),esc),/data-mj-pack/);assert.match(packPane(r({can:'check'}),esc),/Mark the pack as checked/);const a=packPane(r({can:'approve',status:'Checked'}),esc);assert.match(a,/Approve the whole pack/);assert.equal((a.match(/type="submit"/g)||[]).length,2);
 assert.match(packPane(r({status:'Changed after close'}),esc),/approval ended, because the records changed/);assert.match(packPane(r({status:'Returned',return_note:'<b>'}),esc),/&lt;b>/);
 assert.equal(areaForStaffAction('month_pack_read'),'projects');assert.match(fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/index.ts',import.meta.url),'utf8'),/monthPackAction\(tx,a,p/);
});
