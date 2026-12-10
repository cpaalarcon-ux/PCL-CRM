import test from 'node:test';import assert from 'node:assert/strict';
const {proposeOpening,openingVariance}=await import('../supabase/functions/staff-workspace-v12/opening-from-prior-rules.mjs');
const accounts=[['10000','Bank'],['20000','Payables'],['31000','Retained earnings - companies'],['35000','Proprietor capital'],['40000','Sales'],['60000','Salaries']].map(([code,name])=>({code,name}));
const ln=(account_code,debit,credit)=>({account_code,debit,credit});
test('balance sheet carries forward and profit goes to retained earnings',()=>{
 const r=proposeOpening({accounts,entityType:'Limited company',lines:[ln('10000',100,0),ln('31000',0,100),ln('10000',50,0),ln('40000',0,50),ln('60000',20,0),ln('20000',0,20)]});
 assert.deepEqual(r.lines.map(l=>[l.account_code,l.debit,l.credit]),[['10000',150,0],['20000',0,20],['31000',0,130]]);
 assert.equal(r.balanced,true);assert.equal(r.profit_moved,30);assert.equal(r.profit_and_loss_accounts,2);
});
test('a loss reduces retained earnings; sole proprietor uses the proprietor capital account',()=>{
 const r=proposeOpening({accounts,entityType:'Sole proprietor',lines:[ln('10000',100,0),ln('35000',0,100),ln('60000',40,0),ln('10000',0,40)]});
 assert.deepEqual(r.lines.map(l=>[l.account_code,l.debit,l.credit]),[['10000',60,0],['35000',0,60]]);
 assert.equal(r.profit_moved,-40);assert.equal(r.retained_account.code,'35000');
});
test('zero balances are dropped, unknown accounts are named, cents are exact',()=>{
 const r=proposeOpening({accounts,entityType:'Limited company',lines:[ln('10000',0.1,0),ln('10000',0.2,0),ln('31000',0,0.3),ln('20000',5,0),ln('20000',0,5),ln('99999',1,0)]});
 assert.deepEqual(r.lines.map(l=>l.account_code),['10000','31000']);assert.equal(r.balanced,true);assert.deepEqual(r.unknown_accounts,['99999']);
});
test('variance lists only accounts that differ',()=>{
 const p=[ln('10000',100,0),ln('31000',0,100)],e=[ln('10000',100,0),ln('31000',0,90),ln('20000',0,10)];
 assert.deepEqual(openingVariance(p,e),[{account_code:'20000',proposed:0,existing:-10,difference:-10},{account_code:'31000',proposed:-100,existing:-90,difference:10}]);
 assert.deepEqual(openingVariance(p,p),[]);
});
