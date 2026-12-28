import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..'),rd=f=>fs.readFileSync(path.join(root,f),'utf8');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
test('search results and calendar days draw what the server returns',async()=>{
 globalThis.document={addEventListener(){},querySelector:()=>null};
 const {searchGroups,calendarDays,parseSlash,dueWindow,statusCards}=await import('../staff-tools.mjs');
 const html=searchGroups({clients:[{company_name:'Acme <Ltd>',kra_pin:'A123456789B',record_status:'Existing'}],engagements:[],projects:[{project_id:'p1',project_name:'VAT 2026',company_name:'Acme',service_code:'TAX-VAT',status:'Active'}],tasks:[{task_id:'t1',task_name:'File',company_name:'Acme',project_name:'VAT 2026',status:'Pending',due_at:'2026-11-20T09:00:00.000Z'}],accounts:[{code:'10100',name:'Cash',account_group:'Assets',statement:'SFP',clients_using:1}]},esc);
 assert.match(html,/Acme &lt;Ltd&gt;/);assert.match(html,/data-search-project="p1"/);assert.match(html,/data-task="t1"/);assert.match(html,/in 1 approved client chart(?!s)/);assert.match(html,/due 2026-11-20/);
 assert.match(searchGroups({clients:[],engagements:[],projects:[],tasks:[],accounts:[]},esc),/Nothing matched/);
 const found=searchGroups({clients:[],engagements:[],projects:[],tasks:[],accounts:[],messages:[{channel_id:'c1',message_id:'m1',title:'VAT 2026',author_name:'Grace <A>',snippet:'zebra budget'}],notes:[{company_name:'Acme',section:'scope',snippet:'quarterly pegasus review'}],journals:[{journal_id:'j1',kind:'Adjustment',reference:'ADJ-1',status:'Submitted',description:'',project_id:'p1',project_name:'VAT 2026',company_name:'Acme'}]},esc);
 assert.match(found,/data-search-message="c1"[^>]*data-message="m1"|data-search-message="c1" data-message="m1"/);assert.match(found,/Grace &lt;A&gt;/);assert.match(found,/Client note/);assert.match(found,/data-search-project="p1"/);
 assert.deepEqual(parseSlash(' /Status  Best web '),{cmd:'status',arg:'Best web'});assert.deepEqual(parseSlash('/due'),{cmd:'due',arg:''});assert.equal(parseSlash('due'),null);assert.equal(parseSlash('/unknown x'),null);
 assert.deepEqual(dueWindow([{date:'2026-12-08'},{date:'2026-12-09'},{date:'2026-12-15'},{date:'2026-12-16'}],'2026-12-09').map(d=>d.date),['2026-12-09','2026-12-15']);
 const cards=statusCards([{company_name:'Acme <X>',kra_pin:'A1',record_status:'Existing',active_projects:1,open_tasks:3,overdue_tasks:2,journals_waiting:1,journals_returned:0,notes_updated:null}],esc);
 assert.match(cards,/Acme &lt;X&gt;/);assert.match(cards,/2 overdue/);assert.match(cards,/No client notes yet/);assert.match(statusCards([],esc),/No client matched/);
 const cal=calendarDays([{date:'2026-11-05',items:[{kind:'task',label:'Task due',title:'File',client:'Acme',project_id:'p1',status:'Pending',overdue:true}]},{date:'2026-11-20',items:[{kind:'kra_suggested',label:'Suggested KRA date',title:'VAT',client:'B',status:'Not confirmed on iTax',overdue:false}]}],esc);
 assert.match(cal,/<h3>2026-11-05<\/h3>/);assert.match(cal,/badge bad[^>]*>Task due/);assert.match(cal,/overdue/);assert.match(cal,/Not confirmed on iTax/);assert.match(calendarDays([],esc),/Nothing falls due/);
});
test('the screens are wired to the suite, the page and the server actions',()=>{
 const u=rd('staff-tools.mjs'),s=rd('staff-suite.mjs'),h=rd('staff-pilot.html');
 assert.match(s,/staff-tools\.mjs\?v=20261116-tools-v1/);assert.match(rd('staff-compliance.mjs'),/leader\(\)\?[^]*button\('tools-paylog'/,'the payroll access log opens from Compliance & Risk');assert.match(rd('staff-pilot.mjs'),/lead\?suite\.button\('tools-target'/,'the 95% register opens from People & Time');assert.match(s,/await tools\.handle\(action,id\)/);
 assert.match(h,/data-suite="tools-search"/);assert.match(rd('staff-pilot.mjs'),/data-suite=\\"tools-calendar\\"|data-suite="tools-calendar"/,'Calendar is on Home (navigation step 6)');
 for(const a of ['search_all','calendar_read','payroll_access_log_read','target_measure_read','target_measure_record','target_measure_void'])assert.match(u,new RegExp(a));
 assert.doesNotMatch(u,/<form/,'the modal already wraps its body in a form');assert.doesNotMatch(u,/Math\.(round|ceil)/,'every figure comes from the server');
 assert.match(u,/not a promise/);assert.match(u,/cannot be edited or removed/);
 const a=rd('supabase/functions/staff-workspace-v12/staff-access-control.mjs');assert.match(a,/search_all\$\|search_status\$\|calendar_read\$\|payroll_access_\|target_measure_/);
 const i=rd('supabase/functions/staff-workspace-v12/index.ts');for(const n of ['searchCalendarAction','targetMeasureAction','payrollAccessLogAction'])assert.match(i,new RegExp(n+'\\(tx,a,p\\)'));
});
test('every payroll identity or salary read writes a log line',()=>{
 const dir='supabase/functions/staff-workspace-v12/';
 assert.match(rd(dir+'payroll-register-actions.ts'),/surface:'Payroll register'/);assert.match(rd(dir+'payroll-review-actions.ts'),/surface:'Payroll review'/);
 const c=rd(dir+'payroll-confirmation-actions.ts');assert.match(c,/surface:'Client confirmation'/);assert.match(c,/surface:'Confirmation PDF'/);
 assert.match(rd(dir+'period-import-actions.ts'),/surface:'Payroll run'/);assert.match(rd(dir+'statutory-file-actions.ts'),/surface:'Payroll file'/);
});
