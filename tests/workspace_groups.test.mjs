// ERP speed plan step 1: the workspace read is split into per-area groups. These checks keep the server and
// browser group lists in step, make sure every suite list belongs to exactly one group (so nothing silently
// stops loading), and confirm that a request without groups still gets every list (older desktop builds).
import test from 'node:test';
import assert from 'node:assert/strict';
import {WORKSPACE_GROUPS as SERVER,workspaceGroups,wantsGroup} from '../supabase/functions/staff-workspace-v12/workspace-read-performance.mjs';
import {suiteRead} from '../supabase/functions/staff-workspace-v12/suite-actions.ts';
import {WORKSPACE_GROUPS as BROWSER,groupsForView,mergeWorkspaceGroups,keepUnrequestedGroups} from '../staff-workspace-read-policy.mjs';

test('browser and server group lists match',()=>{
 assert.deepEqual(JSON.parse(JSON.stringify(BROWSER)),JSON.parse(JSON.stringify(SERVER)));
});

test('group selection is validated and a missing selection means every group',()=>{
 assert.equal(workspaceGroups(undefined),null);
 assert.equal(wantsGroup(null,'billing'),true);
 assert.deepEqual([...workspaceGroups(['billing','documents'])],['documents','billing']);
 assert.throws(()=>workspaceGroups(['everything']),/Invalid workspace group/);
 assert.throws(()=>workspaceGroups('billing'),/Invalid workspace group/);
});

async function suiteSql(groups){
 let sql='',values=[];
 const tx=async(strings,...parameters)=>{sql=strings.reduce((q,part,i)=>q+(i?'$'+i:'')+part,'');values=parameters;return [{suite:{}}];};
 await suiteRead(tx,null,[],{groups});
 const lists=new Map();
 for(const m of sql.matchAll(/\n '([a-z_]+)',(case when \$(\d+)::boolean)?/g))lists.set(m[1],m[2]?values[Number(m[3])-1]:'always');
 return lists;
}

test('every suite list belongs to exactly one group and is only read when its group is requested',async()=>{
 const all=await suiteSql(null),none=await suiteSql(new Set());
 const owner=new Map();
 for(const [group,{suite}] of Object.entries(SERVER))for(const key of suite){assert.ok(!owner.has(key),key+' is in two groups');owner.set(key,group);}
 assert.deepEqual([...all.keys()].sort(),[...owner.keys()].sort(),'suite lists and grouped lists are the same set');
 for(const [key,read] of all)assert.equal(read,true,key+' is read when every group is requested');
 for(const [key,read] of none)assert.equal(read,false,key+' is skipped when its group is not requested');
 for(const group of Object.keys(SERVER)){
  const only=await suiteSql(new Set([group]));
  for(const [key,read] of only)assert.equal(read,owner.get(key)===group,group+': '+key);
 }
});

test('each workspace view asks for known groups, and unknown views ask for all of them',()=>{
 const known=Object.keys(BROWSER);
 for(const view of ['home','clients','clientfile','projects','task','tax','communications','time','team','workload','finance','audit','staff','firms','leads','documents'])
  for(const group of groupsForView(view))assert.ok(known.includes(group),view+': '+group);
 assert.deepEqual(groupsForView('finance'),['billing']);
 assert.deepEqual(groupsForView('something-new'),known);
 assert.deepEqual(mergeWorkspaceGroups(['billing'],['documents','billing']),['documents','billing']);
});

test('a partial refresh keeps the lists of groups it did not ask for',()=>{
 const previous={staff:[{staff_id:'S1'}],documents:[{document_id:'D1'}],tasks:[{task_id:'T1'}],suite:{invoices:[{invoice_id:'I1'}],leads:[{lead_id:'L1'}]},workspace_groups:['staff','documents','billing','leads']};
 const next={staff:[],documents:[{document_id:'D2'}],tasks:[{task_id:'T2'}],suite:{invoices:[],leads:[]},workspace_groups:['documents']};
 const merged=keepUnrequestedGroups(previous,next);
 assert.deepEqual(merged.documents,[{document_id:'D2'}],'refreshed group');
 assert.deepEqual(merged.tasks,[{task_id:'T2'}],'base always fresh');
 assert.deepEqual(merged.staff,[{staff_id:'S1'}],'kept group');
 assert.deepEqual(merged.suite.invoices,[{invoice_id:'I1'}]);
 assert.deepEqual(merged.suite.leads,[{lead_id:'L1'}]);
 assert.deepEqual(merged.workspace_groups.sort(),['billing','documents','leads','staff']);
 assert.deepEqual(keepUnrequestedGroups(null,next),next,'first load');
});
