// Resources (build 2796, templates listed by area in build 2801), under Documents. The chart-of-accounts search and the two upload templates, open to every staff member who can open Documents.
// It reads and downloads only. Changes to the chart of accounts are made by Managers and Partners in Settings. Pure view plus a small handler.
import {roleGuidesCard} from './staff-role-guides.mjs?v=20261227-v3';
import {windowPages} from './staff-tool-pages.mjs?v=1&tp=1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const TEMPLATES=[
 {area:'Opening balances',file:'/Opening_TB_Upload_Template.xlsx',label:'Opening TB',about:'A new client\'s opening trial balance (six columns). Staged, then reviewed and posted by a different Manager or Partner.'},
 {area:'Sales',file:'/templates/Sales_Update_Net_Only_Template.xlsx',label:'Sales update (net only)',about:'Month, sales category and net sales. The ERP calculates VAT from the category rate and marks it as calculated.'},
 {area:'Sales',file:'/templates/Sales_Category_Totals_Template.xlsx',label:'Sales category totals (one month)',about:'Month and category with net, output VAT, gross and credit notes, when you have all the figures for one month.'},
 {area:'Sales',file:'/templates/Sales_Multi_Month_Template.xlsx',label:'Sales category totals (more than one month)',about:'Use when one file covers several months: one row for each month and each VAT category, with Nil where there were no sales. On the upload form choose More than one month.'},
 {area:'Purchases',file:'/templates/Purchases_Monthly_Four_Sheet_Template.xlsx',label:'Purchases (four sheets: 16%, 8%, 0%, Exempt)',about:'The firm\'s purchases layout for a month or a week. One sheet for each VAT category. On the upload form choose the month or week, the sheet and the VAT category, then upload and map. Routing code and TB code classify each row. VAT amount, buyer PIN and CU invoice number have their own columns. For a copy with the client filled in, open the client\'s Sales updates & payroll imports and choose Download a template.'},
 {area:'Purchases',file:'/templates/Non_eTIMS_Manual_Template.xlsx',label:'Non-eTIMS expenditure (D09)',about:'Supported exceptions only, each with a legal basis and evidence.'},
 {area:'Payroll',file:'/templates/Payroll_Monthly_Template.xlsx',label:'Monthly payroll',about:'One row per employee. PAYE and statutory amounts are calculated by the ERP; source figures are kept for comparison.'},
 {area:'Payroll',file:'/templates/Payroll_Routing_Map_Template.xlsx',label:'Payroll routing map',about:'Which of the client\'s accounts each payroll code posts to. Accounts stay blank until a Manager proposes them and a different Partner approves.'},
 {area:'Bank',file:'/templates/Bank_Statement_Template.xlsx',label:'Bank statement',about:'Date, reference, description, debit, credit and balance. Columns are mapped on screen.'},
 {area:'Bank',file:'/templates/Bank_Monthly_Totals_Workbook.xlsx',label:'Bank monthly totals and adjustments',about:'For up to ten accounts: statement credits, bank charges and finance costs by month, with money in that is not trade income, bounced cheques and corrections. A check only; it posts nothing.'},
 {area:'Clients',file:'/templates/Client_Import_Template.xlsx',label:'Client import',about:'Many clients at once: details, contacts, branches, activities, owners and KYC evidence. Only the sheets the ERP loads.'}
];
export const remindersCard=(prefs={})=>`<section class="card settings-card" id="remindersCard"><div class="section-head"><div class="settings-card-text"><h2>My reminders by email or WhatsApp</h2><p class="muted">Your in-app notices can also be queued for email or WhatsApp. Sending is not connected yet, so nothing is sent for now; your choices are kept for when it is.</p></div></div><div class="grid"><label>Email address<input id="remEmail" type="email" maxlength="200" value="${esc(prefs.email||'')}" autocomplete="off"></label><label class="inline"><input id="remEmailOn" type="checkbox"${prefs.email_on?' checked':''}> Queue email reminders</label><label>WhatsApp number (with country code, for example +254700000000)<input id="remWa" type="tel" maxlength="30" value="${esc(prefs.whatsapp||'')}" autocomplete="off"></label><label class="inline"><input id="remWaOn" type="checkbox"${prefs.whatsapp_on?' checked':''}> Queue WhatsApp reminders</label></div><div class="actions"><button type="button" data-suite="reminders-save">Save my reminder choices</button></div></section>`;
export function resourcesView(canChange=false,role='',prefs={}){
 return `<div id="resourcesBody"><p class="muted">Reference material for everyone. Nothing here changes a client's records.</p>`+(role?roleGuidesCard(role):'')+(role?remindersCard(prefs):'')+
  (['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(role)?`<section class="card settings-card" id="internalCodesCard"><div class="section-head"><div class="settings-card-text"><h2>Compliance · Internal codes</h2><p class="muted">The iTax internal code for every client whose tax compliance we handle. Search by client name or KRA PIN; codes stay hidden until you press Show.</p></div><div class="actions"><button type="button" data-suite="internal-codes-open" data-id="">Open internal codes</button></div></div></section>`:'')+
  `<section class="card settings-card"><div class="section-head"><div class="settings-card-text"><h2>Chart of accounts · TB code checker</h2><p class="muted">Search by item or expense name (for example fuel or laptop) or by code to get the routing code and TB code to use on uploads.${canChange?' New accounts are added in Settings and stay Draft until a Partner activates them.':' Managers and Partners add new accounts.'}</p></div><div class="actions"><button type="button" data-accounting="catalog">Search by item name or code</button></div></div></section>`+
  (canChange?`<section class="card settings-card" id="referenceCard"><div class="section-head"><div class="settings-card-text"><h2>Reference documents and change control</h2><p class="muted">The approved specifications, with each version kept. Managers and Partners only.</p></div><div class="actions"><button type="button" data-suite="references" data-id="">Open</button></div></div></section>`:'')+
  `<section class="card settings-card" id="templatesCard"><div class="section-head"><div class="settings-card-text"><h2>Upload templates</h2><p class="muted">Choose the template you need, fill it in, then upload it from the client\'s engagement. Templates carry headings and lists only, never client data. Leave unused cells blank; do not type N/A.</p></div></div><table class="table"><thead><tr><th>Area</th><th>Template</th><th>Used for</th><th></th></tr></thead><tbody>${TEMPLATES.map(t=>`<tr><td>${esc(t.area)}</td><td>${esc(t.label)}</td><td>${esc(t.about)}</td><td><a class="button" href="${esc(t.file)}" download>Download</a></td></tr>`).join('')}</tbody></table></section></div>`;
}
export function createResourcesUI(ctx){
 const {modal}=ctx,page=ctx.page||windowPages(modal);
 async function handle(action){
  if(action==='reminders-save'){
   const v=id=>document.querySelector(id);
   await ctx.request({action:'reminder_prefs_save',email:v('#remEmail').value.trim(),whatsapp:v('#remWa').value.trim(),email_on:v('#remEmailOn').checked,whatsapp_on:v('#remWaOn').checked});
   ctx.notice('Your reminder choices are saved. Nothing is sent until sending is connected.');return true;
  }
  if(action!=='resources-open')return false;
  if(!await page.open('resources'))return true;
  let prefs={};try{prefs=(await ctx.request({action:'reminder_prefs'})).prefs||{};}catch{}
  page.draw('resources','','Resources',resourcesView(['PARTNER','MANAGER'].includes(ctx.data().me?.category_code),ctx.data().me?.category_code||'',prefs));
  return true;
 }
 return {handle};
}
