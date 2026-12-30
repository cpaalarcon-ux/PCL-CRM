// The project page: summary cards, Open / Completed chips, and a read-only Completed view with a "Raise correction" button instead of a reopen.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const dom=new JSDOM('<main id="content"></main><dialog id="editor"><h2 id="title"></h2><p id="editorNotice"></p><div id="editorBody"></div></dialog>',{url:'https://example.test/staff-pilot'});
globalThis.document=dom.window.document;globalThis.FormData=dom.window.FormData;
dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
const {createWorkspaceUI,projectTabsFor}=await import('../staff-workspace-v6.mjs');
const {taskWorkspace}=await import('../staff-task-workspace.mjs');
const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const todayStr=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const plus=n=>new Date(Date.parse(todayStr+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const at=day=>day+'T17:00:00+03:00';
const mk=(id,name,status,dueDay,extra={})=>({task_id:id,project_id:'p1',assigned_to:'s-prep',task_name:name,status,due_at:at(dueDay),revision:1,template_key:'monthly-vat',period_start:'2026-10-01',period_end:'2026-10-31',...extra});
function mount(role,{initialProject,request}={}){
 const data={me:{staff_id:'s-mgr',category_code:role},clients:[{client_id:'c1',company_name:'UAT Fictional Test Ltd'}],firms:[],services:[],candidates:[],
  projects:[{project_id:'p1',client_id:'c1',handling_firm_id:'f1',project_name:'KRA Tax Compliance — UAT Fictional Test Ltd',status:'Active',service_code:'TAX-COMP'}],
  schedules:[{project_id:'p1',frequency:'Monthly',enabled:true,starts_on:'2026-01-01',ends_on:'2026-12-31'}],work_periods:[],work_period_tasks:[],
  task_procedures:[{task_id:'t-done',project_id:'p1',profile:'Tax filing',stage:'Closed',prepared_by:'s-prep',reviewer_id:'s-rev',closed_by:'s-mgr',closed_at:'2026-11-06T10:00:00Z'}],
  tasks:[mk('t-late','Turnover tax · 2026-10-01','In Progress',plus(-2)),mk('t-week','VAT · 2026-10-01','In Review',plus(3)),mk('t-future','PAYE · 2026-11-01','Pending',plus(20)),mk('t-done','PAYE · 2026-10-01','Completed',plus(-10)),mk('t-done2','VAT · 2026-09-01','Completed',plus(-40),{period_start:'2026-09-01',period_end:'2026-09-30'})]};
 if(role==='INTERN')data.tasks.push(mk('t-intern','Fictional assigned task','Pending',plus(5),{assigned_to:data.me.staff_id,template_key:null}));
 const names={'s-prep':'A. Otieno','s-rev':'S. Kamau','s-mgr':'J. Mwangi'},calls=[];
 const ctx={$,esc,field:(n,l,v='')=>`<label>${l}<input name="${n}" value="${esc(v)}"></label>`,select:(n,l,items,v)=>`<label>${l}<select name="${n}">${items.map(x=>`<option>${Array.isArray(x)?x[1]:x}</option>`).join('')}</select></label>`,form:b=>`<form id="editForm">${b}</form>`,modal:(t,h)=>{$('#title').textContent=t;$('#editorBody').innerHTML=h;},request:async p=>{calls.push(p);return request?request(p):{};},load:async()=>{},notice(){},shortDate:v=>String(v||'').slice(0,10),
  badge:v=>`<span class="badge">${esc(v)}</span>`,taskRows:l=>l.map(t=>`<div class="task-row">${esc(t.task_name)}</div>`).join(''),projectName:id=>id,staffName:id=>names[id]||'',clientName:id=>'UAT Fictional Test Ltd',firmName:()=>'PCL Kenya',today:()=>todayStr,empty:()=>'',data:()=>data,filtered:()=>data,firm:()=>'',
  render(){$('#content').innerHTML=ui.projects();ui.bind();}};
 const ui=createWorkspaceUI(ctx);
 if(initialProject)ui.selectProject(initialProject);
 ctx.render();
 if(!initialProject&&role!=='INTERN'){const sel=$('#content [name=project]');sel.innerHTML='<option value="p1">x</option>';sel.value='p1';sel.onchange({target:sel});}
 return {ui,ctx,calls,data};
}
test('an unavailable saved project link shows a scoped denial without loading the project register',async()=>{
 const {calls}=mount('ASSISTANT',{initialProject:'out-of-scope',request(){throw Object.assign(new Error('Denied'),{status:403});}});
 assert.equal($('#content h2').textContent,'Loading project…');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal($('#content h2').textContent,'Project workspace unavailable');
 assert.equal($('#content [data-view="projects"]').textContent,'Back to projects');
 assert.equal($('#content [name=project]'),null);
 assert.doesNotMatch($('#content').textContent,/UAT Fictional Test Ltd/);
 assert.deepEqual(calls,[{action:'project_detail_read',project_id:'out-of-scope'}]);
});
test('Open is the default view: closed tasks are hidden, and the cards count open, overdue and due-this-week work',()=>{
 mount('MANAGER');const html=$('#content').innerHTML;
 document.querySelector('[data-v6="project-tab"][data-tab="Overview"]').click();const figures=$('#content').innerHTML;
 assert.match(figures,/class="project-stats"/);
 const stat=label=>new RegExp(`<small>${label}</small><strong>(\\d+)</strong>`).exec(figures)[1];
 assert.equal(stat('Open tasks'),'3');assert.equal(stat('Overdue'),'1');assert.equal(stat('Due this week'),'1');
 assert.match(figures,/Next deadline<\/small><strong>/);
 document.querySelector('[data-v6="project-tab"][data-tab="Tasks"]').click();
 assert.deepEqual([...document.querySelectorAll('.task-row')].map(r=>r.textContent.split(' · ')[0]).sort(),['PAYE','Turnover tax','VAT']);
 assert.doesNotMatch(html,/completed-table/,'the completed table is not on the default view');
 assert.match(html,/data-filter="Completed"[^>]*>Completed<span class="n">2<\/span>/);assert.match(html,/data-filter="All"[^>]*>Open<span class="n">3<\/span>/);
 assert.match(html,/role="tablist"/);assert.doesNotMatch(html,/project-action-groups/,'the action buttons live in their own tabs, not above the tasks');
});
test('the Completed chip lists closed tasks with prepared, reviewed and closed-by sign-offs and offers Raise correction, never a reopen',()=>{
 const m=mount('MANAGER');document.querySelector('[data-filter="Completed"]').click();
 const html=$('#content').innerHTML;assert.match(html,/completed-table/);assert.match(html,/2 completed/);
 assert.match(html,/A\. Otieno/);assert.match(html,/S\. Kamau/);assert.match(html,/J\. Mwangi/);
 assert.match(html,/Raise correction/);assert.doesNotMatch(html,/>Reopen</);assert.doesNotMatch(document.querySelector('.completed-table').outerHTML,/Turnover tax/,'open work is not mixed into the completed list');
 assert.match(html,/audit-locked/);assert.match(html,/Nothing is deleted/);
 assert.ok(html.indexOf('Oct')<html.length,'grouped by period');
 document.querySelector('[data-v6="correction"][data-task="t-done"]').click();
 assert.equal($('#title').textContent,'Create task');assert.match($('#editorBody').innerHTML,/Correction · PAYE/);assert.match($('#editorBody').innerHTML,/audit-locked/);assert.match($('#editorBody').innerHTML,/t-done/,'the original task is referenced');
 assert.deepEqual(m.calls.filter(c=>!['project_hub_page','project_detail_read','task_types_list'].includes(c.action)),[],'nothing is changed on the original task (loading the project board is read-only)');
});
test('Overdue chip shows only late open work; switching back to Open restores the list',()=>{
 mount('SUPERVISOR');document.querySelector('[data-filter="Overdue"]').click();
 const rows=()=>[...document.querySelectorAll('.task-row')].map(r=>r.textContent);assert.deepEqual(rows().map(r=>r.split(' · ')[0]),['Turnover tax']);
 document.querySelector('[data-filter="All"]').click();assert.deepEqual(rows().map(r=>r.split(' · ')[0]).sort(),['PAYE','Turnover tax','VAT']);
});
test('the server-side payload carries who closed a task, and the build label moved together',()=>{
 assert.match(fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/workspace-read.ts',import.meta.url),'utf8'),/w\.closed_at,w\.closed_by,w\.revision/);
 const rel=JSON.parse(fs.readFileSync(new URL('../supabase/functions/staff-workspace-v12/release.json',import.meta.url),'utf8'));
 assert.match(JSON.stringify(rel),/2026-11-\d\d\.\d{4}/);
});

test('tabs: Tasks opens first; each other tab shows only its own group of buttons; an Intern sees no import or accounting tab',()=>{
 mount('MANAGER');const tabs=()=>[...document.querySelectorAll('[data-v6="project-tab"]')].map(b=>b.dataset.tab);
 assert.deepEqual(tabs(),['Overview','Tasks','Documents','Accounting','Tax & Returns','Activity']);
 assert.equal(document.querySelector('.pcl-tab.on').dataset.tab,'Tasks');assert.ok(document.querySelector('[data-filter="Completed"]'));assert.equal(document.querySelector('[data-v6="rows"]'),null);
 const open=name=>document.querySelector(`[data-v6="project-tab"][data-tab="${name}"]`).click();
 open('Documents');assert.ok(document.querySelector('[data-context-view="documents"]'));assert.ok(document.querySelector('[data-v6="rows"]'));assert.ok(document.querySelector('[data-period-import]'));assert.ok(document.querySelector('[data-purchase-ledger]'));assert.equal(document.querySelector('[data-ledger="open"]'),null);assert.equal(document.querySelector('[data-filter="Completed"]'),null);
 open('Accounting');assert.ok(document.querySelector('[data-ledger="open"]'));assert.ok(document.querySelector('[data-accounting="reconciliations"]'));assert.ok(document.querySelector('[data-v6="report"]'));assert.equal(document.querySelector('[data-v6="rows"]'),null);
 open('Overview');assert.ok(document.querySelector('[data-v6="project"]'));assert.ok(document.querySelector('[data-v6="preview"]'));assert.ok(document.querySelector('[data-v6="schedule-cancel"]'),'End recurrence is in Overview for a leader');assert.match($('#content').innerHTML,/How recurring work is scheduled/);
 assert.match($('#content').innerHTML,/class="project-stats"/,'the figures are in Overview');
 open('Tax & Returns');assert.ok(document.querySelector('[data-context-view="tax"]'));
 open('Activity');assert.ok(document.querySelector('[data-chat-project]'));assert.ok($('#wnPanel'));
 open('Tasks');assert.ok(document.querySelector('[data-filter="Completed"]'));
});
test('the tabs follow the service and what the person may open, and earlier tab links still open the right tab',()=>{
 assert.deepEqual(projectTabsFor({service_code:'AUD-STAT'}),['Overview','Tasks','Documents','Accounting','Audit','Activity']);
 assert.deepEqual(projectTabsFor({service_code:'ACC-BOOK'}),['Overview','Tasks','Documents','Accounting','Activity']);
 assert.deepEqual(projectTabsFor({service_code:'TAX-COMP'},area=>area!=='tax'),['Overview','Tasks','Documents','Accounting','Activity']);
 const m=mount('MANAGER');
 for(const [before,now] of Object.entries({Schedule:'Overview',Imports:'Documents','Accounting & tax':'Accounting','Reports & team':'Accounting','Client notes & access':'Activity',Audit:'Tasks',Unknown:'Tasks'})){
  m.ui.setState({tabProject:'p1',projectTab:before});m.ctx.render();
  assert.equal(document.querySelector('.pcl-tab.on').dataset.tab,now,before);assert.equal(m.ui.getState().projectTab,now,'the address then names the new tab');
 }
 m.data.projects[0].service_code='AUD-STAT';m.ui.setState({projectTab:'Audit'});m.ctx.render();
 assert.equal($('#projectPane a').getAttribute('href'),'#audit=p1&returnTo=project%3Dp1');
});
test('Interns see their own task list but no project tabs, including bookmarked tabs; Supervisors retain all six',()=>{
 const m=mount('INTERN');
 assert.equal($('#content h2').textContent,'My assigned tasks');
 assert.deepEqual([...document.querySelectorAll('[data-task-row]')].map(b=>b.dataset.taskRow),['t-intern']);
 assert.ok(document.querySelector('[data-task="t-intern"]'));
 assert.equal(document.querySelectorAll('[data-v6="project-tab"]').length,0);
 assert.doesNotMatch($('#content').textContent,/UAT Fictional Test Ltd|Turnover tax|VAT ·|PAYE ·/);
 assert.deepEqual(m.calls,[],'task-only view must not request a parent project');
 for(const tab of ['Overview','Tasks','Documents','Accounting','Tax & Returns','Activity','Schedule','Imports']){
  m.ui.setState({selected:'p1',tabProject:'p1',projectTab:tab});
  m.ctx.render();
  assert.equal($('#content h2').textContent,'Project workspace unavailable');
  assert.equal(document.querySelectorAll('[data-v6="project-tab"]').length,0);
  assert.doesNotMatch($('#content').textContent,/UAT Fictional Test Ltd|Turnover tax/);
 }
 assert.deepEqual(m.calls,[],'bookmarked project tabs must not request project records');
 m.ui.selectProject('');m.ctx.render();
 assert.equal($('#content h2').textContent,'My assigned tasks');
 mount('SUPERVISOR');assert.equal(document.querySelectorAll('[data-v6="project-tab"]').length,6);
});
test('Intern direct project links are denied immediately for both known and foreign IDs',async()=>{
 for(const id of ['p1','out-of-scope']){
  const {calls}=mount('INTERN',{initialProject:id,request(){throw Error('No project request is allowed');}});
  assert.equal($('#content h2').textContent,'Project workspace unavailable');
  assert.equal($('#content [data-view="projects"]').textContent,'Back to assigned tasks');
  assert.equal($('#content [name=project]'),null);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[]);
 }
});
test('Intern task detail ignores stale parent projects and foreign task/document rows',()=>{
 const {data,ctx}=mount('INTERN');
 data.documents=[
  {document_id:'own',task_id:'t-intern',project_id:'p1',category:'Working Papers',file_name:'Fictional own evidence.txt',version:1},
  {document_id:'other',task_id:'t-late',project_id:'p1',category:'Working Papers',file_name:'Foreign evidence.txt',version:1},
  {document_id:'restricted',task_id:'t-intern',project_id:'p1',category:'Import Sources',file_name:'Restricted source.csv',version:1}
 ];
 data.timesheets=[];data.task_events=[];data.suite={};
 const detail=taskWorkspace({...ctx,data,taskId:'t-intern'});
 assert.match(detail,/Fictional assigned task/);
 assert.match(detail,/Fictional own evidence.txt/);
 assert.doesNotMatch(detail,/Foreign evidence.txt|Restricted source.csv|data-open-project|UAT Fictional Test Ltd|Project working papers/);
 const foreign=taskWorkspace({...ctx,data,taskId:'t-late'});
 assert.match(foreign,/Task workspace unavailable/);
 assert.doesNotMatch(foreign,/Turnover tax/);
});
test('switching to another project goes back to the Tasks tab (state is kept in the page module, reset per project)',()=>{
 const src=fs.readFileSync(new URL('../staff-workspace-v6.mjs',import.meta.url),'utf8');
 assert.match(src,/if\(selected!==tabProject\)\{tabProject=selected;projectTab='Tasks';\}/);
});
