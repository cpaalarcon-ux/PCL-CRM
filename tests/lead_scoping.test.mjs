// Lead scoping fields: the checks, the activity code list kept in step with the database, and what conversion carries.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {cleanScoping,leadFacts,FEE_FREQUENCIES} from '../supabase/functions/staff-workspace-v12/lead-scoping-rules.mjs';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const codes=['CON','WHL','RTL'];
test('scoping: every field is optional and what is given is checked',()=>{
 const empty=cleanScoping({},codes);assert.equal(empty.ok,true);assert.deepEqual(empty.value,{expected_year_end:null,entity_type:null,registration_number:null,directors:[],activity_code:null,engagement_scope:'',proposed_fee:null,fee_frequency:null});
 const full=cleanScoping({expected_year_end:'6',entity_type:' Private  company ',registration_number:'pvt-ab12cd',directors:'Jane Doe\nJohn Roe; Jane Doe',activity_code:'whl',engagement_scope:' Monthly VAT and PAYE ',proposed_fee:'45,000.50',fee_frequency:'monthly'},codes);
 assert.equal(full.ok,true);assert.deepEqual(full.value,{expected_year_end:6,entity_type:'Private company',registration_number:'PVT-AB12CD',directors:['Jane Doe','John Roe'],activity_code:'WHL',engagement_scope:'Monthly VAT and PAYE',proposed_fee:'45000.50',fee_frequency:'MONTHLY'});
 for(const [bad,re] of [[{expected_year_end:'13'},/month from 1 to 12/],[{expected_year_end:'June'},/month from 1 to 12/],[{activity_code:'KRA'},/not one of the firm’s activity codes/],[{proposed_fee:'abc',fee_frequency:'ANNUAL'},/proposed fee is an amount/],[{proposed_fee:'1000'},/monthly, quarterly or annual/],[{fee_frequency:'WEEKLY'},/Choose monthly/],[{registration_number:'ab'},/registration number/],[{directors:Array.from({length:21},(_,i)=>'D'+i)},/at most 20/]]){
  const r=cleanScoping(bad,codes);assert.equal(r.ok,false,JSON.stringify(bad));assert.match(r.error,re);}
 assert.deepEqual(FEE_FREQUENCIES,['MONTHLY','QUARTERLY','ANNUAL']);
});
test('conversion carries only an unverified registration number, never the year end',()=>{
 assert.deepEqual(leadFacts({registration_number:'PVT-1',expected_year_end:6,activity_code:'CON',proposed_fee:'10'}),[{field_key:'registration_number',value:'PVT-1'}]);
 assert.deepEqual(leadFacts({}),[]);
 const act=rd('supabase/functions/staff-workspace-v12/lead-actions.ts');
 assert.match(act,/'Client statement'/);assert.doesNotMatch(act,/year_end_confirmed/);
});
test('activity codes: the screen list, the migration and the rules agree',()=>{
 const mig=rd('supabase/migrations/20261219100000_lead_scoping_fields_and_activity_codes.sql'),db=[...mig.matchAll(/\('([A-Z]{3})','[^']+','[^']+'\)/g)].map(m=>m[1]).sort();
 const ui=rd('staff-leads.mjs'),shown=[...ui.matchAll(/\['([A-Z]{3})','\1 · /g)].map(m=>m[1]).sort();
 assert.equal(db.length,12);assert.deepEqual(shown,db);
 assert.match(mig,/pack_mapping_confirmed boolean NOT NULL DEFAULT false/);
});
