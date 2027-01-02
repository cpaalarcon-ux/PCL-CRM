import {lettersCard} from './staff-letters-card.mjs';
import {checklistView,handoverFields,handoverPayload,receiptButtons,receiptRow,receiptWords,who} from './staff-handover.mjs';
import {nameAndNumber} from './staff-numbers.mjs';
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
import {modeSwitch,loadMode,saveMode,normalizeMode,groupColumns,kanban} from './staff-items-view.mjs?v=20261107-annualpack-v3';
import {createListKit} from './staff-list-controls.mjs?v=1';
import {templateId,templatesFor,packOptions,templateValue,planHtml,noTemplateText} from './staff-project-template.mjs';
import {createProjectRegister,projectFinancialYear,isCurrentYear} from './staff-project-register.mjs?v=20270501-r3';
import {createPeriodPackUI} from './staff-period-packs.mjs?v=20261115-packs-v1';
import {payrollButtons} from './staff-client-payroll.mjs?v=20261230-v1';
import {createPeriodImportUI} from './staff-period-imports.mjs?v=20261118-months-v1&rev=20261119-nav&template=2&sole=1&typed=1&letters=1&pf=1';
import {createWithholdingUI} from './staff-withholding.mjs?v=20261116-whtvat-v1&rev=20270310-inherit&pf=1';
import {createCreditAgeingUI} from './staff-credit-ageing.mjs?v=20261107-annualpack-v3&credit-upload=1&pf=1';
import {createStandardPurchaseImportUI} from './staff-standard-purchases.mjs?v=20261119-alias-v1&rev=20261119-legal&transaction-import=1&approved-purchase-map=1&itax-purchases=1&etims-compare=1&activity-defaults=1&check=1&month=20270410';
import {createImportControlUI} from './staff-import-control.mjs?v=20270410-v1';
import {createExceptionRegisterUI} from './staff-exception-register.mjs?v=20270411-v1';
import {createMonthMatrixUI} from './staff-month-matrix.mjs?v=20270411-v2';
import {createPurchaseLedgerUI} from './staff-purchase-ledgers.mjs?v=20261027-aligned&credit-link=1';
import {createAccountingUI} from './staff-accounting.mjs?v=20261119-drafts2-v1&rev=20261119-2905&item-search=20261214&bulk=20261122-v1&transaction-import=1&approved-purchase-map=1&credit-vat=1&prior-period=5&credit-note-review=1&activity-defaults=1&firm=20270410&pf=1&firstuse=1';

import {createLedgerUI} from './staff-ledger.mjs?v=20261119-drafts2-v1&access=20261119-2906&carry=1&opening-tb-update-ref=20261203&opening-tb-preview=2&oci=1&refs=1&tps=2&yc=1&rv=1&rc=1&self-approval=1&stock=1&pf=1&kl=1&fy=1&gates=1';
import {applyFields} from './staff-drafts.mjs?v=20261119-drafts2-v1';
import {scheduleChecks,verifiedClientTaxProfile} from './staff-client-obligations.mjs?v=20261103-obligation-facts&monthly-tax=1';
import {mountObligationCheck,pendingTaxMonthsHtml} from './staff-obligation-check.mjs?v=20261214-monthly-tax';
import {currentReportingMonth,nextReportingMonthStart} from './staff-reporting-calendar.mjs?v=20261102-reporting-calendar-v1';
import {panelHtml as wnPanelHtml,notesFormHtml,STATUSES as WN_STATUSES,HELD_BY as WN_HELD} from './staff-working-notes.mjs?v=20261224-wn-v1';
const PROJECT_HELP={title:'How a project page works',steps:['Overview shows the figures, the team and the schedule, which sets the recurring tasks released and when.','Tasks lists the work of this engagement by period, newest first.','Documents holds the files and imports. Accounting opens the ledgers and the project report.','Tax & Returns or Audit shows when the engagement has that work. Activity holds the client notes and the discussion.'],note:'A Draft project releases no tasks until its checks are complete.'};
// The tabs of a project page (30 Dec 2026). A link or bookmark that names an earlier tab opens the one that holds the same buttons now.
export const EARLIER_PROJECT_TABS=Object.freeze({Schedule:'Overview',Imports:'Documents','Accounting & tax':'Accounting','Reports & team':'Accounting','Client notes & access':'Activity'});
export const projectTabsFor=(project,canOpen=()=>true)=>['Overview','Tasks','Documents','Accounting',
 ...(String(project?.service_code||'').startsWith('TAX-')&&canOpen('tax')?['Tax & Returns']:[]),...(String(project?.service_code||'').startsWith('AUD-')&&canOpen('audit')?['Audit']:[]),'Activity'];
export function createWorkspaceUI(ctx){
 const canOpen=area=>ctx.canOpen?ctx.canOpen(area):true;
 const purchaseLedgers=createPurchaseLedgerUI(ctx);const periodImports=createPeriodImportUI(ctx);const withholding=createWithholdingUI(ctx);const creditAgeing=createCreditAgeingUI(ctx);const standardPurchaseImport=createStandardPurchaseImportUI(ctx);createImportControlUI(ctx);createExceptionRegisterUI(ctx);createMonthMatrixUI(ctx);
 const accounting=createAccountingUI(ctx);const packs=createPeriodPackUI(ctx);
 const ledger=createLedgerUI(ctx,{onPayrollImport:projectId=>periodImports.newImport(projectId,{kind:'Payroll'})});
 const {$,esc,field,select,form,modal,request,load,notice,shortDate,badge,taskRows,projectName,staffName,clientName,firmName,today,empty}=ctx;
 const d=()=>ctx.data(),editor=()=>['PARTNER','MANAGER','SUPERVISOR'].includes(d().me.category_code),leader=()=>['PARTNER','MANAGER'].includes(d().me.category_code);
 let itemsView=loadMode(globalThis.localStorage),selected='',selectedPeriod='',projectsView='register',taskFilter='All',projectTab='Tasks',tabProject='',workSearch='',workFirm='',workShow='open',workYear='',workHub={key:'',items:[],snapshot_at:'',cursor:null,has_more:false,loaded:false,busy:false,error:'',serial:0},projectDetailsLoaded=new Set(),projectDetailsPending=new Map(),projectDetailsErrors=new Map(),projectNeedsDetail=new Set(),detailEpoch=0,cachedData=null,timeFilter='My time',week='',importPage=0;
 // Activity tab: optional working notes and KRA portal status. One request per project; the result is kept so a redraw does not blank the tab.
 const wn={pid:'',data:null,pending:'',failed:''};
 async function loadWn(){
  const pid=selected,workspace=d();
  if(!pid||wn.pending===pid||wn.pid===pid||wn.failed===pid)return;
  wn.pending=pid;
  try{
   const r=await request({action:'working_notes_read',project_id:pid});
   if(d()!==workspace||selected!==pid)return;
   wn.pid=pid;wn.data=r;
   if(projectTab==='Activity')ctx.render();
  }catch(err){
   if(d()===workspace&&selected===pid&&projectTab==='Activity'){
    wn.failed=pid;notice(err.message||'The client notes could not be loaded.',true);ctx.render();
   }
  }finally{if(wn.pending===pid)wn.pending='';}
 }
 const wnDone=out=>{wn.pid=selected;wn.failed='';wn.data=out;ctx.render();};
 function wnEdit(){
  const pid=selected;
  modal('Client working notes',form(notesFormHtml(wn.data?.current,{esc}),'Save notes'),f=>request({action:'working_notes_save',project_id:pid,sections:Object.fromEntries(['business','people','records','risks','other'].map(k=>[k,f.get(k)])),change_note:f.get('change_note')}),out=>wnDone(out),{refreshWorkspace:false,successMessage:'Saved.'});
 }
 function wnAccess(portal){
  const pid=selected,cur=(wn.data?.access||[]).find(r=>r.portal===portal)||{};
  modal('KRA portal access · '+portal,form(`<input type="hidden" name="portal" value="${esc(portal)}">`+select('status','Status *',WN_STATUSES,cur.status||'Not checked')+select('held_by','Login held by *',WN_HELD,cur.held_by||'Not known')+field('checked_on','Last checked',(cur.checked_on||wn.data?.today||'').slice(0,10),'date')+field('next_check_on','Next check',(cur.next_check_on||'').slice(0,10),'date')+`<label class="full">Note (for example where the login is held)<input name="note" maxlength="300" value="${esc(cur.note||'')}"></label><p class="muted full"><b>Never type a password or code here.</b> Only the status is kept.</p>`,'Save status'),f=>request({action:'access_status_save',project_id:pid,portal:f.get('portal'),status:f.get('status'),held_by:f.get('held_by'),checked_on:f.get('checked_on'),next_check_on:f.get('next_check_on'),note:f.get('note')}),out=>wnDone(out),{refreshWorkspace:false,successMessage:'Saved.'});
 }
 const register=createProjectRegister({esc,request,render:()=>{if(!selected)ctx.render();},firm:()=>ctx.firm(),firms:()=>d().firms||[],staffName:id=>id?staffName(id):'',shortDate,badge,today,snapshot:()=>d(),people:()=>[...new Map((d().candidates||[]).map(s=>[s.staff_id,{staff_id:s.staff_id,label:staffName(s.staff_id)}])).values()].filter(x=>x.label).sort((a,b)=>a.label.localeCompare(b.label)),person:()=>d().me.staff_id,modal,form,notice,readListLocation:ctx.readListLocation,saveListLocation:ctx.saveListLocation,document});
 const stripTask=name=>String(name).replace(/ · \d{4}-W\d{2}.*$| · \d{4}-\d{2}-\d{2}$/,'');
 const schedule=id=>d().schedules.find(s=>s.project_id===id);
 const candidates=firm=>d().candidates.filter(s=>s.firm_id===firm);
 // The name in a record, or one name and the staff number when the person is on this list of staff.
 const opts=(items,value,blank='Choose…')=>`<option value="">${esc(blank)}</option>`+items.map(([v,l])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(l)}</option>`).join('');
  function syncProjectCaches(){
   if(cachedData===d())return;
   cachedData=d();detailEpoch++;projectDetailsLoaded.clear();projectDetailsPending.clear();projectDetailsErrors.clear();projectNeedsDetail.clear();
   workHub={key:'',items:[],snapshot_at:'',cursor:null,has_more:false,loaded:false,busy:false,error:'',serial:workHub.serial+1};
  }
  function mergeRows(key,idKey,rows){
   const map=new Map((d()[key]||[]).map(row=>[row[idKey],row]));
   for(const row of rows||[]){const prior=map.get(row[idKey])||{};map.set(row[idKey],{...prior,...row});}
   d()[key]=[...map.values()];
  }
  function mergeProjectHubItems(items){
   const projects=[],schedules=[];
   for(const item of items||[]){
    const {schedule:sc,periods,open_count,overdue_count,next_due,handlers,stages,sort_name,company_name,firm_code,...project}=item;
    if(!(d().projects||[]).some(x=>x.project_id===item.project_id)||!(d().work_periods||[]).some(w=>w.project_id===item.project_id))projectNeedsDetail.add(item.project_id);
    projects.push(project);
    const client=(d().clients||[]).find(x=>x.client_id===item.client_id);
    if(client){if(client.company_name!==company_name)client.company_name=company_name;}
    else d().clients=[...(d().clients||[]),{client_id:item.client_id,company_name,details_visible:false}];
    const firmRow=(d().firms||[]).find(x=>x.firm_id===item.handling_firm_id);
    if(firmRow){if(firm_code)firmRow.firm_code=firm_code;}
    else d().firms=[...(d().firms||[]),{firm_id:item.handling_firm_id,firm_code:firm_code||''}];
    if(sc)schedules.push(sc);
    else d().schedules=(d().schedules||[]).filter(x=>x.project_id!==item.project_id);
   }
   mergeRows('projects','project_id',projects);mergeRows('schedules','project_id',schedules);
  }
  function mergeProjectDetail(result){
   const pid=result.project.project_id,oldTasks=(d().tasks||[]).filter(t=>t.project_id===pid),oldTaskIds=new Set(oldTasks.map(t=>t.task_id)),oldPeriodIds=new Set((d().work_periods||[]).filter(w=>w.project_id===pid).map(w=>w.work_period_id)),freshTaskIds=new Set((result.tasks||[]).map(t=>t.task_id)),allTaskIds=new Set([...oldTaskIds,...freshTaskIds]),allPeriodIds=new Set([...oldPeriodIds,...(result.work_periods||[]).map(w=>w.work_period_id)]);
   mergeRows('projects','project_id',[result.project]);
   const currentClient=(d().clients||[]).find(c=>c.client_id===result.client.client_id)||{};
   mergeRows('clients','client_id',[{...currentClient,client_id:result.client.client_id,company_name:result.client.company_name,year_end_month:result.client.year_end_month,year_end_day:result.client.year_end_day,opening_balance_status:result.client.opening_balance_status,details_visible:currentClient.details_visible===true}]);
   if(result.firm)mergeRows('firms','firm_id',[result.firm]);
   d().schedules=(d().schedules||[]).filter(x=>x.project_id!==pid);if(result.schedule)d().schedules.push(result.schedule);
   d().work_periods=(d().work_periods||[]).filter(x=>x.project_id!==pid).concat(result.work_periods||[]);
   d().tasks=(d().tasks||[]).filter(t=>t.project_id!==pid).concat(result.tasks||[]);
   d().task_procedures=(d().task_procedures||[]).filter(x=>x.project_id!==pid&&!oldTaskIds.has(x.task_id)).concat(result.task_procedures||[]);
   d().work_period_tasks=(d().work_period_tasks||[]).filter(x=>!allPeriodIds.has(x.work_period_id)&&!allTaskIds.has(x.task_id)).concat(result.work_period_tasks||[]);
   d().task_events=(d().task_events||[]).filter(x=>!allTaskIds.has(x.task_id)).concat(result.task_events||[]);
  }
  const projectDetailStatus=pid=>{const error=projectDetailsErrors.get(pid);return error?`<p class='info'>${esc(error.message)} <button type='button' data-v6='project-detail-retry'>Retry</button></p>`:`<p class='muted'>Loading all authorised project tasks…</p>`;};
  async function ensureProjectDetail(pid){
   if(d().me.category_code==='INTERN')return;
   if(!pid||projectDetailsLoaded.has(pid)||projectDetailsPending.has(pid))return;
   const epoch=detailEpoch,token={};projectDetailsPending.set(pid,token);projectDetailsErrors.delete(pid);
   try{
    const result=await request({action:'project_detail_read',project_id:pid});
    if(epoch!==detailEpoch||projectDetailsPending.get(pid)!==token)return;
    mergeProjectDetail(result);projectNeedsDetail.delete(pid);projectDetailsLoaded.add(pid);
   }catch(error){if(epoch===detailEpoch&&projectDetailsPending.get(pid)===token)projectDetailsErrors.set(pid,{message:error?.message||'Could not load the project record.',status:error?.status});}
   finally{if(epoch===detailEpoch&&projectDetailsPending.get(pid)===token){projectDetailsPending.delete(pid);ctx.render();}}
  }
  async function loadProjectHub(reset=false){
   if(d().me.category_code==='INTERN')return;
   const selectedFirm=ctx.firm()||workFirm||'',year=workYear||today().slice(0,4),key=JSON.stringify({firm:selectedFirm,search:workSearch.trim(),show:workShow,year});
   if(reset||workHub.key!==key){workHub={key,items:[],snapshot_at:'',cursor:null,has_more:false,loaded:false,busy:false,error:'',serial:workHub.serial+1};}
   if(workHub.busy||(!reset&&workHub.loaded&&!workHub.has_more))return;
   const serial=workHub.serial;workHub.busy=true;workHub.error='';
   try{
    const query={action:'project_hub_page',page_size:25,firm_id:selectedFirm||undefined,search:workSearch.trim(),show:workShow,year};
    if(!reset&&workHub.snapshot_at){query.snapshot_at=workHub.snapshot_at;if(workHub.cursor){query.after_overdue=workHub.cursor.overdue_count;query.after_name=workHub.cursor.sort_name;query.after_project_id=workHub.cursor.project_id;}}
    const page=await request(query);
    if(serial!==workHub.serial)return;
    workHub.snapshot_at=page.snapshot_at;workHub.cursor=page.next_cursor;workHub.has_more=!!page.has_more;workHub.loaded=true;
    {const seen=new Set(),merged=(reset?[]:workHub.items).concat(page.items||[]);workHub.items=merged.filter(x=>seen.has(x.project_id)?false:(seen.add(x.project_id),true));}
    mergeProjectHubItems(page.items||[]);
   }catch(error){if(serial===workHub.serial){workHub.loaded=true;workHub.error=error?.message||'Could not load projects.';}}
   finally{if(serial===workHub.serial){workHub.busy=false;ctx.render();}}
  }

 const dates=()=>{let date=new Date(today()+'T00:00:00Z');date.setUTCDate(date.getUTCDate()-((date.getUTCDay()+6)%7));return date.toISOString().slice(0,10);};
 const currentPeriodStart=(client={})=>currentReportingMonth(client,today()).starts_on;
 const monthEnd=value=>{if(!/^\d{4}-\d{2}$/.test(String(value||'')))return '';const [year,month]=value.split('-').map(Number);return new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);};
 const priorMonth=value=>{if(!value)return '';const date=new Date(`${String(value).slice(0,7)}-01T00:00:00Z`);date.setUTCMonth(date.getUTCMonth()-1);return date.toISOString().slice(0,7);};
 const scheduleEndFor=start=>{const d=new Date(`${start}T00:00:00Z`);d.setUTCFullYear(d.getUTCFullYear()+5);d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);};
 const clientFinancialPeriod=client=>{const value=today(),year=Number(value.slice(0,4)),month=Number(client?.year_end_month),day=Number(client?.year_end_day);if(!month||!day)return {start:value,end:scheduleEndFor(value)};const endFor=y=>{const last=new Date(Date.UTC(y,month,0)).getUTCDate();return `${y}-${String(month).padStart(2,'0')}-${String(Math.min(day,last)).padStart(2,'0')}`;};let end=endFor(year);if(end<value)end=endFor(year+1);const prior=endFor(Number(end.slice(0,4))-1),start=new Date(`${prior}T00:00:00Z`);start.setUTCDate(start.getUTCDate()+1);return {start:start.toISOString().slice(0,10),end};};
 const scheduleThrough=s=>{const start=String(s?.starts_on||today()).slice(0,10),end=String(s?.ends_on||'').slice(0,10);return !end||end===`${start.slice(0,4)}-12-31`?scheduleEndFor(start):end;};
 const scheduleEnded=s=>!!s?.ends_on&&String(s.ends_on).slice(0,10)<=today();
 function taskKanban(tasks){
  const stageOf=t=>{const w=d().task_procedures?.find(w=>w.task_id===t.task_id);return w&&w.profile!=='Supporting task'?w.stage:t.status;};
  const card=t=>{const due=t.due_at&&new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date(t.due_at)),late=due&&due<today();return `<a class="kanban-card${late?' late':''}" href="#task=${t.task_id}" data-open-task="${t.task_id}"><b>${esc(String(t.task_name).replace(/ · \d{4}-W\d{2}.*$| · \d{4}-\d{2}-\d{2}$/,''))}</b><small>${esc(staffName(t.assigned_to)||'Unassigned')} · Due ${esc(shortDate(t.due_at))}</small>${late?'<span class="pill-late">Overdue</span>':''}</a>`;};
  return kanban(groupColumns(tasks,stageOf,['Not started','Pending client documents','In progress','Pending supervisor review','Awaiting client approval','Ready to file','Filed - pending payment'],false),card,esc);
 }
 function projects(){
  if(d().me.category_code==='INTERN'){
   if(selected)return `<section class="card"><h2>Project workspace unavailable</h2><p>This project is unavailable to your account.</p><button type="button" data-view="projects">Back to assigned tasks</button></section>`;
   const own=(d().tasks||[]).filter(t=>t.assigned_to===d().me.staff_id);
   return `<section class="card"><h2>My assigned tasks</h2><p class="muted">Only tasks assigned to you are available; project, client and approval access is restricted.</p>${own.length?own.map(t=>`<div class="task" data-task-row="${esc(t.task_id)}"><button type="button" data-task="${esc(t.task_id)}">${esc(t.task_name)}</button> <span>${esc(t.status)}</span></div>`).join(''):'<p>No assigned tasks.</p>'}</section>`;
  }
  // Projects of a client that is not Active are on hold: they are left out here and read from the client's own page.
  const list=ctx.filtered().projects.filter(p=>!p.client_hold);
   syncProjectCaches();if(ctx.firm()&&workFirm&&workFirm!==ctx.firm())workFirm='';
   if(selected&&!projectDetailsLoaded.has(selected)&&!projectDetailsErrors.has(selected)){
    const known=(d().projects||[]).some(x=>x.project_id===selected);
    const needsDetail=projectNeedsDetail.has(selected)||!known||(d().tasks||[]).length>=1000||
     Array.isArray(d().workspace_modules)&&!d().workspace_modules.includes('work_history');
    if(needsDetail)void ensureProjectDetail(selected);else projectDetailsLoaded.add(selected);
   }
   const p=list.find(p=>p.project_id===selected)||d().projects.find(p=>p.project_id===selected);
   if(selected&&!p){
    const error=projectDetailsErrors.get(selected);
    const exit='<button type="button" data-view="projects">Back to projects</button>';
    if([403,404].includes(error?.status))return `<section class="card"><h2>Project workspace unavailable</h2><p>This project is unavailable to your account.</p>${exit}</section>`;
    return `<section class="card"><h2>${error?'Could not load project':'Loading project…'}</h2>${projectDetailStatus(selected)}${exit}</section>`;
   }
   const detailReady=!selected||projectDetailsLoaded.has(selected),s=p&&schedule(p.project_id),carryoverCount=p?ctx.filtered().tasks.filter(t=>t.project_id===p.project_id&&!['Completed','Cancelled'].includes(t.status)).length:0,periods=(d().work_periods||[]).filter(w=>list.some(p=>p.project_id===w.project_id));
   const current=periods.filter(w=>w.project_id===selected);if(selectedPeriod&&projectDetailsLoaded.has(selected)&&!current.some(w=>w.work_period_id===selectedPeriod))selectedPeriod='';
   const periodsForTask=new Map((d().work_period_tasks||[]).map(l=>[l.task_id,l.work_period_id]));
   const tasks=ctx.filtered().tasks.filter(t=>{
    const w=d().task_procedures?.find(w=>w.task_id===t.task_id),filed=w?.stage==='Filed - pending payment';
    const closed=['Completed','Cancelled'].includes(t.status);if(taskFilter==='Completed'?!closed:closed)return false;
    if(selected&&t.project_id!==selected||selectedPeriod&&periodsForTask.get(t.task_id)!==selectedPeriod)return false;
    if(taskFilter==='Completed')return true;
    if(taskFilter==='Payment follow-up')return filed;
    if(filed)return false;
    return taskFilter==='All'||taskFilter==='Overdue'&&!!t.due_at&&new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date(t.due_at))<today()||taskFilter==='My tasks'&&t.assigned_to===d().me.staff_id||taskFilter==='Catch-up uploads'&&t.template_key==='catchup-upload'||taskFilter==='Weekly'&&t.template_key?.startsWith('weekly-')||taskFilter==='Monthly'&&t.template_key?.startsWith('monthly-')||taskFilter==='Annually'&&t.template_key?.startsWith('annual-')||taskFilter===w?.stage;
   });
   const now=today(),years=[...new Set([...periods.map(w=>w.starts_on.slice(0,4)),now.slice(0,4),...(workYear?[workYear]:[])])].sort().reverse(),year=workYear||now.slice(0,4);
   const hubKey=JSON.stringify({firm:ctx.firm()||workFirm||'',search:workSearch.trim(),show:workShow,year});if(!selected&&projectsView==='periods'&&workHub.key!==hubKey)void loadProjectHub(true);
   const monthName=v=>new Intl.DateTimeFormat('en-GB',{month:'short',timeZone:'UTC'}).format(new Date(v.slice(0,10)+'T00:00:00Z'));
   const chipLabel=w=>w.period_kind==='Monthly'?monthName(w.starts_on):w.period_kind==='Weekly'?'Wk '+shortDate(w.starts_on):w.period_kind==='Quarterly'?'Q'+(Math.floor(Number(w.starts_on.slice(5,7))/3)+1):w.period_kind==='Annually'?'Annual':'Once-off';
   const boardRows=(workHub.items||[]).map(item=>{const ps=(item.periods||[]).slice().sort((a,b)=>a.starts_on.localeCompare(b.starts_on)||a.period_kind.localeCompare(b.period_kind)),open=Number(item.open_count||0),overdue=Number(item.overdue_count||0);return {p:item,ps,open,overdue};});
   const boardMeta=item=>{const people=(item.handlers||[]).slice(0,3).map(h=>`${esc(staffName(h.staff_id)||'Team member')} <i>${h.tasks}</i>`),more=(item.handlers||[]).length>3?` +${(item.handlers||[]).length-3} more`:'',stages=(item.stages||[]).slice(0,4).map(x=>`${esc(x.stage)} <i>${x.tasks}</i>`),extra=(item.stages||[]).length>4?` +${(item.stages||[]).length-4} more`:'',due=item.next_due&&new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date(item.next_due));if(!people.length&&!stages.length)return '';return `<div class="work-row-meta"><span><em>Handled by</em> ${people.join(' · ')||'Unassigned'}${more}</span><span><em>Stage</em> ${stages.join(' · ')||'None open'}${extra}</span>${due?`<span class="${due<now?'late':''}"><em>Next due</em> ${esc(shortDate(due))}${due<now?' · overdue':''}</span>`:''}</div>`;};
   const chip=w=>{const open=Number(w.open_count||0),late=Number(w.overdue_count||0),current=w.starts_on.slice(0,10)<=now&&w.ends_on.slice(0,10)>=now,state=late?'late':open?'open':'clear';return `<a class="period-chip ${state}${current?' current':''}${w.status!=='Open'?' archived':''}" href="#project=${w.project_id}" data-open-project="${w.project_id}" data-work-period="${w.work_period_id}" title="${esc(`${chipLabel(w)} · ${shortDate(w.starts_on)}–${shortDate(w.ends_on)} · ${open} open${late?`, ${late} overdue`:''}`)}"><span>${esc(chipLabel(w))}</span>${open?`<b>${open}</b>`:''}</a>`;};
   const totals=boardRows.reduce((t,r)=>({open:t.open+r.open,overdue:t.overdue+r.overdue}),{open:0,overdue:0});
  const firmChoices=(d().firms||[]).filter(x=>!ctx.firm()||x.firm_id===ctx.firm()).map(x=>[x.firm_id,(x.firm_code||'Firm')+(x.legal_name?' · '+x.legal_name:'')]);
  // Tasks inside a project are grouped by reporting period (week, month, year), newest first.
  const groupedTasks=list2=>{if(!list2.length)return taskRows(list2);const now2=today(),groups=new Map();for(const t of list2){const key=t.period_start?String(t.period_start).slice(0,10):'';const g=groups.get(key)||[];g.push(t);groups.set(key,g);}
   return [...groups.entries()].sort((a,b)=>b[0].localeCompare(a[0])).map(([key,g],n)=>{const t0=g[0],late=g.filter(t=>t.due_at&&new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date(t.due_at))<now2).length,label=!key?'Other tasks':t0.iso_week_number?`Week ${t0.iso_week_number} · ${shortDate(key)}–${shortDate(t0.period_end)}`:`${shortDate(key)}–${shortDate(t0.period_end)}`;
    return `<details class="task-group" id="project-${esc(selected)}-tasks-${esc(key)}" data-preserve-open${n?'':' open'}><summary><b>${esc(label)}</b><span>${g.length} task${g.length===1?'':'s'}${late?` · <em>${late} overdue</em>`:''}</span></summary>${taskRows(g,{inProject:true})}</details>`;}).join('');};
  const dueDay=t=>t.due_at?new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date(t.due_at)):'';
  const projectStats=pid=>{const all=d().tasks.filter(t=>t.project_id===pid),openT=all.filter(t=>!['Completed','Cancelled'].includes(t.status)),now3=today(),weekEnd=new Date(Date.parse(now3+'T00:00:00Z')+7*86400000).toISOString().slice(0,10),late=openT.filter(t=>dueDay(t)&&dueDay(t)<now3),week3=openT.filter(t=>dueDay(t)>=now3&&dueDay(t)<=weekEnd),upcoming=openT.filter(t=>dueDay(t)>=now3).sort((a,b)=>dueDay(a).localeCompare(dueDay(b)))[0];return {total:all.length,open:openT.length,done:all.length-openT.length,late,week:week3,next:upcoming};};
  const statCards=pid=>{const st=projectStats(pid),names=list3=>[...new Set(list3.map(t=>stripTask(t.task_name).split(' · ')[0]))].slice(0,3).join(', ');return `<div class="project-stats"><div class="stat"><small>Open tasks</small><strong>${st.open}</strong><em>of ${st.total} on this project</em></div><div class="stat${st.late.length?' warn':''}"><small>Overdue</small><strong>${st.late.length}</strong><em>${esc(names(st.late)||'Nothing overdue')}</em></div><div class="stat"><small>Due this week</small><strong>${st.week.length}</strong><em>${esc(names(st.week)||'Nothing due')}</em></div><div class="stat"><small>Next deadline</small><strong>${st.next?esc(shortDate(st.next.due_at)):'None'}</strong><em>${st.next?esc(stripTask(st.next.task_name)):'No upcoming due date'}</em></div></div>`;};
  const taskChips=(pid)=>{const st=projectStats(pid),mine=d().tasks.filter(t=>t.project_id===pid&&t.assigned_to===d().me.staff_id&&!['Completed','Cancelled'].includes(t.status)).length,chips=[['All','Open',st.open],['My tasks','My tasks',mine],['Overdue','Overdue',st.late.length],['Weekly','Weekly',null],['Monthly','Monthly',null],['Annually','Annual',null]].map(([v,l,n])=>`<button type="button" class="chip${taskFilter===v?' on':''}" data-v6="task-filter" data-filter="${v}">${esc(l)}${n!==null?`<span class="n">${n}</span>`:''}</button>`).join('');return `<div class="task-chips">${chips}<button type="button" class="chip sep${taskFilter==='Completed'?' on':''}" data-v6="task-filter" data-filter="Completed">Completed<span class="n">${st.done}</span></button>${select('taskFilter','More views',['Catch-up uploads','Pending client documents','Pending supervisor review','Awaiting client approval','Ready to file','Payment follow-up'],['Catch-up uploads','Pending client documents','Pending supervisor review','Awaiting client approval','Ready to file','Payment follow-up'].includes(taskFilter)?taskFilter:'','Stage…')}</div>`;};
  const completedTable=list2=>{
   if(!list2.length)return '<p class="info">No completed tasks on this project yet. Fully closed periods move to Archived work.</p>';
   const groups=new Map();for(const t of list2){const key=t.period_start?String(t.period_start).slice(0,10):'';const g=groups.get(key)||[];g.push(t);groups.set(key,g);}
   const row=t=>{const w=d().task_procedures?.find(w=>w.task_id===t.task_id),prep=w?.prepared_by||t.assigned_to,rev=w?.reviewer_id&&w.reviewer_id!==prep?w.reviewer_id:'',when=w?.closed_at||t.filing_date||t.due_at;return `<tr><td class="t"><a href="#task=${t.task_id}" data-open-task="${t.task_id}">${esc(stripTask(t.task_name))}</a></td><td>${badge(t.status)}</td><td>${esc(staffName(prep)||'—')}</td><td>${esc(rev?staffName(rev):'—')}</td><td>${esc(w?.closed_by?staffName(w.closed_by):'—')}</td><td>${esc(shortDate(when))}</td><td>${editor()?`<button type="button" class="reopen" data-v6="correction" data-task="${t.task_id}">Raise correction</button>`:''}</td></tr>`;};
   return `<p class="muted completed-note"><b>${list2.length} completed.</b> Closed tasks are audit-locked and keep their working papers, review notes and sign-offs. To change one, raise a correction task. Fully closed periods are archived under ${leader()?'<button type="button" class="linkish" data-v6="archive">Archived work</button>':'Archived work (Manager or Partner)'}. Nothing is deleted.</p>`+[...groups.entries()].sort((a,b)=>b[0].localeCompare(a[0])).map(([key,g])=>{const t0=g[0],label=!key?'Other tasks':t0.iso_week_number?`Week ${t0.iso_week_number} · ${shortDate(key)}–${shortDate(t0.period_end)}`:`${shortDate(key)}–${shortDate(t0.period_end)}`;return `<details class="task-group" id="project-${esc(selected)}-completed-${esc(key)}" data-preserve-open><summary><b>${esc(label)}</b><span>${g.length} task${g.length===1?'':'s'}</span></summary><table class="completed-table"><thead><tr><th>Task</th><th>Status</th><th>Prepared</th><th>Reviewed</th><th>Closed by</th><th>Completed</th><th></th></tr></thead><tbody>${g.map(row).join('')}</tbody></table></details>`;}).join('');
  };
  const secSchedule=p?`<section><h4>Engagement & schedule</h4>${editor()?`<button data-v6="project" data-id="${p.project_id}">Edit project & schedule</button>`:''}${d().me.category_code!=='INTERN'?`<button data-v6="raise" data-project="${p.project_id}">Escalate for a decision</button>`:''}${s?`<button data-v6="preview" data-id="${p.project_id}">Upcoming schedule</button>`:''}${editor()&&s&&s.enabled?`<button data-v6="schedule-pause" data-id="${p.project_id}">Pause recurring tasks</button>`:editor()&&s&&!scheduleEnded(s)?`<button data-v6="schedule-resume" data-id="${p.project_id}">Resume recurring tasks</button>`:''}${editor()&&leader()?`<button data-v6="archive-ready" data-id="${p.project_id}">Archive closed periods</button>`:''}${editor()&&leader()&&p.status!=='Draft'?`<button data-suite="engagement" data-id="${p.project_id}">Review engagement</button>`:''}${editor()&&leader()&&s&&!scheduleEnded(s)?`<button class="danger" data-v6="schedule-cancel" data-id="${p.project_id}">End recurrence</button>`:''}</section>`:'',secImports=p?`${d().me.category_code!=='INTERN'?`${canOpen('documents')?'<section><h4>Documents</h4><button type="button" class="primary" data-context-view="documents">Open project documents</button></section>':''}<section><h4>Source imports</h4><button type="button" data-transaction-import="${p.project_id}">Import transactions</button><button data-v6="rows" data-id="${p.project_id}">Classify purchase imports</button><button type="button" data-accounting="etims-differences" data-id="${p.project_id}">eTIMS purchase differences</button><button type="button" data-accounting="credit-note-list" data-id="${p.project_id}">Credit Note Review</button><button type="button" data-accounting="apply-approved-purchases" data-id="${p.project_id}">Apply approved purchase mappings</button><button type="button" data-period-import="${p.project_id}">Sales totals & payroll imports</button><button data-purchase-ledger="${p.project_id}">Purchase ledgers</button></section>`:''}`:'',secAccounting=p?`${d().me.category_code!=='INTERN'?`<section><h4>Accounting and reports</h4><button data-ledger="open" data-id="${p.project_id}">Client accounting & profit</button><button data-accounting="reconciliations" data-id="${p.project_id}">Sales & VAT reconciliation</button><button data-v3="project" data-id="${p.project_id}">Stock / requests / exports</button><button data-v6="report" data-id="${p.project_id}">Project report</button></section>`:''}`:'',secTalk=p?`<section><h4>Discussion</h4><button data-chat-project="${p.project_id}">Project discussion</button></section>`:'',scheduleHelp=p?`<details class="project-help"><summary>How recurring work is scheduled</summary><p class="muted">Archive a completed reporting period to close its work and keep the master project open for the next period. Pausing stops new task creation; ending recurrence stops future periods. Tax monthly projects contain calendar-week compilation tasks. Payroll starts on the 22nd of the current month; PAYE is due internally by the 6th of the next month. Other monthly work targets the 15th of the next month, subject to an earlier statutory deadline. Filed items move to Payment follow-up; closed work leaves this list.</p></details>`:'';
  if(selected!==tabProject){tabProject=selected;projectTab='Tasks';}
  // Interns never reach this page. Tax & Returns shows for tax projects and Audit for audit projects, when this person can open that section.
  const projectTabs=p?projectTabsFor(p,canOpen):['Tasks'];projectTab=EARLIER_PROJECT_TABS[projectTab]||projectTab;if(!projectTabs.includes(projectTab))projectTab='Tasks';
  const facts=rows=>`<dl class="project-facts">${rows.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v||'Not set')}</dd></div>`).join('')}</dl>`;
  const overview=()=>`${detailReady?statCards(p.project_id):projectDetailStatus(selected)}${steps()}<div class="project-panel"><section><h4>Team</h4>${facts([['Preparer',staffName(s?.assigned_to)],['Reviewer',staffName(s?.reviewer_id)]])}${p.client_id?`<button type="button" data-v3="team" data-id="${p.client_id}" data-project="${p.project_id}">Project team</button>`:''}</section>${secSchedule}${scheduleHelp}</div>`;
  const secPayroll=p&&!['INTERN','ADMIN'].includes(d().me.category_code)?`<section><h4>Payroll</h4><p class="muted">People and pay, the months, the NSSF, SHIF and PAYE files, and the year-end P9 cards.</p>${payrollButtons(p.project_id,esc)}</section>`:'';
  const taxPanel=()=>`<div class="project-panel"><section><h4>Tax & Returns</h4>${facts([['Taxes scheduled',(s?.obligations||[]).join(', ')]])}<button type="button" class="primary" data-context-view="tax">Open Tax & Returns for this project</button></section>${secPayroll}</div>`;
  const auditPanel=()=>`<div class="project-panel"><section><h4>Audit</h4><p class="muted">The audit file, trial balance, working papers and review checklist of this engagement.</p><a class="button" href="#audit=${p.project_id}&amp;returnTo=project%3D${p.project_id}">Open the audit file</a></section></div>`;
  const tabPanel=()=>projectTab==='Overview'?overview():projectTab==='Tax & Returns'?taxPanel():projectTab==='Audit'?auditPanel():({'Documents':`<div class="project-panel">${secImports}${lettersCard(d().me,'olt-for-project',p.project_id,'Letters of this project, with their signed PDFs.')}</div>`,'Accounting':`<div class="project-panel">${secAccounting}${secPayroll}</div>`,'Activity':`<div class="project-panel">${secTalk}</div><div class="project-panel" id="wnPanel">${wn.pid===p?.project_id&&wn.data?wnPanelHtml(wn.data,{esc,canEdit:true}):wn.failed===p?.project_id?'<button type="button" data-v6="wn-retry">Retry client notes</button>':'<p class="muted">Loading…</p>'}</div>`})[projectTab]||'';
  
const workCards=`<div class="work-board">
    <div class="work-board-tools"><label>Client<input name="workSearch" type="search" placeholder="Search client name" value="${esc(workSearch)}"></label>${select('workFirm','Firm',firmChoices,workFirm,'All firms')}${select('workShow','Show',[['open','With open work'],['overdue','Overdue only'],['all','All engagements']],workShow)}${select('workYear','Year',years.map(y=>[y,y]),year)}</div>
    <div class="work-board-summary"><span>Showing <b>${workHub.items.length}</b> engagement${workHub.items.length===1?'':'s'}${workHub.has_more?' loaded so far':''}${workShow==='all'?'':workShow==='overdue'?' with overdue work':' with open work'}</span>${workShow==='all'?'':`<span class="muted">Engagements with no open work are hidden. <button type="button" class="link" data-v6="work-show-all">Show all engagements</button></span>`}<span><b>${totals.open}</b> open tasks in loaded engagements</span><span class="${totals.overdue?'late':''}"><b>${totals.overdue}</b> overdue</span><span class="legend"><i class="period-chip open"></i>Open <i class="period-chip late"></i>Overdue <i class="period-chip clear"></i>No open tasks <i class="period-chip current"></i>Current period</span></div>
    ${workHub.busy&&!boardRows.length?'<p class="muted">Loading projects…</p>':''}
    ${boardRows.length?boardRows.map(r=>`<article class="work-row${r.overdue?' has-late':''}"><div class="work-row-head"><a href="#project=${r.p.project_id}" data-open-project="${r.p.project_id}"><b>${esc(clientName(r.p.client_id))}</b></a><small>${esc(r.p.project_name.replace(clientName(r.p.client_id),'').replace(/^\s*[-–·]\s*/,'')||'Tax compilation')} · ${esc(firmName(r.p.handling_firm_id))}</small><span class="work-row-count">${r.open} open${r.overdue?` · <em>${r.overdue} overdue</em>`:''}</span></div>${boardMeta(r.p)}<div class="period-strip">${r.ps.map(chip).join('')}</div></article>`).join(''):workHub.loaded&&!workHub.error?'<p class="muted">No client engagements match these filters.</p>':''}
    ${workHub.error?`<p class="info">${esc(workHub.error)} <button type="button" data-v6="project-hub-retry">Retry</button></p>`:''}
    ${workHub.has_more?`<div class="work-board-more"><span class="muted">Showing ${workHub.items.length} engagement(s) in the project list.</span><button type="button" data-v6="work-more" ${workHub.busy?'disabled':''}>${workHub.busy?'Loading…':'Load next 25'}</button></div>`:''}
   </div>`;

  // Release 3: one page frame. The everyday action is the main button and every other action sits in one More menu; the same buttons and handlers, nothing is removed.
  const toolbar=`<div class="filters page-filters">${select('project','Engagement / project',list.map(p=>[p.project_id,p.project_name]),selected,'All open work')}${p?.tax_master?select('workPeriod','Monthly / annual work project',current.map(w=>[w.work_period_id,w.period_kind+' · '+w.starts_on.slice(0,10)]),selectedPeriod,'All open periods'):''}<div class="items-bar"><span class="muted">Show items as</span>${modeSwitch(itemsView,esc)}</div></div>`;
  if(!p)return `<div class="wk-switch" role="group" aria-label="Projects list">${[['register',register.work()?'Projects':'All projects'],['periods','Work by period']].map(([k,l])=>`<button type="button" class="chip${k===projectsView?' on':''}" aria-pressed="${k===projectsView}" data-v6="projects-view" data-id="${k}">${l}</button>`).join('')}</div><section id="projectRegister" aria-label="Engagement register">${projectsView==='register'?register.view():workCards}</section>`;
  const activate=leader()&&p.status==='Draft',late=detailReady?projectStats(p.project_id).late.length:0;
  const primary=activate?{label:'Complete checks & activate',data:{'data-suite':'engagement','data-id':p.project_id}}:editor()&&p.status==='Active'?{label:'Generate due tasks',data:{'data-v6':'generate','data-id':p.project_id}}:null;
  const more=[...(editor()?[{label:'New task',data:{'data-v6':'task'}}]:[]),...(d().me.category_code!=='INTERN'&&p.status==='Active'?[{label:'Monthly work',data:{'data-month-work':p.project_id}}]:[]),{label:'Period pack',data:{'data-pack':'project','data-id':p.project_id}},
   ...(p.client_id?[{label:'Project team',data:{'data-v3':'team','data-id':p.client_id,'data-project':p.project_id}}]:[]),...(leader()?[{label:'Manage workload',data:{'data-workload':'tasks','data-project':p.project_id}}]:[]),{label:'Intake handoff',data:{'data-lead-intake-project':p.project_id}}];
  const alerts=[...(p.onboarding_hold_on?[{tone:'bad',text:`Onboarding hold since ${shortDate(p.onboarding_hold_on)}. Project work is paused. Earlier eligible invoices and payments remain available.`}]:[]),
   ...(p.status==='Draft'?[{tone:'wait',text:'Draft: no new tasks are released yet and financial outputs are not ready. Resolve the opening TB, complete the engagement checks, then a Manager or Partner activates the project.'}]:[]),
   ...(late?[{tone:'bad',text:`${late} ${late===1?'task is':'tasks are'} overdue on this project.`}]:[])];
  const state=p.onboarding_hold_on?'Task releases are paused.':p.status==='Draft'?'':s?.enabled?'Tasks are releasing on schedule.':s?'Recurring tasks are paused or ended.':'No schedule set yet.';
  const yearClient=(d().clients||[]).find(c=>c.client_id===p.client_id)||{},fy=projectFinancialYear(yearClient,s,today()),projectFacts=[['Client',p.client_id?clientName(p.client_id):''],['Firm',firmName(p.handling_firm_id)],['Service',(d().services||[]).find(x=>x.service_code===p.service_code)?.service_name||p.service_code],
   [isCurrentYear(fy,today())?'Current financial year':'Financial year',fy?`to ${shortDate(fy.ends_on)}`:''],['Schedule',s?`${s.frequency}, ${shortDate(s.starts_on)} to ${shortDate(s.ends_on)}`:''],['Preparer',s?.assigned_to?staffName(s.assigned_to):''],['Reviewer',s?.reviewer_id?staffName(s.reviewer_id):''],['Now',state]].filter(([,v])=>v);
  const steps=()=>p.status==='Active'&&s?.enabled?'':`<ol class="project-steps">${[['Schedule',!!s,s?(s.enabled?'Configured':scheduleEnded(s)?'Ended':'Paused'):'Not set'],['Engagement checks',p.status==='Active',p.status==='Active'?'Complete':'Open'],['Tasks released',p.status==='Active'&&!!s?.enabled,p.status==='Active'?(s?.enabled?'Releasing':'Held'):'Held until activation']].map(([label,done,state],n)=>`<li class="${done?'done':''}"><b>${n+1}</b><span>${esc(label)}<small>${esc(state)}</small></span></li>`).join('')}</ol>`;
  return `<section class="card project-page">${pageFrame({title:p.project_name,status:p.status,esc,primary,more,alerts,help:PROJECT_HELP,
    summaryHtml:projectFacts.map(([k,v])=>`<span class="project-fact"><small>${esc(k)}</small> ${esc(v)}</span>`).join(''),
    tabs:{active:projectTab,attribute:'data-tab',panel:'projectPane',data:{'data-v6':'project-tab'},tabs:projectTabs.map(t=>({code:t,label:t,count:0}))}})}
   <div id="projectPane" role="tabpanel" aria-label="${esc(projectTab)}">${projectTab!=='Tasks'?tabPanel():`${toolbar}${steps()}${s?.catchup_starts_on?`<p class="info"><b>One catch-up upload:</b> ${shortDate(s.catchup_starts_on)}–${shortDate(s.catchup_ends_on)}. Recurring tasks start from ${shortDate(s.starts_on)}.</p>`:''}${detailReady?`${p.status==='Draft'&&carryoverCount?`<p class="muted"><b>Earlier tasks carried over:</b> ${carryoverCount} existing task(s) are kept for review; they do not activate the project or release new tasks.</p>`:''}${taskChips(p.project_id)}${taskFilter==='Completed'?completedTable(tasks):normalizeMode(itemsView)==='kanban'?`<details class="settings-fold" id="project-${esc(selected)}-board" data-preserve-open open><summary>Task board <span class="badge info">${tasks.length}</span></summary><div>${taskKanban(tasks)}</div></details>`:groupedTasks(tasks)}`:projectDetailStatus(selected)}`}</div>
   <div data-project-discussion></div></section>`;
 }
 // The Work page's own actions: the main button and the More menu.
 function workActions(tab='mine'){
  // The main button follows the open list: New project on Projects, New task on the task lists. The other one is in More.
  const lead=editor(),create=[{label:'New task',data:{'data-v6':'task'}},{label:'New project',data:{'data-v6':'project'}}],[main,other]=tab==='projects'?create.reverse():create;
  return {primary:lead?main:null,
   more:[...(leader()?[{label:'Year completion register',data:{'data-year-control':'completion'}},{label:'Year readiness register',data:{'data-year-control':'readiness'}}]:[]),...(d().me.category_code!=='INTERN'?[{label:'Review list',data:{'data-review-list':'open'}},{label:'Months ready for approval',data:{'data-matrix':'open'}},{label:'Exception register',data:{'data-exception':'open'}}]:[]),...(lead?[other,{label:'Monthly work',data:{'data-month-work':''}},{label:'Service templates',data:{'data-svc':'templates'}}]:[]),...(leader()?[{label:'Manage workload',data:{'data-workload':'tasks','data-project':''}}]:[]),...(leader()?[{label:'Archived work',data:{'data-v6':'archive'}}]:[])],moreHtml:packs.button()};
 }
 async function archive(periodId=''){
  const r=await request({action:'work_archive',work_period_id:periodId||undefined});
  modal('Archived tax projects',`<p>Read-only history within your authorised scope. The ongoing service schedule and annual accounts remain active.</p>${periodId?`<h3>${esc(r.period.starts_on.slice(0,7))}</h3>${r.tasks.map(t=>`<div class="task"><div><strong>${esc(t.task_name)}</strong><small>${esc(t.status==='Cancelled'?'Cancelled':t.procedure_stage||t.status)} · ${shortDate(t.filing_date||t.due_at)}</small></div><button type="button" data-chat-task="${t.task_id}">Discussion history</button></div>`).join('')}<h3>Engagement source documents</h3>${r.documents.map(f=>`<p><button data-chat-document="${f.document_id}" data-name="${esc(f.file_name)}">${esc(f.file_name)}</button> · ${esc(f.category)} · ${shortDate(f.uploaded_at)}</p>`).join('')||'<p>No visible documents.</p>'}<h3>Time recorded for this work period</h3>${r.time.map(t=>`<p>${esc(staffName(t.staff_id))} · ${shortDate(t.work_date)} · ${t.hours} hours · ${esc(t.status)}</p>`).join('')||'<p>No visible time entries.</p>'}<button data-v6="archive">Back to archive</button>`:r.periods.map(w=>`<div class="task"><div><strong>${esc(w.company_name)} · ${w.starts_on.slice(0,7)}</strong><small>${esc(firmName(w.handling_firm_id))} · Archived ${shortDate(w.archived_at)}</small></div><button data-v6="archive" data-id="${w.work_period_id}">View closed tasks</button></div>`).join('')||empty('No archived work periods yet. Unfinished and unpaid work stays in the open workspace.')}`);
 }
 function editProject(id,defaults={}){
  const p=d().projects.find(p=>p.project_id===id)||{client_id:defaults.client_id,handling_firm_id:defaults.firm_id};let s=schedule(id)||{};const selectedClient=d().clients.find(c=>c.client_id===p.client_id),reportingMonth=currentReportingMonth(selectedClient||{},today()),start=s.starts_on?.slice(0,10)||reportingMonth.starts_on,end=scheduleThrough(s),catchupEnabled=!!s.catchup_starts_on;
  const projectTaxProfile=verifiedClientTaxProfile(d(),p.client_id,start);
  const projectService=p.service_code||defaults.service_code||'';
  const body=select('client_id','Client *',d().clients.map(c=>[c.client_id,c.company_name]),p.client_id)+select('firm_id','Handling firm *',[],p.handling_firm_id)+`<p class="info full" id="projectClientSetupHint" role="status">Choose a client and handling firm to check the saved legal entity and year-end.</p>`+select('service_code','Service *',d().services.filter(s=>!defaults.services||defaults.services.includes(s.service_code)).map(s=>[s.service_code,s.service_name]),projectService)+field('project_name','Project name *',p.project_name||'','text','required maxlength="200"')+
   `<fieldset class="full"><legend>Reporting period and recurrence</legend>`+select('frequency','Work frequency *',['Once-off','Weekly','Monthly','Weekly + Monthly','Weekly + Monthly + Annually','Quarterly','Annually'],s.frequency||(p.service_code==='TAX-COMP'?'Monthly':'Once-off'))+select('pack','Task pack *',['General','Tax Compilation'],s.pack||(p.service_code==='TAX-COMP'?'Tax Compilation':'General'))+field('starts_on','Recurring work starts *',start,'date','required')+field('ends_on','Schedule runs through *',end,'date','required')+`<p class="muted full" id="projectReportingCalendarHint">${selectedClient?`Current reporting month: ${esc(reportingMonth.label)} (${shortDate(reportingMonth.starts_on)}–${shortDate(reportingMonth.ends_on)}). ${reportingMonth.financial_year_end?`Quarterly and annual work follows the saved client year-end ${esc(reportingMonth.financial_year_end)}.`:'Client financial year-end is not set; complete it in Clients before previewing.'}`:'Choose the client to load its reporting month and financial year-end.'} Set new recurring work to the first day of the current reporting month. Weekly periods run Monday–Sunday.</p></fieldset>`+
   `<label class="full" id="projectTemplateScope" hidden>Scope of the engagement *<textarea name="scope" minlength="10" maxlength="2000" rows="3" placeholder="What is included, and what is not" disabled></textarea></label>`+
   `<fieldset class="full" id="projectCatchup"><legend>Earlier periods (optional)</legend><label class="full"><input type="checkbox" name="catchup_enabled" ${catchupEnabled?'checked':''}> Create one catch-up upload task for missing prior months</label><div id="catchupRange" class="form-grid" ${catchupEnabled?'':'hidden'}>${field('catchup_start_month','First missing month *',s.catchup_starts_on?.slice(0,7)||'','month',catchupEnabled?'required':'')}${field('catchup_end_month','Last catch-up month',s.catchup_ends_on?.slice(0,7)||priorMonth(start),'month','disabled')}</div><p class="muted full">The ERP creates one upload task for this range. Keep each row assigned to its actual reporting month. Imports, reviews, balances and reports remain separate by period; the catch-up task does not combine periods or post journals.</p></fieldset>`+
   `<p class="info full" id="projectPackNote" role="status" hidden></p><fieldset class="full"><legend>Default work team</legend>`+select('assigned_to','Preparer / task owner *',[],s.assigned_to||d().me.staff_id)+select('reviewer_id','Independent Supervisor / Manager reviewer *',[],s.reviewer_id||d().me.staff_id)+`</fieldset>`+
   `<fieldset id="projectScheduleScope" class="full" ${p.service_code==='TAX-COMP'?'':'hidden'}><legend>Work to schedule</legend><div id="projectScheduleServices" class="form-grid">${scheduleChecks('obligations',s.obligations||[],projectTaxProfile,esc)}</div><div id="obligationCheck" class="full" aria-live="polite"></div></fieldset><label class="full"><input type="checkbox" name="enabled" ${s.enabled!==false?'checked':''}>Automatically create scheduled tasks</label><div class="full"><button type="button" id="previewProjectSchedule">Preview task creation</button><div id="projectSchedulePreview" class="muted" role="status">Preview shows how many tasks will open now and later. It does not create tasks.</div></div><div id="projectSetupHint" class="info full" role="status" hidden></div><div id="projectTeamHint" class="info full" role="status" hidden></div><div class="actions full" id="projectSetupActions" hidden><button type="button" id="openExistingTaxProject">Open the client’s existing tax project</button></div><p class="info full" id="projectTaxNote">Client registrations and tax positions live on the client Tax profile. This selector controls PCL recurring work only. A project for another handling firm must be separate.</p>`;
  modal(id?'Edit project & schedule':'New project',form(body),async f=>{
    if(!schedulePreviewed)throw Error('Preview the task schedule before saving. If you change the schedule, preview it again.');
    if(Number(latestSchedulePreview?.due_now||0)>12&&!f.has('confirm_task_backlog'))throw Error('Review and confirm the catch-up task count, or change the schedule start date and preview again.');
    if(templateId(f.get('pack'))){
     const r=await request({action:'project_from_template',template_id:templateId(f.get('pack')),client_id:f.get('client_id'),firm_id:f.get('firm_id'),service_code:f.get('service_code'),project_name:f.get('project_name'),period_start:f.get('starts_on'),period_end:f.get('ends_on'),scope:f.get('scope'),responsible_staff:f.get('assigned_to'),reviewer_staff:f.get('reviewer_id'),confirm:true});selected=r.project_id;return;
    }
    const fe=$('#editForm').elements,catchup=!!fe.namedItem('catchup_enabled')?.checked,fromMonth=fe.namedItem('catchup_start_month')?.value||'',toMonth=fe.namedItem('catchup_end_month')?.value||'';
    const r=await request({...Object.fromEntries(f),action:'project_save',project_id:id,revision:p.revision,client_id:p.client_id||f.get('client_id'),firm_id:p.handling_firm_id||f.get('firm_id'),obligations:f.getAll('obligations'),enabled:f.has('enabled'),catchup_enabled:catchup,catchup_starts_on:catchup&&fromMonth?`${fromMonth}-01`:null,catchup_ends_on:catchup?monthEnd(toMonth):null,require_schedule_preview:true,schedule_previewed:true,confirm_task_backlog:f.has('confirm_task_backlog')});selected=r.project_id;
   });
  const f=$('#editForm'),el=n=>f.elements.namedItem(n);let manual=!!p.project_name,lastDefaultsKey='',schedulePreviewed=false,latestSchedulePreview=null;
  const nextScheduleStart=(value,client={})=>nextReportingMonthStart(value,client,today());
  function name(){if(manual)return;const client=d().clients.find(c=>c.client_id===el('client_id').value),service=d().services.find(s=>s.service_code===el('service_code').value);if(client&&service)el('project_name').value=`${client.company_name} - ${service.service_name} - ${el('starts_on').value.slice(0,4)}`.slice(0,200);}
  function staff(){const list=candidates(el('firm_id').value),preparer=s.assigned_to||d().me.staff_id,reviewers=list.filter(x=>['PARTNER','MANAGER','SUPERVISOR'].includes(x.category_code)&&x.review_eligible!==false),reviewer=s.reviewer_id&&s.reviewer_id!==preparer?s.reviewer_id:reviewers.find(x=>x.staff_id!==preparer)?.staff_id||'';const assistants=list.filter(x=>x.category_code==='ASSISTANT');el('assigned_to').innerHTML=opts(assistants.map(x=>[x.staff_id,nameAndNumber(x)]),assistants.some(x=>x.staff_id===preparer)?preparer:'');el('reviewer_id').innerHTML=opts(reviewers.map(x=>[x.staff_id,nameAndNumber(x)]),reviewer);}
  // The client team suggests the preparer and reviewer (available, fewest open tasks). Both stay editable, and a reviewer is never the preparer.
  async function teamDefaults(client,firm){
   if(id||!editor())return;
   try{
    const r=await request({action:'client_team_defaults',client_id:client,firm_id:firm});
    if(!f.isConnected||el('client_id').value!==client||el('firm_id').value!==firm||(!r.preparer_id&&!r.reviewer_id))return;
    const has=(n,v)=>!!v&&[...el(n).options].some(o=>o.value===v);
    if(has('assigned_to',r.preparer_id))el('assigned_to').value=r.preparer_id;
    if(has('reviewer_id',r.reviewer_id)&&r.reviewer_id!==el('assigned_to').value)el('reviewer_id').value=r.reviewer_id;
    if(el('reviewer_id').value===el('assigned_to').value){const other=[...el('reviewer_id').options].find(o=>o.value&&o.value!==el('assigned_to').value);if(other)el('reviewer_id').value=other.value;}
    const hint=$('#projectTeamHint');if(hint){hint.hidden=false;hint.textContent=`Suggested from the client team: preparer ${r.preparer_name||'not named'}, reviewer ${r.reviewer_name||'not named'}. You can change either.`;}
   }catch(e){/* no team named, or not allowed: the form keeps its usual defaults */}
  }
  function matchingTemplate(){const client=el('client_id').value,firm=el('firm_id').value,service=el('service_code').value;return d().projects.filter(x=>x.client_id===client&&x.service_code===service&&(!firm||x.handling_firm_id===firm)&&x.project_id!==id).sort((a,b)=>Number(b.status!=='Archived')-Number(a.status!=='Archived')||String(schedule(b.project_id)?.starts_on||'').localeCompare(String(schedule(a.project_id)?.starts_on||'')))[0];}
  function applyClientDefaults(){
   if(id)return;const client=el('client_id').value,firm=el('firm_id').value,service=el('service_code').value,key=[client,firm,service].join(':');if(!client||!firm||!service||key===lastDefaultsKey)return;lastDefaultsKey=key;
   const prior=matchingTemplate(),priorSchedule=prior&&schedule(prior.project_id),isAudit=service.startsWith('AUD-');if(isAudit){const period=clientFinancialPeriod(d().clients.find(x=>x.client_id===client));s={frequency:'Once-off',pack:'General',assigned_to:d().me.staff_id,reviewer_id:d().me.staff_id};el('frequency').value=s.frequency;el('pack').value=s.pack;el('starts_on').value=period.start;el('ends_on').value=period.end;el('enabled').checked=false;f.querySelectorAll('[name="obligations"]').forEach(x=>x.checked=false);}
   else if(priorSchedule){s={...priorSchedule,catchup_starts_on:null,catchup_ends_on:null};const selectedClient=d().clients.find(x=>x.client_id===client),ended=prior.status==='Archived'||scheduleEnded(priorSchedule),paused=!priorSchedule.enabled&&!ended,nextStart=ended?nextScheduleStart(priorSchedule.ends_on,selectedClient):priorSchedule.starts_on.slice(0,10),nextEnd=scheduleEndFor(nextStart);el('frequency').value=priorSchedule.frequency;el('pack').value=priorSchedule.pack;el('starts_on').value=nextStart;el('ends_on').value=ended?nextEnd:scheduleThrough(priorSchedule);el('enabled').checked=!paused;f.querySelectorAll('[name="obligations"]').forEach(x=>x.checked=priorSchedule.obligations?.includes(x.value));}
   else{s={frequency:service==='TAX-COMP'?'Monthly':'Once-off',pack:service==='TAX-COMP'?'Tax Compilation':'General',assigned_to:d().me.staff_id,reviewer_id:d().me.staff_id};el('frequency').value=s.frequency;el('pack').value=s.pack;el('starts_on').value=currentPeriodStart(d().clients.find(x=>x.client_id===client));el('ends_on').value=scheduleEndFor(el('starts_on').value);el('enabled').checked=true;f.querySelectorAll('[name="obligations"]').forEach(x=>x.checked=false);}
   const priorCatchup=!!s.catchup_starts_on,catchupToggle=el('catchup_enabled'),catchupRange=$('#catchupRange');catchupToggle.checked=priorCatchup;el('catchup_start_month').value=s.catchup_starts_on?.slice(0,7)||'';el('catchup_end_month').value=s.catchup_ends_on?.slice(0,7)||priorMonth(el('starts_on').value);catchupRange.hidden=!priorCatchup;el('catchup_start_month').disabled=!priorCatchup;
   const selectedClient=d().clients.find(x=>x.client_id===client),period=currentReportingMonth(selectedClient||{},today());$('#projectReportingCalendarHint').innerHTML=selectedClient?`Current reporting month: ${esc(period.label)} (${shortDate(period.starts_on)}–${shortDate(period.ends_on)}). ${period.financial_year_end?`Quarterly and annual work follows the saved client year-end ${esc(period.financial_year_end)}.`:'Client financial year-end is not set; complete it in Clients before previewing.'} Set new recurring work to the first day of this period.`:'Choose the client to load its reporting month and financial year-end.';
   void offerTemplate();staff();teamDefaults(client,firm);name();refreshScheduleServices([...f.querySelectorAll('[name="obligations"]:checked')].map(x=>x.value));const hint=$('#projectSetupHint');if(isAudit){hint.hidden=false;hint.textContent='Audit project dates follow this client’s current financial year. Recurring task creation is off; set up and track audit work inside Audit & Assurance.';}else if(priorSchedule){hint.hidden=false;hint.textContent=`Reusing saved settings from “${prior.project_name}”: frequency, task pack, team and scheduled work are prefilled. Review the dates and engagement scope.`;}else{hint.hidden=true;hint.textContent='';}
  }
  // The approved template of the service is offered first. Tax compilation keeps its own recurring schedule, and a saved project keeps the pack it has.
  let offered={client:'',templates:null};
  const usesTemplate=()=>!!templateId(el('pack').value);
  function showTemplateFields(){
   const on=usesTemplate();$('#projectTemplateScope').hidden=!on;el('scope').disabled=!on;el('scope').required=on;$('#projectCatchup').hidden=on;if(on&&el('catchup_enabled').checked){el('catchup_enabled').checked=false;el('catchup_enabled').dispatchEvent(new Event('change'));}
   for(const n of ['frequency','enabled'])el(n).closest('label').hidden=on;
   for(const [n,own,usual] of [['starts_on','Period starts *','Recurring work starts *'],['ends_on','Period ends *','Schedule runs through *']])el(n).closest('label').firstChild.textContent=on?own:usual;
   $('#projectReportingCalendarHint').hidden=on;$('#projectTaxNote').hidden=on;
  }
  async function offerTemplate(){
   if(id)return;const client=el('client_id').value,service=el('service_code').value;
   if(client&&service&&service!=='TAX-COMP'&&offered.client!==client){
    offered={client,templates:null};
    try{const r=await request({action:'engagement_setup_options',client_id:client});if(offered.client===client)offered.templates=r.templates;}
    catch{if(offered.client===client)offered={client:'',templates:null};}
    if(!f.isConnected||el('client_id').value!==client||el('service_code').value!==service)return;
   }
   const pack=el('pack'),found=service==='TAX-COMP'?[]:templatesFor(offered.templates,service),was=pack.value;
   pack.innerHTML=opts(service==='TAX-COMP'?[['General','General'],['Tax Compilation','Tax Compilation']]:packOptions(offered.templates,service),found.length?templateValue(found[0].template_id):['General','Tax Compilation'].includes(was)?was:'General');
   const note=$('#projectPackNote');note.hidden=!service||service==='TAX-COMP'||!offered.templates||!!found.length;note.textContent=noTemplateText;
   if(found.length){const year=clientFinancialPeriod(d().clients.find(x=>x.client_id===client));el('starts_on').value=year.start;el('ends_on').value=year.end;name();}
   showTemplateFields();if(was!==pack.value)resetProjectSchedulePreview();
  }
  function projectConflict(){const current=el('client_id').value&&el('firm_id').value&&el('service_code').value==='TAX-COMP'?d().projects.find(x=>x.client_id===el('client_id').value&&x.handling_firm_id===el('firm_id').value&&x.service_code==='TAX-COMP'&&x.tax_master&&x.status!=='Archived'&&x.project_id!==id):null;const hint=$('#projectSetupHint'),actions=$('#projectSetupActions'),save=f.querySelector('[type="submit"]');
   if(current){hint.hidden=false;hint.textContent=`This client and handling firm already have an open tax master project (“${current.project_name}”). Keep using that project to roll into new reporting periods; do not create a duplicate.`;actions.hidden=false;$('#openExistingTaxProject').onclick=()=>{if($('#editor').open)$('#editor').close();editProject(current.project_id);};if(save)save.disabled=true;}
   else{actions.hidden=true;if(save)save.disabled=false;}
  }
  function checkProjectClientSetup(){const client=d().clients.find(c=>c.client_id===el('client_id').value),firm=el('firm_id').value,hint=$('#projectClientSetupHint'),button=$('#previewProjectSchedule');if(!client||!firm){hint.textContent=!client?'Choose a client and handling firm to check the saved legal entity and year-end.':'Choose the handling firm linked to this client.';button.disabled=true;return;}
   const reportMonth=currentReportingMonth(client,today()),identityReady=!!client.legal_entity_type&&String(client.entity_evidence||'').trim().length>=10&&!!client.year_end_month&&!!client.year_end_day;
   if(!identityReady){hint.textContent='Client setup is incomplete. In Clients, confirm the legal entity, evidence source and financial year-end first.';button.disabled=true;return;}
   hint.textContent=`Client setup ready for ${shortDate(reportMonth.starts_on)}–${shortDate(reportMonth.ends_on)}. The project can be saved as Draft so the preparer can import the opening TB into its client year. Opening mappings are reviewed with the journal at posting. Task release still needs the posted opening balance and engagement checks.`;button.disabled=false;}
  function firms(){const rows=d().firms.filter(x=>d().client_firms.some(l=>l.client_id===el('client_id').value&&l.firm_id===x.firm_id));el('firm_id').innerHTML=opts(rows.map(x=>[x.firm_id,x.firm_code]),p.handling_firm_id||(rows.length===1?rows[0].firm_id:''));s=schedule(id)||s;staff();applyClientDefaults();projectConflict();name();checkProjectClientSetup();}
  function refreshScheduleServices(selected=[...f.querySelectorAll('[name="obligations"]:checked')].map(x=>x.value)){const profile=verifiedClientTaxProfile(d(),el('client_id').value,el('starts_on').value||today());$('#projectScheduleServices').innerHTML=scheduleChecks('obligations',selected,profile,esc);if(obCheck)obCheck.refresh();}
  var obCheck=mountObligationCheck($('#obligationCheck'),{request,esc,notify:m=>notice(m),inputs:()=>({client_id:el('client_id').value,firm_id:el('firm_id').value,project_id:id,starts_on:el('starts_on').value,ends_on:el('ends_on').value,frequency:el('frequency').value,obligations:[...f.querySelectorAll('[name="obligations"]:checked')].map(x=>x.value)})});f.addEventListener('change',()=>obCheck.refresh());
  function resetProjectSchedulePreview(message='Schedule changed. Preview task creation again before saving.'){schedulePreviewed=false;latestSchedulePreview=null;const status=$('#projectSchedulePreview');if(status){status.className='muted';status.textContent=message;}}
  const catchupEnabledNow=()=>el('catchup_enabled').checked,catchupStartDate=()=>el('catchup_start_month').value?`${el('catchup_start_month').value}-01`:null,catchupEndDate=()=>monthEnd(el('catchup_end_month').value);
  const syncCatchupEnd=()=>{const end=priorMonth(el('starts_on').value);if(catchupEnabledNow()){el('catchup_end_month').value=end;el('catchup_start_month').max=end;if(el('catchup_start_month').value&&el('catchup_start_month').value>end)el('catchup_start_month').value='';}};
  el('catchup_enabled').addEventListener('change',()=>{const active=catchupEnabledNow();$('#catchupRange').hidden=!active;el('catchup_start_month').disabled=!active;el('catchup_start_month').required=active;if(active){syncCatchupEnd();el('catchup_start_month').focus();}resetProjectSchedulePreview('Catch-up setup changed. Preview the schedule again.');});
  el('catchup_start_month').addEventListener('change',()=>resetProjectSchedulePreview('Catch-up range changed. Preview the schedule again.'));
  el('starts_on').addEventListener('change',syncCatchupEnd);
  $('#previewProjectSchedule').onclick=async event=>{const button=event.currentTarget,status=$('#projectSchedulePreview');button.disabled=true;status.className='muted';status.textContent='Preparing plan preview…';try{
   if(usesTemplate()){
    const r=await request({action:'engagement_setup_plan',template_id:templateId(el('pack').value),client_id:el('client_id').value,firm_id:el('firm_id').value,service_code:el('service_code').value,period_start:el('starts_on').value,period_end:el('ends_on').value,scope:el('scope').value,responsible_staff:el('assigned_to').value,reviewer_staff:el('reviewer_id').value});
    latestSchedulePreview=null;schedulePreviewed=r.ok;status.className='info';status.innerHTML=planHtml(r.plan,{esc,shortDate});return;
   }
   const preview=await request({action:'schedule_config_preview',project_id:id,client_id:el('client_id').value,firm_id:el('firm_id').value,frequency:el('frequency').value,pack:el('pack').value,starts_on:el('starts_on').value,ends_on:el('ends_on').value,assigned_to:el('assigned_to').value,reviewer_id:el('reviewer_id').value,obligations:[...f.querySelectorAll('[name="obligations"]:checked')].map(x=>x.value),enabled:el('enabled').checked,catchup_enabled:catchupEnabledNow(),catchup_starts_on:catchupStartDate(),catchup_ends_on:catchupEndDate()});latestSchedulePreview=preview;schedulePreviewed=true;const backlog=preview.due_now>12?`<p class="info"><b>${preview.due_now} recurring tasks have release dates already passed.</b> Review this recurring task count or change the start date.</p><label class="full"><input type="checkbox" name="confirm_task_backlog"> I reviewed the recurring task count and want these tasks created now</label>`:'',catchup=preview.catchup_task?`<p class="info"><b>One catch-up upload task:</b> ${shortDate(preview.catchup_task.starts_on)}–${shortDate(preview.catchup_task.ends_on)}. Monthly imports and reports remain separate by period.</p>`:'<p>No earlier periods selected for catch-up.</p>',fye=preview.financial_year_end?`Quarterly and annual work follows the saved client financial year ending ${String(preview.financial_year_end.day).padStart(2,'0')}/${String(preview.financial_year_end.month).padStart(2,'0')}.`:'Quarterly and annual work follows the saved client financial year.';status.className='info';status.innerHTML=`<p><b>Preview ready — not saved.</b> ${catchup}Recurring work starts ${shortDate(el('starts_on').value)}: ${preview.due_now} task(s) are due to release and ${preview.upcoming} are later (${preview.total} recurring task(s)). This preview does not create tasks. ${fye} Weekly periods run Monday–Sunday.</p>${preview.periods?.length?`<small>First scheduled periods: ${preview.periods.map(x=>`${shortDate(x.start)}–${shortDate(x.end)}`).join(' · ')}</small>`:''}${pendingTaxMonthsHtml(preview.pending_tax_months,esc)}${backlog}${preview.breakdown?.length?`<details class="section-space"><summary>View recurring task breakdown</summary><ul>${preview.breakdown.map(x=>`<li>${esc(x.task_name)}: ${x.due_now} due to release · ${x.upcoming} later · ${x.total} total</li>`).join('')}</ul></details>`:''}`;}catch(error){status.className='error';status.textContent=error.message;schedulePreviewed=false;latestSchedulePreview=null;}finally{button.disabled=false;}};
  el('pack').addEventListener('change',showTemplateFields);
  for(const name of ['client_id','firm_id','service_code','frequency','pack','starts_on','ends_on','assigned_to','reviewer_id','enabled','scope'])el(name).addEventListener('change',()=>resetProjectSchedulePreview());
  $('#projectScheduleServices').addEventListener('change',()=>resetProjectSchedulePreview('Scheduled work changed. Preview task creation again before saving.'));
  function toggleScheduleScope(){const enabled=el('service_code').value==='TAX-COMP',section=$('#projectScheduleScope');section.hidden=!enabled;section.querySelectorAll('input[name="obligations"]').forEach(input=>input.disabled=!enabled);}
  el('project_name').oninput=()=>{manual=!!el('project_name').value;};el('client_id').onchange=()=>{lastDefaultsKey='';firms();};el('firm_id').onchange=()=>{lastDefaultsKey='';applyClientDefaults();projectConflict();staff();name();checkProjectClientSetup();};el('service_code').onchange=()=>{lastDefaultsKey='';if(el('service_code').value==='TAX-COMP'){el('pack').value='Tax Compilation';el('frequency').value='Monthly';}applyClientDefaults();toggleScheduleScope();projectConflict();name();};el('starts_on').onchange=()=>{name();refreshScheduleServices();checkProjectClientSetup();};firms();toggleScheduleScope();syncCatchupEnd();if(id){el('client_id').disabled=true;el('firm_id').disabled=true;}
  for(const n of ['client_id','firm_id','service_code','frequency','pack','assigned_to','reviewer_id'])el(n).required=true;
 }
 // A return to KRA is not in this list: it is linked to its tax computation first, on the task page.
 const TASK_FINISH=[['Supporting task','The preparer completes it, no review'],['Compilation review','Someone else reviews it, then it is closed'],['Service deliverable','Reviewed, approved by the client in writing, then delivered']];
 function newTask(defaults={}){
  const internAllowed=['PARTNER','MANAGER'].includes(d().me.category_code);
  modal('Create task',form(select('project_id','Project *',d().projects.filter(p=>p.status!=='Archived'&&!p.client_hold).map(p=>[p.project_id,p.project_name]),defaults.project_id||selected)+field('task_name','Task name *',defaults.task_name||'','text','required maxlength="200"')+select('assigned_to',internAllowed?'Assign to an Assistant or Intern *':'Assign to an Assistant *',[])+`<label>Task type *<select name="task_type_id" data-task-types><option value="">Loading…</option></select></label>`+(seesHours()?field('expected_hours','Expected hours (leave blank to use the task type)','','number','min="0.25" max="2000" step="0.25"'):'')+'<label class="full check"><input type="checkbox" name="unassigned"> Leave unassigned for now. It goes to the Unassigned list, where an Assistant can ask to take it.</label>'+field('period_start','Period from (if any)',defaults.period_start||'','date')+field('period_end','Period to',defaults.period_end||'','date')+field('due_date','Due date · 5:00 PM EAT *',today(),'date','required')+select('profile','How it is finished *',TASK_FINISH,defaults.profile||'Supporting task')+select('reviewer_id','Reviewer *',[])+`<label class="full">Instructions<textarea name="description" maxlength="2000">${esc(defaults.description||'')}</textarea></label><label><input type="checkbox" name="requires_document">Requires a document upload</label>`),f=>request({...Object.fromEntries(f),action:'task_create',unassigned:f.has('unassigned'),requires_document:f.has('requires_document')}));
  const f=$('#editForm');f.elements.project_id.required=true;f.elements.assigned_to.required=true;const saveBtn=f.querySelector('button[type="submit"]'),syncSave=()=>{const open=f.elements.unassigned.checked;f.elements.assigned_to.disabled=open;f.elements.assigned_to.required=!open;if(saveBtn)saveBtn.disabled=!open&&!f.elements.assigned_to.value;};f.elements.assigned_to.addEventListener('change',syncSave);f.elements.unassigned.addEventListener('change',syncSave);f.elements.project_id.onchange=()=>{const p=d().projects.find(p=>p.project_id===f.elements.project_id.value);f.elements.assigned_to.innerHTML=opts(candidates(p?.handling_firm_id).filter(s=>s.category_code==='ASSISTANT'||internAllowed&&s.category_code==='INTERN').map(s=>[s.staff_id,nameAndNumber(s)]),'');reviewers();syncSave();};
  // The reviewer is never the person doing the work. The project's own reviewer is suggested.
  const reviewers=()=>{const p=d().projects.find(p=>p.project_id===f.elements.project_id.value),needs=f.elements.profile.value!=='Supporting task',el=f.elements.reviewer_id,preparer=f.elements.unassigned.checked?'':f.elements.assigned_to.value,list=candidates(p?.handling_firm_id).filter(s=>['PARTNER','MANAGER','SUPERVISOR'].includes(s.category_code)&&s.review_eligible!==false&&s.staff_id!==preparer),was=el.value||(p&&schedule(p.project_id)?.reviewer_id)||'';
   el.innerHTML=opts(list.map(s=>[s.staff_id,nameAndNumber(s)]),list.some(s=>s.staff_id===was)?was:'');el.required=needs;el.disabled=!needs;el.closest('label').hidden=!needs;};
  const period=()=>{const a=f.elements.period_start,b=f.elements.period_end;b.min=a.value;b.required=!!a.value;a.required=!!b.value;};
  for(const n of ['profile','assigned_to','unassigned'])f.elements[n].addEventListener('change',reviewers);for(const n of ['period_start','period_end'])f.elements[n].addEventListener('change',period);
  f.elements.project_id.onchange();fillTaskTypes(f);
 }
 // Forward moves the task to another Assistant. An Intern asks a Supervisor, Manager or Partner for help and keeps the task.
 async function escalate(id){
  const t=d().tasks.find(t=>t.task_id===id),r=await request({action:'task_recipients',task_id:id}),help=d().me.category_code==='INTERN',people=r.recipients.filter(s=>help?['PARTNER','MANAGER','SUPERVISOR'].includes(s.category_code):s.category_code==='ASSISTANT'&&s.staff_id!==t.assigned_to);
  if(!people.length)return notice(help?'Nobody is available to help on this task. Ask your Manager.':'There is no other active Assistant for this task. Use Escalate for a decision instead.',true);
  modal(help?'Ask for help':'Forward to another Assistant',form(`<p class="full"><b>${esc(t.task_name)}</b><br>Now with ${esc(staffName(t.assigned_to)||'nobody')}</p>`+select('assigned_to',help?'Who to ask *':'Forward to *',people.map(s=>[s.staff_id,nameAndNumber(s)]),'')+`<label class="full">${help?'What you need help with *':'What is done, and what is left *'}<textarea name="reason" required minlength="3" maxlength="1000"></textarea></label><p class="info full">${help?'The task stays with you.':'The task moves to this Assistant. Its due date does not change.'} They are alerted, and the message stays in the task history.</p>`,help?'Ask for help':'Forward the task'),f=>request({action:'task_escalate',operation:help?'Escalate':'Forward',assigned_to:f.get('assigned_to'),reason:f.get('reason'),task_id:id,revision:t.revision}));
  $('#editForm').elements.assigned_to.required=true;
 }

 // Escalate for a decision: the task or project stays where it is. The case is followed under Projects & Tasks, Escalations.
 async function raiseCase(taskId,projectId){
  const t=taskId?d().tasks.find(x=>x.task_id===taskId):null,pid=t?t.project_id:projectId,p=d().projects.find(x=>x.project_id===pid);if(!p)return;
  await ctx.escalations().raise({task:t,project:p,clientName:clientName(p.client_id)});
 }
 async function paintPartnerEscalations(){
  const box=$('#homePartnerEscalations');if(!box)return;let rows=[];
  try{rows=((await request({action:'partner_escalation_list'})).escalations||[]);}catch(e){box.querySelector('.compact-empty').textContent='Escalations could not be loaded. Refresh Home to try again.';return;}
  const head=box.querySelector('.section-head').outerHTML.replace('</div></div>',`</div><span class="badge ${rows.length?'bad':''}">${rows.length}</span></div>`);
  box.innerHTML=head+(rows.map(e=>`<div class="home-exception-row"><div><b>${esc(e.client_name)}</b><small>${esc(e.task_name||e.project_name)} · from ${esc(e.raiser_name)} · ${esc(stamp(e.created_at))}</small><span class="preserve-lines">${esc(e.reason)}</span></div>${e.raised_by===d().me.staff_id?'<small>Another Partner answers this</small>':`<button type="button" class="primary" data-v6="answer-partner-escalation" data-id="${esc(e.escalation_id)}">Answer</button>`}</div>`).join('')||'<p class="muted compact-empty">Nothing is waiting for the Partners.</p>');
 }
 async function answerPartnerEscalation(id){
  const e=((await request({action:'partner_escalation_list'})).escalations||[]).find(x=>x.escalation_id===id);if(!e)return notice('This was already answered. Refresh Home.');
  modal('Answer escalation',form(`<p class="full"><b>${esc(e.client_name)}</b> · ${esc(e.project_name)}${e.task_name?` · ${esc(e.task_name)}`:''}</p><p class="info full"><b>${esc(e.raiser_name)}</b> writes: <span class="preserve-lines">${esc(e.reason)}</span></p><label class="full">Your decision or instruction *<textarea name="note" required minlength="10" maxlength="1000" placeholder="What should be done, and by whom."></textarea></label><p class="info full">${esc(e.raiser_name)} is alerted with your answer.</p>`,'Send answer'),f=>request({action:'partner_escalation_answer',escalation_id:id,note:f.get('note')}),()=>{},{successMessage:'Answered. The person who escalated has been alerted.'});
 }
 async function answerEscalation(id){
  const e=((await request({action:'task_escalation_list'})).escalations||[]).find(x=>x.escalation_id===id);if(!e)return notice('This was already answered. Refresh Home.');
  modal('Answer escalation',form(`<p class="full"><b>${esc(e.client_name)}</b> · ${esc(e.project_name)}${e.task_name?` · ${esc(e.task_name)}`:''}</p><p class="info full"><b>${esc(e.raiser_name)}</b> writes: <span class="preserve-lines">${esc(e.reason)}</span></p><label class="full">Your decision or instruction *<textarea name="note" required minlength="10" maxlength="1000" placeholder="What should be done, and by whom."></textarea></label><p class="info full">${esc(e.raiser_name)} is alerted with your answer.</p>`,'Send answer'),f=>request({action:'task_escalation_resolve',escalation_id:id,note:f.get('note')}),()=>{},{successMessage:'Answered. The person who escalated has been alerted.'});
 }

 async function handover(id){
  const t=d().tasks.find(t=>t.task_id===id);if(!t)return;
  modal('Hand over unfinished work',form(`<p class="full"><b>${esc(t.task_name)}</b></p>`+select('scope','What are you handing over? *',[['task','This task only'],['project','All my open tasks on this project']],'task')+`<label class="full"><input type="checkbox" name="confirm" required> I cannot complete this work and am handing it over to my Supervisor, Manager or Partner for reallocation.</label>${handoverFields()}<p class="info full">Nothing moves yet. A Supervisor, Manager or Partner is alerted and chooses another staff member, who confirms receiving the work. Your checklist stays in the task history.</p>`,'Send handover'),f=>request({action:'task_handover_request',project_id:t.project_id,task_id:f.get('scope')==='project'?null:id,...handoverPayload(f)}),()=>{},{successMessage:'Handover sent. A Supervisor, Manager or Partner will reallocate it.'});
  $('#editForm').elements.scope.required=true;
 }
 async function pickStaff(projectId,exclude){const r=await request({action:'task_handover_candidates',project_id:projectId,exclude});return r.candidates.map(s=>[s.staff_id,`${nameAndNumber(s)} · ${s.open_tasks} open`]);}
 async function reallocate(id){
  const t=d().tasks.find(t=>t.task_id===id);if(!t)return;const staff=await pickStaff(t.project_id,t.assigned_to);
  modal('Reallocate work',form(`<p class="full"><b>${esc(t.task_name)}</b><br>Currently assigned to ${esc(staffName(t.assigned_to))}</p>`+select('scope','Reallocate *',[['task','This task only'],['project',`All of ${staffName(t.assigned_to)}'s open tasks on this project`]],'task')+select('new_assignee_id','New assignee *',staff)+`<label class="full">Reason *<textarea name="reason" required minlength="10" maxlength="1000" placeholder="Why the work is moving and what the new person needs to know."></textarea></label>`,'Reallocate'),f=>request({action:'task_handover_reallocate',project_id:t.project_id,task_id:f.get('scope')==='task'?id:null,from_staff_id:t.assigned_to,new_assignee_id:f.get('new_assignee_id'),reason:f.get('reason')}),()=>{},{successMessage:'Work reallocated. The new assignee has been alerted.'});
  $('#editForm').elements.scope.required=true;$('#editForm').elements.new_assignee_id.required=true;
 }
 async function decideHandover(id){
  const h=((await request({action:'task_handover_list'})).handovers||[]).find(x=>x.handover_id===id);if(!h)return notice('This handover was already decided. Refresh Home.');
  const staff=await pickStaff(h.project_id,h.requested_by);
  modal('Decide handover',form(`<p class="full"><b>${esc(h.client_name)}</b> · ${esc(h.project_name)}<br>${h.task_name?esc(h.task_name):'All of the requester\'s open tasks on this project'}</p><p class="info full"><b>${esc(who(h.requester,h.requester_name))}</b> hands over:</p><div class="full">${checklistView(h,esc)}</div>`+select('decision','Decision *',['Reallocated','Declined'],'Reallocated')+select('new_assignee_id','Reallocate to',staff)+`<label class="full">Note * (at least 10 characters)<textarea name="note" required minlength="10" maxlength="1000" placeholder="Instructions for the new assignee, or why the handover is declined."></textarea></label>`,'Confirm decision'),f=>request({action:'task_handover_decide',handover_id:id,decision:f.get('decision'),new_assignee_id:f.get('decision')==='Reallocated'?f.get('new_assignee_id'):null,note:f.get('note')}),()=>{},{successMessage:'Handover decided. The requester has been alerted.'});
  const f=$('#editForm');f.elements.decision.required=true;f.elements.decision.onchange=()=>{f.elements.new_assignee_id.required=f.elements.decision.value==='Reallocated';f.elements.note.required=f.elements.decision.value==='Declined';};f.elements.decision.onchange();
 }
 const stamp=v=>new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'}).format(new Date(v));
 async function paintHandovers(){
  const box=$('#homeHandovers');if(!box)return;let rows=[],open=[];
  try{const [asked,receipts]=await Promise.all([request({action:'task_handover_list'}),request({action:'task_handover_list',receipts:true})]);rows=(asked.handovers||[]).filter(h=>h.requested_by!==d().me.staff_id);open=receipts.handovers||[];}catch(e){box.querySelector('.compact-empty').textContent='The handover list could not be loaded. Refresh Home to try again.';return;}
  const head=box.querySelector('.section-head').outerHTML.replace('</div></div>',`</div><span class="badge ${rows.length?'warn':''}">${rows.length}</span></div>`);
  box.innerHTML=head+(rows.map(h=>`<div class="home-exception-row"><div><b>${esc(h.client_name)}</b><small>${esc(h.task_name||'All open tasks')} · ${esc(h.project_name)} · from ${esc(who(h.requester,h.requester_name))} · ${esc(stamp(h.created_at))}</small>${checklistView(h,esc)}</div><button type="button" data-v6="handover-decide" data-id="${esc(h.handover_id)}">Decide</button></div>`).join('')||'<p class="muted compact-empty">No handovers are waiting.</p>')
   +(open.length?`<h3>Not confirmed yet by the new person</h3>${open.map(h=>receiptRow(h,{esc,stamp})).join('')}`:'');
 }
 // What was handed to the person signed in and still needs their confirmation. Nothing shows when nothing waits.
 async function paintReceipts(){
  const box=$('#homeReceipts');if(!box)return;let rows=[];
  try{rows=((await request({action:'task_handover_list',receipts:true})).handovers||[]).filter(h=>h.mine);}catch(e){box.hidden=false;box.innerHTML='<p class="muted">Work handed to you could not be loaded. Refresh Home to try again.</p>';return;}
  box.hidden=!rows.length;box.innerHTML=rows.length?`<div class="section-head"><div><h2>Handed to you</h2><p class="muted">Check that you have what you need, then confirm. The work is already yours.</p></div><span class="badge warn">${rows.length}</span></div>${rows.map(h=>receiptRow(h,{esc,stamp})).join('')}`:'';
 }
 async function receipt(id,status){
  const missing=status==='Missing';
  modal(missing?'Something is missing':'Confirm receipt',form(`<p class="info full">${missing?'The person who handed over and the one who moved the work are alerted. The work stays with you.':'You confirm that you have read the checklist, can open the working papers and know what is left to do.'}</p><label class="full">${missing?'What is missing? *':'Note'}<textarea name="note" ${missing?'required minlength="10"':''} maxlength="1000"></textarea></label>`,missing?'Send':'Confirm receipt'),f=>request({action:'task_handover_receipt',handover_id:id,status,note:f.get('note')||''}),()=>{},{successMessage:missing?'Sent. They have been alerted.':'Receipt confirmed.'});
 }
 async function paintTaskHandovers(id){
  const box=$('#taskHandovers');if(!box||box.dataset.taskId!==id)return;let rows=[];
  try{rows=(await request({action:'task_handover_list',task_id:id,history:true})).handovers||[];}catch(e){return;}
  box.innerHTML=rows.length?rows.map(h=>`<div class="task"><div><strong>Handover ${esc(h.status.toLowerCase())}</strong> · ${esc(who(h.requester,h.requester_name))}${checklistView(h,esc)}<small>${esc(stamp(h.created_at))} EAT${h.new_assignee_name?` · to ${esc(who(h.new_assignee,h.new_assignee_name))}`:''}${h.decided_by_name?` · decided by ${esc(who(h.decider,h.decided_by_name))}`:''}${h.status==='Declined'&&h.decision_note?` · ${esc(h.decision_note)}`:''}</small>${h.receipt_status?`<small><b>${esc(receiptWords(h))}</b>${h.receipt_note?`: ${esc(h.receipt_note)}`:''}</small>`:''}</div>${receiptButtons(h,esc)}</div>`).join(''):'';
 }

 const partnerExempt=()=>d().me.category_code==='PARTNER'&&(d().policies||[]).some(p=>p.policy_code==='PARTNER_TIME_POLICY'&&p.status==='Signed_Off');
 const partnerTimeShell=()=>'<div id="partnerTimeBox" class="card inner"><h3>Partner time (read-only)</h3><p class="muted">Partner time is approved and locked when it is saved. It is listed here so a second Partner can see it. A correction is a reversing entry made by a second Partner, with a written reason.</p><div id="partnerTimeRows"><p class="muted" role="status">Loading Partner time…</p></div></div>';
 async function paintPartnerTime(){
  const box=$('#partnerTimeRows');if(!box)return;let rows=[];
  try{rows=(await request({action:'timesheet_partner_list',days:90})).entries||[];}catch(e){box.innerHTML=`<p class="info">${esc(e.message)}</p>`;return;}
  box.innerHTML=rows.length?`<div class="scroll"><table><thead><tr><th>Date / Partner</th><th>Client / project</th><th>Hours</th><th>Status</th><th>Action</th></tr></thead><tbody>${rows.map(t=>`<tr><td>${shortDate(t.work_date)}<small>${esc(t.staff_name)}${t.own?' (you)':''}</small></td><td>${esc(t.client_name)}<small>${esc(t.project_name)} · ${esc(t.description)}</small></td><td>${Number(t.hours).toFixed(2)}<small>${t.billable?'Billable':'Non-billable'}</small></td><td>${badge(t.reversed?'Corrected':'Approved')}<small>Auto-approved</small></td><td>${t.own?'<small>A second Partner can correct this</small>':t.reversed?'—':`<button data-v6="reverse-time" data-id="${esc(t.timesheet_id)}">Correct (second Partner)</button>`}</td></tr>`).join('')}</tbody></table></div>`:empty('No auto-approved Partner time in the last 90 days.');
 }
 // Expected task hours. Shown and set only for Engagement Partners and selected Managers; the server leaves the figures out for everyone else.
 const seesHours=()=>d().me.sees_time_budget===true;
 const h2=n=>Number(n||0).toFixed(2);
 async function fillTaskTypes(f){const el=f?.querySelector('[data-task-types]');if(!el)return;
  try{const r=await request({action:'task_types_list'}),types=(r.types||[]).filter(t=>(t.kind||'Task type')==='Task type'&&t.active!==false);
   el.innerHTML=types.length?'<option value="">Choose the task type…</option>'+types.map(t=>`<option value="${esc(t.standard_id)}">${esc(t.label)}</option>`).join(''):'<option value="">No task types yet</option>';
   el.required=types.length>0&&!seesHours();
   if(!types.length)el.closest('label').insertAdjacentHTML('afterend',`<p class="info full" role="status">No task types have been added yet. ${seesHours()?'Add them under Time & Attendance, Standard hours, or enter the expected hours here.':'The task can still be created. An Engagement Partner or selected Manager adds the task types.'}</p>`);
  }catch(e){el.innerHTML='<option value="">Task types could not be loaded</option>';}}
 function hoursNote(taskId){if(!seesHours())return '';const t=d().tasks.find(t=>t.task_id===taskId);if(!t)return '';
  if(t.expected_hours==null)return '<span class="info">This task has no expected hours yet.</span>';
  const e=Number(t.expected_hours),l=Number(t.logged_hours||0);return `<span class="info">Task so far: <b>${h2(l)}</b> of <b>${h2(e)}</b> expected hours${l>e?` · <b>${h2(l-e)} over</b>`:''}. Staff are not shown expected hours.</span>`;}
 function setTaskHours(id){const t=d().tasks.find(t=>t.task_id===id)||{};
  modal('Set expected hours',form(`<p class="info full">${esc(t.task_name||'Task')}${t.project_id?' · '+esc(projectName(t.project_id)):''}. Expected hours are seen only by Engagement Partners and selected Managers. Time is never blocked; time over the expected hours is listed for you. Every change is recorded with your name and reason.</p><input type="hidden" name="task_id" value="${esc(id)}">`+field('expected_hours','Expected hours *',t.expected_hours??'','number','required min="0.25" max="2000" step="0.25"')+'<label class="full">Reason *<textarea name="reason" required minlength="10" maxlength="1000"></textarea></label>'+(t.template_key?'<label class="full"><input type="checkbox" name="save_as_standard">Also make this the standard for this recurring task from now on, and fill open ones that have none</label>':'')),
   async f=>{const r=await request({...Object.fromEntries(f),action:'task_hours_set',save_as_standard:f.has('save_as_standard')});if(r.project_warning)notice(r.project_warning);return r;});}
 async function hoursReview(){const r=await request({action:'task_hours_review'}),who=id=>esc(staffName(id)),name=x=>`${esc(x.task_name)}<small>${esc(projectName(x.project_id))} · ${who(x.assigned_to)}</small>`;
  const over=r.over.length?`<div class="scroll"><table><thead><tr><th>Task</th><th>Expected</th><th>Logged</th><th>Over</th><th></th></tr></thead><tbody>${r.over.map(x=>`<tr><td>${name(x)}</td><td>${h2(x.expected_hours)}</td><td>${h2(x.logged_hours)}<small>${x.percent_used}%</small></td><td><b>${h2(x.over_hours)}</b></td><td><button type="button" data-v6="hours-set" data-id="${esc(x.task_id)}">Change</button></td></tr>`).join('')}</tbody></table></div>`:empty('No task has passed its expected hours.');
  const missing=r.missing.length?`<div class="scroll"><table><thead><tr><th>Task</th><th>Kind</th><th>Logged so far</th><th></th></tr></thead><tbody>${r.missing.map(x=>`<tr><td>${name(x)}</td><td>${x.recurring?'Recurring':'One-off'}</td><td>${h2(x.logged_hours)}</td><td><button type="button" data-v6="hours-set" data-id="${esc(x.task_id)}">Set hours</button></td></tr>`).join('')}</tbody></table></div>`:empty('Every open task has expected hours.');
  modal('Task hours and overruns',`<p class="info">Only Engagement Partners and selected Managers see this. ${r.with_hours} task${r.with_hours===1?' has':'s have'} expected hours.</p><h3>Over expected hours (${r.over.length})</h3>${over}<h3>Open tasks with no expected hours (${r.missing.length})</h3>${missing}`);}
 async function hoursStandards(){const r=await request({action:'task_types_list'}),rows=r.types||[],list=k=>rows.filter(t=>t.kind===k);
  const table=(k,none)=>list(k).length?`<div class="scroll"><table><thead><tr><th>Name</th><th>Standard hours</th><th>Status</th><th></th></tr></thead><tbody>${list(k).map(t=>`<tr><td>${esc(t.label)}</td><td>${h2(t.expected_hours)}</td><td>${t.active?'In use':'Not in use'}</td><td><button type="button" data-v6="hours-standard-edit" data-id="${esc(t.standard_id)}">Edit</button></td></tr>`).join('')}</tbody></table></div>`:empty(none);
  hoursStandards.rows=rows;
  modal('Standard hours',`<p class="info">A task type is chosen when a task is created by hand; the task takes these hours without the creator seeing them. A recurring task takes its standard each time it is generated. To add a recurring standard, open Task hours & overruns, set the hours on one such task and tick the box to make it the standard.</p><h3>Task types</h3>${table('Task type','No task types yet. Add the first one.')}<p><button type="button" class="primary" data-v6="hours-standard-edit" data-kind="Task type">+ Add task type</button></p><h3>Recurring tasks</h3>${table('Recurring task','No recurring standards yet.')}`);}
 async function hoursStandardEdit(id,kind){const t=(hoursStandards.rows||[]).find(t=>t.standard_id===id)||{kind:kind||'Task type',active:true};
  modal(id?'Edit standard hours':'Add task type',form(field('label','Name *',t.label||'','text','required minlength="3" maxlength="200"')+field('expected_hours','Standard hours *',t.expected_hours??'','number','required min="0.25" max="2000" step="0.25"')+(id?`<label><input type="checkbox" name="active" ${t.active?'checked':''}>In use</label>`:'')+'<p class="info full">A change applies to tasks created from now on. Tasks that already have expected hours keep them.</p>'),
   f=>request({...Object.fromEntries(f),action:'task_standard_save',standard_id:id||undefined,kind:t.kind,revision:t.revision,active:id?f.has('active'):true}));}
 async function timeSummary(){const r=await request({action:'timesheet_summary',date:today()}),tk=r.shows_task_hours;
  const row=(label,x)=>`<tr><td>${label}<small>${shortDate(x.from)}${x.from===x.to?'':' to '+shortDate(x.to)}</small></td><td>${h2(x.expected_hours)}<small>${x.working_days} working day${x.working_days===1?'':'s'}${x.leave_days?`, ${x.leave_days} on leave`:''}</small></td>${tk?`<td>${h2(x.task_expected_hours)}${x.tasks_without_hours?`<small>${x.tasks_without_hours} with no hours</small>`:''}</td>`:''}<td>${h2(x.logged_hours)}<small>${h2(x.approved_hours)} approved</small></td><td>${h2(x.attended_hours)}</td><td>${x.variance_hours>0?'+':''}${h2(x.variance_hours)}${x.percent_of_expected==null?'':`<small>${x.percent_of_expected}% of expected</small>`}</td></tr>`;
  modal('Expected against actual time',`<p class="info">Expected hours are ${r.expected_daily_hours} a day and ${r.expected_weekly_hours} a week, on working days that are not public holidays or approved leave. Logged hours are the time recorded, not counting rejected entries. Attended hours come from clocking in and out.</p><div class="scroll"><table><thead><tr><th>Period</th><th>Expected at work</th>${tk?'<th>Expected on tasks due</th>':''}<th>Logged</th><th>Attended</th><th>Logged less expected</th></tr></thead><tbody>${row('Today',r.day)}${row('This week',r.week)}${row('This month',r.month)}</tbody></table></div>`);}

 let timesheetPage=null,timeLooks={mine:{view:'all',sort:'newest',size:25,staff_id:''},team:{view:'all',sort:'newest',size:25,staff_id:''}};
 const timeKey=()=>timeFilter==='Team approvals'?'team':'mine',turnTimes=page=>{timesheetState().page=page;invalidateTimesheetPage();ctx.render();},lookTimes=change=>{timeLooks[timeKey()]={...timeLooks[timeKey()],...change};turnTimes(0);};
 const timesKit=createListKit({list:'times',esc,person:()=>d().me.staff_id,modal,form,notice,get:()=>timeLooks[timeKey()],set:lookTimes,move:to=>turnTimes(Math.floor(to/timeLooks[timeKey()].size)),
  exportFile:()=>{const st=timesheetState();return ctx.readTimesheetPage({page:0,week:st.week,firmId:st.firm,approvals:st.approvals,look:timeLooks[timeKey()],out:true});}});
 function invalidateTimesheetPage(){
  if(timesheetPage)timesheetPage={...timesheetPage,result:null,pending:false,error:''};
 }
 function timesheetState(){
  const snapshot=d(),firm=ctx.firm()||null,approvals=timeFilter==='Team approvals';
  if(timesheetPage?.snapshot!==snapshot||timesheetPage.firm!==firm||timesheetPage.week!==week||timesheetPage.approvals!==approvals){
   timesheetPage={snapshot,firm,week,approvals,page:0,result:null,pending:false,error:''};
  }
  return timesheetPage;
 }
 function findTimeEntry(id){
  return (timesheetPage?.snapshot===d()?timesheetPage.result?.rows.find(row=>row.timesheet_id===id):null)
   ||d().timesheets.find(row=>row.timesheet_id===id);
 }
 async function loadTimesheetPage(state){
  if(state.pending||state.result||state.error)return;
  state.pending=true;
  try{
   const result=await ctx.readTimesheetPage({page:state.page,week:state.week,firmId:state.firm,approvals:state.approvals,look:timeLooks[state.approvals?'team':'mine']});
   if(timesheetPage===state)state.result=result;
  }catch(error){if(timesheetPage===state)state.error=error.message;}
  finally{
   state.pending=false;
   if(timesheetPage===state&&d()===state.snapshot&&$('#timesheetPage'))ctx.render();
  }
 }
 function prepareTimesheetPage(){
  week=week||dates();
  const state=ctx.readTimesheetPage&&Array.isArray(d().workspace_sections)&&timeFilter!=='Partner time'?timesheetState():null;
  if(state)void loadTimesheetPage(state);
  return state;
 }
 function time(){
  const state=prepareTimesheetPage(),paged=ctx.readTimesheetPage&&Array.isArray(d().workspace_sections);
  const end=new Date(Date.parse(week+'T00:00:00Z')+6*86400000).toISOString().slice(0,10),pids=paged?null:new Set(ctx.filtered().projects.map(p=>p.project_id));
  const rows=paged?state?.result?.rows||[]:d().timesheets.filter(t=>(!ctx.firm()||pids.has(t.project_id))&&(timeFilter==='Team approvals'?t.status==='Submitted'&&t.staff_id!==d().me.staff_id:t.staff_id===d().me.staff_id&&t.work_date.slice(0,10)>=week&&t.work_date.slice(0,10)<=end));
  const team=timeFilter==='Team approvals',people=team?[...new Map([...(d().staff||[]),...(d().candidates||[])].map(x=>[x.staff_id,staffName(x.staff_id)])).entries()].sort((a,b)=>a[1].localeCompare(b[1])):[];
  const controls=state?`${team?`<div class="filters">${select('timeStaff','Staff',people,timeLooks.team.staff_id,'Everyone')}</div>`:''}${timesKit.views(state.result?.views,team?['draft','submitted','approved','rejected']:['old'])}${timesKit.tools()}`:'';
  const pagination=state?.result?timesKit.pages({offset:state.page*state.result.page_size,total:state.result.total,shown:rows.length})+(rows.length&&state.result.hours!=null?`<p class="muted">${Number(state.result.hours).toFixed(2)} hours in this list.</p>`:''):'';
  return `<section class="card" ${state?'id="timesheetPage"':''}>${pageFrame({title:'My time',esc,heading:['INTERN','ADMIN'].includes(d().me.category_code)?'h2':'h1',primary:{label:'+ Log time',data:{'data-v6':'time'}},
   more:[{label:'Expected against actual',data:{'data-v6':'time-summary'}},...(seesHours()?[{label:'Task hours & overruns',data:{'data-v6':'hours-review'}},{label:'Standard hours',data:{'data-v6':'hours-standards'}}]:[]),...(leader()?[{label:'Staff roster & access',data:{'data-view':'staff'}}]:[])],
   help:{steps:['Record time against your assigned tasks.','Submitted time goes to a Manager. Approved entries are locked.']}})}<div class="filters">${field('week','Week beginning',week,'date')}${select('timeFilter','View',leader()?['My time','Team approvals',...(d().me.category_code==='PARTNER'?['Partner time']:[])]:['My time'],timeFilter)}</div>${timeFilter==='Partner time'&&d().me.category_code==='PARTNER'?partnerTimeShell():''}<div class="week-grid"${timeFilter==='Partner time'?' hidden':''}>${Array.from({length:7},(_,i)=>{let date=new Date(Date.parse(week+'T00:00:00Z')+i*86400000).toISOString().slice(0,10);return `<div><small>${shortDate(date)}</small><b>${(state?Number(state.result?.hours_by_day[date]||0):rows.filter(r=>r.work_date.slice(0,10)===date).reduce((s,r)=>s+Number(r.hours),0)).toFixed(2)}h</b></div>`;}).join('')}</div>${controls}<div class="scroll"><table data-views="Status"><thead><tr><th>Date / staff</th><th>Project / work</th><th>Hours</th><th>Status</th><th>Action</th></tr></thead><tbody>${rows.map(t=>`<tr><td>${shortDate(t.work_date)}<small>${esc(staffName(t.staff_id))}</small></td><td>${esc(projectName(t.project_id))}<small>${esc(t.description)}</small>${t.review_note?`<small>${esc(t.review_note)}</small>`:''}</td><td>${Number(t.hours).toFixed(2)}<small>${t.billable?'Billable':'Non-billable'}</small></td><td>${badge(t.status)}${t.is_auto_approved?'<small>Auto-approved (Partner policy)</small>':''}</td><td>${t.staff_id===d().me.staff_id&&['Draft','Rejected'].includes(t.status)?`<button data-v6="time" data-id="${t.timesheet_id}">Edit / submit</button>`:leader()&&t.staff_id!==d().me.staff_id&&t.status==='Submitted'?`<button data-v6="review-time" data-id="${t.timesheet_id}">Review</button>`:leader()&&t.staff_id!==d().me.staff_id&&t.status==='Approved'&&!t.reverses_id&&!d().timesheets.some(r=>r.reverses_id===t.timesheet_id)?`<button data-v6="reverse-time" data-id="${t.timesheet_id}">Reverse</button>`:'—'}</td></tr>`).join('')}</tbody></table></div>${state?.error?`<p role="alert">${esc(state.error)}</p><button type="button" data-v6="timesheet-retry">Retry</button>`:state&&!state.result?'<p role="status">Loading time entries…</p>':rows.length||timeFilter==='Partner time'?'':empty('No time entries for this view.')}${pagination}</section>`;
 }
 function editTime(id,taskId,suggest){const t=findTimeEntry(id)||{},tasks=d().tasks.filter(t=>t.assigned_to===d().me.staff_id),sec=suggest?.seconds??t.timer_seconds,say=sec!=null?`${Math.floor(sec/3600)} h ${Math.floor(sec%3600/60)} min`:'';
  const startTask=t.task_id||suggest?.task_id||taskId,startDate=t.work_date?.slice(0,10)||suggest?.work_date||today(),startHours=t.hours||(suggest?Math.max(0.01,Math.round(Number(suggest.seconds||0)/36)/100):'');
  modal(id?'Edit time entry':'Log time',form((say?`<p class="info full" role="status">The timer suggested <b>${say}</b>. Type the hours you actually worked. <b>The hours you key in are what is recorded</b>, not the timer.</p>`:'')+(suggest&&!id?`<input type="hidden" name="timer_seconds" value="${Number(suggest.seconds)}">`:'')+select('task_id','Your assigned task *',tasks.map(t=>[t.task_id,t.task_name+' · '+projectName(t.project_id)]),startTask)+field('work_date','Work date *',startDate,'date',`required max="${today()}"`)+field('hours','Hours worked *',startHours,'number','required min="0.01" max="24" step="0.01"')+(partnerExempt()?'<p class="info full" role="status">Under the Partner Time Policy your time is approved and locked when you save it. A second Partner can see it and is the only person who can correct it.</p><input type="hidden" name="status" value="Submitted">':select('status','Save as',['Draft','Submitted'],t.status==='Rejected'?'Draft':t.status||'Draft'))+`<label class="full">Work description *<textarea name="description" required maxlength="2000">${esc(t.description||'')}</textarea></label><label><input type="checkbox" name="billable" ${t.billable!==false?'checked':''}>Billable work</label>`),f=>request({...Object.fromEntries(f),action:'timesheet_save',timesheet_id:id,revision:t.revision,task_id:t.task_id||f.get('task_id'),billable:f.has('billable')}),undefined,{draft:timeDraft(id,t,startTask,suggest)});if(id)$('#editForm').elements.task_id.disabled=true;
 }
 // Build 2904: an unfinished time entry is kept as a private draft. It records nothing: resuming refills the form and the person still presses Save.
 const timeDraft=(id,t,taskId,suggest)=>({kind:'time_entry',key:`time:${id||'new-'+(taskId||'any')}`,title:form=>`Time entry · ${form.elements.work_date?.value||''} · ${form.elements.hours?.value||'0'} h`,
  meta:{timesheet_id:id||'',task_id:taskId||'',revision:t.revision??null,timer_seconds:suggest&&!id?Number(suggest.seconds):null}});
 function resumeTimeDraft(dr){
  const m=dr.payload?.meta||{},id=m.timesheet_id||'',t=id?findTimeEntry(id):null;
  if(id&&!t){notice('That time entry is no longer in your list, so the draft cannot be used. It is kept; discard it from Home when you no longer need it.',true);return;}
  if(t&&!['Draft','Rejected'].includes(t.status)){notice(`That time entry is now ${t.status} and cannot be changed, so the draft cannot be used. It is kept; discard it from Home when you no longer need it.`,true);return;}
  editTime(id||null,m.task_id||undefined,m.timer_seconds?{seconds:m.timer_seconds,task_id:m.task_id,work_date:dr.payload?.fields?.work_date}:undefined);
  const f=$('#editForm');if(!f)return;
  const saved={...(dr.payload?.fields||{})};
  applyFields(f,saved);
  const notes=[t&&m.revision!=null&&String(m.revision)!==String(t.revision)?'This time entry was changed after you saved the draft. Check the values before you save.':'',m.task_id&&!d().tasks.some(x=>x.task_id===m.task_id&&x.assigned_to===d().me.staff_id)?'The task in your draft is no longer assigned to you. Choose a task before you save.':''].filter(Boolean).join(' ');
  if(notes)$('#editorNotice').textContent=notes;
  ctx.drafts?.()?.current()?.markSaved(dr.saved_at);
 }
 async function report(id){const r=await request({action:'project_report',project_id:id});const table=(headers,rows)=>`<div class="scroll"><table><thead><tr>${headers.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(x=>`<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,cash=x=>Number(x||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
  const opening=r.opening?.opening_journal_posted?'Opening journal posted for the project year':r.opening?.source_staged?'Opening TB staged · import and independent posting required':r.opening?.status==='No opening balances'?'No opening balances confirmed':'Opening balance setup pending';
  const activityRows=[['Section','Category','Count / hours','Overdue / duplicates'],...r.tasks.map(x=>['Tasks',x.status,x.count,x.overdue]),...r.time.map(x=>['Time',staffName(x.staff_id)+' · '+x.status,x.hours,'']),...r.imports.map(x=>['Import',x.dataset,x.imported,x.duplicates])];
  const taskPeriodRows=r.task_periods.map(x=>[`${shortDate(x.period_start)}–${shortDate(x.period_end)}`,x.status,x.tasks,x.overdue]);
  const periodRows=r.accounting.map(x=>[`${shortDate(x.starts_on)}–${shortDate(x.ends_on)}`,x.status,x.posted_journals,x.pending_journals,cash(x.posted_debits),cash(x.posted_credits),cash(Number(x.posted_debits)-Number(x.posted_credits))]);
  const invoiceRows=r.invoices.map(x=>[shortDate(x.period_start),x.status,x.invoice_count,cash(x.net),cash(x.vat),cash(x.gross),cash(x.paid)]);
  const periodImportRows=(r.period_imports||[]).map(x=>[esc(x.kind),`${shortDate(x.starts_on)}–${shortDate(x.ends_on)}`,esc(x.status),x.source_rows,cash(x.net_or_gross),cash(x.vat_or_paye),cash(x.gross_or_employer_costs)]);
  const feeRows=r.fee_schedules.map(x=>[x.frequency,shortDate(x.starts_on),x.ends_on?shortDate(x.ends_on):'Ongoing',x.status,cash(x.amount_ex_vat),`${Number(x.vat_rate||16).toFixed(2)}%`,x.description]);
  const hasOpening=r.opening?.opening_journal_posted||r.opening?.source_staged||r.opening?.status==='No opening balances';
  modal('Project & period report',`<p><b>${esc(r.project?.client||clientName(d().projects.find(p=>p.project_id===id)?.client_id))}</b> · ${esc(projectName(id))}</p><p>Project status: <b>${esc(r.project?.status||'Unknown')}</b> · Client financial year-end: <b>${esc(r.project?.financial_year_end||'Not set')}</b> · Opening balance: <b>${esc(opening)}</b></p>${r.project?.status==='Draft'?`<p class="info">Draft projects do not release new tasks. Resolve the opening balance, complete the engagement checks and activate the project before relying on period reports.${r.tasks.reduce((n,x)=>n+Number(x.count||0),0)?' Existing test tasks remain in history; the updated gate prevents additional tasks until activation.':''}</p>`:''}
   <h3>Task progress</h3>${table(['Status','Tasks','Overdue'],r.tasks.map(x=>[x.status,x.count,x.overdue]))}
   <h3 class="section-space">Task status by reporting period</h3>${table(['Period','Status','Tasks','Overdue'],taskPeriodRows)}
   <h3 class="section-space">Reporting periods and posted ledger</h3>${r.accounting_available?table(['Financial period','Status','Posted journals','Pending journals','Posted debits','Posted credits','Difference'],periodRows):'<p class="info">Financial period totals are restricted to staff with finance access. Open Client accounting & profit for the full ledger report.</p>'}
   ${r.accounting_available&&periodRows.some(x=>Number(String(x[6]).replaceAll(',',''))!==0)?'<p class="info">A debit/credit difference is shown for review. The detailed trial balance remains in Client accounting & profit.</p>':''}
   <h3 class="section-space">Recurring fee setup</h3>${r.accounting_available?table(['Frequency','Starts','Ends','Status','Net fee','VAT rate','Invoice description'],feeRows):'<p class="muted">Fee details are available in Finance for authorised staff.</p>'}
   <h3 class="section-space">Invoices by reporting period</h3>${r.accounting_available?table(['Invoice period','Status','Invoices','Net','VAT','Gross','Paid'],invoiceRows):'<p class="muted">Invoice totals are available in Finance for authorised staff.</p>'}
   <h3 class="section-space">Time recorded</h3>${table(['Staff','Status','Hours'],r.time.map(x=>[staffName(x.staff_id),x.status,x.hours]))}
   <h3 class="section-space">Excel imports</h3>${table(['Source period','Dataset','Source rows','New','Duplicates','Rejected'],r.imports.map(x=>[`${shortDate(x.period_start)}–${shortDate(x.period_end)}`,x.dataset,x.source_rows,x.imported,x.duplicates,x.rejected]))}
   <h3 class="section-space">Sales and payroll imports</h3>${table(['Type','Reporting period','Status','Source rows','Sales net / payroll gross','Output VAT / PAYE','Gross sales / employer costs'],periodImportRows)}${!r.accounting_available?'<p class="muted">Payroll totals are visible only to staff with finance access.</p>':''}
   <h3 class="section-space">Purchase and expenditure mapping</h3>${table(['Source period','Route','Category','Rows'],r.mapping.map(x=>[`${shortDate(x.period_start)}–${shortDate(x.period_end)}`,x.route||'Missing',x.category_code||'Needs mapping',x.rows]))}
   <p class="muted section-space">The report connects task periods, upload status, mapping and posted ledger summaries. Uploaded files remain source data. Opening TB setup is shown separately from evidence. Use Client accounting & profit for the full trial balance and profit report.</p>
   ${hasOpening?`<button data-ledger="open" data-id="${id}">Open Client accounting & profit</button> `:''}<button id="exportReport">Download CSV</button>`);
  const exportRows=[...activityRows,['Financial year-end',r.project?.financial_year_end||'Not set','',opening],['Task period','Status','Tasks','Overdue'],...taskPeriodRows,['Accounting period','Status','Posted journals','Pending journals','Posted debits','Posted credits','Difference'],...periodRows,['Fee frequency','Starts','Ends','Status','Net fee','VAT rate','Invoice description'],...feeRows,['Invoice period','Status','Invoices','Net','VAT','Gross','Paid'],...invoiceRows,['Period import type','Reporting period','Status','Source rows','Sales net / payroll gross','Output VAT / PAYE','Gross sales / employer costs'],...periodImportRows,['Purchase period','Route','Category','Rows'],...r.mapping.map(x=>[`${shortDate(x.period_start)}–${shortDate(x.period_end)}`,x.route||'Missing',x.category_code||'Needs mapping',x.rows])];
  $('#exportReport').onclick=()=>{const csv=exportRows.map(row=>row.map(v=>{let x=String(v??'');if(/^[=+@\-\t\r]/.test(x))x="'"+x;return '"'+x.replace(/"/g,'""')+'"';}).join(',')).join('\r\n'),u=URL.createObjectURL(new Blob([csv],{type:'text/csv'})),a=document.createElement('a');a.href=u;a.download='Project_period_report.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 }
 async function preview(id){const r=await request({action:'schedule_preview',project_id:id}),fye=r.financial_year_end?`Client financial year ends ${String(r.financial_year_end.day).padStart(2,'0')}/${String(r.financial_year_end.month).padStart(2,'0')}. Quarterly and annual tasks follow that year-end; weekly periods run Monday–Sunday.`:'Schedule periods follow the client reporting settings.',catchup=r.catchup_task?`<p class="info"><b>One catch-up upload task:</b> ${shortDate(r.catchup_task.starts_on)}–${shortDate(r.catchup_task.ends_on)}. Recurring work starts from the current schedule date. Imports and reports remain separated by reporting period.</p>`:'';modal('Upcoming schedule',`<p>Preview only. These tasks will be created when their release dates arrive. All times use East Africa Time.</p><p class="muted">${fye}</p>${catchup}${pendingTaxMonthsHtml(r.pending_tax_months,esc)}${r.occurrences.map(o=>`<div class="task"><div><b>${esc(o.task_name)}</b><small>Period ${shortDate(o.period_start)}–${shortDate(o.period_end)}</small><small>Creates ${shortDate(o.release_at)} · Due ${shortDate(o.due_at)}</small></div></div>`).join('')||empty('No future recurring tasks in the next 40 days.')}`);}
 async function importWorkbook(id,settings={}){
  notice('Opening the workbook and preparing its preview…');
  let r;try{r=await request({action:'workbook_preview',document_id:id,...settings});}catch(e){notice(e.message,true);throw e;}notice('');
  const t=r.template,b=t?.selected,profile=r.import_profile?.recognised?r.import_profile:null;
  const selected=settings.selected_dataset,detected=t?.dataset||profile?.dataset;
  const kind=selected||detected;
  if(kind==='Sales'||kind==='Payroll')return periodImports.newImport(r.project_id,{kind,document_id:id,...(kind==='Payroll'&&detected==='Payroll'?{sheet_name:r.sheet_name}:{})});
  if(selected&&detected&&detected!==selected){
   const alternatives=r.sheets.filter(s=>!s.unsupported&&s.name!==r.sheet_name);
   const message='This worksheet was recognised as '+detected+'. Choose a '+selected.toLowerCase()+' worksheet or upload the matching file.';
   if(!alternatives.length)throw Error(message);
   return modal('Choose the source worksheet',form(`<p class="info full">${esc(message)}</p>`+select('sheet_name','Source worksheet',alternatives.map(s=>[s.name,s.name])),'Preview worksheet'),async f=>{
    if(!f.get('sheet_name'))throw Error('Choose a source worksheet.');
    return f.get('sheet_name');
   },sheetName=>importWorkbook(id,{...settings,sheet_name:sheetName,header_row:null}));
  }
  const genericMapKeys=['date','invoice','party','party_pin','line_id','description','amount','vat','reference','debit','credit','balance','account','original_invoice','original_invoice_date'];
  const headerAliases={balance:['balance','running balance','closing balance','ledger balance','book balance','balance kes'],date:['date','invoice date','transaction date','document date','tax invoice date'],invoice:['invoice','invoice number','invoice no','receipt number','etims invoice number','credit note number'],party:['supplier','supplier name','customer','customer name','vendor','party'],party_pin:['supplier pin','customer pin','kra pin','pin'],line_id:['line id','item line','item number','line number'],description:['description','item description','product description','service description'],amount:['net amount','amount excl vat','taxable amount','amount','net'],vat:['vat amount','tax amount','vat'],reference:['reference','bank reference','transaction reference','narration','payment reference'],debit:['debit','debit amount','debit kes'],credit:['credit','credit amount','credit kes'],account:['account','account code','ledger code','gl code'],original_invoice:['original invoice','original invoice number'],original_invoice_date:['original invoice date']};
  const normalizeHeader=value=>String(value||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),mappingChoices=r.headers.map((h,i)=>[String(i+1),String(i+1)+': '+(h||'Unnamed column')]),guessColumn=key=>{const aliases=headerAliases[key]||[],index=r.headers.findIndex(h=>aliases.includes(normalizeHeader(h)));return index<0?'':String(index+1);};
  const manualColumnMapping='<details class="full"><summary>Show manual column mapping fallback</summary><p class="muted">Known KRA/eTIMS and payroll formats use their dedicated automatic import flows. Use this fallback only for an unrecognized file or to correct a header suggestion.</p>'+genericMapKeys.map(k=>select('map_'+k,k.replaceAll('_',' '),mappingChoices,guessColumn(k),'Not mapped')).join('')+'</details>';
  if(r.standard_purchase)return standardPurchaseImport(r,{...settings,period_start:settings.period_start||settings.default_start},(sheetName,period)=>importWorkbook(id,{...settings,...period,sheet_name:sheetName,vat_category:null,header_row:null}));

  const section=t?select('header_row','Workbook section',t.blocks.map(x=>[String(x.header_row),`${x.period_start?.slice(0,7)||t.kind+' direct input'} · rows ${x.first_row}–${x.last_row}`]),String(r.header_row)):field('header_row','Header row',r.header_row,'number','min="0" max="200"');
  modal('Review source before importing',form(`<p class="info full">Client: <b>${esc(r.client_name||'Assigned client')}</b> · PIN ${esc(r.client_pin||'Missing — update client profile')}</p><label class="full"><input name="confirm_client" type="checkbox" required>I confirm this source belongs to the selected legal client and reporting period.</label>`+select('sheet_name','Worksheet',r.sheets.filter(s=>!s.unsupported).map(s=>[s.name,s.name]),r.sheet_name)+section+`<button type="button" id="refreshSheet" class="full">Preview selected sheet / section</button>${t?`<p class="info full">${esc(t.kind)} template recognised. The original workbook columns and codes are retained. Importing ${esc(t.dataset)}. ${t.kind==='B03'?'Only direct expenditure inputs are imported; the linked B02 feed and posting summary are excluded.':t.kind==='D09'?'Only the 16-column manual section is imported; linked bank charges are excluded. Legal basis and evidence remain subject to reviewer confirmation.':'Choose the claim-month block below. Invoice date and claim month remain separate. Select routing and class/category in the ERP after import. Workbook columns K and P are not imported as classifications.'}</p>`:''}<div id="sourcePreviewScroll" class="scroll full purchase-ledger-scroll"><table><thead><tr><th>Source row</th>${r.headers.map((h,i)=>`<th>${i+1}: ${esc(h)}</th>`).join('')}</tr></thead><tbody id="sourcePreviewRows">${r.preview.map(row=>`<tr><th>${row.row}</th>${row.values.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`+
   `<p id="sourcePreviewCount" class="full" role="status">${r.preview.length} of ${r.preview_total??r.preview.length} source rows loaded. Scroll down to see more.</p><button type="button" id="sourcePreviewMore" class="full" ${r.preview.length>=(r.preview_total??r.preview.length)?'hidden':''}>Load more source rows</button>`+
   (t||profile?`<input type="hidden" name="dataset" value="${esc(t?.dataset||profile.dataset)}">`:select('dataset','Import type',['Sales','POS','Purchases','Bank','General'],selected||settings.default_dataset||'Purchases'))+
   (r.bank_accounts?.length?select('bank_account_id','Bank (required for bank statements)',r.bank_accounts.map(b=>[b.bank_account_id,b.bank_name+(b.account_label?' '+b.account_label:'')+(b.account_last4?' ····'+b.account_last4:'')+' · '+b.gl_code]),'','Not a bank statement'):'')+
   `<details class="full"><summary>Bank statement balances (required to prove a bank statement)</summary><p class="muted">Type the opening and closing balance printed on the statement. The ERP checks that opening + money in − money out = closing. If the file has a running-balance column that is checked too. A statement that does not balance is refused; a Manager or Partner can import it with a recorded reason.</p>${field('statement_opening','Statement opening balance','','number','step="0.01"')}${field('statement_closing','Statement closing balance','','number','step="0.01"')}${['PARTNER','MANAGER'].includes(d().me.category_code)?field('balance_override_reason','Reason to import a statement that does not balance (Manager or Partner)',''):''}</details>`+
   (r.source_inventory?`<details class="full"><summary>Archive contents and physical row counts</summary>${r.source_inventory.map(e=>`<p>${esc(e.name)} · ${esc(e.format)} · ${e.rows??'Workbook'} rows${e.reason?' · '+esc(e.reason):''}</p>`).join('')}</details>`:'')+(!profile&&r.source_adapter?.includes('KRA CSV')?'<label class="full"><input type="checkbox" name="section_contract_confirmed" required>I have checked the selected KRA section and the column mapping below. Source rows are not proof of unique invoices.</label>':'')+field('first_row','First data row',b?.first_row||r.header_row+1,'number','required min="1"')+field('last_row','Last data row',b?.last_row||r.sheets.find(s=>s.name===r.sheet_name).rows,'number','required min="1"')+field('period_start','Return / incurred period start *',b?.period_start||settings.default_start||today().slice(0,8)+'01','date','required')+field('period_end','Return / incurred period end *',b?.period_end||settings.default_end||today(),'date','required')+
   (profile?`<p class="info full">Recognised format: ${esc(profile.name)}. Column recognition is automatic. Check the source amounts and confirm. ${profile.derived_vat?'Missing taxable VAT remains open for review.':''}</p>`:t?'<p class="muted full">Column mapping is fixed to the recognised template. Formula outputs are retained as source references only; they do not approve or post tax.</p>':manualColumnMapping)+
   `<p class="info full">Blank template rows, linked formulas and totals are excluded from template row counts. Exact duplicates are skipped; changed references are held for review. Uploading does not confirm KRA validation or tax eligibility.</p>`,profile?'Confirm recognised import':'Import rows for review'),async f=>{
   const v=Object.fromEntries(f),column_map=Object.fromEntries(Object.entries(v).filter(([k])=>k.startsWith('map_')).map(([k,v])=>[k.slice(4),v]));
   if(v.sheet_name!==r.sheet_name||Number(v.header_row)!==r.header_row)throw Error('Preview the selected sheet and section before importing.');
   const result=await request({...v,action:'workbook_commit',document_id:id,section_contract_confirmed:f.has('section_contract_confirmed'),confirmed_client_id:f.has('confirm_client')?r.client_id:null,column_map});
   setTimeout(()=>modal('Source import result',`<div class="metrics"><div><b>${result.source_count}</b><small>Source data rows</small></div><div><b>${result.new_count}</b><small>Valid rows staged</small></div><div><b>${result.duplicate_count}</b><small>Duplicates skipped</small></div><div><b>${result.rejected_count}</b><small>Rows to correct</small></div></div><p class="muted">${result.ignored_count||0} blank / derived / total rows excluded. Valid rows are ready for mapping; rejected rows remain listed with their Excel row numbers. Importing does not post to the ledger.</p>${result.rejections.map(x=>`<p class="error" role="alert">Row ${x.row}: ${esc(x.reason)}</p>`).join('')}${result.rejected_count>result.rejections.length?`<p class="muted">Showing ${result.rejections.length} rejected rows. Download the original workbook to review remaining rows.</p>`:''}${t?.dataset==='Non-eTIMS'&&result.new_count?`<p class="info" id="neImportNext"><b>Next for these non-eTIMS rows:</b> each needs an approved legal basis and evidence before it can stay in the working. VAT is nil. <button type="button" data-accounting="non-etims-bases" data-id="${r.project_id}">Non-eTIMS legal bases</button></p>`:''}<button data-v6="rows" data-id="${r.project_id}">Open imported rows & mapping</button>`),50);
  });
  const previewBody=$('#sourcePreviewRows');let previewOffset=r.preview.length,previewBusy=false;
  async function previewMore(){if(previewBusy||previewOffset>=(r.preview_total??r.preview.length))return;previewBusy=true;const button=$('#sourcePreviewMore');if(!button)return;button.disabled=true;try{const next=await request({action:'workbook_preview',document_id:id,sheet_name:r.sheet_name,header_row:r.header_row,preview_offset:previewOffset});if($('#sourcePreviewRows')!==previewBody||!$('#editor').open)return;$('#sourcePreviewRows').insertAdjacentHTML('beforeend',next.preview.map(row=>`<tr><th>${row.row}</th>${row.values.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join(''));previewOffset+=next.preview.length;if(!next.preview.length)previewOffset=r.preview_total;$('#sourcePreviewCount').textContent=`${previewOffset} of ${r.preview_total} source rows loaded.`;button.hidden=previewOffset>=r.preview_total;}catch(e){$('#editorNotice').textContent=e.message;}finally{previewBusy=false;button.disabled=false;}}
  $('#sourcePreviewMore').onclick=previewMore;$('#sourcePreviewScroll').onscroll=e=>{const el=e.currentTarget;if(el.scrollTop+el.clientHeight>=el.scrollHeight-150)void previewMore();};
  $('#refreshSheet').onclick=async()=>{const f=new FormData($('#editForm')),same=f.get('sheet_name')===r.sheet_name;$('#editor').close();try{await importWorkbook(id,{...settings,sheet_name:f.get('sheet_name'),...(same?{header_row:f.get('header_row')}:{})});}catch(e){notice(e.message,true);}};
 }
 async function imported(id,offset=0){return accounting.imported(id,{offset});}

 function bind(){
  if($('#wnPanel')&&projectTab==='Activity')void loadWn();
  const projectPicker=$('#content [name=project]');
  if(projectPicker)projectPicker.onchange=async()=>{
   if(ctx.openProject){
    const accepted=await ctx.openProject(projectPicker.value);
    if(!accepted&&projectPicker.isConnected)projectPicker.value=selected;
   }else{selected=projectPicker.value;ctx.render();}
  };
  if($('#content [name=workPeriod]'))$('#content [name=workPeriod]').onchange=e=>{selectedPeriod=e.target.value;ctx.render();};
  const workInput=$('#content [name=workSearch]');if(workInput){let timer;workInput.oninput=e=>{clearTimeout(timer);timer=setTimeout(()=>{workSearch=e.target.value;ctx.render();const again=$('#content [name=workSearch]');if(again){again.focus();again.setSelectionRange(again.value.length,again.value.length);}},250);};}
  for(const [name,set] of [['workFirm',v=>workFirm=v],['workShow',v=>workShow=v],['workYear',v=>workYear=v]])if($(`#content [name=${name}]`))$(`#content [name=${name}]`).onchange=e=>{set(e.target.value);ctx.render();};
  if($('#content [name=taskFilter]'))$('#content [name=taskFilter]').onchange=e=>{taskFilter=e.target.value;ctx.render();};
  if($('#content [name=week]'))$('#content [name=week]').onchange=e=>{week=e.target.value;ctx.render();};
  if($('#content [name=timeFilter]'))$('#content [name=timeFilter]').onchange=e=>{timeFilter=e.target.value;ctx.render();};
  if($('#content [name=timeStaff]'))$('#content [name=timeStaff]').onchange=e=>lookTimes({staff_id:e.target.value});
  if(timeFilter==='Partner time')paintPartnerTime();
 }
 document.addEventListener('click',async e=>{const b=e.target.closest('[data-v6]');if(!b)return;b.disabled=true;try{const id=b.dataset.id;
  if(b.dataset.v6==='items-view'){itemsView=normalizeMode(b.dataset.mode);saveMode(globalThis.localStorage,itemsView);ctx.render();}
  if(b.dataset.v6==='select'){selected=id;ctx.render();}
  if(b.dataset.v6==='project')editProject(id,{client_id:b.dataset.intakeClient,firm_id:b.dataset.intakeFirm,service_code:b.dataset.intakeService,services:b.dataset.intakeService?undefined:register.work()?.services});
  if(b.dataset.v6==='schedule-pause'||b.dataset.v6==='schedule-resume'){const operation=b.dataset.v6==='schedule-pause'?'Pause':'Resume',s=schedule(id);await request({action:'schedule_state',project_id:id,operation,version:s?.version});await load();notice(operation==='Pause'?'Future recurring tasks are paused. Existing tasks and records remain available.':'Recurring tasks will resume from the next schedule date.');}
  if(b.dataset.v6==='schedule-cancel'){const s=schedule(id);modal('End recurring schedule',form(`<p class="info full">This stops future recurring task generation and periods for this project. Existing tasks, documents, invoices and history remain. To restart this service later, create a new project from the client’s saved setup.</p><label class="full">Reason for ending recurrence *<textarea name="reason" required minlength="3" maxlength="1000"></textarea></label>`,'End recurrence'),f=>request({action:'schedule_cancel',project_id:id,version:s?.version,reason:f.get('reason')}));}
  if(b.dataset.v6==='archive')await archive(id);
  if(b.dataset.v6==='time-summary')await timeSummary();
  if(b.dataset.v6==='hours-review')await hoursReview();
  if(b.dataset.v6==='hours-standards')await hoursStandards();
  if(b.dataset.v6==='hours-standard-edit')await hoursStandardEdit(id,b.dataset.kind,b.dataset.key);
  if(b.dataset.v6==='hours-set')setTaskHours(id);
  if(b.dataset.v6==='archive-ready'){const r=await request({action:'work_period_archive',project_id:id});await load();notice(`${r.archived} fully closed work periods archived. Unfinished work remains visible.`);}
  if(b.dataset.v6==='work-more')await loadProjectHub(false);
  if(b.dataset.v6==='work-show-all'){workShow='all';ctx.render();}
   if(b.dataset.v6==='project-hub-retry')await loadProjectHub(true);
   if(b.dataset.v6==='project-detail-retry'){projectDetailsErrors.delete(selected);await ensureProjectDetail(selected);}
  if(b.dataset.v6==='projects-view'){projectsView=id==='periods'?'periods':'register';ctx.render();$(`#content [data-v6="projects-view"][data-id="${projectsView}"]`)?.focus();}
  if(b.dataset.v6==='task')newTask();
  if(b.dataset.v6==='project-tab'&&d().me.category_code!=='INTERN'){if(ctx.openProjectTab)await ctx.openProjectTab(b.dataset.tab||'Tasks');else{projectTab=b.dataset.tab||'Tasks';ctx.render();}}
  if(b.dataset.v6==='wn-retry'){wn.failed='';void loadWn();}
  if(b.dataset.v6==='wn-edit')wnEdit();
  if(b.dataset.v6==='wn-access')wnAccess(b.dataset.portal);
  if(b.dataset.v6==='task-filter'){taskFilter=b.dataset.filter||'All';ctx.render();}
  if(b.dataset.v6==='correction'){const t=d().tasks.find(t=>t.task_id===b.dataset.task);if(t)newTask({project_id:t.project_id,period_start:t.period_start?String(t.period_start).slice(0,10):'',period_end:t.period_end?String(t.period_end).slice(0,10):'',task_name:'Correction · '+stripTask(t.task_name),description:'Correction to a closed task: '+stripTask(t.task_name)+(t.period_start?' ('+String(t.period_start).slice(0,10)+')':'')+'. Closed work is audit-locked, so record what is being corrected and why. Original task reference: '+t.task_id});}
  if(b.dataset.v6==='escalate')await escalate(id);
  if(b.dataset.v6==='raise')await raiseCase(b.dataset.task||null,b.dataset.project||null);
  if(b.dataset.v6==='answer-partner-escalation')await answerPartnerEscalation(id);
  if(b.dataset.v6==='answer-escalation')await answerEscalation(id);
  if(b.dataset.v6==='handover')await handover(id);
  if(b.dataset.v6==='reallocate')await reallocate(id);
  if(b.dataset.v6==='handover-decide')await decideHandover(id);
  if(b.dataset.v6==='handover-received')await receipt(id,'Received');
  if(b.dataset.v6==='handover-missing')await receipt(id,'Missing');
  if(b.dataset.v6==='timesheet-retry'){invalidateTimesheetPage();ctx.render();return;}
  if(b.dataset.v6==='time')editTime(id,b.dataset.taskId);
  if(b.dataset.v6==='generate'){const r=await request({action:'generate_tasks',project_id:id});await load();notice(`${r.generated} new tasks generated. Existing tasks were kept.`);}
  if(b.dataset.v6==='preview')await preview(id);
  if(b.dataset.v6==='report')await report(id);
  if(b.dataset.v6==='import')await importWorkbook(id);
  if(b.dataset.v6==='rows'){if($('#editor').open)$('#editor').close();await imported(id);}
  if(b.dataset.v6==='review-time'){const t=findTimeEntry(id);if(!t)throw Error('Reopen this time entry to review it.');modal('Review submitted time',form(`<p class="full">${esc(staffName(t.staff_id))} · ${t.hours} hours<br>${esc(t.description)}</p>${hoursNote(t.task_id)}`+select('status','Decision',['Approved','Rejected'],'Approved')+`<label class="full">Review note * (at least 10 characters)<textarea name="review_note" required minlength="10" maxlength="2000"></textarea></label>`),f=>request({...Object.fromEntries(f),action:'timesheet_review',timesheet_id:id,revision:t.revision}));}
  if(b.dataset.v6==='reverse-time')modal('Reverse approved time',form(`<p class="info full">The approved entry remains locked. This adds an equal negative entry for an auditable correction.</p>`+field('reason','Reason *','','text','required maxlength="2000"')),f=>request({...Object.fromEntries(f),action:'timesheet_reverse',timesheet_id:id}));
  if(b.dataset.v6==='sector')modal('Add primary sector',form(field('name','Sector name *','','text','required maxlength="100"')+select('parent_id','Parent category',d().sectors.map(s=>[s.sector_id,s.name]))),f=>request({...Object.fromEntries(f),action:'sector_save'}));
 }catch(err){notice(err.message,true);}finally{b.disabled=false;}});
 return {workArea:()=>projectsView==='register'?register.work():null,openRegister(text){register.fromAddress(text);if(String(text).startsWith('projects|'))projectsView='register';},projects,workActions,time,prepareTimesheetPage,invalidateTimesheetPage,bind,answerEscalation,paintHandovers,paintReceipts,paintPartnerEscalations,paintTaskHandovers,editProject,newTask,editTime,importWorkbook,openCatalog:(code,options)=>accounting.catalog(code,options),openLedger:id=>ledger.open(id),openOpeningImport:(id,settings)=>ledger.openOpeningImport(id,settings),openOpeningJournal:(id,periodId,journalId)=>ledger.openOpeningJournal(id,periodId,journalId),openJournal:(id,periodId,journalId)=>ledger.openOpeningJournal(id,periodId,journalId),resumeJournalDraft:d=>ledger.resumeDraft(d),resumeOpeningDraft:d=>ledger.resumeOpeningDraft(d),resumeMappingDraft:d=>accounting.resumeMappingDraft(d),resumePriorPeriodDraft:d=>accounting.resumePriorPeriodDraft(d),resumeTimeDraft,openPurchases:id=>imported(id),openPeriodImports:id=>periodImports.open(id),openPeriodImport:(id,summary)=>periodImports.openImport(id,summary),selectProject(id){if(selected!==id){selectedPeriod='';taskFilter='All';}selected=id;},selectPeriod(id){selectedPeriod=id;},getState:()=>({selected,selectedPeriod,taskFilter,projectTab,tabProject,workSearch,workFirm,workShow,workYear,projectsView}),setState(s){if(!s||typeof s!=='object')return;if(typeof s.selected==='string')selected=s.selected;if(typeof s.selectedPeriod==='string')selectedPeriod=s.selectedPeriod;if(typeof s.taskFilter==='string')taskFilter=s.taskFilter;if(typeof s.projectTab==='string')projectTab=s.projectTab;if(typeof s.tabProject==='string')tabProject=s.tabProject;if(typeof s.workSearch==='string')workSearch=s.workSearch;if(typeof s.workFirm==='string')workFirm=s.workFirm;if(typeof s.workShow==='string')workShow=s.workShow;if(typeof s.workYear==='string')workYear=s.workYear;projectsView=s.projectsView==='periods'?'periods':'register';}};
}

