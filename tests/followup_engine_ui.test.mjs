import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('the follow-up form asks for priority and a reminder, and locks the engagement when the chat belongs to one',()=>{
 const f=read('staff-communication-followups.mjs');
 assert.match(f,/name="priority"/);assert.match(f,/name="remind_before"/);assert.match(f,/pending\|\|locked\)project\.disabled=true/);assert.match(f,/linked to this conversation/);
});
test('the thread shows a task card under the message, with Mark as done for the assignee only, and labels system messages',()=>{
 const m=read('staff-messenger.mjs'),css=read('staff-pilot.css');
 assert.match(m,/function followupCards\(m\)/);assert.match(m,/f\.can_complete\?`<button[^`]+data-msgr="followup-done"/);assert.match(m,/data-msgr="followup-push"/);assert.match(m,/Completion note \(required\)/);assert.match(m,/communication_followup_deadline/);
 assert.match(m,/communication_followup_complete/);assert.match(m,/m\.system_kind\?'PCL System'/);assert.match(m,/if\(m\.system_kind\)return ''/);
 assert.match(css,/\.messenger-taskcard\.late/);assert.match(css,/\.messenger-bubble\.system/);
 assert.match(read('staff-pilot.html'),/followups=3/);
});
