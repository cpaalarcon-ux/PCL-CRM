import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {homeIdentity} from '../staff-home-identity.mjs';
const esc=s=>String(s??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
test('Home names the person signed in, their category and their staff number',()=>{
 const html=homeIdentity({full_name:'Asha <b>Example</b>',category_code:'ASSISTANT',login_id:'pcl0099'},esc);
 assert.match(html,/<dt>Name<\/dt><dd>Asha &lt;b&gt;Example&lt;\/b&gt;<\/dd>/);
 assert.match(html,/<dt>Category<\/dt><dd>Audit Assistant<\/dd>/);
 assert.match(html,/<dt>Staff number<\/dt><dd>PCL0099<\/dd>/);
 assert.match(homeIdentity({full_name:'A',category_code:'ADMIN'},esc),/System Administrator.*Not recorded/);
});
test('both Home screens show the card, including the System Administrator Home',()=>{
 const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),home=rd('staff-pilot.mjs').match(/function home\(\)\{.*/)[0];
 assert.equal(home.match(/homeIdentity\(data\.me,esc\)/g).length,2);
 assert.match(rd('staff-pilot-landing.mjs'),/innerHTML=homeIdentity\(data\.me,esc\)\+paintWork/);
});
