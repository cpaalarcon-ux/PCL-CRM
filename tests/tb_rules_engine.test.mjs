import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateRules,rulesFor,TB_RULES} from '../supabase/functions/staff-workspace-v12/annual-pack-tb-rules.mjs';
import {requiredDisclosures} from '../supabase/functions/staff-workspace-v12/annual-pack-wording.mjs';

const sec=(line_code,total,prior=0,accounts=[{code:'1',name:'A',amount:total}],label=line_code)=>({line_code,label,total,prior,accounts});
const note=(ref,...sections)=>({ref,sections});
const get=(m,id)=>m.find(x=>x.rule===id);

test('a family applies only when a mapped line carries a balance',()=>{
 const m=evaluateRules({form:'Company',notes:[note('PPE',sec('SFP.PPE',500)),note('PROV',sec('SFP.PROV',0,0,[]))]});
 assert.equal(get(m,'R-PPE').applies,true);
 assert.match(get(m,'R-PPE').reason,/500/);
 assert.equal(get(m,'R-PROV').applies,false);
 assert.equal(get(m,'R-INVPROP').applies,false);
});
test('a balance last year alone still triggers the rule',()=>{
 const m=evaluateRules({form:'Company',notes:[note('PROV',sec('SFP.PROV',0,40))]});
 assert.equal(get(m,'R-PROV').applies,true);
});
test('the tax rule watches the tax charge and deferred tax lines only',()=>{
 const other=evaluateRules({form:'Company',notes:[note('TAX',sec('SFP.TAXPAY',900),sec('PL.TAX',0),sec('SFP.DEFTAX',0))]});
 assert.equal(get(other,'R-TAX').applies,false);
 const chg=evaluateRules({form:'Company',notes:[note('TAX',sec('PL.TAX',120,0,[{code:'9100',name:'Income tax',amount:120}]))]});
 assert.equal(get(chg,'R-TAX').applies,true);
 assert.deepEqual(get(chg,'R-TAX').accounts.map(a=>a.code),['9100']);
 const def=evaluateRules({form:'Company',notes:[note('TAX',sec('SFP.DEFTAX',0,15))]});
 assert.equal(get(def,'R-TAX').applies,true);
});
test('share capital is a company rule and does not need a balance',()=>{
 assert.equal(get(evaluateRules({form:'Company',notes:[]}),'R-SHARE-CAPITAL').applies,true);
 assert.equal(get(evaluateRules({form:'Partnership',notes:[]}),'R-SHARE-CAPITAL').applies,false);
});
test('rulesFor feeds the required disclosures, and a nil provisions line does not require the movement',()=>{
 const base=n=>({client:{legal_form:'Company'},statements:{notes:{items:n}}});
 const live=rulesFor(base([note('TAX',sec('PL.TAX',10)),note('PROV',sec('SFP.PROV',70))]));
 const codes=requiredDisclosures({noteRefs:live.refs,form:'Company'}).map(d=>d.code);
 assert.ok(codes.includes('TAX_NOTE')&&codes.includes('PROVISIONS_MOVEMENT')&&codes.includes('SHARE_CAPITAL'));
 const nil=rulesFor(base([note('PROV',sec('SFP.PROV',0))]));
 assert.ok(!requiredDisclosures({noteRefs:nil.refs,form:'Company'}).some(d=>d.code==='PROVISIONS_MOVEMENT'));
 assert.equal(TB_RULES.length,new Set(TB_RULES.map(r=>r.id)).size);
});
test('a note with no section figures falls back to the family',()=>{
 assert.equal(get(evaluateRules({form:'Company',notes:[{ref:'TAX'}]}),'R-TAX').applies,true);
});
