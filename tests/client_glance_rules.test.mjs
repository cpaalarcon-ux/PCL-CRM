import test from 'node:test';import assert from 'node:assert/strict';
import {minimumState,nextActions,readyForActivation,MINIMUM,yearEndLabel} from '../supabase/functions/staff-workspace-v12/client-glance-rules.mjs';
const full={company_name:'Fictional Ltd',kra_pin:'P000000041A',entity:'Limited Company',registration_number:'PVT-1',registration_source:'Document',owners:2,kyc_verified:true,pep_status:'Not a PEP',activities:1,lead_activity_code:null,year_end_confirmed:true,year_end_known:true,usable_contact:true};
test('glance: activation requires all setup items, including a usable contact',()=>{
 assert.deepEqual(MINIMUM.map(m=>m[0]),['identity','owners_kyc','activities','year_end','contacts']);
 const done=minimumState(full);assert.deepEqual(done,{identity:'Done',owners_kyc:'Done',activities:'Done',year_end:'Done',contacts:'Done'});assert.equal(readyForActivation(done),true);assert.deepEqual(nextActions(done),[]);
 const withoutContact=minimumState({...full,usable_contact:false});assert.equal(readyForActivation(withoutContact),false);assert.equal(nextActions(withoutContact)[0].key,'contacts');
 const proposed=minimumState({...full,registration_source:'Client statement',kyc_verified:false,activities:0,lead_activity_code:'WHL',year_end_confirmed:false});
 assert.deepEqual(proposed,{identity:'Proposed',owners_kyc:'Proposed',activities:'Proposed',year_end:'Proposed',contacts:'Done'});assert.equal(readyForActivation(proposed),false);
 const none=minimumState({company_name:'X Ltd',entity:'Limited Company',owners:0});assert.deepEqual(none,{identity:'Missing',owners_kyc:'Missing',activities:'Missing',year_end:'Missing',contacts:'Missing'});
 assert.equal(minimumState({...full,entity:'Sole proprietor',registration_number:'',owners:0}).identity,'Done','a sole proprietor needs no registration number');
 assert.equal(minimumState({...full,kyc_verified:true,pep_status:''}).owners_kyc,'Proposed','verified KYC with no PEP status is not done');
});
test('glance accepts a Permanent File registration reference only with verified KYC',()=>{
 const physical={...full,registration_number:'',registration_source:null,registration_reference_verified:true};
 assert.equal(readyForActivation(minimumState(physical)),true);
 assert.equal(minimumState({...physical,kyc_verified:false}).identity,'Missing');
 assert.equal(minimumState({...physical,registration_reference_verified:false}).identity,'Missing');
 assert.equal(minimumState({...physical,kra_pin:''}).identity,'Missing');
});
test('glance: next actions come from states and open flags only',()=>{
 const s=minimumState({...full,year_end_confirmed:false,year_end_known:false});
 const n=nextActions(s,[{flag_id:'f1',flag_type:'PENDING_ITAX_CHECK',description:'No tax data: check iTax'}]);
 assert.deepEqual(n.map(x=>[x.kind,x.key]),[['activation','year_end'],['flag','f1']]);assert.match(n[0].text,/Manager confirms|Manager confirm/i);assert.equal(n[1].text,'No tax data: check iTax');
 assert.equal(yearEndLabel(2,2028),'29/02');assert.equal(yearEndLabel(12,2026),'31/12');assert.equal(yearEndLabel(null,2026),'');
});

import fs from 'node:fs';
test('activation checks the same items the glance page shows, and keeps the existing checks',()=>{
 const eng=fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/engagement-actions.ts',import.meta.url),'utf8');
 assert.match(eng,/clientMinimum\(tx,project\.client_id,clientRow\)/);assert.match(eng,/Complete the client set-up before activation/);
 for(const keep of ['Verify the current client KYC file before activation','Record the engagement letter and have it confirmed'])assert.ok(eng.includes(keep),'kept: '+keep);
});
