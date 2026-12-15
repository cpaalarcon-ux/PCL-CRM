import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {readSections,sameSections,readAccess,reviewState,accessAttention} from '../supabase/functions/staff-workspace-v12/working-notes-rules.mjs';
import {panelHtml,accessHtml,notesFormHtml} from '../staff-working-notes.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
test('sections: at least one, limits, no passwords, unchanged detection',()=>{
 assert.match(readSections({}).error,/at least one/);assert.match(readSections({business:'x'.repeat(2001)}).error,/2000/);
 assert.match(readSections({business:'iTax Password: abc'}).error,/password/i);
 assert.deepEqual(readSections({business:' Shop ',people:'',zzz:'ignored'}).sections,{business:'Shop'});
 assert.equal(sameSections({business:'A'},{business:' A '}),true);assert.equal(sameSections({business:'A'},{business:'B'}),false);
});
test('access: validation and the working-needs-a-date rule',()=>{
 assert.match(readAccess({portal:'Bank',status:'Working'}).error,/portal/);
 assert.match(readAccess({portal:'KRA iTax',status:'Working',held_by:'Firm'}).error,/date it was checked/);
 assert.match(readAccess({portal:'KRA iTax',status:'Locked',held_by:'Firm',note:'OTP: 123456'}).error,/password or code/);
 assert.match(readAccess({portal:'KRA iTax',status:'Locked',held_by:'Firm',checked_on:'2026-12-02',next_check_on:'2026-12-01'}).error,/before the last check/);
 assert.equal(readAccess({portal:'KRA eTIMS',status:'Not checked'}).record.held_by,'Not known');
});
test('review nudge after 12 months and attention flags',()=>{
 assert.equal(reviewState('2025-12-08T10:00:00Z','2026-12-08').state,'due');assert.equal(reviewState('2026-01-08T10:00:00Z','2026-12-08').state,'current');assert.equal(reviewState(null,'2026-12-08').state,'none');
 const t='2026-12-08';
 assert.equal(accessAttention(null,t),'No status recorded');assert.equal(accessAttention({status:'Locked'},t),'Locked');assert.equal(accessAttention({status:'Working',next_check_on:'2026-12-08'},t),'Check is due');assert.equal(accessAttention({status:'Working',next_check_on:'2027-01-01'},t),'');
});
test('markup: optional wording, no password field, edit buttons only when allowed, escaped',()=>{
 const d={current:{version_no:2,sections:{business:'<b>Shop</b>'},recorded_by_name:'Liz',recorded_at:'2026-12-01',change_note:'x'},history:[{version_no:1,recorded_by_name:'A',recorded_at:'2026-11-01'}],review:{state:'due'},access:[{portal:'KRA iTax',recorded:true,status:'Reset needed',held_by:'Firm',attention:'Reset needed',recorded_by_name:'Liz',recorded_at:'2026-12-01'},{portal:'KRA eTIMS',recorded:false}]};
 const h=panelHtml(d,{esc,canEdit:true});
 assert.match(h,/Optional/);assert.match(h,/Never type a password/);assert.match(h,/&lt;b&gt;Shop/);assert.match(h,/more than 12 months/);assert.match(h,/data-v6="wn-edit"/);assert.match(h,/Record status/);assert.match(h,/Earlier versions \(1\)/);
 assert.doesNotMatch(panelHtml(d,{esc,canEdit:false}),/data-v6="wn-/);
 assert.doesNotMatch(notesFormHtml(null,{esc})+accessHtml([],{esc,canEdit:true}),/type="password"/);
});
test('wired: project tab, requests, rights, edge dispatch, migration has no secret column',()=>{
 const v6=fs.readFileSync(new URL('../staff-workspace-v6.mjs',import.meta.url),'utf8'),idx=fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/index.ts',import.meta.url),'utf8'),mig=fs.readFileSync(new URL('../supabase/migrations/20261224100000_client_working_notes_and_access.sql',import.meta.url),'utf8'),rights=fs.readFileSync(new URL('../staff-action-rights.mjs',import.meta.url),'utf8');
 for(const t of ["'Client notes & access'","working_notes_read","working_notes_save","access_status_save","loadWn"])assert.ok(v6.includes(t),t);
 assert.ok(idx.includes('workingNotesAction'));assert.ok(rights.includes("'working_notes_save'")&&rights.includes("'access_status_save'"));
 assert.doesNotMatch(mig,/\b(password|secret)\s+text/i);
 assert.equal(fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/staff-action-rights.mjs',import.meta.url),'utf8'),rights);
});
