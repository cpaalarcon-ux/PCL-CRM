import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const rd=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('project team: server action registered, activation checks the team, screen has open/add/remove',()=>{
 const idx=rd('supabase/functions/staff-workspace-v12/index.ts'),eng=rd('supabase/functions/staff-workspace-v12/engagement-actions.ts'),ui=rd('staff-suite.mjs');
 assert.match(idx,/projectTeamAction\(tx,a,p\)/);
 assert.match(eng,/project_team_gaps/);assert.match(eng,/teamGapMessage\(gaps\)/,'activation refuses an incomplete team');
 assert.match(eng,/Project team: at least one Assistant, Supervisor, Manager and Partner/,'shown in the activation checklist');
 for(const a of ['project-team','project-team-add','project-team-remove'])assert.ok(ui.includes(`'${a}'`),a);
 for(const a of ['project_team','project_team_add','project_team_remove'])for(const f of ['staff-action-rights.mjs','supabase/functions/staff-workspace-v12/staff-action-rights.mjs','staff-rights-catalog.mjs','supabase/functions/staff-workspace-v12/staff-rights-catalog.mjs'])assert.ok(rd(f).includes(a),a+' in '+f);
 assert.match(rd('staff-pilot.mjs'),/staff-suite\.mjs\?[^'"]*&team=1/);
});
