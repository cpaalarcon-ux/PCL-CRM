import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {queueHtml,packHtml} from '../staff-acceptance.mjs';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),shortDate=d=>String(d||'').slice(0,10),o={esc,shortDate};
const pack={pack_id:'p1',version:2,status:'Pending MLRO',prepared_at:'2026-11-28T10:00:00Z',prepared_by_name:'A <b>Preparer</b>',snapshot:{identity:{legal_structure:'Limited Company',legal_subtype:'Private Limited Company',year_end_month:6},risk:{risk_rating:'High',pep_status:'PEP'},owners:{count:2},services:['AUD-STAT']}};
const base={company_name:'Client <i>X</i>',pack,stale:false,next_step:'MLRO',can_decide:true,sole_partner:false,steps:[{step:'Manager',decision:'Approved',by_name:'M',at:'2026-11-28',note:'ok <script>',dual_hat:false}],checks:[{code:'pep',label:'PEP status recorded',ok:true,blocking:true},{code:'kyc',label:'KYC file verified',ok:false,blocking:false},{code:'audit_qc',label:'Audit engagement: decided by the Partner',ok:null,blocking:false}]};
test('queue: counts, waiting packs, stale packs and a picker; text is escaped',()=>{
 const h=queueHtml({counts:{Accepted:3,Stale:1,'Pending MLRO':1,None:5},waiting:[{client_id:'c1',company_name:'W <b>1</b>',version:1,status:'Pending MLRO',prepared_at:'2026-11-28',prepared_by_name:'P'}],stale:[{client_id:'c2',company_name:'S',version:1,status:'Accepted'}],none:[{client_id:'c3',company_name:'N'}]},o);
 assert.match(h,/Accepted: 3/);assert.match(h,/Waiting for MLRO/);assert.match(h,/data-accept-open="c1"/);assert.match(h,/Needs a new version/);assert.match(h,/id="acceptPick"/);
 assert.doesNotMatch(h,/<b>1<\/b>/);assert.match(h,/does not activate an engagement/);
});
test('pack: the MLRO sees Not applicable, a Manager does not, and a stale pack offers no decision',()=>{
 let h=packHtml(base,o);assert.match(h,/<option>Not applicable<\/option>/);assert.match(h,/id="acceptDecide"/);assert.match(h,/KYC file verified/);assert.match(h,/PEP status PEP/);
 assert.doesNotMatch(h,/<script>/);assert.doesNotMatch(h,/Preparer<\/b>/);
 h=packHtml({...base,next_step:'Manager',pack:{...pack,status:'Pending Manager'}},o);assert.doesNotMatch(h,/Not applicable<\/option>/);assert.doesNotMatch(h,/Declined<\/option>/);
 h=packHtml({...base,stale:true},o);assert.match(h,/STALE/);assert.doesNotMatch(h,/id="acceptDecide"/);assert.match(h,/Submit a new version/);
 h=packHtml({...base,can_decide:false},o);assert.match(h,/You cannot give this step/);assert.doesNotMatch(h,/id="acceptDecide"/);
 h=packHtml({company_name:'N',pack:null,checks:[{code:'pep',label:'PEP status recorded',ok:false,blocking:true}],steps:[]},o);assert.match(h,/required before submitting/);assert.match(h,/Submit for review/);
 h=packHtml({...base,sole_partner:true,steps:[{step:'Manager',decision:'Approved',by_name:'M',at:'x',dual_hat:true}]},o);assert.match(h,/dual-hat/);assert.match(h,/only active Partner/);
});
test('wiring: the Onboarding run screen opens the acceptance screens through the existing request path, with cache tokens bumped',()=>{
 assert.match(rd('staff-onboarding-run.mjs'),/data-run-go="acceptance"/);
 const imp=rd('staff-improvements.mjs');assert.match(imp,/staff-acceptance\.mjs\?v=/);assert.match(imp,/client_setup_acceptance_queue/);assert.match(imp,/client_setup_acceptance_decide/);
 assert.match(rd('staff-pilot.mjs'),/&accept=20261128-v1/);
 const srv=rd('supabase/functions/staff-workspace-v12/acceptance-pack-actions.ts');assert.match(srv,/client_setup_acceptance_/);assert.doesNotMatch(srv,/engagement_activate|status='Active'/);
});
