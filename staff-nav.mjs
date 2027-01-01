// Navigation. The menu groups were settled in Step 9; this file lists the built modules that get a sub-link under their parent,
// and holds the small pure helpers for the collapsible menu and the count badge (so they can be tested without a browser).
// A module is listed with built:true only when its screen exists, so there are no dead menu items.
// Each link opens the module's own page (TOOL_PAGES below). Roles mirror the roles that can open the screen.
//
// Build 2680 (the user's instruction of 10 Nov): service workflows live under one parent, "Engagements & Delivery". It is a group with no page of
// its own. "Projects & Tasks" keeps the project and task manager. A link that gets a count carries badge:'<key>'.
import {WORK_GROUPS} from './staff-work-groups.mjs';
const LEADERS=['PARTNER','MANAGER','SUPERVISOR'];
export const WORKSPACE_ROLES={PARTNER:'Engagement Partner',MANAGER:'Manager',SUPERVISOR:'Audit Supervisor',ASSISTANT:'Audit Assistant',INTERN:'Intern',ADMIN:'System Administrator'};
// Build: navigation step 1 (11 Dec 2026). One list of names drives the sidebar, the home cards, page headings and breadcrumbs,
// so a section can never be called one thing in the menu and another on its page.
export const AREA_NAMES=Object.freeze({
 home:'Home',clients:'Clients',leads:'Leads & Pipeline',projects:'Projects & Tasks',tax:'Tax & Returns',time:'People & Time',team:'Workload',
 documents:'Documents',communications:'Communications',audit:'Audit & Assurance',finance:'Finance & Billing',
 staff:'Staff & Access',firms:'Settings',engagements:'Engagements & Delivery',compliance:'Compliance & Risk',admin:'Administration'
});
export const areaName=key=>AREA_NAMES[key]||'';
// Navigation step 3 (11 Dec 2026): the five sidebar headings approved on 11 Dec. Home sits above them.
export const SIDEBAR_SECTIONS=Object.freeze([
 ['Clients',['leads','clients','documents','communications']],
 ['Work',['projects','tax','audit',...WORK_GROUPS.filter(g=>g.menu).map(g=>'work-'+g.key)]],
 ['Firm',['finance','time','compliance']],
 ['Administration',['staff','firms']]
]);
// The other areas of work (1 Jan 2027). Each entry is the one project register, already narrowed to the services of its area; nothing is kept twice.
// Interns have no project register, so they have no entries.
export const workHash=key=>'#'+new URLSearchParams({view:'projects',tab:'projects',list:'projects|work:'+key});
export const workEntries=(me,canArea=()=>true)=>[...LEADERS,'ASSISTANT'].includes(me?.category_code)&&canArea('projects')?WORK_GROUPS.filter(g=>g.menu).map(g=>({key:'work-'+g.key,view:'projects',work:g.key,title:g.title,icon:g.icon,href:workHash(g.key)})):[];
// Tax & Returns is listed under Projects & Tasks (30 Dec 2026), because each tax period belongs to a project. It keeps its own page, address and links.
export const NESTED_UNDER=Object.freeze({tax:'projects'});
export const nestedLink=(key,html)=>html&&NESTED_UNDER[key]?`<div class="side-nested" data-under="${NESTED_UNDER[key]}">${html}</div>`:html;
// Tax uses the Projects navigation area, but the server's tax actions exclude Interns.
// Keep the UI in agreement with those action rights without removing Projects & Tasks.
export const roleCanOpenAreaView=(role,view)=>view!=='tax'||role!=='INTERN';
export const WORKSPACE_AREAS=[
 {view:'clients',title:AREA_NAMES.clients,area:'clients',icon:'▦',tone:'green',desc:'Client onboarding and records'},
 {view:'projects',title:AREA_NAMES.projects,area:'projects',icon:'▣',tone:'blue',desc:'Engagements, workpapers and tasks'},
 // Navigation step 2: Tax & Returns has its own page. It uses the Projects permission, because tax periods belong to projects.
 {view:'tax',title:AREA_NAMES.tax,area:'projects',icon:'%',tone:'rose',desc:'Tax periods, KRA notices and due dates'},
 {view:'time',title:AREA_NAMES.time,area:'time_hr',icon:'◷',tone:'amber',desc:'Time, attendance, leave and workload'},
 {view:'documents',title:AREA_NAMES.documents,area:'documents',icon:'▤',tone:'violet',desc:'Source files and evidence'},
 {view:'communications',title:AREA_NAMES.communications,area:'communications',icon:'◉',tone:'teal',desc:'Client and team messages'},
 {view:'audit',title:AREA_NAMES.audit,area:'audit',icon:'✓',tone:'rose',desc:'Audit work and review'},
 {view:'finance',title:AREA_NAMES.finance,area:'billing_wip',icon:'£',tone:'orange',desc:'Billing and work in progress'},
 {view:'staff',title:AREA_NAMES.staff,area:'staff_access',icon:'♙',tone:'cyan',desc:'Staff, teams and permissions'},
 {view:'firms',title:AREA_NAMES.firms,area:'settings',icon:'⚙',tone:'slate',desc:'Firm and workspace setup'},
 {view:'leads',title:AREA_NAMES.leads,area:'leads',icon:'＋',tone:'purple',desc:'Prospect handover'}
];
export const GROUP_ENGAGEMENTS={key:'engagements',title:AREA_NAMES.engagements,icon:'◈'};
export const GROUP_COMPLIANCE={key:'compliance',title:AREA_NAMES.compliance,icon:'⚖'};
const EVERYONE=[...LEADERS,'ASSISTANT','INTERN','ADMIN'];
export const MODULE_LINKS=[
 {key:'kra',parent:'tax',area:'projects',title:'KRA notices',action:'kra-open',built:true,roles:[...LEADERS,'ASSISTANT'],note:'KRA notice log, its verification task and flags (Step 7)'},
 // iTax internal codes register (14 Dec 2026): compliance-level access, so every staff role that does tax work sees it; the server decides which clients.
 {key:'taxplan',parent:'tax',area:'projects',title:'Tax planning',action:'tax-plan-open',built:true,roles:[...LEADERS,'ASSISTANT'],note:'The monthly tax plan of each client, from January 2027'},
 {key:'internalcodes',parent:'tax',area:'projects',title:'Internal codes (iTax)',action:'internal-codes-open',built:true,roles:[...LEADERS,'ASSISTANT'],note:'One iTax internal code per compliance client, searchable by name or KRA PIN'},
 {key:'incoming',parent:'documents',area:'documents',title:'Incoming review',action:'incoming-open',built:true,roles:LEADERS,badge:'incoming',note:'Received files waiting for a client and a filing (Step 8)'},
 // Open to every role that can open Documents (Partner, Manager, Supervisor, Assistant, Intern): it only searches the chart and downloads templates.
 {key:'resources',parent:'documents',area:'documents',title:'Resources',action:'resources-open',built:true,roles:[...LEADERS,'ASSISTANT','INTERN'],note:'Chart of accounts search and upload templates (build 2796)'},
 {key:'library',parent:'documents',area:'documents',title:'Shared library',action:'slib-open',built:true,roles:[...LEADERS,'ASSISTANT','INTERN'],note:'Firm policies, guidance and restricted publications (30 Dec 2026)'},
 {key:'weeks',parent:'time',area:'time_hr',title:'Weekly timesheets',action:'weeks-open',built:true,roles:[...LEADERS,'ASSISTANT','INTERN'],note:'One week beside its attendance, sent, approved and locked'},
 {key:'pay',parent:'time',area:'time_hr',title:'Pay and payroll',action:'fpay-open',built:true,roles:[...LEADERS,'ASSISTANT','INTERN'],note:'Own payslips for everyone; the firm’s payroll for people a Partner named (30 Dec 2026)'},
 {key:'timeline',parent:'communications',area:'communications',title:'Client timeline',action:'incoming-timeline-pick',built:true,roles:LEADERS,note:'Messages and documents for one client (Step 8)'},
 // The link shows for every role that can be put on a file's list; it only opens the person's own list, which is empty unless they were added.
 {key:'forensic',parent:'audit',area:'audit',title:'Forensic files',action:'forensic-open',built:true,gate:'forensic',roles:[...LEADERS,'ASSISTANT'],note:'Forensic restricted file: visible only to its access list (built)'}
,
 // Build 2865: Compliance & Risk. Everyone can read the overview and raise a concern to the MLRO. Restricted reports show only to the MLRO (the server asks the database).
 // Navigation step 1: open:true means no workspace area is needed, so a person without Communications still sees Compliance & Risk.
 {key:'compliance',parent:'compliance',open:true,title:'Compliance overview',action:'compliance-open',built:true,roles:EVERYONE,note:'Annual compliance report and the way to raise a concern (build 2865)'},
 {key:'concern',parent:'compliance',open:true,title:'Raise a concern',action:'concern-new',built:true,roles:EVERYONE,note:'Tell the MLRO in confidence; you get a reference only (build 2865)'},
 {key:'sar',parent:'compliance',open:true,title:'Restricted reports',action:'sar-list',built:true,gate:'mlro',roles:EVERYONE,note:'MLRO only: every look is recorded (build 2865)'}
];
// The agreed-upon-procedures engine has no list screen of its own: it is reached from a project (Review & activate), so it has no sidebar link.
export const NO_LINK_MODULES=['aup'];
export function moduleLinks(me,parent,canArea=()=>true,flags={}){
 const role=me?.category_code;
 return MODULE_LINKS.filter(m=>m.built&&m.parent===parent&&m.roles.includes(role)&&(m.open===true||canArea(m.area||m.parent))&&(!m.gate||flags[m.gate]===true)).map(m=>({title:m.title,suite:m.action,key:m.key,badge:m.badge||''}));
}

// ---- Collapsible menu: which parents are open is remembered in this browser, per signed-in person (a display preference, not data).
export const NAV_STORE_KEY='pcl-staff-nav-open-v1';
const storeKey=staffId=>NAV_STORE_KEY+':'+String(staffId||'');
export function readOpen(storage,staffId){
 try{const v=JSON.parse(storage?.getItem(storeKey(staffId))||'[]');return new Set(Array.isArray(v)?v.filter(x=>typeof x==='string'&&x.length<40).slice(0,30):[]);}catch{return new Set();}
}
export function writeOpen(storage,staffId,set){
 try{storage?.setItem(storeKey(staffId),JSON.stringify([...set]));}catch{/* private window or blocked storage: the menu still works, it just forgets */}
}
// The parent that holds the page being shown opens by itself whenever the page changes; a person's own choice is kept until they change it.
export function openForView(open,items,isActive){
 const next=new Set(open);
 for(const it of items)if((it.subs||[]).length&&(isActive(it)||it.subs.some(isActive)))next.add(it.key||it.view);
 return next;
}

// ---- Count badge. Hidden at zero, "99+" above 99, grey normally, red only when something has waited past the limit.
export function badgeView(waiting,overdue){
 const n=Math.max(0,Math.floor(Number(waiting)||0));
 if(!n)return null;
 const o=Math.max(0,Math.floor(Number(overdue)||0));
 return {text:n>99?'99+':String(n),overdue:o>0,label:o>0?`${n} waiting, ${o} overdue`:`${n} waiting`};
}
export function badgeHtml(b,esc=s=>s){
 return b?`<span class="nav-badge${b.overdue?' overdue':''}" role="img" aria-label="${esc(b.label)}" title="${esc(b.label)}">${esc(b.text)}</span>`:'';
}
// A collapsed parent shows the total of its links' counts, so a waiting file is never hidden by a closed section.
export function rollupBadge(subs,badges){
 let waiting=0,overdue=0;
 for(const s of subs||[]){if(!s.badge)continue;const b=badges?.[s.badge];waiting+=Number(b?.waiting||0);overdue+=Number(b?.overdue||0);}
 return badgeView(waiting,overdue);
}

// ---- Tool pages (29 Dec 2026): screens that used to be pop-up windows. Each has its own address, #view=<section>&page=<page>[&item=<record>],
// so it can be bookmarked, refreshed and left with Back. Forms stay windows over the page. The server decides again who may read each one.
// views: the sections a page may sit in, best first. parent: the page Back leads to. open: the button that has always opened the screen.
const LEAD_AND_ASSISTANT=[...LEADERS,'ASSISTANT'],TOP_ROLES=['PARTNER','MANAGER'];
export const TOOL_PAGES=Object.freeze({
 incoming:{views:['documents'],title:'Incoming review',roles:LEADERS,open:['suite','incoming-open']},
 'incoming-filed':{views:['documents'],title:'Filed and archived files',roles:LEADERS,parent:'incoming',open:['suite','incoming-archived']},
 'incoming-settings':{views:['documents'],title:'Incoming review settings',roles:LEADERS,parent:'incoming',open:['suite','incoming-settings']},
 'incoming-file':{views:['documents'],title:'Incoming file',roles:LEADERS,parent:'incoming',item:true,open:['suite','incoming-item']},
 resources:{views:['documents'],title:'Resources',roles:[...LEADERS,'ASSISTANT','INTERN'],open:['suite','resources-open']},
 library:{views:['documents'],title:'Shared library',roles:[...LEADERS,'ASSISTANT','INTERN'],open:['suite','slib-open']},
 'library-item':{views:['documents'],title:'Library document',roles:[...LEADERS,'ASSISTANT','INTERN'],parent:'library',item:true,open:['suite','slib-item']},
 timeline:{views:['communications','documents'],title:'Client timeline',roles:LEADERS,open:['suite','incoming-timeline-pick']},
 'client-timeline':{views:['communications','documents'],title:'Client timeline',roles:LEADERS,parent:'timeline',item:true,open:['suite','incoming-timeline']},
 'tax-planning':{views:['tax'],title:'Tax planning',roles:LEAD_AND_ASSISTANT,open:['suite','tax-plan-open']},
 'tax-plan':{views:['tax'],title:'Tax plan',roles:LEAD_AND_ASSISTANT,parent:'tax-planning',item:true,open:['suite','tax-plan-client']},
 'internal-codes':{views:['tax'],title:'Internal codes (iTax)',roles:LEAD_AND_ASSISTANT,open:['suite','internal-codes-open']},
 'review-list':{views:['projects'],title:'Review list',roles:LEAD_AND_ASSISTANT,open:['reviews','']},
 'year-completion':{views:['projects'],title:'Year completion',roles:TOP_ROLES,open:['years','completion']},
 'year-readiness':{views:['projects'],title:'Year readiness',roles:TOP_ROLES,open:['years','readiness']},
 'setup-tasks':{views:['clients'],title:'Set-up to-do list',roles:LEAD_AND_ASSISTANT,open:['v3','setup-tasks']},
 contacts:{views:['clients'],title:'Contacts',roles:LEAD_AND_ASSISTANT,open:['suite','contacts-open']},
 onboarding:{views:['clients'],title:'Onboarding queue',roles:TOP_ROLES,open:['v3','onboarding-run']},
 forensic:{views:['audit'],title:'Forensic files',roles:LEAD_AND_ASSISTANT,open:['suite','forensic-open']},
 'forensic-file':{views:['audit'],title:'Forensic file',roles:LEAD_AND_ASSISTANT,parent:'forensic',item:true,open:['suite','forensic-case']},
 weeks:{views:['time'],title:'Weekly timesheets',roles:[...LEADERS,'ASSISTANT','INTERN'],open:['suite','weeks-open']},
 pay:{views:['time'],title:'Pay and payroll',roles:[...LEADERS,'ASSISTANT','INTERN'],open:['suite','fpay-open']},
 target:{views:['time'],title:'95% register',roles:LEADERS,open:['suite','tools-target']},
 timing:{views:['time'],title:'Timing log',roles:EVERYONE,open:['timing','']},
 overview:{views:['compliance'],title:'Compliance overview',roles:EVERYONE,open:['suite','compliance-open']},
 concern:{views:['compliance'],title:'Raise a concern',roles:EVERYONE,parent:'overview',open:['suite','concern-new']},
 restricted:{views:['compliance'],title:'Restricted reports',roles:EVERYONE,parent:'overview',open:['suite','sar-list']},
 'restricted-report':{views:['compliance'],title:'Restricted report',roles:EVERYONE,parent:'restricted',item:true,open:['suite','sar-read']},
 'restricted-log':{views:['compliance'],title:'Who has looked at restricted reports',roles:EVERYONE,parent:'restricted',open:['suite','sar-log']},
 'payroll-access':{views:['compliance'],title:'Payroll access log',roles:TOP_ROLES,parent:'overview',open:['suite','tools-paylog']}
});
const ITEM=/^[A-Za-z0-9_-]{1,64}$/;
// The page named in an address, or null. Compliance & Risk has no list of its own, so its plain address is the overview.
export function readToolPage(view,page,item=''){
 const key=Object.hasOwn(TOOL_PAGES,page||'')?page:view==='compliance'?'overview':'',spec=TOOL_PAGES[key];
 if(!spec||!spec.views.includes(view))return null;
 if(!spec.item)return {page:key,item:''};
 return ITEM.test(item||'')?{page:key,item}:null;
}
export const toolPageFor=(kind,action)=>Object.keys(TOOL_PAGES).find(key=>TOOL_PAGES[key].open[0]===kind&&TOOL_PAGES[key].open[1]===action)||'';
// The address of a page in the first of its sections this person can open, staying in the section they are in when it can. Empty when there is none.
export function toolPageHash(key,{role,canOpen=()=>true,item='',from='',returnTo=''}={}){
 const spec=TOOL_PAGES[key];
 if(!spec||!spec.roles.includes(role))return '';
 const views=spec.views.filter(canOpen),view=views.includes(from)?from:views[0];
 return view?'#'+new URLSearchParams({view,page:key,...(spec.item?{item}:{}),...(returnTo?{returnTo:String(returnTo).replace(/^#/,'')}:{})}):'';
}
