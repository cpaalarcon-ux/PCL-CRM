import test from 'node:test';import assert from 'node:assert/strict';
import {buildHistory,suggestCode,trackRecord} from '../supabase/functions/staff-workspace-v12/code-prefill-rules.mjs';
const P='P051234567A',row=(code,at,x={})=>({pin:P,invoice:'I'+at+code,code,at,amount:1000,kept:false,...x}),line=(x={})=>({pin:P,invoice:'N1',date:'2027-02-10',net:100000,original_invoice:'',...x});
const go=(rows,l=line(),o={})=>suggestCode(l,buildHistory(rows),o),many=(n,code='61030',m='2027-01')=>Array.from({length:n},(_,i)=>row(code,`${m}-${String(i+1).padStart(2,'0')}`));
test('the client\'s own supplier history decides',()=>{
 assert.deepEqual(go(many(3)),{code:'61030',level:'High',reason:'3 earlier lines from this supplier, all 61030.'});
 assert.deepEqual([go(many(1)).level,go(many(1)).reason],['Check','1 earlier line from this supplier, all 61030.']);
 const mixed=[...many(8),...many(2,'61010')];assert.equal(go(mixed).level,'Check');assert.match(go(mixed).reason,/8 of 10 earlier lines from this supplier use 61030/);
 assert.deepEqual([go([...many(3),...many(2,'61010')]).code,go([]).code],[null,null]);
});
test('only earlier lines of the last 12 months count, and an unreviewed suggestion does not teach',()=>{
 assert.equal(go(many(3,'61030','2027-03')).code,null);assert.equal(go(many(3,'61030','2026-01')).code,null);assert.equal(go(many(3).map(r=>({...r,kept:true}))).code,null);
});
test('unusual amounts, weak clients, refused codes and hints',()=>{
 const big=line({net:60000000});assert.equal(go(many(3),big).level,'Check');assert.match(go(many(3),big).reason,/asset/);assert.equal(go(many(3),line({net:900000})).level,'High','a small line is not unusual');
 assert.equal(go(many(3),line(),{track:{weak:true}}).level,'Check');
 const no=go(many(3),line(),{refuse:()=>'it is closed.'});assert.equal(no.code,null);assert.match(no.reason,/cannot be used now: it is closed/);
 const hints=new Map([[P,'61010']]);assert.equal(go([],line(),{hints}).code,null);assert.match(go([],line(),{hints}).reason,/Other clients usually use 61010/);assert.doesNotMatch(go([],line(),{hints,refuse:()=>'x'}).reason,/Other clients/);
});
test('a credit note takes the code of its original invoice',()=>{
 const rows=[...many(3),row('61010','2027-01-20',{invoice:'ORIG'})];const c=go(rows,line({net:-5000,original_invoice:'orig'}));assert.deepEqual([c.code,c.level],['61010','High']);
 assert.equal(go([...rows,row('61030','2027-01-20',{invoice:'ORIG'})],line({net:-5000,original_invoice:'ORIG'})).level,'Check','two codes on the original: back to the supplier history');
});
test('the track record judges each month from earlier months',()=>{
 const good=buildHistory([...many(3,'61030','2027-01'),...many(4,'61030','2027-02')]);assert.deepEqual(trackRecord(good),{tested:4,right:4,weak:false});
 assert.equal(trackRecord(buildHistory([...many(3,'61030','2027-01'),...many(4,'61010','2027-02')])).weak,true);assert.deepEqual(trackRecord(buildHistory(many(2))),{tested:0,right:0,weak:false});
});
