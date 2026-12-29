// Navigation step 6 (11 Dec 2026): tabs in the page address, the Related strip, and the top bar and Home tidy.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readWorkspaceScope} from '../staff-workspace-navigation.mjs';
const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('the open tab is written into the address without adding a Back step, and read back on open',()=>{
 const app=rd('staff-pilot.mjs');
 assert.match(app,/function syncTabAddress\(\)\{/);
 assert.match(app,/activeWorkspaceHash='#'\+p;writeWorkspaceAddress\(activeWorkspaceHash,true,activeWorkspaceEntry\);/,'replaced, not pushed');
 assert.match(app,/v6\.bind\(\);syncTabAddress\(\);/,'after every render');
 assert.match(app,/if\(addressTab&&view==='staff'\)staffTab=addressTab;else if\(view==='clients'\)[^\n]+else if\(addressTab&&view!=='clientfile'&&view!=='documents'\)suite\?\.setTab\?\.\(view,addressTab\);/);
 const su=rd('staff-suite.mjs');assert.match(su,/const tabOf=v=>v==='firms'\?\[settingsItem\?`\$\{settingsTab\} \/ \$\{settingsItem\}`:settingsTab,'firm'\]/);assert.match(su,/function setTab\(v,t\)\{if\(v==='firms'\)\{const \[code,item\]=t\.split\(' \/ '\);setSettingsTab\(code,item\);\}/);
});
test('the Related strip reaches documents, finance, tax and communications for the same client',()=>{
 const app=rd('staff-pilot.mjs');
 assert.match(app,/\[\['documents',AREA_NAMES\.documents\],\['finance',AREA_NAMES\.finance\],\['tax',AREA_NAMES\.tax\]\]/);
 assert.match(app,/data-client-tab="activity">'\+esc\(AREA_NAMES\.communications\)/);
 assert.match(app,/<span class="muted">Related:<\/span>/);
 assert.deepEqual(readWorkspaceScope('tax','client.c1'),{kind:'client',id:'c1'},'Tax & Returns opens already filtered to the client');
 assert.match(app,/tax:\(\)=>suite\.taxReturns\(route\.scope\)/);
 assert.match(rd('staff-suite.mjs'),/function taxCasesHtml\(scope=null\)\{const inScope=/);
});
test('top bar and Home: no All areas grid, Calendar on Home, Continue setup on Clients',()=>{
 const html=rd('staff-pilot.html'),app=rd('staff-pilot.mjs');
 assert.doesNotMatch(html,/data-suite="tools-calendar"|data-suite="roll-continue"/,'not on the top bar any more');
 assert.match(app,/<div class="actions home-tools"><button type="button" data-suite="tools-calendar">Calendar<\/button><\/div>/);
 assert.match(app,/<h2>Set-up tools<\/h2><div class="actions"><button type="button" data-suite="roll-continue">Continue setup<\/button><\/div>/);
 assert.match(app,/\$\('#areasLauncher'\)\.hidden=true;/);assert.match(app,/\$\('#areasHome'\)\.hidden=true;/);
});
