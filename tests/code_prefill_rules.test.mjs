import test from 'node:test';import assert from 'node:assert/strict';
import {buildHistory,suggestCode,trackRecord,compareReturn,confirmReturn} from '../supabase/functions/staff-workspace-v12/code-prefill-rules.mjs';
const P='P051234567A',row=(code,at,x={})=>({pin:P,invoice:'I'+at+code,code,at,amount:1000,original:'',state:'Reviewed',...x}),line=(x={})=>({pin:P,invoice:'N1',date:'2027-02-10',net:100000,original_invoice:'',...x});
const go=(rows,l=line(),o={})=>suggestCode(l,buildHistory(rows),{track:{weak:false,proven:true},...o}),many=(n,code='61030',m='2027-01',x={})=>Array.from({length:n},(_,i)=>row(code,`${m}-${String(i+1).padStart(2,'0')}`,x)),staff={state:'Staff'};
test('green needs reviewed history; the same history not reviewed is yellow and confirmed once per supplier',()=>{
 const g=go(many(3));assert.deepEqual([g.code,g.level,g.evidence,g.reviewed],['61030','High',3,3]);assert.match(g.reason,/3 earlier lines from this supplier, all 61030. 3 of them reviewed/);
 const s=go(many(3,'61030','2027-01',staff));assert.deepEqual([s.code,s.level],['61030','Strong']);assert.match(s.reason,/Not reviewed yet: confirm once/);
 assert.equal(go(many(3),line(),{track:{weak:false,proven:false}}).level,'Strong','too few reviewed lines to judge the client');assert.equal(go([...many(2),...many(2,'61030','2026-12',staff)]).level,'Strong');
});
test('thin and mixed history is checked line by line, conflicts and new suppliers stay empty',()=>{
 assert.deepEqual([go(many(1)).level,go(many(1)).basis],['Check','Limited history']);
 const mixed=[...many(8),...many(2,'61010')];assert.deepEqual([go(mixed).level,go(mixed).basis],['Check','Mixed history']);assert.match(go(mixed).reason,/8 of 10 earlier lines from this supplier use 61030/);
 assert.deepEqual([go([...many(3),...many(2,'61010')]).code,go([]).code],[null,null]);
 assert.equal(go(many(3,'61030','2027-03')).code,null,'later lines');assert.equal(go(many(3,'61030','2026-01')).code,null,'older than a year');assert.equal(go(many(3,'61030','2027-01',{state:'Suggested'})).code,null,'an unchanged suggestion teaches nothing');
});
test('unusual amounts are measured against the client itself, and doubt about the client lowers the level',()=>{
 const others=Array.from({length:20},(_,i)=>row('61010','2027-01-05',{pin:'P000000001X',invoice:'O'+i,amount:i<15?100:50000}));
 assert.equal(go([...many(3),...others],line({net:600000})).level,'High','above this supplier, small for this client');
 const big=go([...many(3),...others],line({net:6000000}));assert.deepEqual([big.level,big.basis],['Check','Unusual amount']);
 assert.equal(go(many(3),line(),{track:{weak:true}}).level,'Check');assert.equal(go(many(3),line(),{changedAt:()=>'2027-02-01'}).basis,'Activity changed');assert.equal(go(many(3),line(),{changedAt:()=>'2026-06-01'}).level,'High');
 assert.equal(go(many(3),line(),{mode:'Check every line'}).level,'Check');assert.equal(go(many(3),line(),{mode:'Off'}).code,null);
 const no=go(many(3),line(),{check:()=>({stop:'It is closed.'})});assert.equal(no.code,null);const as=go(many(3),line(),{check:()=>({note:'Add its details.'})});assert.deepEqual([as.code,as.level],['61030','Check']);assert.match(no.reason,/61030 cannot be used now: It is closed/);
 const hints=new Map([[P,'61010']]);assert.equal(go([],line(),{hints}).code,null);assert.match(go([],line(),{hints}).reason,/Other clients usually use 61010/);assert.doesNotMatch(go([],line(),{hints,check:()=>({stop:'x'})}).reason,/Other clients/);
});
test('a credit note follows its original invoice or waits; the supplier history is never used for it',()=>{
 const o=(x={})=>row('61010','2027-01-20',{invoice:'ORIG',...x}),cn=(net=-5000,ref='orig')=>line({net,original_invoice:ref});
 assert.deepEqual([go([...many(3),o()],cn()).code,go([...many(3),o()],cn()).level],['61010','High']);assert.equal(go([o(staff)],cn()).level,'Check');
 for(const [rows,l,why] of [[many(3),cn(),/has no code in Nexus/],[many(3),cn(-5000,''),/does not name the original/],[[o(),o({code:'61030'})],cn(),/more than one code/],[[o({state:'Split',code:null})],cn(),/more than one code/],[[o()],cn(-200000),/more than what is left/],
  [[o(),row('61010','2027-01-25',{invoice:'C1',amount:-980,original:'ORIG'})],cn(),/more than what is left/]]){const r=go(rows,l);assert.equal(r.code,null);assert.match(r.reason,why);}
});
test('the track record judges each month from earlier months, on reviewed lines for green',()=>{
 const t=rows=>trackRecord(buildHistory(rows)),good=[...many(3),...many(20,'61030','2027-02')];
 assert.deepEqual([t(good).proven,t(good).weak,t(good).reviewed],[true,false,{tested:20,right:20}]);assert.equal(t(good.map(r=>({...r,...staff}))).proven,false);
 assert.equal(t([...many(3),...many(4,'61010','2027-02')]).weak,true);assert.equal(t(many(2)).weak,false);
});
test('the returned file is compared with the kept copy, and yellow codes need their confirmation',()=>{
 const L=(n,x={})=>({line_no:n,pin:P,supplier:'Fictional',invoice:'I'+n,rate:'16%',date:'2027-02-10',net:100,vat:16,original:'',code:'61030',level:'Strong',reason:'r',...x}),R=(l,x={})=>({ref:`ABCDEF0123-${l.line_no}`,rate:l.rate,pin:l.pin,invoice:l.invoice,date:l.date,net:l.net,vat:l.vat,original:l.original,routing:l.code?'EXP01':'',code:l.code||'',...x});
 const lines=[L(1),L(2),L(3,{level:'Check'}),L(4,{level:'High'}),L(5,{level:'None',code:null}),L(6)],rows=[R(lines[0],{ref:''}),R(lines[1]),R(lines[2]),R(lines[3]),R(lines[4]),R(lines[5],{code:'61010'})];
 const r=compareReturn('ABCDEF0123',lines,rows);assert.deepEqual(r.problems,[]);assert.deepEqual(r.counts,{Kept:4,Changed:1,Filled:0,Empty:1,'Left out':0});assert.deepEqual(r.suppliers.map(g=>[g.key,g.lines]),[[P+'|61030',2]]);assert.deepEqual(r.check.map(l=>l.line_no),[3]);
 assert.equal(confirmReturn(r,[],[3]),null);assert.equal(confirmReturn(r,[P+'|61030'],[]),null);assert.deepEqual(confirmReturn(r,[P+'|61030'],[3]).map(x=>x.confirmed),['Supplier','Supplier','Line','File','File','File']);
 const p=(x,o)=>compareReturn('ABCDEF0123',lines,x,o).problems.join(' ');
 assert.match(p([R(lines[0],{net:200})]),/net amount changed/);assert.match(p([R(lines[0],{pin:'P000000001X'})]),/supplier PIN changed/,'the reference does not hide a changed supplier');assert.match(p([R(lines[0]),R(lines[0])]),/twice/);
 assert.match(p([R(lines[0],{ref:'',invoice:'NEW'})]),/not in the template/);assert.match(p([R(lines[0],{routing:''})]),/both/);assert.match(p([R(lines[0])],{check:()=>({stop:'It is closed.'})}),/cannot be used. It is closed/);
 assert.equal(compareReturn('ABCDEF0123',lines,[]).counts['Left out'],6);assert.match(compareReturn('ABCDEF0123',lines,[R(lines[0])],{check:()=>({note:'Waits.'})}).notes[0],/Waits/);
});
