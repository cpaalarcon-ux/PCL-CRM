// Settings layout: six groups in a list on the left. Each group holds one line per setting (name, what it is for, state, one button).
// Pure helpers, no browser needed. Only firm-wide and ERP-wide settings are listed. Approvals, logs and reference pages live where the work is done, and the search finds them.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export const SETTINGS_TABS=Object.freeze([
 {code:'firm',label:'Firm',about:'The handling firms and the dates the whole ERP follows.'},
 {code:'policies',label:'Policies',about:'Rules the Partners set for everyone.'},
 {code:'accounting',label:'Accounting & tax',about:'The chart of accounts, tax rules and due dates used for every client.'},
 {code:'services',label:'Services & file layouts',about:'What the firm offers, and the files it takes in and sends out.'},
 {code:'billing',label:'Billing & rates',about:'How the firm bills, where money is received, and what staff time costs.'},
 {code:'connections',label:'Connections',about:'Outside accounts the ERP uses.'}
]);
// Addresses saved before the six groups still open the right place.
const OLD_TABS=Object.freeze({overview:'firm',access:'policies',templates:'services',payroll:'services',integrations:'connections',records:'firm'});
export const resolveTab=code=>SETTINGS_TABS.some(t=>t.code===code)?code:OLD_TABS[code]||'firm';

// Which group each setting sits in, and the hub section that supplies its state badge. A setting nobody placed still shows, under Firm.
export const CARD_TAB=Object.freeze({
 handlingFirmsCard:'firm',staffNamesCard:'firm',firmSizeCard:'firm',holidaysCard:'firm',officeHoursCard:'firm',goLiveCard:'firm',readinessCard:'firm',jobsCard:'firm',
 policiesCard:'policies',clientStatusCard:'policies',incomingRulesCard:'policies',auditRulesCard:'policies',
 chartCard:'accounting',taxRatesCard:'accounting',annualDueCard:'accounting',deadlineCard:'accounting',kraChecksCard:'accounting',
 templateLibraryCard:'services',serviceCategoriesCard:'services',eligibilityCard:'services',exportProfilesCard:'services',
 billingSettingsCard:'billing',staffRatesCard:'billing',
 appsChannelsCard:'connections'
});
export const tabForCard=id=>CARD_TAB[id]||'firm';
export const CARD_HUB_KEY=Object.freeze({policiesCard:'approve_policies',incomingRulesCard:'incoming_review',chartCard:'approve_chart',taxRatesCard:'approve_tax_rates',annualDueCard:'annual_due_rules',deadlineCard:'deadline_windows',kraChecksCard:'kra_checks'});
// Settings that open as a page inside Settings. The others open their own window.
export const PAGE_TITLES=Object.freeze({handlingFirmsCard:'Handling firms',staffNamesCard:'Staff names and categories',holidaysCard:'Public holidays',officeHoursCard:'Working hours by office',readinessCard:'Settings readiness',jobsCard:'Scheduled jobs',policiesCard:'Partner policies',clientStatusCard:'What “Healthy” means',auditRulesCard:'Audit file rules',taxRatesCard:'Tax rates and rules',billingSettingsCard:'Invoices, payment details and accounts',staffRatesCard:'Staff cost and billing rates'});

// Kept on the screen where the work is done. The search in Settings points to each one.
const LEAD=['PARTNER','MANAGER'];
export const ELSEWHERE=Object.freeze([
 {title:'My approvals',about:'Tax rates, accounts, mappings and policies waiting for a decision, bank starter rules, and recent setting changes.',where:'Home',go:{view:'home'},words:'pending waiting sign overview history expiring failed checks'},
 {title:'Tax Leads',about:'Who may approve tax rules, for which taxes and dates.',where:'Staff & Access, Approvals',go:{view:'staff',at:'approvals'},words:'tax manager approver'},
 {title:'Who can do what',about:'What each role may do and approve.',where:'Staff & Access, Access & rights',go:{view:'staff',at:'access'},words:'rights permissions roles matrix'},
 {title:'Owner of each setting',about:'Who looks after each setting.',where:'Staff & Access, Approvals',go:{view:'staff',at:'approvals'},words:'owner matrix'},
 {title:'Logins and staff records',about:'Add staff, reset access and switch areas off.',where:'Staff & Access, People',go:{view:'staff'},words:'users password account'},
 {title:'Bank starter rules',about:'Rules that wait for the Tax Lead’s written confirmation.',where:'Home, My approvals',go:{open:'starter-confirm-open'},words:'excise bank charges'},
 {title:'Statement-line mapping',about:'Which line of the accounts each code sits on.',where:'Home, My approvals',go:{open:'stmt-review-open'},words:'financial statements'},
 {title:'Tax periods waiting for a KRA due date',about:'Confirm each date against the iTax calendar.',where:'Tax & Returns',go:{open:'duebacklog-open'},words:'backlog deadline'},
 {title:'Payroll access log',about:'Who opened payroll identity or salary data.',where:'Compliance & Risk',go:{open:'tools-paylog'},words:'audit trail'},
 {title:'95% measurement register',about:'Minutes per activity before and after the ERP.',where:'People & Time',go:{open:'tools-target'},words:'target timing'},
 {title:'Reference documents',about:'Approved specifications and their versions.',where:'Documents, Resources',go:{open:'resources-open'},words:'change control word'},
 {title:'Client licences',about:'Licence types and which clients should hold them.',where:'The client’s file',go:{view:'clients'},words:'permit'},
 {title:'KYC evidence rules',about:'Which evidence each kind of client must provide.',where:'The client’s set-up',go:{view:'clients'},words:'know your client documents'},
 {title:'Tax defaults by legal structure',about:'Starting tax settings suggested for each kind of client.',where:'The client’s set-up',go:{view:'clients'},words:'obligations'},
 {title:'Service checklists',about:'Checklist items and references behind each service.',where:'Projects & Tasks',go:{view:'projects'},words:'service profiles'},
 {title:'Agreed-upon procedures library',about:'The procedures used to build an engagement.',where:'Audit & Assurance',go:{view:'audit'},words:'aup'}
].map(x=>Object.freeze({...x,roles:LEAD})));

const plain=html=>String(html||'').replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').toLowerCase();
export const findSettings=(rows,q)=>{const words=String(q||'').toLowerCase().split(/\s+/).filter(Boolean);return words.length?rows.filter(r=>words.every(w=>r.text.includes(w))):[];};
export const settingRows=pieces=>pieces.filter(p=>p.html).map(p=>({...p,text:plain(p.html)+' '+String(p.words||'').toLowerCase()+' '+(SETTINGS_TABS.find(t=>t.code===p.tab)?.label||'').toLowerCase()}));
export const elsewhereRows=role=>ELSEWHERE.map((x,i)=>({...x,index:i})).filter(x=>x.roles.includes(role)).map(x=>({...x,text:`${x.title} ${x.about} ${x.where} ${x.words}`.toLowerCase()}));

export function foundView(rows,elsewhere,q,button){
 const here=findSettings(rows,q),out=findSettings(elsewhere,q);
 if(!here.length&&!out.length)return `<p class="info" role="status">No setting matches “${esc(q)}”. Try a shorter word, for example tax, bank or rate.</p>`;
 return `<p class="muted" role="status">${here.length+out.length} found</p>`
  +(here.length?`<div class="setting-list">${here.map(r=>`<div class="setting-row" data-setting="${esc(r.id)}">${r.html.replace(/ id="[^"]*"/g,'')}</div>`).join('')}</div>`:'')
  +(out.length?`<h3>Kept with the work</h3><div class="setting-list">${out.map(x=>`<div class="setting-row"><section class="card settings-card"><div class="section-head"><div class="settings-card-text"><h2>${esc(x.title)}</h2><p class="muted">${esc(x.about)} <b>${esc(x.where)}</b></p></div><div class="actions">${button('settings-elsewhere','Go there',x.index)}</div></div></section></div>`).join('')}</div>`:'');
}
const groupButton=(t,active)=>`<button type="button" role="tab" id="settingsTab-${t.code}" data-suite="settings-tab" data-id="${t.code}" aria-selected="${t.code===active}" aria-controls="settingsPanel-${t.code}" class="${t.code===active?'on':''}">${esc(t.label)}</button>`;
// page: {title,html} replaces the list of the open group with one setting's own screen.
export function layoutView({active='firm',rows=[],page=null,query='',elsewhere=[],button}){
 const code=resolveTab(active),searching=!!query.trim();
 const panels=SETTINGS_TABS.map(t=>{
  const list=rows.filter(r=>r.tab===t.code),open=t.code===code,inner=open&&page?`<div class="setting-page" data-unfolded><button type="button" class="link" data-suite="settings-tab" data-id="${t.code}">Back to ${esc(t.label)}</button>${page.html}</div>`
   :`<h2>${esc(t.label)}</h2><p class="muted">${esc(t.about)}</p>${list.length?`<div class="setting-list">${list.map(r=>`<div class="setting-row" data-setting="${esc(r.id)}">${r.html}</div>`).join('')}</div>`:'<p class="info">Only a Partner can open the settings in this group.</p>'}`;
  return `<div class="settings-panel" id="settingsPanel-${t.code}" role="tabpanel" aria-labelledby="settingsTab-${t.code}"${open&&!searching?'':' hidden'}>${inner}</div>`;
 }).join('');
 return `<div class="side-layout" id="settingsPage"><div class="side-list"><label>Find a setting<input id="settingSearch" type="search" value="${esc(query)}" maxlength="60" autocomplete="off" placeholder="For example VAT or holidays"></label><div role="tablist" aria-orientation="vertical" aria-label="Settings groups">${SETTINGS_TABS.map(t=>groupButton(t,code)).join('')}</div></div>
 <div class="side-main">${panels}<div id="settingsFound"${searching?'':' hidden'}>${searching?foundView(rows,elsewhere,query,button):''}</div></div></div>`;
}
// Typing redraws only the results, so the box keeps its focus. Arrow keys move along the list of groups.
export function bindSettingsPage(document,{rows,elsewhere,setQuery,button}){
 document.addEventListener('input',e=>{
  if(e.target?.id!=='settingSearch')return;
  const q=e.target.value,on=!!q.trim(),found=document.getElementById('settingsFound');setQuery(q);if(!found)return;
  found.hidden=!on;found.innerHTML=on?foundView(rows(),elsewhere(),q,button):'';
  const selected=document.querySelector('#settingsPage [role=tab][aria-selected=true]')?.dataset.id;
  for(const p of document.querySelectorAll('#settingsPage .settings-panel'))p.hidden=on||p.id!=='settingsPanel-'+selected;
 });
 document.addEventListener('keydown',e=>{
  const tab=e.target?.closest?.('#settingsPage [role=tab]');if(!tab||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  const all=[...tab.parentElement.querySelectorAll('[role=tab]')],i=all.indexOf(tab),to=e.key==='Home'?0:e.key==='End'?all.length-1:(i+(e.key==='ArrowDown'?1:-1)+all.length)%all.length;
  e.preventDefault();all[to].focus();
 });
}

// ---- Who can do what -------------------------------------------------------------------------------------------------
// Only rules that the server enforces today. Partner is above Manager above Supervisor above Assistant above Intern;
// anything a Manager may confirm or approve, a Partner may too (the one exception is a person's own work, which nobody approves).
export const ROLE_COLUMNS=Object.freeze([
 ['PARTNER','Engagement Partner'],['MANAGER','Manager'],['SUPERVISOR','Supervisor'],['ASSISTANT','Assistant'],['INTERN','Intern']
]);
const Y='Yes',N='—';
export const RIGHTS_ROWS=Object.freeze([
 {group:'Approvals reserved to the Engagement Partner',rows:[
  {what:'Grant additional rights, name Tax Leads',who:[Y,N,N,N,N]},
  {what:'Approve and finalize an audit file, EQR clearance, archive a completed file',who:[Y,N,N,N,N]},
  {what:'Confirm a regulatory calendar rule, verify a legal reference, withdraw a confirmed rule',who:[Y,N,N,N,N]},
  {what:'Sign off a policy, set the go-live date, manage the holiday calendar and working hours',who:[Y,N,N,N,N]},
  {what:'Approve enhanced due diligence; reopen a confirmed summary; open a late change',who:[Y,N,N,N,N]},
  {what:'Decide which client services are billed; see Partner time',who:[Y,N,N,N,N]}]},
 {group:'Tax rules',rows:[
  {what:'Confirm and approve VAT, withholding tax and excise duty rules',who:['Yes, not a rule they prepared','Only while named as a Tax Lead for that tax, not a rule they prepared',N,N,N]}]},
 {group:'Review and approval of client work',rows:[
  {what:'Approve and post client accounting (journals, charts, mappings, set-up sections)',who:['Yes, not own work','Yes, not own work',N,N,N]},
  {what:'Check an entry before it is approved',who:[Y,Y,'Yes, not own work',N,N]},
  {what:'Issue an official letter',who:[Y,'Routine letters they did not prepare; sensitive or legal letters if a Partner allows it','Routine letters they did not prepare, if a Partner allows it',N,N]},
  {what:'Verify a KYC change; activate a client profile',who:['Yes, not own work','Yes, not own work',N,N,N]}]},
 {group:'Running the work',rows:[
  {what:'Set up an engagement; reallocate work; send work to the pool; review a document',who:[Y,Y,Y,N,N]},
  {what:'Keep the measurement register of the 95% target',who:[Y,Y,Y,N,N]}]},
 {group:'Settings and records',rows:[
  {what:'Open Settings and the payroll access log',who:[Y,Y,N,N,N]},
  {what:'Change a Partner or Manager account',who:[Y,N,N,N,N]},
  {what:'Change a Supervisor, Assistant or Intern account',who:[Y,'Their own team',N,N,N]}]}
]);
export const RIGHTS_NOTES=Object.freeze([
 'A Partner holds every approval a Manager holds. The person who prepared something never approves it; a second person does, and every approval is recorded under the name of the person who is signed in.',
 'Approved records are never edited. They are ended or superseded with a reason, and the history is kept.',
 'A System Administrator manages logins, chat groups and system lists. They see no client records and cannot approve anything.',
 'Finance, HR, MLRO and System Administrator are appointments, not ranks: a Partner holds them only when appointed.'
]);

export function rightsView({me='',rows=RIGHTS_ROWS,columns=ROLE_COLUMNS}={}){
 const mine=columns.findIndex(c=>c[0]===me);
 const head=`<tr><th>What</th>${columns.map(([code,label],i)=>`<th${i===mine?' class="me" aria-current="true"':''}>${esc(label)}${i===mine?'<small> (you)</small>':''}</th>`).join('')}</tr>`;
 const body=rows.map(g=>`<tr class="hub-group"><th colspan="${columns.length+1}">${esc(g.group)}</th></tr>${g.rows.map(r=>`<tr><td>${esc(r.what)}</td>${r.who.map((v,i)=>`<td${i===mine?' class="me"':''}>${v===N?'<span class="muted">—</span>':esc(v)}</td>`).join('')}</tr>`).join('')}`).join('');
 return `<section class="card" id="rightsMatrix"><h2>Who can do what</h2><p class="muted">Ranked from the Engagement Partner down. This list is for reading only. Use Edit access on the People tab to change one person.</p><div class="scroll"><table id="rightsTable"><thead>${head}</thead><tbody>${body}</tbody></table></div><ul class="muted rights-notes">${RIGHTS_NOTES.map(n=>`<li>${esc(n)}</li>`).join('')}</ul></section>`;
}
