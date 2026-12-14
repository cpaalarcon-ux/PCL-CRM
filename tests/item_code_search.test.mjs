// TB code checker (14 Dec 2026): search the chart by item or expense name and get the routing code (column M) and TB code (column N).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const {itemCodeSearch,searchNote,searchTerms,routingCodeOf,ITEM_WORDS}=await import('../staff-item-code-search.mjs');
// The real master chart, read from the migration that seeds it.
const seed=rd('supabase/migrations/20261024122422_purchase_accounting_reconciliation.sql');
const accounts=JSON.parse(seed.slice(seed.indexOf('$catalog$')+9,seed.indexOf('$catalog$',seed.indexOf('$catalog$')+9)));
const first=(q)=>itemCodeSearch(accounts,q)[0];

test('an item name returns the routing code and TB code staff type on the upload',()=>{
 const f=first('fuel');assert.equal(f.routing_code,'EXP01');assert.match(f.tb_code,/^610[37]0$/);assert.ok(f.usable);
 assert.deepEqual(itemCodeSearch(accounts,'fuel').filter(h=>h.usable).map(h=>h.tb_code).sort(),['61030','61070']);
 assert.equal(first('stationery').routing_code.slice(0,3),'EXP');
 const tel=first('internet');assert.equal(tel.tb_code,'61140');assert.equal(tel.routing_code,'EXP01');
});

test('everyday words find the account whose name uses a different word',()=>{
 assert.ok(itemCodeSearch(accounts,'diesel').some(h=>h.tb_code==='61030'));
 assert.equal(first('laptop').tb_code,'15006');assert.equal(first('laptop').routing_code,'PPE25C');
 assert.equal(first('airtime').tb_code,'61140');
 assert.ok(itemCodeSearch(accounts,'kplc').some(h=>h.tb_code==='61010'));
 assert.match(searchNote('diesel',2),/2 accounts match · "diesel" also searched fuel/);
 assert.equal(searchNote('fuel',1),'1 account matches');
 for(const [w,alts] of Object.entries(ITEM_WORDS))assert.ok(alts.every(a=>accounts.some(x=>(x.name+' '+x.account_group).toLowerCase().includes(a))),`${w} points at words the chart uses`);
});

test('every word must match, codes still work, and balance sheet or legacy accounts are marked not for uploads',()=>{
 assert.deepEqual(itemCodeSearch(accounts,'vehicle fuel').map(h=>h.tb_code),['61070']);
 assert.deepEqual(itemCodeSearch(accounts,'61030').map(h=>h.tb_code),['61030']);
 assert.deepEqual(itemCodeSearch(accounts,'  '),[]);assert.deepEqual(searchTerms(''),[]);
 const cash=itemCodeSearch(accounts,'petty cash')[0];assert.equal(cash.tb_code,'10010');assert.equal(cash.routing_code,'');assert.equal(cash.usable,false);assert.match(cash.reason,/not used on purchase or expenditure uploads/);
 const legacy=accounts.find(a=>a.is_legacy);const hit=itemCodeSearch(accounts,legacy.code)[0];assert.equal(hit.usable,false);assert.match(hit.reason,/Legacy/);
 assert.equal(routingCodeOf({route:2,category_code:'exp01'}),'EXP01');assert.equal(routingCodeOf({route:null,category_code:'ASSET'}),'');
 const draft=itemCodeSearch([{code:'61999',name:'Draft fuel line',route:2,category_code:'EXP01',status:'Draft'}],'fuel')[0];assert.equal(draft.usable,false);assert.match(draft.reason,/Partner must activate/);
});

test('upload pairs found here pass the purchase upload check (routing code = category, TB code = account)',()=>{
 for(const q of ['fuel','laptop','rent','audit','bank charges','goods']){const h=first(q);assert.ok(h.usable,q);const a=h.account;assert.equal(String(a.category_code).toUpperCase(),h.routing_code);assert.ok([1,2,3].includes(Number(a.route)));}
});

test('the checker is wired into the chart of accounts window and the Resources card',()=>{
 const acc=rd('staff-accounting.mjs');assert.match(acc,/import \{itemCodeSearch,searchNote,routingCodeOf\} from '\.\/staff-item-code-search\.mjs\?v=20261214-v1'/);
 assert.match(acc,/TB code checker/);assert.match(acc,/\['TB code','Account','Routing code'/);assert.match(acc,/itemCodeSearch\(r\.accounts,q\)/);
 assert.match(rd('staff-workspace-v6.mjs'),/staff-accounting\.mjs\?[^']*item-search=20261214/);
 const res=rd('staff-resources.mjs');assert.match(res,/TB code checker/);assert.match(res,/data-accounting="catalog">Search by item name or code</);
 assert.doesNotMatch(rd('staff-item-code-search.mjs'),/request\(|fetch\(/,'it reads the chart already loaded and calls nothing');
});

test('Kenyan everyday words reach the right codes, and a word must start a word ("rent" is not "current")',()=>{
 const pick=q=>itemCodeSearch(accounts,q).filter(h=>h.usable)[0];
 assert.equal(pick('matatu').routing_code,'EXP01');assert.match(pick('matatu').account.name,/Transport|travel/i);
 assert.equal(pick('mpesa charges').tb_code,'62530');assert.equal(pick('mpesa charges').routing_code,'EXP08');
 assert.equal(pick('nssf').tb_code,'60050');assert.equal(pick('shif').tb_code,'60090');assert.equal(pick('casuals').tb_code,'60010');
 assert.equal(pick('safaricom').tb_code,'61140');assert.equal(pick('water').tb_code,'61020');assert.equal(pick('garage').tb_code,'61060');
 assert.ok(itemCodeSearch(accounts,'hotel').some(h=>h.tb_code==='61190'));assert.ok(itemCodeSearch(accounts,'meals').some(h=>h.tb_code==='60100'));
 assert.ok(!itemCodeSearch(accounts,'rent').some(h=>/inventory/i.test(h.account.name)),'"rent" does not match "current assets"');
 assert.equal(pick('hire purchase').tb_code,'62040');
});
