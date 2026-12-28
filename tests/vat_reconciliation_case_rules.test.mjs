// VAT reconciliation after filing, part 2: which treatment fits which difference, who has to approve it, and what an amended return changes in later months. All data is fictional.
import test from 'node:test';import assert from 'node:assert/strict';
import {amendmentComparison,canAmend,caseKey,caseRows,factsOf,needsAgent,proposalFor,returnTotals,treatmentsFor,withCases} from '../supabase/functions/staff-workspace-v12/vat-case-rules.mjs';
const F=o=>({side:o.rule[0]==='S'?'Sales':'Purchases',month:'2026-07',key:'P|1|16%',category:'16%',net:1000,vat:160,output_vat:0,available:0,at_risk:0,reversal:0,severity:'High',outcome:'Check the evidence',...o});
const ret=(output_vat,input_vat,credit_brought_forward,o={})=>({label:'Original return',confirmed:true,output_vat,input_vat,credit_brought_forward,vat_withheld:0,sections:{B:{net:output_vat/0.16,vat:output_vat}},...o});

test('a claim is offered only when it can be made, and expired input VAT never',()=>{
 assert.deepEqual(treatmentsFor(F({rule:'P01',outcome:'Claim',available:160})),['Claim','No action']);
 for(const f of [F({rule:'P03',outcome:'On hold',at_risk:160}),F({rule:'P02',outcome:'Check the evidence',at_risk:160}),F({rule:'P09',outcome:'On hold',at_risk:160}),F({rule:'S02',outcome:'Amend the return'})])assert(!treatmentsFor(f).includes('Claim'),f.rule);
 const gone=F({rule:'P06',outcome:'Expired',at_risk:160});assert.deepEqual(treatmentsFor(gone),['Close as expired']);assert.equal(proposalFor(gone,'Claim'),null);assert.equal(proposalFor(gone,'No action'),null);
});
test('the tax agent also decides on a late claim, expired VAT, and a missing sale or double claim left as it is',()=>{
 assert.equal(needsAgent(F({rule:'P01',outcome:'Claim'}),'Claim'),false);assert.equal(needsAgent(F({rule:'P06',outcome:'Refer to the Tax Lead'}),'Claim'),true);assert.equal(needsAgent(F({rule:'P06',outcome:'Expired'}),'Close as expired'),true);
 assert.equal(needsAgent(F({rule:'S02'}),'No action'),true);assert.equal(needsAgent(F({rule:'P02'}),'No action'),true);assert.equal(needsAgent(F({rule:'S03'}),'No action'),false);assert.equal(needsAgent(F({rule:'S01'}),'Declared in the lump sum'),false);
 assert.deepEqual(proposalFor(F({rule:'P06',outcome:'Refer to the Tax Lead',at_risk:160,target_month:'2026-12'}),'Claim'),{treatment:'Claim',needs_agent:true,amount:160,target_month:'2026-12-01',section:null,allocation_net:null,allocation_vat:null});
});
test('one case for one invoice: the rule may change, two findings never make two cases, and time alone does not reopen a closed one',()=>{
 const held=F({rule:'P03',outcome:'On hold',at_risk:160}),ready=F({rule:'P01',outcome:'Claim',available:160,target_month:'2026-09'});assert.equal(caseKey(held),caseKey(ready));assert.equal(factsOf(held),factsOf(ready));
 assert.equal(caseRows([ready,held]).length,1);assert.notEqual(caseRows([ready])[0].state,caseRows([held])[0].state);
 assert.notEqual(caseKey(F({rule:'S02',total:true,key:'total:books:16%'})),caseKey(F({rule:'S03',total:true,key:'total:register:16%'})));
 assert.equal(caseRows([F({rule:'P02',reversal:160,amend_month:'2026-10'})])[0].period_month,'2026-10-01','a double claim is corrected in the month it was claimed again');
});
test('reserved input VAT is not ready to claim, and the same invoice in another month is a double claim',()=>{
 const f=F({rule:'P01',outcome:'Claim',available:160}),other={...f,month:'2026-08'},c={case_id:'c1',case_key:caseKey(f),status:'Approved',facts:factsOf(f)},r=withCases([f,other],[c],[{case_id:'c1',invoice_key:f.key,amount:'160.00'}]);
 assert.equal(r.open[0].available,0);assert.equal(r.open[0].reserved,160);assert.equal(r.open[1].rule,'P02');assert.equal(r.open[1].available,0);assert(!treatmentsFor(r.open[1]).includes('Claim'));
 const done={...c,status:'No action'};assert.equal(withCases([f],[done],[]).closed.length,1);assert.equal(withCases([{...f,vat:170}],[done],[]).open.length,1,'other figures bring it back');
});
test('an amended return changes the month and hands the lost credit on until it is used up',()=>{
 const effective=new Map([['2026-07',ret(160,0,200)],['2026-08',ret(32,0,40)],['2026-09',ret(0,0,8)],['2026-10',ret(100,0,8)]]),k=amendmentComparison({month:'2026-07',effective,findings:[F({rule:'S02',net:500,vat:80})]});
 assert.equal(k.extra_vat,80);assert.equal(k.extra_payable,40);assert.equal(k.original_due,'2026-08-20');assert.equal(k.sections[0].new_net,1500);
 assert.deepEqual(k.later.map(l=>[l.month,l.after.brought_forward,l.after.carried_forward,l.extra_payable]),[['2026-08',0,0,32],['2026-09',0,0,0],['2026-10',0,0,8]]);assert.equal(k.extra_payable+k.later.reduce((n,l)=>n+l.extra_payable,0),80,'the extra VAT is paid once, over the months');
});
test('without the credit on record it says so and gives no amount to pay',()=>{
 const effective=new Map([['2026-07',ret(160,0,null)],['2026-08',ret(32,0,0)]]),k=amendmentComparison({month:'2026-07',effective,findings:[F({rule:'S02',net:500,vat:80})]});
 assert.equal(k.extra_vat,80);assert.equal(k.extra_payable,null);assert.equal(k.after.payable,null);assert.deepEqual(k.later,[]);assert.match(k.notes[0],/not on this return's record/);
 const next=amendmentComparison({month:'2026-07',effective:new Map([['2026-07',ret(0,100,0)],['2026-08',ret(32,0,null)]]),findings:[F({rule:'S02',net:500,vat:80})]});assert.deepEqual(next.later,[{month:'2026-08',known:false}]);
});
test('a wrong amount, another category, a credit note and a double claim each move the right line',()=>{
 const effective=new Map([['2026-07',ret(160,50,0)]]),run=(...findings)=>amendmentComparison({month:'2026-07',effective,findings});
 assert.equal(run(F({rule:'S05',net:1200,vat:192,filed_net:1000,filed_vat:160})).extra_vat,32);
 const moved=run(F({rule:'S05',net:1000,vat:160,filed_net:1000,filed_vat:0,filed_category:'0%'}));assert.deepEqual(moved.sections.map(s=>[s.section,s.new_net]),[['B',2000],['D1',-1000]]);
 for(const net of [-500,500])assert.equal(run(F({rule:'S06',net,vat:net*0.16})).extra_vat,-80,'a missed credit note lowers the sales whichever sign the file has');
 const twice=run(F({rule:'P02',reversal:50}));assert.equal(twice.after.input_vat,0);assert.equal(twice.extra_vat,50);
 assert.equal(run(F({rule:'S07',net:150000,vat:0,category:'0%'})).extra_vat,0);assert.equal(canAmend(F({rule:'S02',total:true})),false);assert.equal(canAmend(F({rule:'P03'})),false);
});
test('a return filed in Nexus gives its totals from its own lines',()=>{
 const t=returnTotals({sections:{B:{vat:48}},purchases:[{vat:160,claimed:96},{vat:10}]});assert.equal(t.output,4800);assert.equal(t.input,10600);assert.equal(t.known,false);
});
