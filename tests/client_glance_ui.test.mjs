import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {createGlanceUI} from '../staff-client-glance.mjs';
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const ctx={esc,field:()=>'',select:()=>'',form:x=>x,modal:()=>{},request:async()=>({}),notice:()=>{},shortDate:d=>String(d).slice(0,10)};
const base={client:{client_id:'c1',company_name:'Fictional Ltd',kra_pin:'P000000041A',primary_sector:'Retail',branch_location:'Nairobi',year_end_month:12},can_manage:true,minimum:{identity:'Done',owners_kyc:'Proposed',activities:'Missing',year_end:'Proposed'},ready_for_activation:false,
 next_actions:[{kind:'activation',key:'year_end',label:'Year end',state:'Proposed',text:'A Manager confirms the year end.'},{kind:'flag',key:'f1',label:'PENDING_ITAX_CHECK',state:'Open',text:'No tax data: check iTax <script>'}],
 kyc:{risk_rating:'Low',pep_status:'Not a PEP',verified:false},owners:2,activities:[],obligations:[{obligation_code:'PAYE',applicable:'TO_CONFIRM'}],lead:{engagement_scope:'Monthly VAT',proposed_fee:'45000.00',fee_frequency:'MONTHLY',activity_code:'WHL',directors:['Jane Doe'],expected_year_end:6},year_end:null,flags:[]};
test('glance page: shows the minimum, next actions, the lead brief, and escapes text',()=>{
 const ui=createGlanceUI(ctx),h=ui.html(base);
 assert.match(h,/Activation minimum/);assert.match(h,/Legal identity<\/th><td><span class="badge good">Done/);assert.match(h,/Year end<\/th><td><span class="badge warn">Proposed/);assert.match(h,/not yet confirmed/);
 assert.match(h,/data-glance="year_end"/);assert.match(h,/data-glance="flag"/);assert.match(h,/data-glance="resolve" data-id="f1"/);
 assert.doesNotMatch(h,/<script>/);assert.match(h,/&lt;script&gt;/);
 assert.match(h,/From the lead/);assert.match(h,/45000.00 monthly/);assert.match(h,/None of it is confirmed/);
 const ro=ui.html({...base,can_manage:false,next_actions:[base.next_actions[0]]});assert.doesNotMatch(ro,/data-glance=/);
 const done=ui.html({...base,ready_for_activation:true,minimum:{identity:'Done',owners_kyc:'Done',activities:'Done',year_end:'Done'},next_actions:[],year_end:{month:6,source:'BRS',reference:'CR12 2026',confirmed_by_name:'Fictional Manager',confirmed_at:'2026-11-29'}});
 assert.match(done,/activation minimum is complete/);assert.match(done,/confirmed by Fictional Manager against BRS/);
});
test('glance tab is wired into the client file',()=>{
 // Navigation step 5: At a glance is painted on the Overview tab; the old "glance" link still lands there.
 const prof=fs.readFileSync(new URL('../staff-client-profile.mjs',import.meta.url),'utf8');assert.match(prof,/PROFILE_ALIASES=\{glance:'overview'\}/);assert.match(prof,/\$\{host\('glance'\)\}`;/);
 assert.match(fs.readFileSync(new URL('../staff-improvements.mjs',import.meta.url),'utf8'),/tab==='glance'/);
});
test('pending items by PIN list: button for leaders on the Clients page, handler, and cache tokens bumped',()=>{
 const pilot=fs.readFileSync(new URL('../staff-pilot.mjs',import.meta.url),'utf8'),ui=fs.readFileSync(new URL('../staff-client-glance.mjs',import.meta.url),'utf8');
 assert.match(pilot,/data-glance-bulk[^>]*>Pending items by PIN list/);assert.ok((pilot.match(/glance=20261130-v5/g)||[]).length>=2);
 assert.match(ui,/action:'flag_add_many'/);assert.match(ui,/KINDS\.filter\(k=>k\[0\]!=='PENDING_COMPLIANCE_CONFIRMATION'\)/);
 assert.match(fs.readFileSync(new URL('../staff-improvements.mjs',import.meta.url),'utf8'),/glance-v5/);
});
import {missingPayeCompanions,PAYE_COMPANIONS} from '../staff-obligation-defaults.mjs';
test('PAYE brings Housing levy, SHIF, NSSF and NITA as a suggestion only',()=>{
 assert.deepEqual(PAYE_COMPANIONS,['Housing levy','SHIF','NSSF','NITA']);
 assert.deepEqual(missingPayeCompanions(['PAYE','NSSF']),['Housing levy','SHIF','NITA']);assert.deepEqual(missingPayeCompanions(['VAT']),[]);assert.deepEqual(missingPayeCompanions(['PAYE',...PAYE_COMPANIONS]),[]);assert.deepEqual(missingPayeCompanions(null),[]);
 const h=createGlanceUI(ctx).html({...base,obligations:[{obligation_code:'PAYE',applicable:'TO_CONFIRM'}]});assert.match(h,/also has Housing levy, SHIF, NSSF, NITA/);
 assert.doesNotMatch(createGlanceUI(ctx).html({...base,obligations:[{obligation_code:'VAT',applicable:'YES'}]}),/also has/);
});
test('Clients screen has the bulk import and bulk confirm buttons',()=>{
 const pilot=fs.readFileSync(new URL('../staff-pilot.mjs',import.meta.url),'utf8');
 assert.match(pilot,/data-setup-import[^>]*>Import activities and year-ends/);assert.match(pilot,/data-setup-confirm-list[^>]*>Confirm activities and year-ends/);
});
