import test from 'node:test';import assert from 'node:assert/strict';
import {renderStructured,formShape,formFor,FORM_CODES,DISCLOSURE_FORMS} from '../supabase/functions/staff-workspace-v12/annual-pack-forms.mjs';
import {DISCLOSURES,requiredDisclosures,assembleWording,WORDING_DEFAULTS,variantKeys,builtInVariant} from '../supabase/functions/staff-workspace-v12/annual-pack-wording.mjs';
test('every form belongs to a known disclosure and describes its fields',()=>{
 for(const c of FORM_CODES){assert.ok(DISCLOSURES.some(d=>d.code===c),c);const s=formShape(c);assert.ok(s.fields.length);for(const f of s.fields)assert.ok(f.key&&f.label&&f.type,c+f.key);}
 assert.equal(formShape('GOING_CONCERN'),null);
 assert.equal(JSON.stringify(formShape('DIVIDENDS')).includes('function'),false);
});
test('amounts and counts are checked, rounded and never negative',()=>{
 assert.match(renderStructured('DIVIDENDS',{paid:'-1'}).error,/zero or more/);
 assert.match(renderStructured('DIVIDENDS',{paid:'abc'}).error,/zero or more/);
 assert.equal(renderStructured('DIVIDENDS',{paid:'1000.456'}).fields.paid,1000.46);
 assert.match(renderStructured('SHARE_CAPITAL',{share_class:'Ordinary',authorised:'10.5',issued:'1',par:'1',paid_up:'Fully paid'}).error,/whole number/);
 assert.match(renderStructured('SHARE_CAPITAL',{authorised:'10',issued:'1',par:'1',paid_up:'Fully paid'}).error,/class of share/i);
});
test('text is written only from what was entered, and braces or unknown fields are refused',()=>{
 assert.match(renderStructured('EVENTS_AFTER',{rows:[{date:'2027-02-01',description:'{{ETC}} later',kind:'Adjusting (already in the figures)'}]}).error,/placeholder/);
 assert.match(renderStructured('DIVIDENDS',{paid:'1',zz:'2'}).error,/not a field/);
 assert.match(renderStructured('COMMITMENTS',{rows:[{kind:'Other commitments',within_1y:'5',colour:'x'}]}).error,/not a column/);
 assert.match(renderStructured('COMMITMENTS',{rows:Array.from({length:7},()=>({kind:'Other commitments',within_1y:'5'}))}).error,/At most 6 rows/);
 assert.match(renderStructured('EVENTS_AFTER',{rows:[{date:'2027-13-40',description:'x y z',kind:'Adjusting (already in the figures)'}]}).error,/valid date/);
 assert.match(renderStructured('NOPE',{}).error,/no form/);
});
test('the text states the figures and the non-adjusting and adjusting wording is different',()=>{
 const a=renderStructured('EVENTS_AFTER',{rows:[{date:'2027-02-01',description:'A customer closed',kind:'Adjusting (already in the figures)',estimate:'40000'}]}).body;
 const b=renderStructured('EVENTS_AFTER',{rows:[{date:'2027-02-01',description:'A fire damaged the store',kind:'Non-adjusting (disclosed only)'}]}).body;
 assert.match(a,/an adjusting event and the figures already reflect it; the estimated effect is KES 40,000/);assert.match(b,/non-adjusting event and is disclosed only; the effect cannot be estimated/);
 const c=renderStructured('CONTINGENCIES',{rows:[{nature:'Contingent liability',description:'A claim by a former supplier',likelihood:'Possible'}]}).body;assert.match(c,/cannot be estimated reliably/);
 const r=renderStructured('RELATED_PARTIES',{rows:[{party:'A Director',relationship:'Director',nature:'Loan',balance:'100'}],impairment:'No provision has been made'});assert.match(r.error,/who owes/i);
});
test('dividends and share capital are offered to companies only and do not hold a pack back when missing',()=>{
 const co=requiredDisclosures({noteRefs:[],form:'Company'}).map(d=>d.code),sp=requiredDisclosures({noteRefs:[],form:'Sole proprietor'}).map(d=>d.code);
 assert.ok(co.includes('DIVIDENDS')&&co.includes('SHARE_CAPITAL'));assert.ok(!sp.includes('DIVIDENDS')&&!sp.includes('SHARE_CAPITAL'));
 const lib=Object.fromEntries(WORDING_DEFAULTS.map((d,i)=>[d.code,Object.fromEntries(variantKeys(d.code).map(k=>[k,{wording_id:'w'+i,version:1,status:'Approved',body:builtInVariant(d.code,k)}]))]));
 const decl={};for(const d of DISCLOSURES)if(!d.optional)decl[d.code]={disclosure_id:'d'+d.code,version:1,status:'Approved',state:d.allow_nothing?'Nothing to report':'Text',body:d.allow_nothing?null:'Fictional text for '+d.title+'.'};
 const a=assembleWording({form:'Company',noteRefs:[],entity:'Fictional Co Limited',asOf:'2026-12-31',reporting:{framework:'IFRS for SMEs Accounting Standard',edition:'Third Edition (2025)',rounding:'Whole shillings',early_application_note:'x'},library:lib,declarations:decl});
 assert.deepEqual(a.problems,[]);assert.ok(!a.sections.some(s=>s.key==='DIVIDENDS'));
});
