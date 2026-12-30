import test from 'node:test';import assert from 'node:assert/strict';
import {staffNamesView,canSeeStaffNames} from '../staff-names-list.mjs';
import {defaultStaffAreas,effectiveStaffAreas} from '../staff-access-control.mjs';
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const me=(category_code,off=[])=>({category_code,allowed_areas:effectiveStaffAreas(category_code,off)});
const staff=[{staff_id:'3',full_name:'Cee <i>Junior</i>',category_code:'INTERN',login_id:'pcl0003',access_status:'Active'},{staff_id:'2',full_name:'Bee Manager',category_code:'MANAGER',login_id:'pcl0002',restricted_areas:['staff_access']},{staff_id:'4',full_name:'Dee Manager',category_code:'MANAGER',login_id:'pcl0004'},{staff_id:'1',full_name:'Aye Partner',category_code:'PARTNER',login_id:'pcl0001'}];

test('every Partner and only the Managers a Partner allows may open the list',()=>{
 assert.equal(canSeeStaffNames(me('PARTNER')),true);assert.equal(canSeeStaffNames(me('MANAGER')),true);
 for(const off of ['staff_access','settings'])assert.equal(canSeeStaffNames(me('MANAGER',[off])),false,off);
 for(const role of ['SUPERVISOR','ASSISTANT','INTERN','ADMIN'])assert.equal(canSeeStaffNames({category_code:role,allowed_areas:defaultStaffAreas('PARTNER')}),false,role);
 assert.equal(canSeeStaffNames(undefined),false);
});
test('a Partner sees number, name, category and which Managers may open it; a Manager sees no access column',()=>{
 const html=staffNamesView({me:me('PARTNER'),staff,esc});
 assert.match(html,/PCL0001<\/td><td>Aye Partner<\/td><td>Engagement Partner[\s\S]*PCL0002<\/td><td>Bee Manager<\/td><td>Manager<\/td><td><\/td><td>Switched off[\s\S]*Dee Manager[\s\S]*?<td>Yes[\s\S]*Cee &lt;i&gt;Junior[\s\S]*<td>No<\/td>/);
 assert.equal((html.match(/data-rights=/g)||[]).length,2);
 assert.doesNotMatch(staffNamesView({me:me('MANAGER'),staff,esc}),/data-rights|Can open this list/);
});
