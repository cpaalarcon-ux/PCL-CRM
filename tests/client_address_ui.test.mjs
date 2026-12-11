// Client file Overview: the Section A address from the iTax profile on the iTax identity card (11 Dec 2026).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {addressHtml,ADDRESS_KEYS} from '../staff-client-address.mjs';
import {ADDRESS_KEYS as SERVER_KEYS} from '../supabase/functions/staff-workspace-v12/client-glance-actions.ts';
import {gridKeys} from '../staff-kyc-grid-rules.mjs';
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
test('address keys match the server read and the iTax set-up grid',()=>{
 assert.deepEqual([...ADDRESS_KEYS].sort(),[...SERVER_KEYS].sort());
 const grid=gridKeys();for(const k of ADDRESS_KEYS)assert.ok(grid.includes(k),k+' is a cell on the iTax set-up grid');
});
test('address block: physical and postal sections, required rows always shown, optional rows only when recorded, text escaped',()=>{
 const h=addressHtml([{field_key:'street_road',value:'Moi Avenue',status:'Verified'},{field_key:'building',value:'Fictional <House>',status:'Recorded'},{field_key:'po_box',value:'123',status:'Recorded'},{field_key:'registration_number',value:'CPR/1',status:'Recorded'}],esc);
 assert.match(h,/Principal physical address/);assert.match(h,/Principal postal address/);
 assert.match(h,/Street \/ Road<\/th><td>Moi Avenue <span class="badge good">Verified/);
 assert.match(h,/Building<\/th><td>Fictional &lt;House&gt;</);assert.doesNotMatch(h,/<House>/);
 assert.match(h,/County<\/th><td><span class="muted">Not recorded/);assert.match(h,/P\.O\. Box<\/th><td>123</);
 assert.doesNotMatch(h,/LR Number/,'optional rows stay out when blank');assert.doesNotMatch(h,/CPR\/1/,'only address facts are shown');
 const none=addressHtml([],esc);assert.match(none,/No address recorded yet/);assert.match(none,/City \/ Town/);
});
test('the identity card has the address slot and the glance read fills it',()=>{
 const prof=fs.readFileSync(new URL('../staff-client-profile.mjs',import.meta.url),'utf8'),ui=fs.readFileSync(new URL('../staff-client-glance.mjs',import.meta.url),'utf8');
 assert.match(prof,/id="clientIdentityAddress" data-id="\$\{id\}"/);
 assert.match(ui,/fillAddress\(cid,state\.data\)/);assert.match(ui,/getElementById\('clientIdentityAddress'\)/);
 assert.match(fs.readFileSync(new URL('../staff-improvements.mjs',import.meta.url),'utf8'),/staff-client-glance\.mjs\?v=20261130-glance-v5&addr=1/);
 assert.match(fs.readFileSync(new URL('../staff-pilot.mjs',import.meta.url),'utf8'),/staff-client-profile\.mjs\?[^']*addr=1'/);
});
