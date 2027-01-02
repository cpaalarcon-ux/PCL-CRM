import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {inventoryDetails,mapValue,splitValues,reconciliation} from '../supabase/functions/staff-workspace-v12/accounting-rules.mjs';
const catalog=JSON.parse(await readFile(new URL('../supabase/functions/staff-workspace-v6/account-catalog.json',import.meta.url))),accounts=catalog.accounts.map(a=>({...a,status:'Active',catalog_version:catalog.version}));
const row={dataset:'Purchases',normalized:{amount:1000,vat:160,invoice:'TEST-1',party:'Fictional supplier'}};
test('construction WIP requires an activity and a job reference before mapping',()=>{
 const wip={route:1,account_code:'10210'},policy={inventory_method:'Perpetual'},construction={activity_code:'construction'};
 assert.throws(()=>mapValue(row,wip,accounts,policy),/choose the activity/i);
 assert.throws(()=>mapValue(row,wip,accounts,policy,construction),/job reference/i);
 assert.throws(()=>mapValue(row,{...wip,construction_job:'  '},accounts,policy,construction),/job reference/i);
 const withJob={...wip,construction_job:'JOB-14'};
 assert.equal(mapValue(row,withJob,accounts,policy,construction).account_code,'10210');
 assert.equal(inventoryDetails(row,withJob,construction).construction_job,'JOB-14');
 assert.equal(inventoryDetails(row,wip,{activity_code:'manufacturing'}).construction_job,undefined);
});
test('splitting preserves missing VAT separately from a known zero amount',()=>{
 const parts=[{amount:600,narration:'Resale'},{amount:400,narration:'Office'}];
 assert.deepEqual(splitValues({...row,normalized:{amount:1000,vat:null}},parts).map(part=>part.vat),[null,null]);
 assert.deepEqual(splitValues({...row,normalized:{amount:1000,vat:0}},parts).map(part=>part.vat),[0,0]);
});
test('attached account catalog has unique codes and exact control mappings',()=>{assert.equal(accounts.length,273);assert.equal(new Set(accounts.map(a=>a.code)).size,273);assert.equal(accounts.find(a=>a.code==='61000').name,'Rent - business premises');assert.equal(accounts.find(a=>a.code==='62500').category_code,'EXP08');assert.equal(accounts.find(a=>a.code==='21600').name,'PAYE payable');assert.equal(accounts.find(a=>a.code==='15008').category_code,'PPE25S');});
test('inventory follows client method and never posts a cost-of-sales purchase twice',()=>{assert.throws(()=>mapValue(row,{route:1,account_code:'10190'},accounts,null),/configure/);assert.equal(mapValue(row,{route:1,account_code:'10190'},accounts,{inventory_method:'Perpetual'}).account_code,'10190');assert.throws(()=>mapValue(row,{route:1,account_code:'50000'},accounts,{inventory_method:'Perpetual'}),/method/);assert.throws(()=>mapValue(row,{route:1,account_code:'50100'},accounts,{inventory_method:'Periodic'}),/Cost-of-sales/);assert.throws(()=>mapValue(row,{route:1,account_code:'12000'},accounts,{inventory_method:'Perpetual'}),/active/);});
test('capital mapping needs class, description and genuine first-use state',()=>{assert.throws(()=>mapValue(row,{route:3,account_code:'15006'},accounts),/required|text/);const v=mapValue(row,{route:3,account_code:'15006',asset_details:'Laptop finance department',first_use_status:'Not yet in use'},accounts);assert.equal(v.first_use_date,null);assert.equal(v.category_code,'PPE25C');assert.throws(()=>mapValue(row,{route:3,account_code:'15006',asset_details:'Laptop',first_use_status:'In use'},accounts),/first-use/);});
test('splits conserve net and VAT without allowing child resplits or VAT invention',()=>{assert.equal(splitValues(row,[{amount:600,vat:96,narration:'Resale'},{amount:400,vat:64,narration:'Office'}]).length,2);assert.throws(()=>splitValues(row,[{amount:600,vat:96,narration:'Resale'},{amount:400,vat:60,narration:'Office'}]),/exactly/);assert.throws(()=>splitValues({...row,parent_row_id:'x'},[]),/original/);assert.throws(()=>splitValues({...row,normalized:{amount:10,vat:0}},[{amount:5,vat:1,narration:'A'},{amount:5,vat:-1,narration:'B'}]),/sign/);});
const sales=[{dataset:'Sales',normalized:{amount:48000000,vat:7680000}},{dataset:'POS',normalized:{amount:49500000,vat:7920000}},{dataset:'Bank',normalized:{credit:58000000}}];
test('bank comparator uses the higher gross source only as a bank test benchmark',()=>{const r=reconciliation(sales,{allocations:[{category:'Non-sales receipt',amount:3000000,reference:'LOAN-1',note:'Director loan documented'}],source_explanation:'POS correction under review',conclusion:'Review timing'});assert.equal(r.benchmark_net,49500000);assert.equal(r.benchmark_gross,57420000);assert.equal(r.benchmark_source,'Z / POS report');assert.equal(r.source_difference_gross,1740000);assert.equal(r.adjusted_gross_receipts,55000000);assert.equal(r.residual_gross,-2420000);assert.equal(r.etims.net,48000000);assert.ok(r.issues.some(s=>s.includes('unexplained')));assert.equal(r.adopted_sales_total,undefined);});
test('bank bridge catches duplicate and excessive exclusions and absent source feeds',()=>{assert.throws(()=>reconciliation(sales,{allocations:[{category:'Non-sales receipt',amount:1,reference:'X',note:'A'},{category:'Prior debtor collection',amount:1,reference:'X',note:'B'}]}),/repeated/);assert.ok(reconciliation([],{}).issues.length>=3);assert.ok(reconciliation(sales,{allocations:[{category:'Non-sales receipt',amount:59000000,reference:'LOAN-X',note:'Too much'}]}).issues.some(s=>s.includes('exceed')));});
test('an asset can be classified before its first use is known, and then has no date',()=>{
 const v=mapValue(row,{route:3,account_code:'15006',asset_details:'Laptop finance department',first_use_status:'Not confirmed yet',first_use_date:'2026-09-01'},accounts);
 assert.deepEqual([v.first_use_status,v.first_use_date],['Not confirmed yet',null],'without a date nothing is depreciated or claimed');
 assert.throws(()=>mapValue(row,{route:3,account_code:'15006',asset_details:'Laptop finance department',first_use_status:'Unknown'},accounts));
});
