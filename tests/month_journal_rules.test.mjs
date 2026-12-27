import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const {monthDays,matchTransfers,bankPlans,bankJournalLines,chunkRows,groupReasons,tieOut,monthChanges}=await import('../supabase/functions/staff-workspace-v12/month-journal-rules.mjs');
const EQ={bank_account_id:'eq',bank_name:'Equity',account_label:'',account_last4:'1234',gl_code:'10020'},MP={bank_account_id:'mp',bank_name:'M-Pesa',account_label:'Till',account_last4:'',gl_code:'10040'},banks=[EQ,MP];
let n=0;const row=(bank,date,amount,code,x={})=>({row_id:'r'+String(++n).padStart(3,'0'),bank_account_id:bank,source_row:n,account_code:code,normalized:{date,debit:amount<0?-amount:0,credit:amount>0?amount:0,reference:'REF'+n,description:'line '+n},...x});
const plan=(rows,x={})=>Object.fromEntries(bankPlans({rows,banks,month:'2026-11',salesAccounts:['40010'],purchaseAccounts:['65000'],...x}).map(p=>[p.bank_account_id||p.key,p]));
test('the month runs from its first to its last day, with three days either side for transfers',()=>{
 assert.deepEqual(monthDays('2026-11'),{start:'2026-11-01',end:'2026-11-30',from:'2026-10-29',to:'2026-12-03'});assert.equal(monthDays('2028-02').end,'2028-02-29');
});
test('a mapped bank is ready, balances, and shows one total each way on the bank account',()=>{
 const rows=[row('eq','2026-11-03',50000,'10060'),row('eq','2026-11-05',-20000.55,'20000'),row('eq','2026-11-30',-120,'66000')],p=plan(rows).eq;
 assert.equal(p.state,'Ready');assert.equal(p.money_in,50000);assert.equal(p.money_out,20120.55);
 const lines=bankJournalLines(rows,EQ,new Map(banks.map(b=>[b.bank_account_id,b.gl_code])));
 assert.deepEqual(lines.filter(l=>l.account_code==='10020').map(l=>[l.debit,l.credit]),[[50000,0],[0,20120.55]]);
 const c=k=>lines.reduce((s,l)=>s+Math.round(l[k]*100),0);assert.equal(c('debit'),c('credit'));assert.equal(lines.find(l=>l.account_code==='10060').credit,50000);assert.equal(lines.find(l=>l.account_code==='20000').debit,20000.55);
});
test('an unmapped line, a line on its own bank and an unregistered statement stop that bank only',()=>{
 const p=plan([row('eq','2026-11-03',100,null),row('eq','2026-11-04',100,'10020'),row('mp','2026-11-04',70,'10060'),row(null,'2026-11-04',70,'10060')]);
 assert.equal(p.eq.state,'Blocked');assert.match(p.eq.problems.join(' '),/1 line not mapped.*own account/s);assert.equal(p.mp.state,'Ready');assert.match(p['bank:none'].problems[0],/not tied to a registered bank/);
});
test('a transfer is entered once, from the bank the money left, and only with its true opposite',()=>{
 const out=row('eq','2026-11-10',-5000,'10040'),into=row('mp','2026-11-11',5000,'10020'),p=plan([out,into]);
 assert.deepEqual(p.eq.rows,[out.row_id,into.row_id]);assert.equal(p.eq.lines,1);assert.equal(p.mp.lines,0);assert.equal(p.mp.state,'Nothing to draft');
 const lines=bankJournalLines([out,into],EQ,new Map([['eq','10020'],['mp','10040']]));assert.deepEqual(lines.map(l=>[l.account_code,l.debit,l.credit]),[['10020',0,5000],['10040',5000,0]]);
 for(const other of [row('mp','2026-11-14',5000,'10020'),row('mp','2026-11-11',5000.01,'10020'),row('mp','2026-11-11',5000,'10060')])assert.match(plan([out,other]).eq.problems[0],/no matching line on the other bank/);
 assert.match(plan([row('mp','2026-11-11',5000,'10020')]).mp.problems[0],/no matching line/,'money in without the other side stops too');
});
test('two equal transfers pair by the nearest day and each line is used once',()=>{
 const a=row('eq','2026-11-10',-500,'10040'),b=row('eq','2026-11-12',-500,'10040'),x=row('mp','2026-11-10',500,'10020'),y=row('mp','2026-11-12',500,'10020'),{byOut}=matchTransfers([b,y,x,a],new Map([['eq','10020'],['mp','10040']]));
 assert.equal(byOut.get(a.row_id),x);assert.equal(byOut.get(b.row_id),y);
});
test('a transfer over the month end belongs to the month the money left',()=>{
 const late=plan([row('eq','2026-11-30',-900,'10040'),row('mp','2026-12-01',900,'10020')]);assert.equal(late.eq.state,'Ready');assert.match(late.eq.notes[0],/after the month end/);assert.equal(late.mp,undefined);
 const early=plan([row('eq','2026-10-31',-900,'10040'),row('mp','2026-11-01',900,'10020')]);assert.equal(early.mp.state,'Nothing to draft');assert.match(early.mp.notes[0],/month before/);
});
test('other entries on the bank must be confirmed as different payments first',()=>{
 const rows=[row('eq','2026-11-03',100,'10060')],entered=[{account_code:'10020',reference:'ADJ-1'}],p=plan(rows,{entered}).eq;
 assert.equal(p.state,'Blocked');assert.equal(p.needs_confirm,true);assert.match(p.problems[0],/ADJ-1.*counted twice/);assert.equal(plan(rows,{entered,confirmed:['eq']}).eq.state,'Ready');
});
test('a receipt mapped to sales or a payment mapped to a purchases account is named, not stopped',()=>{
 const p=plan([row('eq','2026-11-03',100,'40010'),row('eq','2026-11-03',-100,'65000')]).eq;assert.equal(p.state,'Ready');assert.match(p.notes.join(' '),/10060 debtors.*20000 creditors/s);
});
test('lines already in a journal are left out, and only new ones are drafted',()=>{
 const done=row('eq','2026-11-03',100,'10060',{claimed:true});assert.equal(plan([done]).eq.state,'Drafted');const p=plan([done,row('eq','2026-11-04',50,'10060')]).eq;assert.equal(p.lines,1);assert.equal(p.money_in,50);
});
test('a long statement is split without separating a transfer, and reasons are counted',()=>{
 const rows=[row('eq','2026-11-01',1,'10060'),row('eq','2026-11-02',-2,'10040'),row('mp','2026-11-02',2,'10020'),row('eq','2026-11-03',3,'10060')];
 assert.deepEqual(chunkRows(rows.map(r=>r.row_id),rows,'eq',2).map(x=>x.length),[1,2,1]);assert.deepEqual(groupReasons(['b','a','b']),[{reason:'b',n:2},{reason:'a',n:1}]);
});
test('the source shape matches the one the ledger checks at submit',()=>{
 const rd=f=>fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/'+f,import.meta.url),'utf8'),body=(s,name)=>s.match(new RegExp('const '+name+'=\\(r:any\\)=>(.*)'))[1];
 assert.equal(body(rd('month-journals-actions.ts'),'shape'),body(rd('ledger-actions.ts'),'sourceShape'));
});
test('a tie-out compares the journal with its records, and a typed entry has none',()=>{
 const rows=[{normalized:{amount:1000,vat:160}},{normalized:{amount:-100,vat:-16}}],x=tieOut({kind:'Purchases',snapshot:{kind:'Workbook',rows},net:{'20000':-1044}});assert.equal(x.ok,true);assert.equal(x.source,1044);
 assert.equal(tieOut({kind:'Purchases',snapshot:{kind:'Workbook',rows},net:{'20000':-1000}}).ok,false);assert.equal(tieOut({kind:'Adjustment',snapshot:{},net:{}}),null);
 assert.equal(tieOut({kind:'Payroll',snapshot:{totals:{gross:50000,employer_cost:2960}},total:52960}).ok,true);assert.equal(tieOut({kind:'Stock',snapshot:{movement:-70.5},total:70.5}).ok,true);
 const bank={kind:'Workbook',journal:'Bank',gl_code:'10020',rows:[{account_code:'10060',normalized:{credit:500}},{account_code:'10040',normalized:{debit:200}},{account_code:'10020',normalized:{credit:200}}]};assert.equal(tieOut({kind:'Adjustment',snapshot:bank,net:{'10020':300}}).ok,true);
});
test('only large movements against last month are listed, new and stopped accounts included',()=>{
 const c=monthChanges({'40010':-500000,'61000':40000,'62000':10500,'63000':20000,'10020':9e6},{'40010':-480000,'61000':20000,'62000':1000,'64000':15000},{'61000':'Rent'});
 assert.deepEqual(c.map(x=>[x.code,x.diff,x.percent]),[['61000',20000,100],['63000',20000,null],['64000',-15000,-100]]);assert.equal(c[0].name,'Rent');
});
