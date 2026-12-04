import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {yearEndMonth,yearEndDayFor,MONTH_LAST_DAY} from '../supabase/functions/staff-workspace-v12/year-end-rules.mjs';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8'),fx='supabase/functions/staff-workspace-v12/';
test('year-end month: a month must be chosen, nothing is defaulted, the year ends on the last day of the month',()=>{
 for(const bad of ['',' ',null,undefined,'0','13','-1','1.5','abc','Dec'])assert.equal(yearEndMonth(bad),null,String(bad));
 assert.equal(yearEndMonth('6'),6);assert.equal(yearEndMonth(' 12 '),12);assert.equal(yearEndMonth(1),1);
 assert.deepEqual([...MONTH_LAST_DAY],[31,29,31,30,31,30,31,31,30,31,30,31]);
 assert.equal(yearEndDayFor(6),30);assert.equal(yearEndDayFor(2),29);assert.equal(yearEndDayFor(12),31);assert.equal(yearEndDayFor(0),null);
});
test('onboarding form: the year-end month dropdown is required, lists all twelve months and preselects none',()=>{
 const s=rd('staff-proposals.mjs'),i=s.indexOf('name="year_end_month"');assert.ok(i>0);
 const seg=s.slice(i-60,i+520);
 assert.match(seg,/required/);assert.match(seg,/<option value="">Choose the month/);assert.match(seg,/length:12/);assert.doesNotMatch(seg,/selected/);
 assert.doesNotMatch(s,/year_end_month[^`]*value="12"[^`]*selected/);
 const server=rd(fx+'index.ts');assert.match(server,/yearEndMonth\(p\.year_end_month\)/);assert.match(server,/!p\.client_id&&!p\.batch_ref&&!yeValid/);
 assert.match(rd(fx+'proposal-actions.ts'),/yearEndMonth\(p\.year_end_month\)===null/);
});
test('KYC form and actions: PEP status is a required choice for every client, and bulk verification never treats empty as No',()=>{
 const ui=rd('staff-suite.mjs');assert.match(ui,/name="pep_status" required/);assert.doesNotMatch(ui,/check\('is_pep'/);assert.doesNotMatch(ui,/is_pep:f\.has/);
 const act=rd(fx+'engagement-actions.ts');assert.match(act,/PEP_STATUSES/);assert.match(act,/Record the PEP status before verifying this KYC file/);
 assert.doesNotMatch(act,/is_pep:p\.is_pep===true/);
 assert.match(rd(fx+'bulk-setup-actions.ts'),/The PEP status is not recorded/);
});
test('Sole Practitioner Exemption: listed in firm policy, declaration only offered by the server, SACCO and PIE message shown',()=>{
 const ui=rd('staff-audit-sasra.mjs');assert.match(ui,/SOLE_PRACTITIONER_EXEMPTION/);assert.match(ui,/eq\.waiver_available/);assert.match(ui,/eq\.waiver_blocked/);assert.match(ui,/does not apply to SACCOs or public interest entities/);
 const sa=rd(fx+'sasra-actions.ts');assert.match(sa,/'audit_eqcr_waive'/);assert.match(sa,/SOLE_PRACTITIONER_EXEMPTION/);
 const mig=rd('supabase/migrations/20261217100000_sole_practitioner_pep_and_year_end.sql');
 assert.match(mig,/'SOLE_PRACTITIONER_EXEMPTION','false'/,'off by default');
 assert.match(mig,/client_sacco_type\(f\.client_id\)='NOT_SACCO'/);assert.match(mig,/NOT COALESCE\(c\.is_pie,false\)/);
});
