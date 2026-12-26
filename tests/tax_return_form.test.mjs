// Tax & Returns working area, step 2 (17 Dec 2026): return form by iTax section, internal checks, blockers, nil return, return note.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {returnForm,vatReturnForm,genericReturnForm,groupBlockers,blockerGroup,COMES_FROM} from '../supabase/functions/staff-workspace-v12/tax-return-form-rules.mjs';
import {returnFormHtml,periodDetailHtml} from '../staff-tax-area.mjs';
import {areaForStaffAction} from '../supabase/functions/staff-workspace-v12/staff-access-control.mjs';
const rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
const sale=(inv,amt,vat,key)=>({dataset:'Sales',decision:'Confirmed',vat_rate_key:key,normalized:{invoice:inv,date:'2026-11-05',party:'Fictional Duka',amount:amt,vat}});
const buy=(inv,amt,vat,key,pct=100)=>({dataset:'Purchases',decision:'Eligible',vat_rate_key:key,deductible_percentage:pct,normalized:{invoice:inv,date:'2026-11-07',party:'Fictional Supplier',amount:amt,vat}});

test('VAT3 return form: sections B to L with where each comes from, summary and internal checks',()=>{
 const rows=[sale('S1',1000,160,'KE_VAT_STANDARD'),sale('S2',1000,80,'KE_VAT_PETROLEUM_8'),sale('S3',500,0,'KE_VAT_ZERO'),buy('P1',2000,320,'KE_VAT_STANDARD',50)];
 const result={output:240,eligible_input:160,opening_credit:0,withholding_credit:20,reverse_charge:0,adjustments:0,net:60,payable:60,carry_forward:0};
 const f=vatReturnForm({rows,result,inputs:{}});
 assert.deepEqual(f.sections.map(s=>s.section),['B','C','D1','E','F','G','H','I','J','L']);
 const by=k=>f.sections.find(s=>s.section===k);
 assert.equal(by('B').vat,160);assert.equal(by('C').vat,80);assert.equal(by('D1').lines,1);assert.equal(by('F').input,160);assert.equal(by('F').claimed,160);assert.equal(by('L').vat,20);
 assert.equal(by('B').comes_from,COMES_FROM.sales);assert.equal(by('F').comes_from,COMES_FROM.purchases);assert.equal(by('L').comes_from,COMES_FROM.credits);
 assert.ok(f.checks.every(c=>c.ok),JSON.stringify(f.checks));assert.equal(f.nil,false);
 assert.equal(f.summary.find(x=>x.label==='VAT payable').value,60);
 const bad=vatReturnForm({rows,result:{...result,output:100},inputs:{}});assert.equal(bad.checks[0].ok,false);assert.match(bad.checks[0].detail,/Difference KES 140/);
 assert.equal(vatReturnForm({rows:[],result:{output:0,eligible_input:0},inputs:{}}).nil,true,'no lines and no VAT is a nil return');
});

test('blockers are grouped so the preparer clears them in order; locked returns show none',()=>{
 assert.equal(blockerGroup('Upload the sales source for this period.'),'sources');
 assert.equal(blockerGroup('3 purchase/expenditure rows need mapping.'),'mapping');
 assert.equal(blockerGroup('Explain withholding certificates, reverse charge and adjustments with evidence.'),'credits');
 assert.equal(blockerGroup('Record the bank reconciliation explanation and resolved differences.'),'evidence');
 const g=groupBlockers(['Upload the bank control source for this period.','Open findings must be resolved.','4 source rows require reviewer decisions.']);
 assert.deepEqual(g.map(x=>[x.key,x.items.length]),[['sources',2],['other',1]]);
 const draft=returnForm({kind:'VAT',rows:[],result:{output:0,eligible_input:0},inputs:{},issues:['Upload the sales source for this period.'],status:'Draft'});
 assert.equal(draft.blocker_count,1);assert.equal(draft.can_submit,false);
 const locked=returnForm({kind:'VAT',rows:[],result:{output:0,eligible_input:0},inputs:{},issues:['x'],status:'Locked'});
 assert.equal(locked.blocker_count,0);assert.equal(locked.can_submit,false);
 const ok=returnForm({kind:'VAT',rows:[],result:{output:0,eligible_input:0},inputs:{},issues:[],status:'Returned'});assert.equal(ok.can_submit,true);
});

test('other returns list the computed figures with their source',()=>{
 const f=genericReturnForm({kind:'PAYE',result:{gross_pay:100000,paye:18000,testing_only:false,note:'x'}});
 assert.deepEqual(f.summary.map(x=>[x.label,x.value]),[['Gross pay',100000],['Paye',18000]]);assert.equal(f.sections[0].comes_from,COMES_FROM.payroll);
 assert.equal(genericReturnForm({kind:'Company',result:{tax:0}}).sections[0].comes_from,COMES_FROM.annual);
 assert.equal(genericReturnForm({kind:'TOT',result:{tax:0,gross_receipts:0}}).nil,true);
});

test('the right pane shows the form, checks, blockers and note; read only',()=>{
 const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const button=(a,l,id)=>`<button data-suite="${a}" data-id="${id}">${l}</button>`;
 const f={...returnForm({kind:'VAT',rows:[sale('S1',1000,160,'KE_VAT_STANDARD')],result:{output:160,eligible_input:0,payable:160},inputs:{},issues:['Upload the bank control source for this period.'],status:'Draft'}),return_note:'Covers <November> sales'};
 const h=returnFormHtml(f,{esc,button,caseId:'c9'});
 assert.match(h,/VAT3 return by section/);assert.match(h,/Sales register/);assert.match(h,/Before this return can be submitted \(1\)/);assert.match(h,/data-suite="tax-open" data-id="c9"/);
 assert.match(h,/Covers &lt;November&gt; sales/);assert.doesNotMatch(h,/<input|<textarea|pre-?filled/i);
 assert.match(returnFormHtml({loading:true}),/Loading the return form/);assert.equal(returnFormHtml(null),'');
 const p={code:'VAT',label:'VAT',starts_on:'2026-11-01',ends_on:'2026-11-30',key:'VAT:2026-11-01',due_on:'2026-12-20',state:'draft',state_label:'Draft',amendments:[],case_id:'c9',latest_case_id:'c9'};
 assert.match(periodDetailHtml(p,{esc,button,form:f}),/tax-return-form/);
});

test('wiring: read-only action, return note on submit, migration, rights',()=>{
 const idx=rd('supabase/functions/staff-workspace-v12/index.ts'),act=rd('supabase/functions/staff-workspace-v12/tax-return-form-actions.ts'),tr=rd('supabase/functions/staff-workspace-v12/tax-review-actions.ts');
 assert.match(idx,/const returnFormRead=await taxReturnFormAction\(tx,a,p\)/);assert.doesNotMatch(act,/\b(insert|update|delete)\s+(into|erp_private|from)/i);assert.match(act,/project_allowed/);
 assert.equal(areaForStaffAction('tax_return_form_read'),'projects');
 assert.match(tr,/returnNote\.length<10\|\|returnNote\.length>2000/);assert.match(tr,/return_note=\$\{returnNote\}/);
 assert.match(rd('supabase/migrations/20270104100000_tax_return_note.sql'),/ADD COLUMN IF NOT EXISTS return_note text\s+CHECK \(return_note IS NULL OR length\(btrim\(return_note\)\) BETWEEN 10 AND 2000\)/);
 const su=rd('staff-suite.mjs');assert.match(su,/area\('return_note','Return note for the reviewer \*/);assert.match(su,/Preparer’s return note/);
 for(const f of ['tax-return-form-rules.mjs','tax-return-form-actions.ts'])assert.doesNotMatch(rd('supabase/functions/staff-workspace-v12/'+f),/tax_import_core|kra_csv|crosswalk/);
});
