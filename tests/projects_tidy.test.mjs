// Build 2850: Projects & Tasks tidy-up. Layout and wording only: the same buttons and handlers, grouped. No approval, posting or rule changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const rd=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const v6=rd('staff-workspace-v6.mjs'),pilot=rd('staff-pilot.mjs'),css=rd('staff-pilot.css');

test('the Work page has one main button and one More menu, with the same permission checks',()=>{
 const work=v6.match(/function workActions\(tab='mine'\)\{([^]*?)\n \}/)[1];
 assert.match(work,/tab==='projects'\?create\.reverse\(\):create/);assert.match(work,/primary:lead\?main:null/);assert.match(work,/\{label:'New project',data:\{'data-v6':'project'\}\}/);
 assert.match(work,/'data-svc':'templates'/);assert.match(work,/moreHtml:packs\.button\(\)/);
 assert.match(work,/leader\(\)\?\[\{label:'Archived work'/);assert.match(work,/leader\(\)\?\[\{label:'Manage workload'/);
});

test('a project page keeps one main button, its other actions under More, and its tabs straight under the title',()=>{
 assert.match(v6,/pageFrame\(\{title:p\.project_name/);assert.match(v6,/const activate=leader\(\)&&p\.status==='Draft'/);
 assert.match(v6,/label:'Period pack',data:\{'data-pack':'project'/);assert.match(v6,/label:'Generate due tasks'/);
 assert.match(v6,/tone:'bad',text:`Onboarding hold since/,'a hold is always in view');
});

test('the summary says what the filter hides and offers one way to see everything',()=>{
 assert.match(v6,/with open work/);assert.match(v6,/with overdue work/);
 assert.match(v6,/Engagements with no open work are hidden\./);
 assert.match(v6,/data-v6="work-show-all"/);
 assert.match(v6,/b\.dataset\.v6==='work-show-all'\)\{workShow='all';ctx\.render\(\);\}/);
 assert.match(v6,/workShow==='all'\?'':/,'nothing is said when All engagements is already chosen');
});

test('tax periods left the Projects fold for their own Tax & Returns page; KRA notices have one home in the sidebar (navigation steps 1 and 2)',()=>{
 assert.doesNotMatch(pilot,/taxWorkFold|Tax compilation and approvals/,'the fold on Projects & Tasks is gone');
 assert.match(pilot,/projects:\(\)=>missingProject\?[^]*?:route\.id\?v6\.projects\(\):workPage\.view\([^]*?\),tax:\(\)=>suite\.taxReturns\(route\.scope\),/);
 assert.doesNotMatch(pilot,/id="kraNoticesCard"/,'the second KRA notices entry on Projects is gone');
});

test('the menu uses the shared close-on-click and Escape behaviour and has its styles',()=>{
 assert.match(pilot,/querySelectorAll\('\.cc-more\[open\]'\)/);
 assert.match(css,/\.cc-more-wide summary\{/);assert.match(css,/\.work-board-summary \.link\{/);
});

test('no rule, database or approval file is touched by this build',()=>{
 assert.doesNotMatch(v6,/action:'work_period_approve|post_journal|client_work_ready/);
});
