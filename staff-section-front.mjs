// Section front pages (28 Dec 2026): a section opens on a short page of links. Each link opens one list or tool on its own page, and only then is that list read.
// A front page reads nothing itself. A count is shown only when the workspace already holds it, so a missing count never means zero.
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
const LEAD=['PARTNER','MANAGER','SUPERVISOR'],TOP=['PARTNER','MANAGER'];
// tab: opens #view=<view>&tab=<tab>. data: the button of an existing screen or window. right: hidden when that right is restricted. roles: who sees the link.
export const SECTION_FRONTS=Object.freeze({
 clients:{help:{steps:['Add the client, then confirm identity, activities and year-end.','Complete KYC, verify the services and the signed engagement letter, then approve and activate.','Prepare opening balances in the client year. A different Manager or Partner reviews and posts them.']},
  groups:[
   ['Clients',[{tab:'register',label:'Client register',text:'Find a client and open its file'},{tab:'proposals',label:'Proposed changes',text:'Client changes waiting for approval',right:'client.view'}]],
   ['Set-up',[{data:{'data-v3':'onboarding-run'},label:'Onboarding queue',text:'The next step for each new client',roles:TOP},{data:{'data-v3':'setup-tasks'},label:'Set-up to-do list',text:'What is missing, client by client'},{tab:'tools',label:'Set-up tools',text:'Imports, bulk set-up, letters and approvals'}]]
  ]},
 finance:{help:{steps:['An invoice moves from Draft to Submitted, Checked and Posted. The person who prepared it cannot check or post it.','Issue the invoice on the eTIMS portal, then record its eTIMS number here.'],note:'The ERP does not submit to eTIMS.'},
  groups:[
   ['Billing',[{tab:'Invoices',label:'Invoices',text:'Prepare, check, post and send',right:'invoice.view'},{tab:'Credit notes',label:'Credit notes',text:'Corrections to posted invoices',right:'creditnote.view'},{tab:'Recurring fees',label:'Recurring fees',text:'Fees raised on a schedule',right:'fee.view'}]],
   ['Money received',[{tab:'Payments',label:'Payments',text:'Receipts, advances and refunds',right:'receipt.view'},{tab:'Client accounts',label:'Client accounts',text:'What each client owes',right:'receipt.view'},{tab:'Statements',label:'Statements',text:'Send a client its statement',right:'statement.view'},{tab:'Debt collection',label:'Debt collection',text:'Follow up overdue balances',right:'collection.view'}]],
   ['Costs and reports',[{tab:'Petty cash',label:'Petty cash',text:'Office spending',right:'pettycash.view'},{tab:'Budgets & WIP',label:'Budgets & WIP',text:'Project budgets and unbilled work',right:'wip.view'},{tab:'Dashboard',label:'Billing dashboard',text:'Totals at a glance',right:'billingreport.view'},{tab:'Reports',label:'Reports',text:'Billing and collection reports',right:'billingreport.view'}]],
   ['Records',[{tab:'Previous system',label:'Previous system',text:'Invoices brought from Odoo',right:'priorbilling.view'},{tab:'Billing settings',label:'Billing settings',text:'Rates, numbering and bank details',right:'billingsetup.view'}]]
  ]}
});
const seen=(x,ctx)=>(!x.roles||x.roles.includes(ctx.role))&&!(x.right&&ctx.restricted.includes(x.right));
export function frontGroups(view,ctx){
 return (SECTION_FRONTS[view]?.groups||[]).map(([title,links])=>[title,links.filter(x=>seen(x,ctx))]).filter(([,links])=>links.length);
}
export const hasFront=(view,role)=>Object.hasOwn(SECTION_FRONTS,view)&&!['INTERN','ADMIN'].includes(role);
// The front page is the section's plain address. An address with a tab, a record or a client or project scope opens that list directly, so saved links keep working.
export function isFront(route,hash,role){
 return hasFront(route?.view,role)&&!route.id&&!route.scoped&&!route.record&&!new URLSearchParams(String(hash||'').replace(/^#/,'')).get('tab');
}
// On a list page only the tabs of the same group are drawn; the front page leads to the others.
export function siblingTabs(view,tab,tabs){
 const group=(SECTION_FRONTS[view]?.groups||[]).find(([,links])=>links.some(x=>x.tab===tab));
 return group?tabs.filter(t=>group[1].some(x=>x.tab===t)):tabs;
}
const attrs=(o,esc)=>Object.entries(o).filter(([k])=>/^data-[a-z0-9-]+$/.test(k)).map(([k,v])=>` ${k}="${esc(v)}"`).join('');
export function sectionFront(view,{title,esc,role,restricted=[],counts={},primary=null}){
 const link=x=>{
  const n=counts[x.tab||x.label],inner=`<span class="front-name">${esc(x.label)}${n?.count>0?` <span class="badge${n.bad?' bad':''}">${esc(n.text||n.count)}</span>`:''}</span><span class="front-text">${esc(x.text)}</span>`;
  return `<li>${x.tab?`<a class="front-link" href="#view=${view}&amp;tab=${encodeURIComponent(x.tab)}">${inner}</a>`:`<button type="button" class="front-link"${attrs(x.data,esc)}>${inner}</button>`}</li>`;
 };
 return `<section class="card section-front" id="sectionFront">${pageFrame({title,help:SECTION_FRONTS[view].help,primary,esc})}<div class="front-groups">${frontGroups(view,{role,restricted}).map(([name,links])=>`<section><h2>${esc(name)}</h2><ul>${links.map(link).join('')}</ul></section>`).join('')}</div></section>`;
}
