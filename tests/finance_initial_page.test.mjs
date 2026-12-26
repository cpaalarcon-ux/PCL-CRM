import test from 'node:test';
import assert from 'node:assert/strict';
import {initialFinancePagePlan,financePageRequestKey} from '../staff-section-data.mjs';
const input={financeAccess:true,route:{view:'finance'},tab:'Invoices',firmId:null};
test('cold authenticated unscoped Finance plans exactly the bounded invoice page',()=>{
 assert.deepEqual(initialFinancePagePlan(input),{page:0,query:'',firmId:null,register:'invoices',scope:null});
 assert.equal(initialFinancePagePlan({...input,firmId:'fictional-firm'}).firmId,'fictional-firm');
});
test('no speculative finance page when denied, already loaded, scoped, deep linked or different area/tab',()=>{
 for(const options of [{financeAccess:false},{financeAccess:undefined},{previous:{}},{route:{view:'finance',scope:{kind:'client',id:'fictional'}}},{route:{view:'finance',scoped:true}},{route:{view:'finance',record:'fictional'}},{route:{view:'clients'}},{tab:'Payments'}]){
  assert.equal(initialFinancePagePlan({...input,...options}),null);
 }
});
test('page reuse key cannot cross page, query, firm, register or record scope',()=>{
 const page=initialFinancePagePlan(input),key=financePageRequestKey(page);
 assert.equal(financePageRequestKey({...page,firmId:undefined}),key);
 for(const change of [{page:1},{query:'x'},{firmId:'fictional'},{register:'credits'},{scope:{kind:'client',id:'a'}},{scope:{kind:'project',id:'a'}}])assert.notEqual(financePageRequestKey({...page,...change}),key);
 assert.notEqual(financePageRequestKey({...page,scope:{kind:'client',id:'a'}}),financePageRequestKey({...page,scope:{kind:'project',id:'a'}}));
});
