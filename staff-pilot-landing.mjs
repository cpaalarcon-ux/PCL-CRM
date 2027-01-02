import {controlAllowed,controlMonths,controlSources,controlPanel,loadControlSources} from './staff-operational-control.mjs';
import {homeFinanceHtml,homeFinanceAllowed,homeFinanceRequest} from './staff-home-finance.mjs';
import {createWorkspaceAccessMonitor,clearOwnedWorkspaceCaches,showAccessReload,sameAccessContext,reloadFresh,showReleaseBar} from './staff-workspace-access-monitor.mjs';
import {retryWorkspaceRead,WORKSPACE_READ_TIMEOUTS} from './staff-workspace-read-policy.mjs';
import {createStaffSession,watchStaffActivity} from './staff-session.mjs?v=20261103-idle-timeout-v1';
import {attendanceHub} from './staff-attendance-control.mjs?v=1';
import {createAttendancePrompt} from './staff-attendance-prompt.mjs?v=1&hours=1&one=1';
import {pettyCashOnly,PETTY_CASH_PAGE} from './staff-petty-access.mjs?v=1';
import {topMenuHtml,staffNumberHtml,accountMenuHtml,paintTopMenu,bindTopMenu,closeTopMenu} from './staff-top-menu.mjs';
import {workEntries,NESTED_UNDER,nestedLink,WORKSPACE_AREAS,roleCanOpenAreaView,SIDEBAR_SECTIONS,GROUP_COMPLIANCE,AREA_NAMES,moduleLinks,readOpen,writeOpen,toolPageFor,toolPageHash} from './staff-nav.mjs?v=20261211-people-v1&codes=1&tp=1';
import {clearWorkspaceTiming,recordAreaOpening,recordWorkspaceTiming} from './staff-workspace-timing.mjs?v=20261125-v2';

const $=selector=>document.querySelector(selector);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const date=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',day:'numeric',month:'short',year:'numeric'});
const url=(name,value)=>'#'+new URLSearchParams({[name]:value});
const link=(hash,label,classes)=>`<a class="${classes}" data-open-workspace href="${esc(hash)}">${label}</a>`;
const recordWorkspaces={client:'clientfile',project:'projects',task:'task',communication:'communications',invoice:'finance',
 creditnote:'finance',receipt:'finance',taxcase:'tax',audit:'audit',document:'documents'};
export function landingRecordWorkspace(route){
 const key=Object.keys(recordWorkspaces).find(name=>route.has(name));
 return key?recordWorkspaces[key]:null;
}

function paintWork(work,{pending=false,failed=false}={}){
 const details=link('#view=home','Open full dashboard','link');
 if(pending)return `<section class="card"><h2>My Work</h2><p role="status">Loading your work summary…</p>${details}</section>`;
 if(failed)return `<section class="card"><h2>My Work</h2><p role="status">Could not load your work summary.</p><button type="button" data-landing-work-retry>Retry</button> ${details}</section>`;
 if(!work)return `<section class="card"><h2>My workspace</h2>${details}</section>`;
 const rows=work.tasks.map(t=>`<div class="home-exception-row"><div><b>${esc(t.task_name)}</b><small>${esc(t.project_name)} · ${esc(t.status)} · ${t.due_at?esc(date.format(new Date(t.due_at))):'No due date'}</small></div>${link(url('task',t.task_id),'Open task','link')}</div>`).join('');
 return `<section class="home-summary-metrics" aria-label="My work summary">
  <div class="card metric"><b>${esc(work.open_count)}</b><span>My open tasks</span></div>
  <div class="card metric overdue-metric"><b>${esc(work.overdue_count)}</b><span>Overdue</span></div>
 </section><section class="card home-queue" aria-labelledby="landingMyWork">
  <div class="section-head"><h2 id="landingMyWork">My Work</h2>${details}</div>
  <details class="settings-fold"><summary>Assigned tasks <span class="badge info">${esc(work.open_count)} open</span></summary><div>
   ${rows||'<p class="empty">No open tasks are assigned to you.</p>'}
   ${work.open_count>work.tasks.length?link('#view=projects','View all tasks','link'):''}
  </div></details>
 </section>`;
}

export async function mountStaffLanding({send,notice,openFullWorkspace,reportWorkspaceError,sessionEnded,started,mode,uploadFile}){
 const events=new AbortController();
 const hiddenUntilOpen=[$('.workspace-search')];
 let messengerModule,messengerContext,messenger;
 let controlOpened=false,controlState={},controlEpoch=0,months=controlMonths();
 let data,workRead,financeRead,financeSummary=null,financeFailed=false,stopWatching,accessTimer,heartbeatTimer,attendance=null,attendanceState=null,changingFirm=0,opening=false,accessBlocked=false;
 const session=createStaffSession({storage:localStorage,send,onEnd:message=>{
  clearWorkspaceTiming();
  messengerModule?.releaseGlobalMessenger(messengerContext);
  dispose();
  document.body.classList.remove('workspace-active');
  $('#workspace').hidden=true;
  $('#signin').hidden=false;
  $('#content').replaceChildren();
  $('#account').replaceChildren();
  sessionEnded(message);
 }});
 const setNav=open=>{
  document.body.classList.toggle('nav-open',open);
  $('#navToggle').setAttribute('aria-expanded',String(open));
 };
 function dispose(){
  events.abort();
  messengerModule?.releaseGlobalMessenger(messengerContext);
  pauseActivity();
  hiddenUntilOpen.forEach(element=>{element.hidden=false;});
  setNav(false);
 }
 function pauseActivity(){
  stopWatching?.();
  window.clearInterval(heartbeatTimer);window.clearInterval(accessTimer);attendancePrompt.close();
 }
 function watchActivity(){
  const stop=watchStaffActivity(session);
  if(events.signal.aborted){stop();return;}
  stopWatching=stop;
  accessTimer=window.setInterval(checkLandingAccess,30000);
  if(data.me.allowed_areas.includes('time_hr')){
   heartbeatTimer=window.setInterval(()=>void trackPresence(),60000);
   void trackPresence();
  }
 }
 function lockLandingAccess(){
  if(accessBlocked||events.signal.aborted)return;accessBlocked=true;pauseActivity();
  messengerModule?.releaseGlobalMessenger(messengerContext);$('#workspace').hidden=true;showAccessReload(document);
 }
 const monitor=createWorkspaceAccessMonitor({current:()=>events.signal.aborted||opening||accessBlocked?null:data?.access_context,read:()=>request({action:'workspace_context'}),onChange:lockLandingAccess,onRelease:()=>showReleaseBar(document)});
 function checkLandingAccess(){if(!document.hidden&&!opening&&!accessBlocked)void monitor.check();}
 async function request(payload,options={}){
  if(accessBlocked)throw Error('Workspace access changed. Reload before continuing.');
  const {timeoutMs=WORKSPACE_READ_TIMEOUTS[payload.action]||15000,blob=false}=typeof options==='number'?{timeoutMs:options}:options;
  let firstSession;
  return retryWorkspaceRead(payload,async()=>{
   const context=await session.beforeRequest();
   if(firstSession&&firstSession!==context.session_id)throw Error('Your session changed. Please open the workspace again.');
   firstSession=context.session_id;
   try{
    const result=await send(payload,{headers:context.headers,timeoutMs,blob});
    session.accept(context);
    return result;
   }catch(error){
    session.reject(context,error);
    throw error;
   }
  },{enabled:!blob});
 }
 async function startMessenger(open=false){
  if(!data.me.can_open_messenger||events.signal.aborted||accessBlocked)return;
  try{
   messengerModule??=await import('./staff-global-messenger.mjs');
   if(events.signal.aborted||opening||!session.check())return;
   messengerContext??={
    data:()=>events.signal.aborted?null:data,
    request,notice,
    openTask:id=>void openSection(url('task',id)),
    openProject:id=>void openSection(url('project',id)),
    canFollowup:()=>false, // work-linked followups are enabled by the full workspace adapter
    uploadMessenger:async(attachment,channelId,options)=>{
     const form=new FormData();
     form.set('file',attachment.file);form.set('attachment_id',attachment.id);form.set('channel_id',channelId);
     const context=await session.beforeRequest();
     try{const result=await uploadFile(form,context.headers,options);session.accept(context);return result;}
     catch(error){session.reject(context,error);throw error;}
    }
   };
   messenger=messengerModule.bindGlobalMessenger(messengerContext,true);
   if(open)messenger.open();
  }catch{if(open)notice('PCL Messenger could not load. Retry without leaving Home.',true);}
 }
 const attendancePrompt=createAttendancePrompt({request,changed:()=>trackPresence(),signOut:()=>session.end('Signed out.')});
 let guided=false;
 function paintAttendance(){
  const hub=$('#presenceHub');if(!hub||!attendanceState||!data.me.allowed_areas.includes('time_hr'))return;
  const open=hub.querySelector('details')?.open;hub.className='presence-hub';hub.innerHTML=attendanceHub(attendanceState,{attr:'data-landing-attendance',leader:['PARTNER','MANAGER'].includes(data.me.category_code)});if(open)hub.querySelector('details').open=true;
 }
 // What the header offers on Home. Lists and reports open in the workspace.
 async function attendanceStep(step){
  if(step==='in')attendancePrompt.begin(attendanceState);else if(step==='finish')attendancePrompt.finish(!guided);else if(step==='step')attendancePrompt.leave();
  else if(['break','meeting','resume'].includes(step))try{await request({action:'presence_state',state:{break:'Break',meeting:'Meeting',resume:'Auto'}[step]});await trackPresence();}catch(error){notice(error.message,true);}
  else void openSection(['history','ask','fix'].includes(step)?'#view=time&tab=My+HR':'#view=time');
 }
 async function trackPresence(){
  if(!opening&&session.active)try{const r=await request({action:'presence_heartbeat'});attendance=r.attendance;guided=!!r.prompt;attendanceState=r;if(!opening&&session.active)paintAttendance();if(!opening&&session.active)attendancePrompt.ask(r.prompt);}catch{/* Presence can recover on the next heartbeat. */}
 }
 function paintWorkSummary(failed=false){
  $('#content').innerHTML=paintWork(data.my_work,{pending:!failed&&data.my_work_pending,failed})+(homeFinanceAllowed(data.me)?`<section class="card" id="landingFinance"><h2>Finance register summary</h2>${homeFinanceHtml(financeSummary,financeFailed)}${link('#view=finance','Open Finance &amp; Billing','link')}</section>`:'')+(controlAllowed(data.me)?controlPanel(controlSources(data.me,data.firm_id,months),controlState,months,controlOpened):'');
 }
 function paintControl(){
  const box=$('#landingControl');if(!box||opening)return;
  box.outerHTML=controlPanel(controlSources(data.me,data.firm_id,months),controlState,months,controlOpened);
 }
 async function loadControl(){
  if(!controlAllowed(data.me)||opening||accessBlocked||events.signal.aborted)return;
  const epoch=++controlEpoch,sequence=changingFirm;controlOpened=true;controlState={};paintControl();
  const current=()=>epoch===controlEpoch&&sequence===changingFirm&&!opening&&!accessBlocked&&!events.signal.aborted;
  await loadControlSources(controlSources(data.me,data.firm_id,months),request,(id,state)=>{controlState={...controlState,[id]:state};paintControl();},current);
 }
 async function loadFinanceSummary(){
  if(!homeFinanceAllowed(data.me)||opening||events.signal.aborted||accessBlocked||financeRead)return;
  const read={firm:data.firm_id,sequence:changingFirm};financeRead=read;financeFailed=false;
  const paintFinance=()=>{const box=$('#landingFinance');if(box&&!opening)box.innerHTML='<h2>Finance register summary</h2>'+homeFinanceHtml(financeSummary,financeFailed)+link('#view=finance','Open Finance &amp; Billing','link');};
  paintFinance();
  try{
   const result=await request(homeFinanceRequest(read.firm));
   if(financeRead!==read||read.sequence!==changingFirm||events.signal.aborted||accessBlocked||opening)return;
   if(data.access_context&&!result.scope_stamp){financeFailed=true;paintFinance();return;}
   if(data.access_context&&!sameAccessContext(data.access_context,result)){lockLandingAccess();return;}
   financeSummary=result.invoice_page?.summary||null;financeFailed=!financeSummary;paintFinance();
  }catch{if(financeRead===read&&read.sequence===changingFirm&&!events.signal.aborted&&!accessBlocked&&!opening){financeFailed=true;paintFinance();}}
  finally{if(financeRead===read)financeRead=null;}
 }
 async function loadWorkSummary(){
  const before=data;
  if(!before.my_work_pending||workRead===before||opening||events.signal.aborted||accessBlocked)return;
  workRead=before;
  paintWorkSummary();
  try{
   const next=await request({action:'workspace_landing',firm_id:before.firm_id||undefined,defer_my_work:false});
   if(data!==before||events.signal.aborted||accessBlocked)return;
   if(before.access_context&&!sameAccessContext(before.access_context,next.access_context)){lockLandingAccess();return;}
   data={...before,my_work:next.my_work,my_work_pending:false};
   if(!opening)paintWorkSummary();
  }catch{
   if(data===before&&!opening&&!events.signal.aborted&&!accessBlocked)paintWorkSummary(true);
  }finally{if(workRead===before)workRead=null;}
 }
 // The same headings, order and links as the menu of the full workspace. Counts and restricted links appear once a section has been opened.
 function menuSections(areas){
  const {me}=data,canArea=area=>me.allowed_areas.includes(area),open=readOpen(localStorage,me.staff_id);
  const icon=x=>`<span class="side-icon" aria-hidden="true">${x}</span>`,label=x=>`<span class="side-label">${esc(x)}</span>`;
  const work=new Map(workEntries(me,canArea).map(w=>[w.key,w]));
  const item=key=>{
   if(work.has(key)){const w=work.get(key);return link(w.href,icon(w.icon)+label(w.title),'side-item');}
   const area=areas.find(a=>a.view===key),group=key===GROUP_COMPLIANCE.key?GROUP_COMPLIANCE:null;
   if(!area&&!group)return '';
   const subs=moduleLinks(me,key,canArea).map(x=>`<button class="side-item side-sub" type="button" data-landing-suite="${x.suite}">${icon('')}${label(x.title)}</button>`);
   if(key==='time'&&['PARTNER','MANAGER','SUPERVISOR'].includes(me.category_code))subs.push(`<button class="side-item side-sub" type="button" data-landing-view="team">${icon('')}${label(AREA_NAMES.team)}</button>`);
   const main=area?link(url('view',key),icon(area.icon)+label(area.title),'side-item'):'';
   if(!subs.length)return main;
   const on=open.has(key),toggle=`type="button" data-landing-toggle="${key}" aria-expanded="${on}" aria-controls="side-sub-${key}"`;
   return `<div class="side-group${group?' side-group-only':''}"><div class="side-row">${group?`<button class="side-item side-parent" ${toggle}>${icon(group.icon)}${label(group.title)}</button>`:`${main}<button class="side-chevron" ${toggle} aria-label="${on?'Hide':'Show'} ${esc(area.title)} links"><span aria-hidden="true">${on?'▾':'▸'}</span></button>`}</div><div class="side-subs" id="side-sub-${key}"${on?'':' hidden'}>${subs.join('')}</div></div>`;
  };
  return SIDEBAR_SECTIONS.map(([title,keys])=>{const links=keys.map(key=>nestedLink(key,item(key))).join('');return links?`<section aria-label="${title}"><h3 class="sidebar-section-title">${title}</h3>${links}</section>`:'';}).join('');
 }
 // Home is the only page here, so no heading is open and the left menu waits (it is still the drawer on a phone).
 function paintTop(areas){
  const {me}=data,canArea=area=>me.allowed_areas.includes(area);
  const work=new Map(workEntries(me,canArea).map(w=>[w.key,w]));
  const item=key=>{
   if(work.has(key))return {html:link(work.get(key).href,esc(work.get(key).title),'')};
   if(key===GROUP_COMPLIANCE.key){const first=moduleLinks(me,key,canArea)[0];return first?{html:`<button type="button" data-landing-suite="${first.suite}">${esc(GROUP_COMPLIANCE.title)}</button>`}:null;}
   const area=areas.find(a=>a.view===key);return area?{under:NESTED_UNDER[key],html:link(url('view',key),esc(area.title),'')}:null;
  };
  document.body.removeAttribute('data-section-open');
  paintTopMenu($('#topNav'),topMenuHtml(`<a class="top-item" href="#view=home" aria-current="page">${AREA_NAMES.home}</a>`,SIDEBAR_SECTIONS.map(([title,keys])=>({title,links:keys.map(item).filter(Boolean)})),{esc,me:data.me}));
  bindTopMenu($('#topNav'));
 }
 function toggleMenuGroup(button){
  const key=button.dataset.landingToggle,open=readOpen(localStorage,data.me.staff_id),on=!open.has(key);
  if(on)open.add(key);else open.delete(key);
  writeOpen(localStorage,data.me.staff_id,open);
  button.setAttribute('aria-expanded',String(on));$('#side-sub-'+key).hidden=!on;
  if(button.matches('.side-chevron')){button.setAttribute('aria-label',`${on?'Hide':'Show'} ${AREA_NAMES[key]} links`);button.firstElementChild.textContent=on?'▾':'▸';}
 }
 function paint(){
  const {me,firms,firm_id}=data,areas=WORKSPACE_AREAS.filter(item=>me.allowed_areas.includes(item.area)&&roleCanOpenAreaView(me.category_code,item.view));
  if(pettyCashOnly(me))areas.push(PETTY_CASH_PAGE);
  $('#greeting').textContent='My workspace';
  $('#account').innerHTML=`${staffNumberHtml(me,esc)}${accountMenuHtml('data-landing-signout')}`;document.dispatchEvent(new document.defaultView.Event('pcl-account-menu'));
  if(!messenger?.isMounted())$('#messenger').innerHTML=me.can_open_messenger?'<button type="button" class="messenger-button" data-landing-messenger>PCL Messenger</button>':'';
  $('#firmFilter').replaceChildren(new Option('All firms',''),...firms.map(f=>new Option(`${f.firm_code} · ${f.legal_name}`,f.firm_id)));
  $('#firmFilter').value=firm_id||'';
  $('.firm-picker').hidden=me.category_code==='INTERN';
  // Navigation step 6: Home has no "All areas" card grid; the sidebar is the way into each area.
  $('#areasLauncher').hidden=areas.length>0;
  $('#areasHome').hidden=true;
  $('#sideNav').innerHTML=`<a class="side-item" href="#view=home" aria-current="page"><span class="side-icon" aria-hidden="true">⌂</span><span class="side-label">Home</span></a>`+menuSections(areas);
  paintTop(areas);
  $('#nav').innerHTML=areas.length?'':'<p class="empty">No workspace areas are assigned to this account.</p>';
  paintWorkSummary();
 }
 async function openSection(hash,signOut=false,openMessenger=false,openSuite=''){
  closeTopMenu($('#topNav'));
  if(opening||events.signal.aborted||accessBlocked||!session.check())return;
  const sectionStarted=performance.now();
  const route=new URLSearchParams(hash.slice(1));
  const area=WORKSPACE_AREAS.find(item=>item.view===route.get('view'))?.view||landingRecordWorkspace(route)||'home';
  if(!roleCanOpenAreaView(data.me.category_code,area)){
   history.replaceState(null,'','#view=home');
   notice('This workspace area is not available to your account.',true);return;
  }
  opening=true;
  changingFirm++;financeRead=null;
  pauseActivity();
  setNav(false);
  notice(openMessenger?'Opening PCL Messenger…':'Opening workspace area…');
  const previousHash=location.hash;
  if(previousHash!==hash)history.pushState(null,'',hash);
  try{
   await openFullWorkspace({firmId:data.firm_id||'',signOut,openMessenger,openSuite,roleHint:data.me.category_code,backendRelease:data.access_context,leadAccess:data.me.allowed_areas.includes('leads')&&!data.me.restricted_rights?.includes('lead.view'),financeAccess:data.me.allowed_areas.includes('billing_wip')&&!data.me.restricted_rights?.includes('invoice.view')});
   if(!signOut)recordAreaOpening({started:sectionStarted,role:data.me.category_code,area});
   if(!events.signal.aborted)dispose();
  }catch(error){
   const code=reportWorkspaceError(error,{role:data.me.category_code,area});
   if(!session.check())return;
   recordWorkspaceTiming('open_area',{started:sectionStarted,role:data.me.category_code,area,error:true});
   if(previousHash!==hash)history.replaceState(null,'',previousHash||location.pathname+location.search);
   opening=false;
   watchActivity();
   void startMessenger();
   if(data.my_work&&!$('#landingMyWork'))paintWorkSummary();
   void loadWorkSummary().finally(()=>loadFinanceSummary());
   const needsRefresh=error?.phase==='module-import'||error?.code==='RELEASE_MISMATCH';
   notice((error?.code==='RELEASE_MISMATCH'?'A PCL Nexus update is available. Refresh to open your workspace.':openMessenger?'PCL Messenger could not load. You can stay on Home or retry.':'This workspace area could not load. You can stay on Home or retry.')+' Support code: '+code,true);
   const retry=document.createElement('button');
   retry.type='button';
   retry.textContent='Retry workspace area';
   retry.onclick=()=>{if(needsRefresh){history.replaceState(null,'',hash);reloadFresh(window);}else void openSection(hash,signOut,openMessenger,openSuite);};
   $('#notice').append(' ',retry);
  }
 }

 data=await request({action:'workspace_landing',defer_my_work:true});
 if(data.access_context)void clearOwnedWorkspaceCaches(data.access_context.build);
 if(events.signal.aborted)return {end:()=>{}};
 // Canonical Home address; opening the global Messenger must not navigate.
 if(!location.hash)history.replaceState(history.state,'','#view=home');
 paint();
 hiddenUntilOpen.forEach(element=>{element.hidden=true;});
 document.body.classList.add('workspace-active');
 $('#signin').hidden=true;
 $('#workspace').hidden=false;
 recordWorkspaceTiming('open_home',{started,role:data.me.category_code,area:'home',mode});
 notice('');
 const options={capture:true,signal:events.signal};
 document.addEventListener('click',event=>{
  const control=event.target.closest?.('[data-open-workspace],[data-landing-suite],[data-landing-view],[data-landing-toggle],[data-landing-signout],[data-landing-messenger],[data-landing-work-retry],[data-landing-finance-retry],[data-landing-control-load],[data-landing-attendance],#navToggle,#navBackdrop,#areasHome,#sideNav a[aria-current]');
  if(!control||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if(control.id==='navToggle'){setNav(!document.body.classList.contains('nav-open'));return;}
  if(control.id==='navBackdrop'){setNav(false);return;}
  if(control.dataset.landingToggle){toggleMenuGroup(control);return;}
  if(control.dataset.landingView){void openSection('#view='+control.dataset.landingView);return;}
  if(control.dataset.landingSuite){if(control.dataset.landingSuite==='kra-open')void openSection('#view=tax&taxSection=KRA+notices');else{const areas=data.me.allowed_areas,to=toolPageHash(toolPageFor('suite',control.dataset.landingSuite),{role:data.me.category_code,canOpen:v=>v==='compliance'||areas.includes(WORKSPACE_AREAS.find(a=>a.view===v)?.area)});if(to)void openSection(to);else void openSection('#view=home',false,false,control.dataset.landingSuite);}return;}
  if(control.hasAttribute('data-landing-messenger')){void startMessenger(true);return;}
  if(control.hasAttribute('data-landing-control-load')){void loadControl();return;}
  if(control.hasAttribute('data-landing-finance-retry')){void loadFinanceSummary();return;}
  if(control.hasAttribute('data-landing-work-retry')){void loadWorkSummary();return;}
  if(control.id==='areasHome'||control.matches('#sideNav a[aria-current]')){setNav(false);$('#areasLauncher').scrollIntoView?.();return;}
  if(control.dataset.landingAttendance){void attendanceStep(control.dataset.landingAttendance);return;}
  if(control.hasAttribute('data-landing-signout')){
   if(guided&&attendance?.clock_in&&!attendance.clock_out)attendancePrompt.leave();
   else if(attendance?.clock_in&&!attendance.clock_out)void openSection('#view=home',true);
   else session.end('Signed out.');
   return;
  }
  void openSection(control.hash);
 },options);
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&document.body.classList.contains('nav-open')){setNav(false);$('#navToggle').focus();}
 },options);
 document.addEventListener('change',async event=>{
  if(event.target.matches?.('[data-control-month]')){const key=event.target.dataset.controlMonth;if(['calendar','work'].includes(key)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)){months={...months,[key]:event.target.value};void loadControl();}return;}
  if(event.target!==$('#firmFilter'))return;
  event.stopImmediatePropagation();
  const sequence=++changingFirm;
  if(opening)return;
  try{
   const next=await request({action:'workspace_landing',firm_id:event.target.value,defer_my_work:true});
   if(sequence!==changingFirm||events.signal.aborted||accessBlocked)return;
   if(data.access_context&&!sameAccessContext(data.access_context,next.access_context)){lockLandingAccess();return;}
   data=next;financeRead=null;financeSummary=null;financeFailed=false;controlEpoch++;controlState={};
   if(!next.me.can_open_messenger)messengerModule?.releaseGlobalMessenger(messengerContext);
   paint();
   void startMessenger();
   void loadWorkSummary();
   void loadFinanceSummary();
   if(controlOpened)void loadControl();
   notice('');
  }catch(error){
   if(sequence!==changingFirm||events.signal.aborted)return;
   $('#firmFilter').value=data.firm_id||'';
   notice(error.message,true);
  }
 },options);
 function openRequestedArea(){
  const route=new URLSearchParams(location.hash.slice(1));
  const view=route.get('view');
  if(landingRecordWorkspace(route)||(view&&view!=='home'))void openSection(location.hash);
 }
 window.addEventListener('hashchange',openRequestedArea,options);
 window.addEventListener('focus',checkLandingAccess,options);document.addEventListener('visibilitychange',checkLandingAccess,options);
 watchActivity();
 void startMessenger();
 // An explicit saved link must not depend on animation frames: they may
 // be suspended in a background tab. Home still activates no sections
 // unless the address explicitly requests one.
 queueMicrotask(()=>{openRequestedArea();void loadWorkSummary().finally(()=>loadFinanceSummary());});
 return {end:()=>{if(!events.signal.aborted)session.end();}};
}


