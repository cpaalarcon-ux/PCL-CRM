// Navigation. The menu groups were settled in Step 9; this file lists the built modules that get a sub-link under their parent,
// and holds the small pure helpers for the collapsible menu and the count badge (so they can be tested without a browser).
// A module is listed with built:true only when its screen exists, so there are no dead menu items.
// Each link opens the module's own screen (a window), so it needs no new page. Roles mirror the roles that can open the screen.
//
// Build 2680 (the user's instruction of 10 Nov): service workflows live under one parent, "Engagements & Delivery". It is a group with no page of
// its own. "Projects & Tasks" keeps the project and task manager. A link that gets a count carries badge:'<key>'.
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
 ['Work',['projects','tax','audit']],
 ['Firm',['finance','time','compliance']],
 ['Administration',['staff','firms']]
]);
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
 {key:'internalcodes',parent:'tax',area:'projects',title:'Internal codes (iTax)',action:'internal-codes-open',built:true,roles:[...LEADERS,'ASSISTANT'],note:'One iTax internal code per compliance client, searchable by name or KRA PIN'},
 {key:'incoming',parent:'documents',area:'documents',title:'Incoming review',action:'incoming-open',built:true,roles:LEADERS,badge:'incoming',note:'Received files waiting for a client and a filing (Step 8)'},
 // Open to every role that can open Documents (Partner, Manager, Supervisor, Assistant, Intern): it only searches the chart and downloads templates.
 {key:'resources',parent:'documents',area:'documents',title:'Resources',action:'resources-open',built:true,roles:[...LEADERS,'ASSISTANT','INTERN'],note:'Chart of accounts search and upload templates (build 2796)'},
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
