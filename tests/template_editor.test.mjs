import test from 'node:test';import assert from 'node:assert/strict';
const R=await import('../supabase/functions/staff-workspace-v12/template-editor-rules.mjs'),U=await import('../staff-template-editor.mjs'),{taskDue,prerequisites}=await import('../supabase/functions/staff-workspace-v12/engagement-setup-rules.mjs');
const O={groups:['Advisory and Other'],services:[{service_code:'ADV-PLAN'},{service_code:'ADV-GOV'},{service_code:'RST-INS',restricted:true}]},T=(name,o={})=>({task_name:name,stage:'Execution',due_days:5,...o}),rev=T('Review the work',{stage:'Review',owner_role:'REVIEWER'});
const go=(tasks,o={})=>R.templateFields({template_code:'qa-1',name:'Fictional',service_group:'Advisory and Other',services:['ADV-PLAN'],tasks,...o},{...O,isNew:true});
test('what a template needs, said about the task concerned',()=>{
 const ok=go([T('Do the work'),rev]).values;assert.equal(ok.template_code,'QA-1');assert.deepEqual(ok.tasks.map(t=>[t.task_key,t.sort_order,t.date_type]),[['do_the_work',10,'Internal target'],['review_the_work',20,'Internal target']]);
 assert.match(go([T('Do the work')]).problem,/required review step/);assert.match(go([]).problem,/at least one task/);assert.match(go([T('x'),rev]).problem,/Task 1.*name/);
 assert.match(go([T('File it',{date_type:'Statutory deadline'}),rev]).problem,/Task 1 \("File it"\): a statutory deadline names its legal source/);
 assert.match(go([T('File it',{due_days:400}),rev]).problem,/0 to 366/);assert.match(go([T('File it',{due_days:NaN}),rev]).problem,/0 to 366/);
 assert.match(go([rev],{services:['ADV-PLAN','RST-INS']}).problem,/template of its own/);assert.match(go([rev],{services:['NOPE']}).problem,/not in the catalogue/);assert.match(go([rev],{template_code:'a b'}).problem,/template code/);
 assert.match(go([T('One',{task_key:'one',depends_on:['two']}),T('Two',{task_key:'two',depends_on:['one']}),rev]).problem,/circle/);assert.match(go([T('One',{task_key:'one',depends_on:['gone']}),rev]).problem,/not in the template/);
 assert.equal(R.keyFrom('2027 Établir le plan!'),'etablir_le_plan');assert.equal(R.keyFrom('!!'),'task');
});
test('the firm rule for monthly tasks moves only internal targets; each task waits for the one of its own period',()=>{
 const occ={start:'2027-01-01',end:'2027-01-31'};assert.equal(taskDue('X',{recurrence:'Monthly',due_basis:'Period end',due_days:20},occ),'2027-02-15');assert.equal(taskDue('X',{recurrence:'Monthly',due_basis:'Period end',due_days:20,date_type:'Statutory deadline'},occ),'2027-02-20');
 const m=(task_id,task_key,s,e,depends_on=[])=>({task_id,task_key,period_start:s,period_end:e,depends_on});
 assert.deepEqual(prerequisites([m('y','scope','2027-01-01','2027-12-31'),m('a1','rec','2027-01-01','2027-01-31',['scope']),m('b1','rev','2027-01-01','2027-01-31',['rec']),m('a2','rec','2027-02-01','2027-02-28',['scope']),m('b2','rev','2027-02-01','2027-02-28',['rec','dropped'])]),[{task_id:'a1',requires_task_id:'y'},{task_id:'b1',requires_task_id:'a1'},{task_id:'a2',requires_task_id:'y'},{task_id:'b2',requires_task_id:'a2'}]);
});
test('the page: names are escaped, moving and removing keep the links, new tasks get readable keys',()=>{
 const a=U.withKeys([{...U.blankTask(),task_name:'A <b>',task_key:'a_task'},{...U.blankTask(),task_name:'New one',depends_on:['a_task']},{...U.blankTask(),task_name:'New one'}]);assert.deepEqual(a.map(t=>t.task_key),['a_task','new_task_1','new_task_2']);
 const html=U.taskBlock(a[0],0,a);assert.match(html,/A &lt;b&gt;/);assert.doesNotMatch(html,/A <b>/);assert.match(html,/data-te-source hidden/);assert.match(U.taskBlock({...a[0],date_type:'Statutory deadline'},0,a),/data-te-source>/);
 assert.deepEqual(U.moveTask(a,0,1).map(t=>t.task_key),['new_task_1','a_task','new_task_2']);assert.equal(U.moveTask(a,0,-1),a);assert.deepEqual(U.dropTask(a,0)[0].depends_on,[]);
 a[0].depends_on=['new_task_2'];assert.deepEqual(U.forServer(a).map(t=>[t.task_key,t.depends_on]),[['a_task',['new_one_2']],['new_one',['a_task']],['new_one_2',[]]]);
});
