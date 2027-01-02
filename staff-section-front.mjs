// Section front pages (28 Dec 2026): a section opens on a short page of links. Each link opens one list or tool on its own page, and only then is that list read.
// A front page reads nothing itself. A count is shown only when the workspace already holds it, so a missing count never means zero.
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
import {TOOL_PAGES,toolPageHash,workHash} from './staff-nav.mjs?v=20261211-people-v1&codes=1&tp=1';
const LEAD=['PARTNER','MANAGER','SUPERVISOR'],TOP=['PARTNER','MANAGER'];
// tab: opens #view=<view>&tab=<tab>. page: a page of TOOL_PAGES, whose own roles decide who sees the link. data: the button of an existing screen. list: the project register of one area of work. right: hidden when that right is restricted. roles: who sees the link.
export const SECTION_FRONTS=Object.freeze({
 clients:{help:{steps:['Add the client, then confirm identity, activities and year-end.','Complete KYC, verify the services and the signed engagement letter, then approve and activate.','Prepare opening balances in the client year. A different Manager or Partner reviews and posts them.']},
  groups:[
   ['Clients',[{tab:'register',label:'Client register',text:'Find a client and open its file'},{page:'contacts',label:'Contacts',text:'Clients, leads and third parties in one list',right:'contacts.view'},{tab:'proposals',label:'Proposed changes',text:'Client changes waiting for approval',right:'client.view'}]],
   ['Set-up',[{page:'onboarding',label:'Onboarding queue',text:'The next step for each new client'},{page:'setup-tasks',label:'Set-up to-do list',text:'What is missing, client by client'},{tab:'tools',label:'Set-up tools',text:'Imports, bulk set-up, letters and approvals'}]]
  ]},
 leads:{help:{steps:['Record a new lead, or add one found in a public source.','Move it through the stages as the talks progress. A follow-up that is due is marked on the list.','Promote an accepted lead to a client when it is ready.']},
  groups:[
   ['Leads',[{tab:'Inbox',label:'New leads',text:'Leads nobody has contacted yet'},{tab:'All',label:'All leads',text:'Every open lead, with follow-ups due'}]],
   ['In progress',[{tab:'Contacted',label:'Contacted',text:'First contact made'},{tab:'Scoping & KYC',label:'Scoping & KYC',text:'Agreeing the work and checking identity'},{tab:'Proposal Sent',label:'Proposal sent',text:'Waiting for an answer'},{tab:'Negotiation',label:'Negotiation',text:'Terms under discussion'},{tab:'Accepted',label:'Accepted',text:'Ready to become a client'}]],
   ['Closed',[{tab:'Converted',label:'Client linked',text:'Leads that became clients'},{tab:'Lost',label:'Lost',text:'Leads that did not go ahead'},{tab:'Archived',label:'Archived',text:'Leads put away'}]]
  ]},
 documents:{help:{steps:['Check each incoming file, choose its client and file it.','Upload evidence against the client and task it supports.','Import sources hold sales, purchases and opening TB workbooks.'],note:'If you upload the wrong file, open its list and follow Uploaded the wrong file? Signed letters are kept in Communications, Letters.'},
  groups:[
   ['Files',[{page:'incoming',key:'incoming',label:'Incoming review',text:'Received files waiting for a client'},{tab:'Evidence',label:'Evidence and reports',text:'Private client files'},{tab:'Import Sources',label:'Import sources',text:'Sales, purchases and opening TB workbooks'},{tab:'Archived sources',label:'Archived sources',text:'Import files put away'}]],
   ['Reference',[{page:'library',label:'Shared library',text:'Firm policies, guidance and publications to read',right:'library.view'},{page:'resources',label:'Resources',text:'Chart of accounts and upload templates'},{page:'timeline',label:'Client timeline',text:'Messages and files for one client'}]]
  ]},
 communications:{help:{steps:['Start with My follow-ups: it lists what is due, overdue or waiting on a client.','Record calls, meetings and emails under Client correspondence.','Use Staff support for help with the ERP.']},
  groups:[
   ['With clients',[{tab:'My Follow-ups',label:'My follow-ups',text:'What is due, overdue or waiting on a client',right:'followups.view'},{tab:'Client Inbox',label:'Client inbox',text:'WhatsApp, Facebook and Instagram'},{tab:'Client Requests',label:'Client requests',text:'What clients have asked for'}]],
   ['Records',[{tab:'Client Correspondence',label:'Client correspondence',text:'Calls, meetings and emails'},{tab:'Leads & Third Parties',label:'Leads and third parties',text:'Calls and messages with leads, banks and others',right:'partylog.view'},{tab:'Letters',label:'Letters',text:'Get a reference, store the signed PDF, record sending'},{page:'timeline',label:'Client timeline',text:'Messages and files for one client'}]],
   ['With staff',[{data:{'data-messenger-open':''},label:'PCL Messenger',text:'Chat with colleagues'},{tab:'Staff Support',label:'Staff support',text:'Ask for help with the ERP'}]]
  ]},
 audit:{help:{steps:["Complete the client's legal details and year-end.","Stage the prior-year opening TB and set up the client's account mappings.",'Create a statutory-audit project. It then appears under Audit engagements.','Set up the audit file and import the current-year TB for audit mapping.']},
  groups:[['Audit files',[{tab:'register',label:'Audit engagements',text:'Open an audit file and its checks'},{page:'forensic',label:'Forensic files',text:'Restricted files you were added to',flag:'forensic'},{list:'audit',label:'All assurance projects',text:'Audits, agreed-upon procedures and source of funds work',roles:[...LEAD,'ASSISTANT']}]]]},
 time:{help:{steps:['Log time against your own tasks. Submitted time goes to a Manager, and approved time is locked.','Start work with the button at the top of the page. Ask for a correction or leave under My leave and attendance.']},
  groups:[
   ['Mine',[{tab:'My time',label:'My time',text:'Log hours and see your week'},{page:'weeks',label:'Weekly timesheets',text:'Your week beside your attendance, and weeks to approve'},{tab:'My HR',label:'My leave and attendance',text:'Your days, corrections and leave'},{page:'pay',label:'Pay and payroll',text:'Your payslips, P9 cards and payments',right:'firmpay.view'},{tab:'Credentials',label:'Credentials and CPD',text:'Certificates and training hours'}]],
   ['Team',[{tab:'Leave approvals',label:'Leave approvals',text:'Requests waiting for a decision',roles:TOP},{tab:'Team planner',label:'Team planner',text:'Fieldwork and assignments',roles:TOP},{tab:'Staff attendance',label:'Staff attendance',text:'Who is in today',flag:'picker'},{data:{'data-view':'team'},label:'Workload',text:'Open work for each person',roles:LEAD}]],
   ['Checks',[{page:'target',label:'95% register',text:'Minutes per activity before and after the ERP'},{page:'timing',label:'Timing log',text:'How long screens take to open'}]]
  ]},
 staff:{help:{steps:['Add each person with a role. The role decides what they can open.','Allocations give an Assistant or Supervisor access to clients before any project exists.'],note:'The person who prepared work can never check or approve it.'},
  groups:[['Staff',[{tab:'people',label:'People',text:'Roles, logins and account status'},{tab:'allocations',label:'Allocations',text:'Who can open which clients'}]],['Rights',[{tab:'access',label:'Access and rights',text:'What each role can do'},{tab:'approvals',label:'Approvals',text:'Who may check and approve each kind of work'}]]]},
 finance:{help:{steps:['An invoice moves from Draft to Submitted, Checked and Posted. The person who prepared it cannot check or post it.','Issue the invoice on the eTIMS portal, then record its eTIMS number here.'],note:'The ERP does not submit to eTIMS.'},
  groups:[
   ['Billing',[{tab:'Invoices',label:'Invoices',text:'Prepare, check, post and send',right:'invoice.view'},{tab:'Credit notes',label:'Credit notes',text:'Corrections to posted invoices',right:'creditnote.view'},{tab:'Recurring fees',label:'Recurring fees',text:'Fees raised on a schedule',right:'fee.view'}]],
   ['Receivables',[{tab:'Payments',label:'Payments',text:'Receipts, advances and refunds',right:'receipt.view'},{tab:'Client accounts',label:'Client accounts',text:'What each client owes',right:'receipt.view'},{tab:'Statements',label:'Statements',text:'Send a client its statement',right:'statement.view'},{tab:'Debt collection',label:'Debt collection',text:'Follow up overdue balances',right:'collection.view'}]],
   ['Costs and WIP',[{tab:'Petty cash',label:'Petty cash',text:'Office spending',right:'pettycash.view'},{tab:'Budgets & WIP',label:'Budgets & WIP',text:'Project budgets and unbilled work',right:'wip.view'},{tab:'Productivity',label:'Productivity',text:'Accepted work, hours and fees by task',right:'wip.view'}]],
   ['Reports',[{tab:'Dashboard',label:'Billing dashboard',text:'Totals at a glance',right:'billingreport.view'},{tab:'Reports',label:'Reports',text:'Billing and collection reports',right:'billingreport.view'}]],
   ['Historical records',[{tab:'Previous system',label:'Previous system',text:'Invoices brought from Odoo',right:'priorbilling.view'},{tab:'Payment references',label:'Payment references',text:'Odoo payments and their Nexus references',right:'paymentref.view'}]]
  ]}
});
const seen=(x,ctx)=>(!x.page||TOOL_PAGES[x.page].roles.includes(ctx.role))&&(!x.roles||x.roles.includes(ctx.role))&&!(x.right&&ctx.restricted.includes(x.right))&&(!x.flag||ctx.flags?.[x.flag]===true);
export function frontGroups(view,ctx){
 return (SECTION_FRONTS[view]?.groups||[]).map(([title,links])=>[title,links.filter(x=>seen(x,ctx))]).filter(([,links])=>links.length);
}
// The name of the list that is open, as the front page writes it. The page title, the trail and the front page always read the same.
const OTHER_LISTS=Object.freeze({time:{'My HR':'My leave and attendance'}});
export const listLabel=(view,tab)=>{const code=String(tab||'').split(' / ')[0];return (SECTION_FRONTS[view]?.groups||[]).flatMap(([,links])=>links).find(x=>x.tab===code)?.label||OTHER_LISTS[view]?.[code]||'';};
// The top of a list page: the list's own name, the section's instructions behind the icon, one main button and a More menu.
export function listFrame(view,tab,{title='',help,esc,...rest}){return pageFrame({title:listLabel(view,tab)||title,help:help||SECTION_FRONTS[view]?.help,esc,...rest});}
export const hasFront=(view,role)=>Object.hasOwn(SECTION_FRONTS,view)&&!['INTERN','ADMIN'].includes(role);
// The front page is the section's plain address. An address with a tab, a record or a client or project scope opens that list directly, so saved links keep working.
export function isFront(route,hash,role){
 // A tool page reads what it shows by itself, so, like a front page, it needs none of the section's lists.
 if(route?.page)return true;
 return hasFront(route?.view,role)&&!route.id&&!route.scoped&&!route.record&&!new URLSearchParams(String(hash||'').replace(/^#/,'')).get('tab');
}
// On a list page only the tabs of the same group are drawn, in the order of the front page; the front page leads to the others.
export function siblingTabs(view,tab,tabs){
 const group=(SECTION_FRONTS[view]?.groups||[]).find(([,links])=>links.some(x=>x.tab===tab));
 return group?group[1].map(x=>x.tab).filter(t=>tabs.includes(t)):tabs;
}
const attrs=(o,esc)=>Object.entries(o).filter(([k])=>/^data-[a-z0-9-]+$/.test(k)).map(([k,v])=>` ${k}="${esc(v)}"`).join('');
export function sectionFront(view,{title,esc,role,restricted=[],flags={},counts={},primary=null}){
 const link=x=>{
  const n=counts[x.key||x.tab],inner=`<span class="front-name">${esc(x.label)}${n?.count>0?` <span class="badge${n.bad?' bad':''}">${esc(n.text||n.count)}</span>`:''}</span><span class="front-text">${esc(x.text)}</span>`;
  return `<li>${x.tab||x.page||x.list?`<a class="front-link" href="${x.list?esc(workHash(x.list)):x.tab?`#view=${view}&amp;tab=${encodeURIComponent(x.tab)}`:esc(toolPageHash(x.page,{role,from:view,canOpen:v=>v===view}))}">${inner}</a>`:`<button type="button" class="front-link"${attrs(x.data,esc)}>${inner}</button>`}</li>`;
 };
 return `<section class="card section-front" id="sectionFront">${pageFrame({title,help:SECTION_FRONTS[view].help,primary,esc})}<div class="front-groups">${frontGroups(view,{role,restricted,flags}).map(([name,links])=>`<section><h2>${esc(name)}</h2><ul>${links.map(link).join('')}</ul></section>`).join('')}</div></section>`;
}
