import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceSections,workspaceReadSection,workspaceReadBatch,sectionAllowed,financeSectionPayload,sectionSuitePayload,FINANCE_KEYS} from '../supabase/functions/staff-workspace-v12/workspace-section-data.mjs';
import {applySectionData,applySectionBatch,sectionsForView,clientProfileReadPlan,mergeSectionData,needsFinanceData,sameWorkspaceRelease,sectionFresh,sectionsAffectedByMutation} from '../staff-section-data.mjs';
import {retryWorkspaceRead} from '../staff-workspace-read-policy.mjs';
import {rightsForRequest} from '../supabase/functions/staff-workspace-v12/staff-action-rights.mjs';
import {defaultStaffAreas} from '../staff-access-control.mjs';

test('section selection is explicit and rejects unknown or malformed data',()=>{
 assert.equal(workspaceSections(undefined),null);
 assert.deepEqual([...workspaceSections([])],[]);
 assert.deepEqual([...workspaceSections(['client_proposals','client_proposals'])],['client_proposals']);
 for(const value of [null,'finance_registers',['arbitrary'],[{}]])assert.throws(()=>workspaceSections(value));
 for(const value of [null,undefined,['work_history'],'__proto__','constructor','unknown'])assert.throws(()=>workspaceReadSection(value));
 assert.equal(workspaceReadSection('work_history'),'work_history');
});
test('five roles retain area checks and restrictions',()=>{
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']){
  const areas=defaultStaffAreas(role);
  assert.equal(sectionAllowed('finance_registers',role,areas),['PARTNER','MANAGER'].includes(role));
  assert.equal(sectionAllowed('client_proposals',role,areas),role!=='INTERN');
  assert.equal(sectionAllowed('client_proposals',role,areas,['client.view']),false);
  assert.equal(sectionAllowed('work_history',role,areas),true);
  assert.equal(sectionAllowed('lead_registers',role,areas),role!=='INTERN');
  assert.equal(sectionAllowed('people_registers',role,areas),true);
  assert.equal(sectionAllowed('people_registers',role,areas.filter(a=>a!=='time_hr')),false);
  assert.equal(sectionAllowed('document_history',role,areas.filter(a=>a!=='projects')),false);
 }
 assert.equal(sectionAllowed('finance_registers','MANAGER',[]),false);
});
const snapshot=()=>({me:{staff_id:'S1',category_code:'MANAGER',allowed_areas:['billing_wip','projects'],restricted_rights:['receipt.view']},firms:[{firm_id:'F1'},{firm_id:'F2'}],suite:{contacts:['existing']},workspace_sections:[],workspace_modules:[]});
const context={staff_id:'S1',category_code:'MANAGER',allowed_areas:['projects','billing_wip'],restricted_rights:['receipt.view'],firm_ids:['F2','F1']};
test('only explicit section data merges; wrong actor, changed grants or scope and incomplete payload fail closed',()=>{
 const s=snapshot(),suite=financeSectionPayload({invoices:[{invoice_id:'fictional'}],contacts:['not part of finance']});
 assert.deepEqual(Object.keys(suite),FINANCE_KEYS);
 for(const override of [{staff_id:'S2'},{category_code:'ASSISTANT'},{firm_ids:['F3']},{allowed_areas:['projects']},{restricted_rights:[]},{suite:{invoices:[]}}]){
  const before=structuredClone(s);
  assert.throws(()=>applySectionData(s,{...context,section:'finance_registers',suite,...override},'finance_registers'));
  assert.deepEqual(s,before);
 }
 applySectionData(s,{...context,section:'finance_registers',suite:{...suite,contacts:['not accepted']}},'finance_registers');
 assert.deepEqual(s.suite.contacts,['existing']);
 assert.deepEqual(s.workspace_sections,['finance_registers']);
 assert.deepEqual(s.suite.payments,[]);
 applySectionData(s,{...context,section:'work_history',history:{work_periods:[],work_period_tasks:[],task_events:[],workbook_batches:['not accepted']}},'work_history');
 assert.deepEqual(s.workspace_modules,['work_history']);assert.equal(s.workbook_batches,undefined);
});
test('route requests are explicit, and only safe reads retry',async()=>{
 assert.deepEqual(sectionsForView('home'),['tax_registers','document_register','timesheet_register','task_detail_register','client_status_register']);
 assert.deepEqual(sectionsForView('clients'),['document_register','client_status_register','contact_register']);
 assert.deepEqual(sectionsForView('finance'),['finance_registers']);
 assert.deepEqual(sectionsForView('tax'),['tax_registers','task_detail_register']);
 assert.deepEqual(sectionsForView('time'),['people_registers','timesheet_register','task_detail_register']);
 assert.deepEqual(sectionsForView('communications').includes('task_detail_register'),false,'Communications does not wait for task procedures');
 assert.deepEqual(sectionsForView('audit').includes('task_detail_register'),false);
 assert.deepEqual(sectionsForView('leads'),['lead_registers']);
 assert.deepEqual(mergeSectionData(['client_proposals'],['finance_registers']),['finance_registers','client_proposals']);
 assert.ok(needsFinanceData('invoice-edit'));
 let attempts=0;
 assert.equal(await retryWorkspaceRead({action:'workspace_section'},()=>{if(!attempts++)throw Object.assign(Error('temporary'),{status:503});return 'ok';},{delay:async()=>{}}),'ok');
 assert.equal(attempts,2);
 attempts=0;
 await assert.rejects(retryWorkspaceRead({action:'invoice_save'},()=>{attempts++;throw Object.assign(Error('temporary'),{status:503});},{delay:async()=>{}}));
 assert.equal(attempts,1);
});

test('section cache expires and release identity mismatches fail closed',()=>{
 const commit='a'.repeat(40),build='example';
 assert.equal(sameWorkspaceRelease({commit,build},commit,build),true);
 assert.equal(sameWorkspaceRelease({commit:'b'.repeat(40),build},commit,build),false);
 assert.equal(sameWorkspaceRelease({commit,build:'outdated'},commit,build),false);
 assert.equal(sectionFresh(1,300000),true);
 assert.equal(sectionFresh(1,300001),false);
 assert.equal(sectionFresh(undefined),false);
});

test('lead and people responses remain disjoint from finance, clients and each other',()=>{
 const s=snapshot();
 const people=sectionSuitePayload('people_registers',{attendance:[{staff_id:'S1'}],leads:[{lead_id:'L1'}],invoices:[{}]});
 assert.deepEqual(Object.keys(people),['leave','attendance','credentials','reviews']);
 applySectionData(s,{...context,section:'people_registers',suite:people},'people_registers');
 assert.deepEqual(s.suite.attendance,[{staff_id:'S1'}]);
 assert.equal(s.suite.leads,undefined);
 assert.equal(s.suite.invoices,undefined);
 const leads=sectionSuitePayload('lead_registers',{leads:[{lead_id:'fictional'}],attendance:[{}]});
 applySectionData(s,{...context,section:'lead_registers',suite:leads},'lead_registers');
 assert.deepEqual(s.suite.leads,[{lead_id:'fictional'}]);
 assert.deepEqual(s.suite.attendance,[{staff_id:'S1'}]);
});

test('new count endpoints inherit the exact existing Messenger and Client Inbox view rights',()=>{
 assert.deepEqual(rightsForRequest({action:'discussion_badge'},'communications'),rightsForRequest({action:'discussion_list'},'communications'));
 assert.deepEqual(rightsForRequest({action:'social_badge'},'communications'),rightsForRequest({action:'social_list'},'communications'));
});

test('new core and suite groups merge only whitelisted records',()=>{
 const s=snapshot();
 applySectionData(s,{...context,section:'document_register',core:{documents:[{document_id:'fictional'}],timesheets:[{}]}},'document_register');
 assert.equal(s.documents.length,1);assert.equal(s.timesheets,undefined);
 applySectionData(s,{...context,section:'communications_registers',suite:{communications:[],tickets:[],invoices:[{}]}},'communications_registers');
 assert.equal(s.suite.invoices,undefined);
 assert.deepEqual(sectionsForView('staff'),['staff_firm_register']);
 assert.equal(sectionAllowed('document_register','MANAGER',['billing_wip']),false);
 assert.equal(sectionAllowed('timesheet_register','INTERN',['projects']),false);
 assert.equal(sectionAllowed('staff_firm_register','INTERN',['time_hr']),false);
 assert.equal(sectionAllowed('tax_registers','SUPERVISOR',['projects']),true);
});

test('confirmed record writes invalidate dependent register freshness, not unrelated data',()=>{
 assert.deepEqual(sectionsAffectedByMutation('invoice_save'),['finance_registers']);
 for(const action of ['invoice_check','invoice_reset_to_draft','invoice_void','invoice_write_off','invoice_narration','credit_note_narration','credit_note_return','credit_note_void']){
  assert.deepEqual(sectionsAffectedByMutation(action),['finance_registers']);
 }
 assert.deepEqual(sectionsAffectedByMutation('ledger_period_create'),['work_history','tax_registers','client_status_register']);
 assert.ok(sectionsAffectedByMutation('staff_access_save').includes('kyc_detail_register'));
 assert.ok(sectionsAffectedByMutation('task_status_set').includes('task_detail_register'));
 assert.ok(sectionsAffectedByMutation('procedure_submit').includes('task_detail_register'));
 assert.ok(sectionsAffectedByMutation('timesheet_save').includes('task_detail_register'),'logged hours follow timesheets');
 for(const action of ['workspace','workspace_context','client_register_page','discussion_badge','presence_heartbeat'])assert.deepEqual(sectionsAffectedByMutation(action),[]);
});


test('a navigation batch rejects duplicate, malformed or unrecognized groups',()=>{
 assert.deepEqual(workspaceReadBatch(['work_history','tax_registers']),['work_history','tax_registers']);
 for(const malformed of [[],null,'work_history',['__proto__'],['work_history','work_history'],[{}]])assert.throws(()=>workspaceReadBatch(malformed));
});
test('batch applies only the validated groups and cannot partially mutate on an invalid scope',()=>{
 const s=snapshot(),keys=['finance_registers','work_history'];
 const finance={...context,section:keys[0],suite:financeSectionPayload({invoices:[{invoice_id:'fictional'}]})};
 const history={...context,section:keys[1],history:{work_periods:[],work_period_tasks:[],task_events:[]}};
 const response={...context,sections:[finance,history]};
 for(const invalid of [{...response,sections:[finance,{...history,staff_id:'other'}]},{...response,sections:[finance,finance]},{...response,sections:[finance]},{...response,firm_ids:['different']}]) {
  const original=JSON.stringify(s);assert.throws(()=>applySectionBatch(s,invalid,keys));assert.equal(JSON.stringify(s),original);
 }
 applySectionBatch(s,response,keys);
 assert.deepEqual(s.workspace_sections,['finance_registers']);
 assert.deepEqual(s.workspace_modules,['work_history']);
 assert.deepEqual(s.suite.contacts,['existing']);
 assert.equal(s.suite.invoices[0].invoice_id,'fictional');
});

test('profile tab reads defer unrelated communications, tax cases and history',()=>{
 const overview=clientProfileReadPlan('overview');
 assert.deepEqual(overview.groups,['client_status_register']);
 assert.deepEqual(clientProfileReadPlan('contacts').groups,['contact_register','kyc_detail_register']);
 assert.ok(clientProfileReadPlan('documents').groups.includes('document_register'));assert.ok(!overview.groups.includes('communications_registers'));assert.ok(!overview.groups.includes('tax_registers'));assert.equal(overview.workHistory,false);
 const activity=clientProfileReadPlan('activity');assert.ok(activity.groups.includes('communications_registers'));assert.equal(activity.workHistory,false);assert.equal(clientProfileReadPlan('projects').workHistory,true);
 for(const tab of ['setup','tax'])assert.equal(clientProfileReadPlan(tab).workHistory,false);
 for(const tab of ['tax','setup','projects'])assert.ok(clientProfileReadPlan(tab).groups.includes('tax_registers'));
});


test('non-leader client overview uses scoped identity and on-demand glance, not the role-wide status register',()=>{
 for(const role of ['SUPERVISOR','ASSISTANT','INTERN'])for(const tab of ['overview','glance'])
  assert.deepEqual(clientProfileReadPlan(tab,role),{groups:[],workHistory:false});
 for(const role of ['PARTNER','MANAGER',null])assert.deepEqual(clientProfileReadPlan('overview',role).groups,['client_status_register']);
 for(const tab of ['tax','setup','contacts','documents','activity','projects'])
  assert.deepEqual(clientProfileReadPlan(tab,'SUPERVISOR'),clientProfileReadPlan(tab),'unrelated tab plan unchanged');
});
test('only Partner and Manager may defer task procedures and logged hours',async()=>{
 const server=await import('../supabase/functions/staff-workspace-v12/workspace-section-data.mjs');
 const areas=['projects','clients'];
 for(const role of ['PARTNER','MANAGER'])assert.equal(server.sectionAllowed('task_detail_register',role,areas,[]),true,role);
 for(const role of ['SUPERVISOR','ASSISTANT','INTERN'])assert.equal(server.sectionAllowed('task_detail_register',role,areas,[]),false,role+' scope depends on procedures');
 assert.equal(server.sectionAllowed('task_detail_register','MANAGER',['clients'],[]),false,'needs Projects');
 assert.equal(server.sectionAllowed('task_detail_register','MANAGER',areas,['task.view']),false,'needs task.view');
 assert.deepEqual(server.SECTION_DATA,(await import('../staff-section-data.mjs')).SECTION_DATA,'browser and server lists match');
 assert.deepEqual(server.CORE_DATA.task_detail_register,['task_procedures','task_hours']);
});
