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

// ---- the income tax note ties to the statements
import {taxContext,taxNoteStale} from '../supabase/functions/staff-workspace-v12/annual-pack-forms.mjs';
const st=(o={})=>({presentation:{unit_label:o.unit||'KES'},profit_or_loss:{rows:[{kind:'line',code:'PL.TAX',current:o.tax??36000},{kind:'total',label:'Profit for the year',current:o.profit??64000}]},financial_position:{rows:[{code:'SFP.DEFTAX',current:o.def??6000}]}});
const tax=(o={})=>({rate:'30',current_tax:'30000',deferred_charge:'6000',rows:[{description:'Expenses not allowed for tax',amount:'20000'}],temporary:[{description:'Capital allowances ahead of depreciation',closing:'20000',opening:'0'}],...o});
test('the tax context is the statements in whole shillings, and thousands are scaled',()=>{
 assert.deepEqual(taxContext(st()),{pbt_kes:100000,tax_kes:36000,deftax_kes:6000,tolerance_kes:1});
 const k=taxContext(st({unit:'KES thousands',tax:36,profit:64,def:6}));assert.equal(k.pbt_kes,100000);assert.equal(k.tolerance_kes,1000);
 assert.equal(taxContext({profit_or_loss:{rows:[]}}),null);
});
test('a tax note that agrees with the statements is written, with the figures in it',()=>{
 const r=renderStructured('TAX_NOTE',tax(),taxContext(st()));
 assert.equal(r.error,undefined);
 assert.match(r.body,/Income tax expense for the year: KES 36,000\. It is made up of current tax of KES 30,000, an adjustment for earlier years of KES 0 and deferred tax of KES 6,000\./);
 assert.match(r.body,/profit before tax of KES 100,000 at the rate of 30% gives tax of KES 30,000/);
 assert.match(r.body,/Expenses not allowed for tax: KES 6,000\./);assert.match(r.body,/Deferred tax at the end of the year is a liability of KES 6,000/);
 assert.match(r.body,/Movement in deferred tax: opening KES 0, charged to profit or loss KES 6,000, closing KES 6,000\./);
});
test('a tax note that does not agree with the statements is refused with the reason',()=>{
 const ctx=taxContext(st()),e=(o,c=ctx)=>renderStructured('TAX_NOTE',tax(o),c).error;
 assert.match(e({current_tax:'29000'}),/does not agree with the income tax expense in the statements/);
 assert.match(e({rows:[{description:'Expenses not allowed for tax',amount:'10000'}]}),/reconciliation does not close: KES 3,000 is not explained/);
 assert.match(e({deferred_charge:'5000',current_tax:'31000'}),/deferred tax charge .* does not agree with the movement/);
 assert.match(e({temporary:[{description:'Capital allowances',closing:'10000',opening:'0'}],deferred_charge:'3000',current_tax:'33000',rows:[{description:'Expenses not allowed for tax',amount:'20000'}]}),/deferred tax in this note .*does not agree with the deferred tax in the statement of financial position/);
 assert.match(renderStructured('TAX_NOTE',tax(),null).error,/against the statements/);
 assert.match(e({rate:'0'}),/more than 0/);assert.match(e({rows:[{description:'Item'}]}),/Enter an amount for "Item"/);
});
test('a direct tax effect, a credit and a no-deferred-tax year are handled',()=>{
 const ctx=taxContext(st({tax:24000,profit:76000,def:0}));
 const r=renderStructured('TAX_NOTE',{rate:'30',current_tax:'24000',deferred_charge:'0',rows:[{description:'Income not subject to tax',direct_effect:'-6000'}]},ctx);
 assert.equal(r.error,undefined);assert.match(r.body,/Income not subject to tax: \(KES 6,000\)\./);assert.match(r.body,/no temporary differences, so no deferred tax is recognised/);
 assert.match(renderStructured('TAX_NOTE',{rate:'30',current_tax:'24000',deferred_charge:'500',rows:[{description:'Income not subject to tax',direct_effect:'-6000'}]},ctx).error,/does not agree|does not close/);
});
test('an approved tax note goes stale when the statements move',()=>{
 const ctx=taxContext(st());assert.equal(taxNoteStale(ctx,ctx),false);
 assert.equal(taxNoteStale({...ctx,pbt_kes:ctx.pbt_kes+500},ctx),true);assert.equal(taxNoteStale(null,ctx),true);assert.equal(taxNoteStale({...ctx,deftax_kes:0},ctx),true);
});

// ---- provisions movement and post-employment benefits
import {provisionsContext,contextFor,contextStale} from '../supabase/functions/staff-workspace-v12/annual-pack-forms.mjs';
const sp=(cur,prior,unit='KES')=>({presentation:{unit_label:unit},financial_position:{rows:[{code:'SFP.PROVISIONS',current:cur,prior}]}});
const prov=(o={})=>({rows:[{description:'Warranty claims',kind:'Warranty',opening:'50000',additions:'30000',utilised:'20000',reversed:'5000'},{description:'Legal claim',kind:'Legal claim',opening:'0',additions:'10000'}],note:'Warranty claims are paid within twelve months.',...o});
test('the provisions movement ties to the statements at both ends',()=>{
 const ctx=provisionsContext(sp(65000,50000));assert.deepEqual(ctx,{prov_kes:65000,prov_prior_kes:50000,tolerance_kes:1});
 const r=renderStructured('PROVISIONS_MOVEMENT',prov(),ctx);assert.equal(r.error,undefined);
 assert.match(r.body,/Warranty claims \(warranty\): at the start of the year KES 50,000; charged KES 30,000; used KES 20,000; reversed KES 5,000; at the end of the year KES 55,000\./);
 assert.match(r.body,/Total: at the start of the year KES 50,000; charged KES 40,000; used KES 20,000; reversed KES 5,000; at the end of the year KES 65,000\./);
 assert.match(renderStructured('PROVISIONS_MOVEMENT',prov(),provisionsContext(sp(60000,50000))).error,/at the end of the year in this note \(KES 65,000\) do not agree/);
 assert.match(renderStructured('PROVISIONS_MOVEMENT',prov(),provisionsContext(sp(65000,40000))).error,/at the start of the year in this note \(KES 50,000\) do not agree with last year/);
 assert.equal(renderStructured('PROVISIONS_MOVEMENT',prov(),provisionsContext(sp(65000,null))).error,undefined,'no prior year: only the closing balance is tied');
 assert.match(renderStructured('PROVISIONS_MOVEMENT',prov({rows:[{description:'Warranty claims',kind:'Warranty',opening:'10',utilised:'20'}]}),ctx).error,/below zero/);
 assert.match(renderStructured('PROVISIONS_MOVEMENT',prov({note:undefined}),ctx).error,/timing and uncertainty/i);
 assert.match(renderStructured('PROVISIONS_MOVEMENT',prov(),null).error,/against the statements/);
 assert.equal(provisionsContext(sp(65,50,'KES thousands')).prov_kes,65000);
 assert.equal(provisionsContext({financial_position:{rows:[]}}).prov_kes,0);
});
test('post-employment: defined contribution states the charge, defined benefit must add up',()=>{
 assert.match(renderStructured('POST_EMPLOYMENT',{plan:'Defined contribution only',contributions:'240000'}).body,/defined contribution plans only\. Contributions of KES 240,000/);
 assert.match(renderStructured('POST_EMPLOYMENT',{plan:'Defined contribution only'}).error,/Enter the contributions/);
 assert.match(renderStructured('POST_EMPLOYMENT',{plan:'Defined contribution only',contributions:'1',closing:'5'}).error,/no obligation to show/);
 const ok={plan:'Defined benefit',opening:'100000',service_cost:'20000',interest:'8000',paid:'10000',remeasurement:'-3000',closing:'115000',held_in:'provisions'};
 const r=renderStructured('POST_EMPLOYMENT',ok);assert.equal(r.error,undefined);assert.match(r.body,/remeasurement gain of KES 3,000; at the end of the year KES 115,000/);assert.match(r.body,/held in the statements under provisions/);
 assert.match(renderStructured('POST_EMPLOYMENT',{...ok,closing:'120000'}).error,/does not add up.*KES 115,000/);
 assert.match(renderStructured('POST_EMPLOYMENT',{...ok,held_in:undefined}).error,/where the obligation is held/);
});
test('stale checks cover the tax note and the provisions movement',()=>{
 const a=provisionsContext(sp(65000,50000));assert.equal(contextStale('PROVISIONS_MOVEMENT',a,a),false);
 assert.equal(contextStale('PROVISIONS_MOVEMENT',{...a,prov_kes:66000},a),true);assert.equal(contextStale('PROVISIONS_MOVEMENT',{...a,prov_prior_kes:null},a),true);
 assert.equal(contextStale('POST_EMPLOYMENT',null,null),false,'a form with no context is never stale');assert.equal(contextFor('POST_EMPLOYMENT',{}),null);
});
test('Borrowings terms form: needs lender, security and repayment, states defaults, and restates only what was entered',()=>{
 const row={lender:'Fictional Bank Ltd',kind:'Bank loan',currency:'KES',rate:'14% a year, fixed',security:'A charge over the land and buildings',repayment:'36 monthly instalments to March 2028'};
 const ok={rows:[row],breaches:'There were no defaults or breaches of loan terms'};
 assert.match(renderStructured('BORROWINGS_TERMS',{rows:[],breaches:ok.breaches}).error,/at least one borrowing/);
 assert.match(renderStructured('BORROWINGS_TERMS',{...ok,rows:[{...row,security:''}]}).error,/security/);
 assert.match(renderStructured('BORROWINGS_TERMS',{...ok,rows:[{...row,repayment:''}]}).error,/repayment terms/);
 assert.match(renderStructured('BORROWINGS_TERMS',{...ok,breaches:'There were defaults or breaches: see the note below'}).error,/Describe the default/);
 const r=renderStructured('BORROWINGS_TERMS',ok);assert.equal(r.error,undefined);
 assert.match(r.body,/Fictional Bank Ltd \(bank loan\): interest 14% a year, fixed; security: A charge over the land and buildings; repayment: 36 monthly instalments to March 2028\./);
 assert.match(r.body,/There were no defaults or breaches of loan terms\./);
 assert.ok(renderStructured('BORROWINGS_TERMS',{rows:[{...row,kind:'Bank overdraft',repayment:''}],breaches:ok.breaches}).error===undefined,'an overdraft needs no repayment schedule');
});
