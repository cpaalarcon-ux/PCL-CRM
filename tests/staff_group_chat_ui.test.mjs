import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const m=fs.readFileSync(new URL('../staff-messenger.mjs',import.meta.url),'utf8');
const rights=fs.readFileSync(new URL('../staff-action-rights.mjs',import.meta.url),'utf8');
test('Partners and Managers can start a group from the chat list and manage the groups they created',()=>{
 assert.match(m,/canGroup=\(\)=>\['ADMIN','PARTNER','MANAGER'\]\.includes\(d\(\)\?\.me\?\.category_code\)/);
 assert.match(m,/canGroup\(\)\?'<button type="button" data-msgr="group-new">New group<\/button>':''/,'New group sits beside New chat for Partners and Managers only');
 assert.match(m,/g\.can_manage\?`<button type="button" data-msgr="group-members"/,'only the creator or an administrator edits the members');
 assert.doesNotMatch(m,/isAdmin\(\)&&state\.tab==='groups'/,'the Groups tab is no longer administrator-only');
});
test('the group actions need the group right, which only Partners, Managers and System Administrators hold',()=>{
 assert.match(rights,/group:\['discussion_staff_directory','discussion_group_create','discussion_group_members_set'\]\},\{group:\['ADMIN','PARTNER','MANAGER'\]\}/);
 assert.ok(!/group:\[[^\]]*'(?:ASSISTANT|SUPERVISOR|INTERN)'/.test(rights.split("group:['discussion_staff_directory'")[1].slice(0,200)));
});
