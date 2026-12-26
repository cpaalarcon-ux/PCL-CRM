import test from 'node:test';
import assert from 'node:assert/strict';
import {vatReviewedRows,vatAllocationRows,vatPreparationStatus,vatLedgerBridge} from '../supabase/functions/staff-workspace-v12/vat-workpaper-rules.mjs';
import {apportionmentNeedsIndependentApproval,manualVatRatioReviewAllowed} from '../supabase/functions/staff-workspace-v12/vat-apportionment-rules.mjs';
const result={output:12800,eligible_input:4160.02,net:8639.98,payable:8639.98,carry_forward:0,apportionment:{has_exempt:true,mixed_rows:1}};
const row=(id,net,vat,claim,attribution)=>({row_id:id,dataset:'Purchases',decision:'Eligible',approved_for_return:true,deductible_percentage:100,input_attribution:attribution,claimed_vat:claim,normalized:{invoice:id,amount:net,vat,gross:Math.round((net+vat)*100)/100}});
test('reviewed accounting allocations preserve original invoice amounts and explicitly distinguish the claim',()=>{
 const source=[row('A',10000,1600,1600,'Taxable'),row('B',5000,800,0,'Exempt'),row('C',20000.19,3200.03,2560.02,'Mixed')];
 const rows=vatAllocationRows({rows:vatReviewedRows([...source,{...row('unapproved',10,1.6,1.6,'Taxable'),approved_for_return:false}]),result});
 assert.equal(rows.length,3);
 const sum=k=>Math.round(rows.reduce((n,r)=>n+r[k],0)*100)/100;
 assert.equal(sum('source_vat'),5600.03);assert.equal(sum('claim'),4160.02);assert.equal(sum('not_claimed'),1440.01);
 assert.equal(sum('allocated_cost'),36440.20);assert.equal(sum('source_gross'),40600.22);assert.equal(sum('gross_difference'),0);
 const credit=vatAllocationRows({rows:[{...row('D',-1000,-160,-128,'Mixed'),normalized:{invoice:'CN',amount:-1000,vat:-160,gross:-1160,original_invoice:'ORIGINAL',original_invoice_date:'2026-09-01'}}],result})[0];
 assert.equal(credit.allocated_cost,-1032);assert.equal(credit.credit_note,true);assert.equal(credit.original_invoice,'ORIGINAL');assert.equal(credit.original_invoice_date,'2026-09-01');
 const pending=vatAllocationRows({rows:[{...source[2],claimed_vat:null}],result})[0];
 assert.equal(pending.claim,null);assert.equal(pending.allocated_cost,null);
});
test('internal exports never advertise a KRA upload and pending external verification does not prevent calculation',()=>{
 assert.equal(vatPreparationStatus({result,inputs:{},locked:false,linked:false}).upload_ready,false);
 assert.equal(vatPreparationStatus({result,inputs:{},locked:true,linked:false}).comparison,'External comparison pending');
});
test('all exempt or mixed cases require independent assigned Manager or Partner; ordinary fully taxable cases keep existing rules',()=>{
 assert.ok(apportionmentNeedsIndependentApproval(result.apportionment));
 assert.ok(apportionmentNeedsIndependentApproval({mixed_rows:1}));assert.ok(apportionmentNeedsIndependentApproval({exempt_input:-2}));
 assert.equal(apportionmentNeedsIndependentApproval({has_exempt:false,mixed_rows:0,exempt_input:0,method:'Actual'}),false);
 for(const role of ['PARTNER','MANAGER'])assert.ok(manualVatRatioReviewAllowed({role,assigned:true,own:false}));
 for(const role of ['SUPERVISOR','ASSISTANT','INTERN'])assert.equal(manualVatRatioReviewAllowed({role,assigned:true,own:false}),false);
 assert.equal(manualVatRatioReviewAllowed({role:'PARTNER',assigned:true,own:true}),false);
 assert.equal(manualVatRatioReviewAllowed({role:'MANAGER',assigned:false,own:false}),false);
});
test('posted VAT control accounts, source movements and period-end TB reconcile without posting a duplicate tax charge',()=>{
 const accounts=[
  {account_code:'21020',movement_credit:12800,sales_credit:12800,movement_debit:4160.02},
  {account_code:'10160',movement_debit:4160.02,movement_credit:4160.02,purchase_debit:4160.02},
  {account_code:'10060',movement_debit:112800},{account_code:'40000',movement_credit:100000},
  {account_code:'61000',movement_debit:36440.20},{account_code:'20000',movement_credit:40600.22}
 ];
 const b=vatLedgerBridge({result,accounts,ledgerPresent:true,postedCount:10,transferStatus:'Posted'});
 assert.equal(b.status,'Posted ledger and return figures agree');assert.deepEqual(b.checks.map(c=>c.difference),[0,0,0,0]);
 const mismatch=vatLedgerBridge({result:{...result,eligible_input:4160.03},accounts,ledgerPresent:true,postedCount:10});
 assert.equal(mismatch.status,'Review required');assert.equal(mismatch.checks[1].difference,-0.01);
 assert.equal(vatLedgerBridge({result,ledgerPresent:false}).status,'Ledger period not established');
 assert.match(vatLedgerBridge({result,accounts:[],ledgerPresent:true,postedCount:0}).status,/No posted ledger/);
});
