import test from 'node:test';import assert from 'node:assert/strict';
const A=await import('../staff-work-groups.mjs'),B=await import('../supabase/functions/staff-workspace-v12/work-groups.mjs'),N=await import('../staff-nav.mjs'),L=await import('../staff-list-controls.mjs'),T=await import('../staff-project-template.mjs'),{createProjectRegister}=await import('../staff-project-register.mjs'),F=await import('../staff-section-front.mjs');
const esc=v=>String(v??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
test('the five entries: same list on page and server, own icon each, and a link that opens the register already narrowed',()=>{
 assert.deepEqual(A.WORK_GROUPS,B.WORK_GROUPS);
 const e=N.workEntries({category_code:'ASSISTANT'});assert.deepEqual(e.map(x=>x.title),['Accounting & Reporting','Client Payroll','Advisory & Consulting','Corporate Compliance','Specialist Services']);
 const icons=[...e.map(x=>x.icon),...N.WORKSPACE_AREAS.map(x=>x.icon)];assert.equal(new Set(icons).size,icons.length,'no two entries share an icon');
 assert.deepEqual(N.workEntries({category_code:'INTERN'}),[]);assert.deepEqual(N.workEntries({category_code:'PARTNER'},()=>false),[]);
 for(const x of e){const q=new URLSearchParams(x.href.slice(1));assert.equal(q.get('view'),'projects');assert.equal(q.get('tab'),'projects');assert.equal(L.workFromAddress('projects',q.get('list')).work,x.work);}
 assert.match(F.sectionFront('audit',{title:'Audit',esc,role:'MANAGER'}),/list=projects%7Cwork%3Aaudit|work%3Aaudit/);
});
test('the register follows the address: an area narrows the services, a plain address lists everything again',()=>{
 let asked;const r=createProjectRegister({esc,request:async p=>{asked=p;return {items:[],total:0,offset:0,as_at:'2027-01-01T00:00:00Z',services:[{service_code:'ACC-PAY',service_name:'Payroll service'},{service_code:'TAX-COMP',service_name:'Tax service'}]};},render(){},today:()=>'2027-01-01',snapshot:()=>1,person:()=>'p',document:null});
 r.fromAddress('projects|work:payroll');assert.equal(r.work().title,'Client Payroll');r.view();assert.equal(asked.work,'payroll');
 r.fromAddress('');assert.equal(r.work(),null);r.view();assert.equal(asked.work,undefined);r.fromAddress('projects|work:made-up');assert.equal(r.work(),null);r.view();assert.equal(asked.work,undefined);
});
test('the New project form offers the closest approved template first and says when there is none',()=>{
 const t=(id,n,services,version=1)=>({template_id:id,name:n,version,services:services.map(s=>({service_code:s}))}),all=[t('g','General advisory',['ADV-PLAN','ADV-GOV']),t('o','Planning',['ADV-PLAN'])];
 assert.deepEqual(T.packOptions(all,'ADV-PLAN').map(x=>x[0]),['template:o','template:g','General','Tax Compilation']);assert.deepEqual(T.packOptions(null,'ADV-PLAN').map(x=>x[0]),['General','Tax Compilation']);
 assert.equal(T.templateId('template:o'),'o');assert.equal(T.templateId('General'),'');
 const html=T.planHtml({problems:[],warnings:[],skipped:[{task_name:'VAT',reason:'not registered'}],template:{name:'<P>',version:2},create:[{task_name:'File <it>',recurrence:'Once',due_on:'2027-02-01',date_type:'Statutory deadline'}]},{esc,shortDate:x=>x});
 assert.match(html,/1 task<\/b>/);assert.match(html,/statutory deadline/);assert.doesNotMatch(html,/<it>|<P>/);assert.match(T.planHtml({problems:['No firm']},{esc}),/Fix before saving/);
});
