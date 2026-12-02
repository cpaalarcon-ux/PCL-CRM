import test from 'node:test';
import assert from 'node:assert/strict';
import {renderStructured,FORM_CODES} from '../supabase/functions/staff-workspace-v12/annual-pack-forms.mjs';
import {renderText,builtInText} from '../supabase/functions/staff-workspace-v12/annual-pack-wording.mjs';

test('investment property form writes a continuation of the approved frame',()=>{
 const r=renderStructured('POLICY_INVPROP',{basis:'Cost less accumulated depreciation and impairment',method:'Straight line',life_years:'40'});
 assert.equal(r.error,undefined);assert.match(r.body,/straight line basis over 40 years/);
 const t=renderText(builtInText('POLICY_INVPROP','Company'),{facts:{},slots:{POLICY_INVPROP:r.body}});
 assert.deepEqual(t.missing,[]);assert.match(t.text,/measured on the following basis: at cost less/);
 assert.ok(renderStructured('POLICY_INVPROP',{basis:'Fair value through profit or loss'}).error);
 assert.match(renderStructured('POLICY_INVPROP',{basis:'Fair value through profit or loss',valuer:'An independent valuer',valuation_basis:'open market value'}).body,/fair value through profit or loss/);
 assert.ok(renderStructured('POLICY_INVPROP',{basis:'Cost less accumulated depreciation and impairment',method:'Straight line'}).error);
});
test('intangibles form needs method and life, and adds goodwill',()=>{
 assert.ok(renderStructured('POLICY_INTANG',{method:'Straight line'}).error);
 const r=renderStructured('POLICY_INTANG',{method:'Straight line',life_years:'5',goodwill_years:'10'});
 assert.match(r.body,/over 5 years\. Goodwill is written off over 10 years/);
 assert.ok(renderStructured('POLICY_INTANG',{method:'Straight line',life_years:'0'}).error);
});
test('investments form lists each kind once with its measurement',()=>{
 const r=renderStructured('POLICY_INVEST',{rows:[{kind:'Quoted shares',basis:'Fair value through profit or loss'},{kind:'Associate',basis:'Equity method'}]});
 assert.match(r.body,/quoted shares at fair value through profit or loss; associate at equity method/);
 assert.ok(renderStructured('POLICY_INVEST',{rows:[]}).error);
 assert.ok(renderStructured('POLICY_INVEST',{rows:[{kind:'Associate',basis:'Equity method'},{kind:'Associate',basis:'Cost less impairment'}]}).error);
 assert.ok(['POLICY_INVPROP','POLICY_INTANG','POLICY_INVEST'].every(c=>FORM_CODES.includes(c)));
});
