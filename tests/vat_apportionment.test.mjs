import test from 'node:test';import assert from 'node:assert/strict';
import {supplyRatio,appliedRatio,apportionClaims,apportionmentIssues,apportionmentSummary,claimCents,rowClaimCents,vatApportionmentPeriodRule,parseVatStatutoryReview,vatStatutoryReviewIssues,vat3Reconciliation,readVat3Review,VAT3_REVIEW_PREFIX,manualVatRatioReviewAllowed} from '../supabase/functions/staff-workspace-v12/vat-apportionment-rules.mjs';
import {vat3Schedules,APPORTIONMENT_SHEET,vatAccountingReconciliationIssues} from '../supabase/functions/staff-workspace-v12/vat3-rules.mjs';
import {vatReturnForm,returnForm} from '../supabase/functions/staff-workspace-v12/tax-return-form-rules.mjs';
import {costJournal} from '../supabase/functions/staff-workspace-v12/ledger-rules.mjs';
const sale=(inv,amt,vat,key,decision='Confirmed')=>({dataset:'Sales',decision,vat_rate_key:key,normalized:{invoice:inv,date:'2026-09-05',party:'Fictional Duka Ltd',amount:amt,vat}});
const buy=(id,vat,attr,pct=100,decision='Eligible',dataset='Purchases')=>({row_id:id,dataset,decision,vat_rate_key:'KE_VAT_STANDARD',deductible_percentage:pct,input_attribution:attr,normalized:{invoice:id,date:'2026-09-07',party:'Fictional Supplier',amount:vat/0.16,vat}});

test('B / C: 16%, 8% and zero-rated sales are taxable; exempt adds to C; outside scope and unconfirmed sales are left out',()=>{
 const r=supplyRatio([sale('S1',6000,960,'KE_VAT_STANDARD'),sale('S2',1000,80,'KE_VAT_PETROLEUM_8'),sale('S3',1000,0,'KE_VAT_ZERO'),sale('S4',2000,0,'KE_VAT_EXEMPT'),sale('S5',5000,0,'KE_VAT_OUTSIDE'),sale('S6',9000,1440,'KE_VAT_STANDARD','Unresolved')]);
 assert.deepEqual([r.taxable_supplies,r.exempt_supplies,r.total_supplies,r.outside_scope_supplies,r.ratio,r.has_exempt],[8000,2000,10000,5000,0.8,true]);
 assert.equal(supplyRatio([sale('S1',2,0,'KE_VAT_STANDARD'),sale('S2',1,0,'KE_VAT_EXEMPT')]).ratio,0.6667,'held to 4 decimal places');
 assert.equal(supplyRatio([]).ratio,null,'no sales, no ratio');
});

test('statutory date selection: current proportions without a firm override, historical 90/10 and a blocked transitional period',()=>{
 const current={startsOn:'2026-09-01',endsOn:'2026-09-30',deMinimis:true};
 const prior={startsOn:'2024-11-01',endsOn:'2024-11-30'};
 assert.deepEqual([0.05,0.1,0.5,0.9,0.95].map(r=>appliedRatio(r,current).ratio_applied),[0.05,0.1,0.5,0.9,0.95]);
 assert.deepEqual([0.05,0.1,0.5,0.9,0.95].map(r=>appliedRatio(r,prior).ratio_applied),[0,0.1,0.5,0.9,1]);
 // Use exact supply amounts to decide a historical threshold even when the
 // four-decimal report ratio rounds onto 10% or 90%.
 for(const [taxable,exempt,expected] of [[90004,9996,1],[90000,10000,0.9],[89996,10004,0.9],[10004,89996,0.1],[10000,90000,0.1],[9996,90004,0]]){
  const amounts=supplyRatio([sale('S1',taxable,0,'KE_VAT_STANDARD'),sale('S2',exempt,0,'KE_VAT_EXEMPT')]);
  assert.equal(appliedRatio(amounts.ratio,{...prior,supplyAmounts:amounts}).ratio_applied,expected,'historical exact cut-off '+taxable);
  assert.equal(appliedRatio(amounts.ratio,{...current,supplyAmounts:amounts}).ratio_applied,amounts.ratio,'current proportional claim '+taxable);
 }
 assert.equal(appliedRatio(0.95,{deMinimis:true}).ratio_applied,0.95,'no dates cannot invoke historical thresholds');
 assert.equal(vatApportionmentPeriodRule('2024-12-01','2024-12-26'),'Historical');
 assert.equal(vatApportionmentPeriodRule('2024-12-27','2024-12-31'),'Current');
 const crossing=appliedRatio(0.95,{startsOn:'2024-12-01',endsOn:'2024-12-31',override:{ratio:100}});
 assert.equal(crossing.ratio_applied,null);assert.equal(crossing.period_rule,'Transitional');
 assert.match(apportionmentIssues({ratioInfo:{has_exempt:true},applied:crossing,claimInfo:apportionClaims([{key:'x',vat:100,input_attribution:'Mixed'}],null),purchaseRows:[]})[0],/27 December 2024/);
 assert.equal(appliedRatio(null).ratio_applied,null);
 const o=appliedRatio(null,{override:{ratio:'72.5'}});assert.equal(o.ratio_applied,0.725);assert.match(o.method,/Recorded/);
 assert.equal(appliedRatio(0.8,{override:{ratio:'10'}}).ratio_applied,0.8,'a recorded ratio is used only when the period has no sales');
});

test('Finance Act 2026 review: ordinary cases confirm, section 17A needs positive adjustment and evidence, agency cases fail closed',()=>{
 const assess=(inputs={},sourceDocumentId=null,endsOn='2026-07-31')=>vatStatutoryReviewIssues({endsOn,inputs,sourceDocumentId});
 assert.deepEqual(assess({},null,'2026-06-30'),[]);
 assert.match(assess()[0],/statutory review/);
 assert.deepEqual(assess({adjustment_basis:'VAT statutory review: NONE'}),[]);
 assert.deepEqual(parseVatStatutoryReview('VAT statutory review: NONE\nOther evidence'),{review:'NONE',evidence:'Other evidence'});
 assert.match(assess({adjustment_basis:'VAT statutory review: AGENCY'})[0],/Tax Lead/);
 assert.equal(assess({adjustment_basis:'VAT statutory review: STOCK17A',adjustments:0}).length,2);
 assert.equal(assess({adjustment_basis:'VAT statutory review: STOCK17A\nReviewed reversal schedule and exemption date',adjustments:120},'fictional-doc').length,0);
 assert.match(assess({adjustment_basis:'VAT statutory review: BOTH\nReviewed reversal schedule and exemption date',adjustments:120},'fictional-doc')[0],/Tax Lead/);
});

test('claims: taxable in full, exempt nil, mixed at the ratio after the deductible share; rows add up to the return',()=>{
 const rows=[{key:'a',vat:160,input_attribution:'Taxable'},{key:'b',vat:320,input_attribution:'Exempt'},{key:'c',vat:100.01,input_attribution:'Mixed'},{key:'d',vat:200,deductible_percentage:50,input_attribution:'Mixed'},{key:'e',vat:16}];
 const c=apportionClaims(rows,0.6667);
 assert.deepEqual([...c.claims.values()],[160,0,66.68,66.67,16]);
 assert.equal(c.claimed,309.35);assert.equal(c.mixed_input,200.01);assert.equal(c.mixed_claimed,133.35);assert.equal(c.mixed_not_claimed,66.66);assert.equal(c.exempt_input,320);
 assert.equal([...c.claims.values()].reduce((s,v)=>s+Math.round(v*100),0)/100,c.claimed);
 const none=apportionClaims([{key:'c',vat:100,input_attribution:'Mixed'}],null);assert.equal(none.missing_ratio,true);assert.equal(none.claimed,0);
});

test('one rounding everywhere: claimCents and rowClaimCents agree with the case',()=>{
 assert.equal(claimCents(10001,100,'Mixed',0.6667),6668);assert.equal(claimCents(10001,100,'Mixed',null),null);assert.equal(claimCents(10001,100,'Exempt',1),0);assert.equal(claimCents(10001,50,'Taxable',null),5001);
 assert.equal(rowClaimCents({decision:'Excluded',input_attribution:'Mixed'},10000),0);
 assert.equal(rowClaimCents({decision:'Eligible',deductible_percentage:100,input_attribution:'Mixed',apportionment_ratio:'0.8'},10000),8000);
});

test('blockers: unconfirmed purchases when the period has exempt sales, no ratio, no basis for a recorded ratio',()=>{
 const ratioInfo=supplyRatio([sale('S1',800,128,'KE_VAT_STANDARD'),sale('S2',200,0,'KE_VAT_EXEMPT')]),applied=appliedRatio(ratioInfo.ratio);
 const rows=[buy('P1',160,null),buy('P2',160,'Taxable'),buy('P3',0,null),buy('P4',16,null,100,'Excluded')];
 const claimInfo=apportionClaims(rows.map(r=>({key:r.row_id,vat:r.normalized.vat,input_attribution:r.input_attribution})),applied.ratio_applied);
 const issues=apportionmentIssues({ratioInfo,applied,claimInfo,purchaseRows:rows});
 assert.equal(issues.length,1);assert.match(issues[0],/1 purchase row/);
 const noSales=supplyRatio([]),miss=apportionClaims([{key:'x',vat:10,input_attribution:'Mixed'}],null);
 assert.match(apportionmentIssues({ratioInfo:noSales,applied:appliedRatio(null),claimInfo:miss,purchaseRows:[]})[0],/no sales/);
 assert.match(apportionmentIssues({ratioInfo:noSales,applied:appliedRatio(null,{override:{ratio:50}}),claimInfo:apportionClaims([],0.5),purchaseRows:[],overrideBasis:''})[0],/basis/);
 const pure=supplyRatio([sale('S1',800,128,'KE_VAT_STANDARD')]);
 assert.deepEqual(apportionmentIssues({ratioInfo:pure,applied:appliedRatio(pure.ratio),claimInfo:apportionClaims([],1),purchaseRows:rows}),[],'a fully taxable client is never asked');
});

test('VAT3: sections F to I carry input before apportionment for the KRA workbook, O lines 16 and 17 carry the exempt and common input, and the ledger claim ties out',()=>{
 const sales=[sale('S1',8000,1280,'KE_VAT_STANDARD'),sale('S2',2000,0,'KE_VAT_EXEMPT')];
 const purchases=[buy('P1',160,'Taxable'),buy('P2',320,'Exempt'),buy('P3',480,'Mixed')];
 const ratioInfo=supplyRatio(sales),applied=appliedRatio(ratioInfo.ratio),claimInfo=apportionClaims(purchases.map(r=>({key:r.row_id,vat:r.normalized.vat,deductible_percentage:100,input_attribution:r.input_attribution})),applied.ratio_applied);
 for(const r of purchases)r.claimed_vat=claimInfo.claims.get(r.row_id);
 const result={output:1280,eligible_input:claimInfo.claimed,net:1280-claimInfo.claimed,payable:1280-claimInfo.claimed,carry_forward:0,apportionment:apportionmentSummary(ratioInfo,applied,claimInfo)};
 assert.equal(claimInfo.claimed,544,'160 + 0 + 480 x 80%');
 const v=vat3Schedules({rows:[...sales,...purchases],result,inputs:{}});
 assert.deepEqual(v.issues,[]);
 const F=v.sheets.find(s=>s[0].startsWith('F '));assert.equal(F[1][10],'Used for');assert.equal(F[1][11],'Claimed after apportionment (KES)');assert.equal(F[1].at(-1),'Customs entry number');
 assert.deepEqual(F[2].slice(0,3).map(l=>[l[7],l[8],l[10],l[11]]),[[100,160,'Taxable supplies',160],[100,320,'Exempt supplies',0],[100,480,'Both (apportioned)',384]],'full VAT in the section, the apportioned claim beside it');
 assert.equal(F[2].at(-1)[8],960,'section F total before apportionment');assert.equal(F[2].at(-1)[11],544,'ledger claim after apportionment');assert.equal(F[2].at(-1).length,F[1].length);
 const A=v.sheets.find(s=>s[0]===APPORTIONMENT_SHEET)[2];assert.equal(A.find(x=>x[0]==='B / C')[1],'80%');assert.equal(A.find(x=>x[0].startsWith('A '))[1],480);
 assert.equal(v.sheets.find(s=>s[0]==='M-O Summary')[2].find(x=>x[0].startsWith('Input VAT not claimed'))[1],416,'320 exempt + 96 apportioned out');
 const S=v.sheets.find(s=>s[0]==='M-O Summary')[2],line=l=>S.find(x=>x[0].startsWith(l))[1];
 assert.equal(line('Input VAT entered in sections F to I'),960);assert.equal(line('O line 16'),320);assert.equal(line('O line 17'),480);assert.equal(line('Input VAT claimed after apportionment'),544);
 assert.equal(v.tie_out.section_difference,0);assert.equal(960-320-(480-Math.round(480*0.8*100)/100),544,'KRA section O arithmetic gives the ledger claim');
 const short=vat3Schedules({rows:[...sales,...purchases.slice(0,2)],result,inputs:{}});assert.ok(short.issues.some(x=>/sections F to I differs from the input the case apportioned by KES -480/.test(x)));
 const form=vatReturnForm({rows:[...sales,...purchases],result,inputs:{}});
 assert.ok(form.checks.find(c=>c.label.startsWith('Apportionment')).ok);assert.equal(form.apportionment.ratio,0.8);
 assert.equal(form.summary.find(x=>x.label.startsWith('Input VAT not claimed')).value,416);
 assert.equal(form.sections.find(s=>s.section==='F').input,960);assert.equal(form.sections.find(s=>s.section==='F').claimed,544);
 assert.equal(form.summary.find(x=>x.label.startsWith('O line 16')).value,320);assert.equal(form.summary.find(x=>x.label.startsWith('O line 17')).value,480);
 assert.ok(form.checks.find(c=>c.label.startsWith('Input VAT on sections F to I')).ok);
});

test('VAT3: a return locked before apportionment keeps its figures and has no apportionment sheet',()=>{
 const v=vat3Schedules({rows:[sale('S1',1000,160,'KE_VAT_STANDARD'),buy('P1',160,undefined,50)],result:{output:160,eligible_input:80},inputs:{}});
 assert.deepEqual(v.issues,[]);assert.equal(v.sheets.some(s=>s[0]===APPORTIONMENT_SHEET),false);
});

test('purchase journal: the unclaimed part of apportioned VAT goes to cost, and posting waits for the ratio',()=>{
 const row={row_id:'r1',revision:1,source_revision:1,decision:'Eligible',income_treatment:'Allowable',account_code:'61000',route:2,dataset:'Purchases',deductible_percentage:100,input_attribution:'Mixed',apportionment_ratio:'0.75',normalized:{amount:1000,vat:160,description:'Fictional audit fee'}};
 const lines=costJournal(row);
 assert.deepEqual(lines.map(l=>[l.account_code,l.debit,l.credit]),[['61000',1040,0],['10160',120,0],['20000',0,1160]]);
 assert.throws(()=>costJournal({...row,apportionment_ratio:null}),/Calculate the VAT return/);
 assert.deepEqual(costJournal({...row,input_attribution:'Exempt'}).map(l=>[l.account_code,l.debit,l.credit]),[['61000',1160,0],['20000',0,1160]]);
});

test('actual net-zero or negative turnover cannot be treated as a no-sales ratio override; exempt activity remains attributable',()=>{
 const options={startsOn:'2026-09-01',endsOn:'2026-09-30',override:{ratio:100}};
 for(const sales of [[sale('S1',1000,160,'KE_VAT_STANDARD'),sale('S2',-500,0,'KE_VAT_EXEMPT')],[sale('S1',1000,160,'KE_VAT_STANDARD'),sale('S2',-1000,-160,'KE_VAT_STANDARD')],[sale('S1',-100,-16,'KE_VAT_STANDARD')]]){
  const amounts=supplyRatio(sales);assert.equal(amounts.ratio,null);assert.equal(amounts.has_domestic_activity,true);
  const applied=appliedRatio(amounts.ratio,{...options,supplyAmounts:amounts});assert.equal(applied.ratio_applied,null);
  const claimInfo=apportionClaims([{key:'M',vat:160,input_attribution:'Mixed'}],null);
  assert.match(apportionmentIssues({ratioInfo:amounts,applied,claimInfo,purchaseRows:[]})[0],/net turnover/);
 }
 const nil=supplyRatio([]);assert.equal(appliedRatio(nil.ratio,{...options,supplyAmounts:nil}).ratio_applied,1,'a genuinely nil turnover period can retain a supported override');
 const exemptZero=supplyRatio([sale('S1',1000,160,'KE_VAT_STANDARD'),sale('S2',500,0,'KE_VAT_EXEMPT'),sale('S3',-500,0,'KE_VAT_EXEMPT')]);
 assert.equal(exemptZero.exempt_supplies,0);assert.equal(exemptZero.has_exempt,true);assert.equal(exemptZero.ratio,1);
 const claims=apportionClaims([{key:'P1',vat:160}],1);assert.match(apportionmentIssues({ratioInfo:exemptZero,applied:appliedRatio(exemptZero.ratio,{...options,supplyAmounts:exemptZero}),claimInfo:claims,purchaseRows:[buy('P1',160,null)]})[0],/Confirm what each claimed purchase/);
});

test('credit and mixed recovery round half away from zero exactly like PostgreSQL numeric',()=>{
 assert.equal(claimCents(-10001,50,'Taxable',null),-5001);
 assert.equal(claimCents(10001,50,'Taxable',null),5001);
 assert.equal(claimCents(-1,100,'Mixed',0.5),-1);
 assert.equal(claimCents(1,100,'Mixed',0.5),1);
 assert.equal(claimCents(-10001,'66.6667','Mixed','0.7500'),-5001);
 assert.equal(claimCents(-10001,'66.6667','Mixed','0.7500'),-claimCents(10001,'66.6667','Mixed','0.7500'));
 assert.equal(claimCents(-1,0,'Taxable',null),0);
 const c=apportionClaims([{key:'credit',vat:-0.01,input_attribution:'Mixed'}],0.5);assert.equal(c.claimed,-0.01);assert.equal(c.claims.get('credit'),-0.01);
 const row={row_id:'credit',revision:1,source_revision:1,decision:'Eligible',income_treatment:'Allowable',account_code:'61000',route:2,dataset:'Purchases',deductible_percentage:100,input_attribution:'Mixed',apportionment_ratio:'0.5',normalized:{amount:-0.06,vat:-0.01}};
 assert.deepEqual(costJournal(row).map(l=>[l.account_code,l.debit,l.credit]),[['61000',0,0.06],['10160',0,0.01],['20000',0.07,0]]);
});

const testDoc='12345678-1234-1234-1234-123456789abc';
const reviewInput=record=>({adjustment_basis:'VAT statutory review: NONE\n'+VAT3_REVIEW_PREFIX+JSON.stringify(record)});
function exampleReconciliation({mixed=[0.01,0.01],direct=0,taxable=0,ratio=0.5}={}){
 const ratioInfo={ratio,has_exempt:true,has_domestic_activity:true,taxable_supplies:ratio*100,exempt_supplies:(1-ratio)*100,total_supplies:100};
 const applied=appliedRatio(ratio,{startsOn:'2026-09-01',endsOn:'2026-09-30',supplyAmounts:ratioInfo});
 const claims=apportionClaims([
  ...mixed.map((vat,k)=>({key:'P'+k,vat,input_attribution:'Mixed',deductible_percentage:100})),
  {key:'T',vat:taxable,input_attribution:'Taxable',deductible_percentage:100},
  {key:'E',vat:direct,input_attribution:'Exempt',deductible_percentage:100}
 ],applied.ratio_applied);
 const net=Number((16-claims.claimed).toFixed(2));
 const result={output:16,eligible_input:claims.claimed,payable:Math.max(0,net),carry_forward:Math.max(0,-net),apportionment:apportionmentSummary(ratioInfo,applied,claims)};
 const a=result.apportionment.template_projection;
 const reviewed={version:'15.0.14',method:'O_FIELDS',document_id:testDoc,line16:String(a.line16_exempt),line17:String(a.line17_common),line19:String(claims.claimed),payable:String(result.payable),carry_forward:String(result.carry_forward)};
 return {result,reviewed,projection:a};
}
test('VAT3 current worksheet bridge explicitly exposes aggregate versus signed row rounding differences',()=>{
 const {result,reviewed,projection:p}=exampleReconciliation();
 assert.equal(result.eligible_input,0.02);
 assert.equal(p.line17_common,0.02);assert.equal(p.line18_estimated,0.01);assert.equal(p.line19_estimated,0.01);assert.equal(p.estimated_difference,-0.01);
 assert.ok(vat3Reconciliation(result,reviewInput({...reviewed,line19:'0.01'})).issues.length,'actual aggregate difference is a blocker');
 assert.deepEqual(vat3Reconciliation(result,reviewInput({...reviewed,method:'INVOICE_CLAIMS',line16:'0',line17:'0'})).issues,[],'actual validated reduced invoice totals tie without double apportionment');
 assert.ok(vat3Reconciliation(result,reviewInput({...reviewed,method:'INVOICE_CLAIMS',line16:'0',line17:'0.02'})).issues.some(x=>x.includes('double apportionment')));
 const credit=exampleReconciliation({mixed:[-0.01,-0.01]});
 assert.equal(credit.result.eligible_input,-0.02);assert.equal(credit.projection.estimated_difference,0.01);
});
test('VAT3 actual full-input O-fields route reconciles exact direct, common, deductible and final totals',()=>{
 const {result,reviewed,projection:p}=exampleReconciliation({mixed:[160,320],direct:80,taxable:160,ratio:0.8});
 assert.equal(p.before_apportionment,720);assert.equal(p.line16_exempt,80);assert.equal(p.line17_common,480);
 assert.equal(p.line18_estimated,96);assert.equal(p.line19_estimated,544);assert.equal(p.estimated_difference,0);
 assert.equal(result.payable,0);assert.equal(result.carry_forward,528);
 assert.deepEqual(vat3Reconciliation(result,reviewInput(reviewed)).issues,[]);
 for(const patch of [{line16:'79.99'},{line17:'0'},{line19:'543.99'},{payable:''},{carry_forward:'528.01'},{line19:'544.000'},{version:''},{document_id:'other'},{method:'BOTH'}])
  assert.ok(vat3Reconciliation(result,reviewInput({...reviewed,...patch})).issues.length,JSON.stringify(patch));
 assert.deepEqual(vat3Reconciliation(result,{}),{record:null,issues:[]},'no external workbook is required for internal accounting');
 assert.equal(p.required,false);
 assert.equal(readVat3Review(reviewInput(reviewed).adjustment_basis+'\n'+VAT3_REVIEW_PREFIX+JSON.stringify(reviewed)),null);
 assert.ok(vat3Reconciliation(result,{adjustment_basis:reviewInput(reviewed).adjustment_basis+'\n'+VAT3_REVIEW_PREFIX+JSON.stringify(reviewed)}).issues.length,'duplicate supplied comparison still rejected');
 assert.ok(vat3Reconciliation(result,{adjustment_basis:VAT3_REVIEW_PREFIX+'not JSON'}).issues.length,'malformed supplied comparison still rejected');
 const stock={adjustments:50,adjustment_basis:'VAT statutory review: STOCK17A\n'+VAT3_REVIEW_PREFIX+JSON.stringify(reviewed)};
 assert.ok(vatStatutoryReviewIssues({endsOn:'2026-09-30',inputs:stock,sourceDocumentId:testDoc}).some(x=>x.includes('stock schedule')),'worksheet metadata cannot substitute for stock evidence');
 result.apportionment.template_review=reviewed;
 const schedules=vat3Schedules({rows:[],result:{...result,output:0,eligible_input:0},inputs:{}});
 const sheet=schedules.sheets.find(s=>s[0]==='VAT3 template reconciliation');
 assert.equal(sheet[2].find(x=>x[0]==='Actual O line 19')[1],'544');
});
test('revised Nexus scope: exact KRA-source internal reconciliation without an external workbook, and differences still block',()=>{
 const sales=[sale('CONTROL-S1',80000,12800,'KE_VAT_STANDARD'),sale('CONTROL-S2',20000,0,'KE_VAT_EXEMPT')];
 const purchases=[buy('CONTROL-P1',1600,'Taxable'),buy('CONTROL-P2',800,'Exempt'),buy('CONTROL-P3',3200,'Mixed')];
 const ratio=supplyRatio(sales),applied=appliedRatio(ratio.ratio,{startsOn:'2026-09-01',endsOn:'2026-09-30',supplyAmounts:ratio});
 const claims=apportionClaims(purchases.map(r=>({key:r.row_id,vat:r.normalized.vat,input_attribution:r.input_attribution,deductible_percentage:100})),applied.ratio_applied);
 const rows=[...sales,...purchases].map(r=>({...r,approved_for_return:true,claimed_vat:claims.claims.get(r.row_id)}));
 const result={output:12800,eligible_input:claims.claimed,net:8640,payable:8640,carry_forward:0,apportionment:apportionmentSummary(ratio,applied,claims)};
 const inputs={return_tied:true,adjustment_basis:'VAT statutory review: NONE'};
 assert.deepEqual([ratio.ratio,claims.input_vat_in_source,claims.claimed,claims.not_claimed],[0.8,5600,4160,1440]);
 assert.deepEqual(vat3Reconciliation(result,inputs),{record:null,issues:[]});
 assert.deepEqual(vatAccountingReconciliationIssues({rows,result,inputs}),[]);
 assert.equal(returnForm({kind:'VAT',rows,result,inputs,issues:[],status:'Draft'}).can_submit,true);
 assert.ok(vatAccountingReconciliationIssues({rows,result:{...result,eligible_input:4159.99},inputs}).some(x=>x.includes('Input VAT')));
 assert.ok(vatAccountingReconciliationIssues({rows,result:{...result,output:12799.99},inputs}).some(x=>x.includes('Output VAT')));
 assert.ok(vatAccountingReconciliationIssues({rows:rows.map(r=>({...r,approved_for_return:r.row_id!=='CONTROL-P3'})),result,inputs}).length,'unapproved source cannot contribute input VAT');
 assert.ok(vatAccountingReconciliationIssues({rows:rows.map(r=>r.row_id==='CONTROL-P3'?{...r,vat_rate_key:null}:r),result,inputs}).some(x=>x.includes('recognised VAT rule')));
 assert.deepEqual(vatAccountingReconciliationIssues({rows:[...rows,{dataset:'Non-eTIMS',approved_for_return:true,decision:'Eligible',normalized:{vat:800}}],result,inputs}),[],'non-eTIMS expense does not add VAT');
 assert.equal(returnForm({kind:'VAT',rows,result,inputs,issues:['Complete independent monthly sales and bank reconciliation before tax submission.'],status:'Draft'}).can_submit,false);
 const journals=purchases.flatMap(r=>costJournal({...r,revision:1,source_revision:1,income_treatment:'Allowable',account_code:'61000',route:2,apportionment_ratio:0.8}));
 const total=(code,side)=>journals.filter(j=>j.account_code===code).reduce((s,j)=>s+j[side],0);
 assert.deepEqual([total('10160','debit'),total('61000','debit'),total('20000','credit')],[4160,36440,40600]);
 assert.equal(journals.reduce((s,j)=>s+j.debit-j.credit,0),0);
});
test('current template estimate refuses unsupported automatic ratio treatment; legacy locked snapshots remain untouched',()=>{
 const {result}=exampleReconciliation();
 const prior=apportionmentSummary({ratio:0.95,has_exempt:true},appliedRatio(0.95,{startsOn:'2024-11-01',endsOn:'2024-11-30'}),apportionClaims([{key:'M',vat:100,input_attribution:'Mixed',deductible_percentage:100}],1));
 assert.equal(prior.template_projection.line18_estimated,null);
 assert.equal(prior.template_projection.line19_estimated,null);
 assert.deepEqual(vat3Reconciliation({eligible_input:80,apportionment:{claimed:80}},{}),{record:null,issues:[]});
 const pure=apportionmentSummary({ratio:1,has_exempt:false},appliedRatio(1),apportionClaims([{key:'T',vat:100,input_attribution:'Taxable',deductible_percentage:100}],1));
 assert.equal(pure.template_projection,null);
});

test('manual no-sales ratio lock requires an active assigned Manager or Partner, independent of preparer',()=>{
 for(const role of ['MANAGER','PARTNER']){
  assert.equal(manualVatRatioReviewAllowed({role,assigned:true,own:false}),true);
  assert.equal(manualVatRatioReviewAllowed({role,assigned:false,own:false}),false);
  assert.equal(manualVatRatioReviewAllowed({role,assigned:true,own:true}),false);
 }
 for(const role of ['SUPERVISOR','ASSISTANT','INTERN'])assert.equal(manualVatRatioReviewAllowed({role,assigned:true,own:false}),false);
});

test('exact period fraction prevents early-ratio rounding from changing currency claims',()=>{
 const amounts=supplyRatio([sale('S1',200,32,'KE_VAT_STANDARD'),sale('S2',100,0,'KE_VAT_EXEMPT')]);
 const applied=appliedRatio(amounts.ratio,{startsOn:'2026-09-01',endsOn:'2026-09-30',supplyAmounts:amounts});
 assert.equal(applied.ratio_applied,0.6667,'display remains four decimals');
 assert.deepEqual(applied.ratio_fraction,{numerator:'20000',denominator:'30000'});
 const claims=apportionClaims([{key:'M',vat:1000000,input_attribution:'Mixed',deductible_percentage:100}],applied.ratio_fraction);
 assert.equal(claims.claimed,666666.67);
 assert.equal(claims.not_claimed,333333.33);
 assert.equal(apportionmentSummary(amounts,applied,claims).template_projection.line19_estimated,666666.67);
 const exactHalf={numerator:'5',denominator:'6'};
 assert.equal(claimCents(3,100,'Mixed',exactHalf),3);
 assert.equal(claimCents(-3,100,'Mixed',exactHalf),-3);
 assert.equal(rowClaimCents({decision:'Eligible',deductible_percentage:100,input_attribution:'Mixed',apportionment_ratio:'0.6667',apportionment_fraction:applied.ratio_fraction},100000000),66666667);
});
test('non-recoverable VAT is posted to the mapped inventory or PPE account, not a generic expense',()=>{
 for(const [account_code,route,income_treatment] of [['10190',1,'Inventory'],['15003',3,'Capital']]){
  const row={row_id:'mapped',revision:1,source_revision:1,decision:'Eligible',income_treatment,account_code,route,dataset:'Purchases',deductible_percentage:100,input_attribution:'Mixed',apportionment_ratio:'0.75',apportionment_fraction:{numerator:'3',denominator:'4'},normalized:{amount:1000,vat:160}};
  assert.deepEqual(costJournal(row).map(l=>[l.account_code,l.debit,l.credit]),[[account_code,1040,0],['10160',120,0],['20000',0,1160]]);
 }
});
