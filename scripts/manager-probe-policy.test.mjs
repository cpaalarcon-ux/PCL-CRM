import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apiUrl, stagingOrigin, permittedRequest} from './manager-probe-policy.mjs';
const post = payload => ({url:apiUrl, method:'POST', body:JSON.stringify(payload)});
test('permits only Manager sign-in and selected reads on the exact staging API', () => {
  assert.equal(permittedRequest(post({action:'login',login_id:'EP002'})),true);
  assert.equal(permittedRequest(post({action:'login',login_id:'EP001'})),false);
  for (const action of ['release_info','workspace_landing','workspace_context','workspace','communication_followup_list']) assert.equal(permittedRequest(post({action})),true);
  assert.equal(permittedRequest(post({action:'workspace_section',section:'staff_firm_register'})),true);
  assert.equal(permittedRequest(post({action:'workspace_section',section:'documents'})),false);
  assert.equal(permittedRequest(post({action:'workspace_section',sections:['staff_firm_register']})),false);
  for (const action of ['logout','ledger_create','workspace_section','presence_heartbeat','refresh_session','save']) assert.equal(permittedRequest(post({action})),false);
});
test('rejects production, lookalike hosts, writes and malformed requests', () => {
  assert.equal(permittedRequest({url:stagingOrigin+'/staff-pilot',method:'GET'}),true);
  assert.equal(permittedRequest({url:stagingOrigin+'/staff-pilot',method:'POST',body:'{}'}),false);
  assert.equal(permittedRequest({url:stagingOrigin+'.evil.example/staff-pilot',method:'GET'}),false);
  assert.equal(permittedRequest({url:apiUrl.replace('yfjiculexbzpkvtapudk','production'),method:'POST',body:'{}'}),false);
  assert.equal(permittedRequest({url:apiUrl,method:'POST',body:'not-json'}),false);
});

test('allows follow-up reads and denies state-changing actions',()=>{
 assert.equal(permittedRequest(post({action:'communication_followup_list'})),true);
 for(const action of ['communication_followup_create','communication_followup_complete','communication_followup_deadline','presence_heartbeat','session_activity']) assert.equal(permittedRequest(post({action})),false);
});

test('allows only the scoped client-status section needed for navigation',()=>{
 assert.equal(permittedRequest(post({action:'workspace_section',section:'client_status_register'})),true);
 assert.equal(permittedRequest(post({action:'workspace_section',sections:['client_status_register']})),true);
 for(const payload of [
  {action:'workspace_section',sections:['client_status_register','contact_register']},
  {action:'workspace_section',sections:['client_status_register'],kind:'client_profile_page'},
  {action:'workspace_section',section:'client_status_register',page:1},
  {action:'workspace_section',sections:[]},
 ]) assert.equal(permittedRequest(post(payload)),false);
});
