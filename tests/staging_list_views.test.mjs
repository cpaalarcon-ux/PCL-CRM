import test from 'node:test';import assert from 'node:assert/strict';
const {checkListViews,listPart,viewRequests}=await import('../scripts/staging-list-views.mjs');
const {WORK_VIEWS}=await import('../supabase/functions/staff-workspace-v12/work-list-rules.mjs');
test('the staging check finds a list beside the counts of its views, and reports a total that differs',async()=>{
 assert.deepEqual(listPart({suite:{leads:[],total:2,views:{all:5,due:2},counts:{Inbox:9}}},'due'),{total:2,count:2});
 assert.deepEqual(listPart({total:0,view_counts:{all:3}},'kyc'),{total:0,count:0},'a view with no records has no count');
 assert.equal(listPart({rows:[],total:3},'all'),null);
 for(const list of Object.keys(viewRequests('2027-01',2027)))assert.ok(WORK_VIEWS[list],list);
 const good=await checkListViews(async p=>({total:1,counts:{[p.view]:1}}));assert.deepEqual(good.wrong,[]);assert.deepEqual(good.loose,[]);
 const bad=await checkListViews(async p=>({total:p.view==='overdue'&&p.action==='kra_list'?2:1,counts:{[p.view]:1}}));assert.deepEqual(bad.wrong,['kra overdue: 2 records, 1 on the button']);
});
