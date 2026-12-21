import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {suggestClientFinancialYear} from '../staff-client-year-save-flow.mjs';
const suggest=(periods=[],more={})=>suggestClientFinancialYear({yearEndMonth:12,yearEndDay:31,periods,now:new Date('2026-12-18T12:00:00Z'),...more});
const year=y=>({starts_on:y+'-01-01',ends_on:y+'-12-31'});
test('new client suggests the verified year-end in the Nairobi calendar',()=>{
 assert.deepEqual(suggest(),{...year(2026),reason:''});
 assert.deepEqual(suggest([], {now:new Date('2026-12-31T21:30:00Z')}),{...year(2027),reason:''});
 assert.deepEqual(suggest([],{yearEndMonth:6,yearEndDay:30}),{starts_on:'2025-07-01',ends_on:'2026-06-30',reason:''});
});
test('continues the last existing year through any future calendar year without code changes',()=>{
 let periods=[year(2026)];
 for(let y=2027;y<=2050;y++){
  const next=suggest(periods);
  assert.deepEqual(next,{...year(y),reason:''});
  periods=[next,...periods];
 }
 assert.deepEqual(suggest([year(2030),year(2026),year(2028)]),{...year(2031),reason:''});
});
test('respects other authorised client periods and non-December financial years',()=>{
 assert.deepEqual(suggest([year(2026)],{latestClientEnd:'2028-12-31'}),{...year(2029),reason:''});
 assert.deepEqual(suggest([{ends_on:'2026-06-30'}],{yearEndMonth:6,yearEndDay:30}),{starts_on:'2026-07-01',ends_on:'2027-06-30',reason:''});
 assert.deepEqual(suggest([{ends_on:'2026-12-31'}],{yearEndMonth:6,yearEndDay:30}),{starts_on:'2027-01-01',ends_on:'2027-06-30',reason:''});
});
test('never fabricates a missing, invalid or non-existent verified date',()=>{
 for(const config of [{yearEndMonth:null},{yearEndDay:31,yearEndMonth:4},{yearEndDay:29,yearEndMonth:2},{latestClientEnd:'2027-02-30'}]){
  const r=suggest([year(2026)],config);assert.ok(r.reason);assert.equal(r.ends_on,'');
 }
});
test('ledger form and authenticated client read use future-safe defaults without changing the save flow',()=>{
 const ui=readFileSync(new URL('../staff-ledger.mjs',import.meta.url),'utf8');
 const server=readFileSync(new URL('../supabase/functions/staff-workspace-v12/ledger-actions.ts',import.meta.url),'utf8');
 assert.match(ui,/suggestClientFinancialYear\(\{yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,periods:base.periods\|\|\[\],latestClientEnd:c.latest_client_period_end\}\)/);
 assert.match(ui,/field\('starts_on','Year starts \*',suggested.starts_on,'date','required'\)/);
 assert.match(ui,/field\('ends_on','Year ends \*',suggested.ends_on,'date','required'\)/);
 assert.match(server,/select max\(l.ends_on\) from erp_private.ledger_periods l where l.client_id=c.client_id/);
 assert.match(server,/if\(p.action==='ledger_period_create'\)\{\s*leader\(a\)/);
 assert.match(server,/Use the verified client year-end/);
});
