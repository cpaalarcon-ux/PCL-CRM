// Tax & Returns working area, step 1 (17 Dec 2026): the firm compliance calendar and the iTax-style client tax area.
// The client tax area mirrors the iTax menu (Profile & obligations, Returns, Payments, Ledger, Certificates, Notices). Returns is a
// two-pane view: the client's periods for its own financial year on the left, the chosen period on the right.
// Everything here is read only. Preparing, reviewing, filing and amending still use the existing tax period screens and their
// maker-checker rules, and data still comes in through the existing intake screens (Excel import, direct entry, credit register).
import {createListKit} from './staff-list-controls.mjs?v=1';
import {createClientTaxReportUI} from './staff-client-tax-report.mjs?v=20261227-ctr-v2';
import {createVatReconUI} from './staff-vat-recon.mjs?v=20270221-vatrecon-v2&itax=1';
import {createTaxLedgerUI} from './staff-tax-ledger.mjs?v=20261228-v1';
import {createKraLedgerUI} from './staff-kra-ledger.mjs?v=20261229-v1';
import {createClientPayrollUI} from './staff-client-payroll.mjs?v=20261230-v1';
import {nameAndNumber} from './staff-numbers.mjs';
import {pageTabs} from './staff-page-frame.mjs?v=20261227-r3';
const defaultEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// The tabs of the Tax & Returns page. Filing packs and KRA notices are drawn by their own modules under this card; the names are saved in page addresses.
const [CALENDAR,CLIENT,PACKS,PAYROLL,NOTICES,ALERTS,VAT]=['Compliance calendar','Client tax area','Filing packs','Payroll and P9','KRA notices','Alerts','VAT reconciliation'];
export const AREA_TABS=Object.freeze([CALENDAR,CLIENT,PACKS,PAYROLL,NOTICES,ALERTS,VAT]);
export const ITAX_TABS=Object.freeze(['Profile & obligations','Returns','Payments','KRA ledger','Ledger','Certificates','Notices','Reports']);
const MONTH=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const monthLabel=k=>`${MONTH[Number(String(k).slice(5,7))-1]||''} ${String(k).slice(0,4)}`.trim();
export const shiftMonth=(k,n)=>{let [y,m]=String(k).slice(0,7).split('-').map(Number);m+=n;while(m<1){m+=12;y-=1;}while(m>12){m-=12;y+=1;}return `${y}-${String(m).padStart(2,'0')}`;};
// Badge colour for a period state.
export const TONE=Object.freeze({not_open:'',not_started:'info',overdue:'bad',draft:'warn',submitted:'warn',returned:'bad',approved:'warn',filed_on_time:'good',filed_late:'warn'});
const day=v=>v?String(v).slice(0,10):'';
const money=n=>n==null?'—':new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(Number(n));
// A monthly period reads as "Nov 2026"; anything longer reads as its dates.
export const periodName=p=>p.starts_on.slice(0,7)===p.ends_on.slice(0,7)?monthLabel(p.starts_on):`${day(p.starts_on)} to ${day(p.ends_on)}`;

export function stateBadge(p,esc=defaultEsc){
 const label=p.state_label||p.state;
 return `<span class="badge ${TONE[p.state]||''}">${esc(label)}</span>${p.overdue&&p.state!=='overdue'?' <span class="badge bad">Overdue</span>':''}${p.amended?' <span class="badge info">Amended</span>':''}${p.nil_declared?' <span class="badge">Nil declared</span>':''}`;
}

export function calendarHtml(cal,{esc=defaultEsc,kit=null,layout=''}={}){
 const t=cal.totals||{};
 const onePage=cal.page===0&&!cal.has_more;
 const pagination=Number.isInteger(cal.page)?`<form class="filters" data-taxarea-calendar-search><label>Search clients<input type="search" name="query" value="${esc(cal.query||'')}" maxlength="120"></label><button type="submit">Search</button></form>${kit?kit.views(cal.views)+kit.tools({sort:false}):''}
  ${onePage||kit?'':`<div class="actions" aria-label="Calendar pages"><span>${cal.rows.length?cal.page*cal.page_size+1:0}–${cal.rows.length?cal.page*cal.page_size+cal.rows.length:0} of ${cal.total_clients} clients</span>
  <button type="button" data-taxarea="calendar-page" data-id="${cal.page-1}" ${cal.page===0?'disabled':''}>Previous page</button>
  <button type="button" data-taxarea="calendar-page" data-id="${cal.page+1}" ${cal.has_more?'':'disabled'}>Next page</button></div>`}`:'';

 const head=`<div class="section-head"><div><h3>Compliance calendar · ${esc(monthLabel(cal.month))}</h3><p class="muted">Every return that falls due with KRA this month, for the clients you can see. Monthly returns due this month are for ${esc(monthLabel(shiftMonth(cal.month,-1)))}.</p></div>
  <div class="actions"><button type="button" data-taxarea="month" data-id="${esc(shiftMonth(cal.month,-1))}">‹ Previous month</button><button type="button" data-taxarea="month" data-id="${esc(shiftMonth(cal.month,1))}">Next month ›</button></div></div>
  ${layout?layoutSwitch(layout,esc):''}<p><span class="badge">${esc(String(t.due||0))} due</span> <span class="badge good">${esc(String(t.filed||0))} filed</span> <span class="badge warn">${esc(String(t.in_progress||0))} in progress</span> <span class="badge info">${esc(String(t.not_started||0))} not started</span> <span class="badge bad">${esc(String(t.overdue||0))} overdue</span></p>`;
 const coverage=cal.coverage?.total===0?'':cal.coverage?`<section class="section-space"><h4>Calendar coverage review</h4><p>${esc(cal.coverage.total)} visible clients need profile or obligation confirmation. These are not counted as returns or assumed overdue.</p>${(cal.coverage.rows||[]).map(c=>`<div class="home-exception-row"><div><b>${esc(c.company_name)}</b><small>${esc(c.reason)}</small></div><button type="button" data-taxarea="open-client" data-id="${esc(c.client_id)}">Open tax area</button></div>`).join('')}${cal.coverage.total>25?'<p>Showing the first 25. Search by client to locate other exceptions.</p>':''}</section>`:'<p class="muted">Calendar coverage has not been checked.</p>';
 if(!cal.rows.length)return head+pagination+coverage+(cal.views?.all?'<p class="muted">No client is in this view for the month.</p>':'')+'<p class="muted">No returns are listed for this month and scope. Check coverage exceptions before concluding there are no obligations.</p>';
 const codes=cal.codes||[];
 const rows=cal.rows.map(r=>`<tr><th scope="row"><button type="button" class="link" data-taxarea="open-client" data-id="${esc(r.client_id)}">${esc(r.company_name)}</button><small>${esc(r.kra_pin||'No PIN recorded')}</small></th>${codes.map(c=>{const items=r.items.filter(i=>i.code===c.code);
  return `<td>${items.map(i=>`<div title="${esc(`${i.label}, ${periodName(i)}: due ${i.due_on}${i.due_confirmed?'':' (suggested)'}${i.filed_on?`, filed ${i.filed_on}`:''}`)}">${stateBadge(i,esc)}<small>due ${esc(i.due_on||'—')}</small></div>`).join('')||'<span class="muted">—</span>'}</td>`;}).join('')}</tr>`).join('');
 return `${head}${pagination}<div class="scroll"><table class="tax-calendar"><thead><tr><th>Client</th>${codes.map(c=>`<th scope="col">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>${kit?kit.pages({offset:cal.page*cal.page_size,total:cal.total_clients,shown:cal.rows.length}):''}
  <p class="muted">Due dates are KRA dates confirmed on iTax where recorded, otherwise the statutory date. Filing status comes from the filing records kept with each return.</p>${coverage}`;
}

// The tax register (2 Jan 2027): one line for each client, return and period. The calendar shows the same returns with one line for each client.
export const LAYOUTS=Object.freeze([['return','By return'],['client','By client']]);
const layoutSwitch=(layout,esc)=>`<div class="list-show items-switch" role="group" aria-label="Show returns">${LAYOUTS.map(([k,l])=>`<button type="button" data-taxarea="layout" data-id="${k}" aria-pressed="${k===layout}"${k===layout?' class="active"':''}>${esc(l)}</button>`).join('')}</div>`;
const shortDay=v=>v?`${Number(v.slice(8))} ${MONTH[Number(v.slice(5,7))-1]} ${v.slice(0,4)}`:'—';
export function taxRegisterHtml(r,{esc=defaultEsc,kit=null}={}){
 const t=r.totals||{},row=l=>`<tr><td><button type="button" class="link" data-taxarea="open-return" data-id="${esc([l.client_id,l.year,l.key].join('|'))}">${esc(l.company_name)}</button><small>${esc([l.kra_pin||'No PIN recorded',l.firm_codes].filter(Boolean).join(' · '))}</small></td>
  <td>${esc(l.label)}<small>${esc(periodName(l))}${l.nil_declared?' · nothing to report':''}</small></td>
  <td>${esc(shortDay(l.due_on))}<small>${l.due_confirmed?'Confirmed on iTax':'Suggested'}${l.internal_on?` · internal ${esc(shortDay(l.internal_on))}`:''}</small></td>
  <td>${esc(l.preparer?nameAndNumber(l.preparer):'Not started')}<small>${l.reviewer?`Reviewer: ${esc(nameAndNumber(l.reviewer))}`:'Reviewer: not named'}</small></td>
  <td>${stateBadge(l,esc)}${l.filed_on?`<small>Filed ${esc(shortDay(l.filed_on))}${l.itax_reference?` · ${esc(l.itax_reference)}`:''}</small>`:''}</td>
  <td>${esc(l.payment_label)}${l.amount_due===null?'':`<small>${esc(money(l.amount_due))} due${l.paid?`, ${esc(money(l.paid))} linked`:''}</small>`}</td>
  <td>${l.exceptions.length?l.exceptions.map(x=>`<span class="tax-attention">${esc(x)}</span>`).join(''):'<span class="muted">None recorded</span>'}</td></tr>`;
 return `<div class="section-head"><div><h3>Tax register · due in ${esc(monthLabel(r.month))}</h3><p class="muted">One line for each return that falls due with KRA this month, for the clients you can see.</p></div>
  <div class="actions"><button type="button" data-taxarea="month" data-id="${esc(shiftMonth(r.month,-1))}">‹ Previous month</button><button type="button" data-taxarea="month" data-id="${esc(shiftMonth(r.month,1))}">Next month ›</button></div></div>
  ${layoutSwitch('return',esc)}${kit?kit.views(r.views):''}<form class="filters" data-taxarea-calendar-search><label>Client or PIN<input type="search" name="query" value="${esc(r.query||'')}" maxlength="120"></label><button type="submit">Search</button></form>
  ${kit?kit.tools().replace('<div class="list-filters" role="group" aria-label="Order and saved views">',h=>`${h}<label>Return<select data-lk-pick="code" data-list="taxreg"><option value="">All returns</option>${r.codes.map(c=>`<option value="${esc(c.code)}"${c.code===r.code?' selected':''}>${esc(c.label)}</option>`).join('')}</select></label>`):''}
  ${r.lines.length?`<div class="scroll"><table class="wk-table tax-register"><thead><tr><th>Client</th><th>Return and period</th><th>KRA due date</th><th>Preparer and reviewer</th><th>Status</th><th>Payment</th><th>Needs attention</th></tr></thead><tbody>${r.lines.map(row).join('')}</tbody></table></div>${kit?kit.pages({offset:r.offset,total:r.total,shown:r.lines.length}):''}`
   :`<p class="empty">${t.due?'No return matches.':'No returns are listed for this month. Check the clients with a missing tax profile under By client before concluding there is nothing to file.'}</p>`}
  ${r.left_out?`<p class="info">${esc(r.left_out===1?'1 client is':`${r.left_out} clients are`)} not listed, because part of the tax work is in a project you are not on.</p>`:''}<p class="muted">Payment counts only bank lines linked to the return. Filing status comes from the filing record kept with each return.</p>`;
}

export function registerHtml(x,{esc=defaultEsc}={}){
 const p=x.profile,c=x.client,fy=x.financial_year;
 const yesNo=v=>v==='YES'?'Yes':v==='NO'?'No':v==='TO_CONFIRM'?'To confirm':'Unknown';
 const rows=x.register.rows.map(r=>`<tr><th scope="row">${esc(r.label)}<small>${esc(r.head)}</small></th><td>${esc(r.frequency)}</td><td>${esc(r.rule)}</td><td>${esc(yesNo(r.registered))} / ${esc(yesNo(r.applicable))}</td><td>${esc(r.effective_from||'')} to ${esc(r.effective_to||'')}${r.in_force?'':' <span class="badge">Not in force today</span>'}</td><td>${esc(r.client_status)}</td></tr>`).join('');
 return `<dl class="facts"><dt>KRA PIN</dt><dd>${esc(c.kra_pin||'Not recorded')}</dd><dt>Entity</dt><dd>${esc(c.legal_entity_type||p?.entity_type||'Not recorded')}</dd>
  <dt>Tax profile</dt><dd>${p?`${esc(p.regime)} regime · ${esc(p.residency)} · ${esc(p.status)}`:'No tax profile yet'}</dd><dt>Financial year</dt><dd>${esc(fy.starts_on)} to ${esc(fy.ends_on)}${fy.source==='ledger'?' (from the client ledger)':' (from the recorded year end)'}</dd></dl>
  ${rows?`<div class="scroll"><table><thead><tr><th>Obligation (iTax name)</th><th>Frequency</th><th>Filing and payment rule</th><th>Registered / applies</th><th>In force</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="info">No obligations are recorded on the client’s tax profile yet. Add them in the client’s Set-up, tax profile.</p>'}
  ${x.register.not_held.length?`<p class="muted"><b>Not held:</b> ${x.register.not_held.map(n=>esc(n.label)).join(', ')}.</p>`:''}
  <p class="muted">Obligations are changed on the client’s tax profile (Set-up), with its own review. This register only reads them.</p>`;
}

export function periodListHtml(groups,selectedKey,{esc=defaultEsc}={}){
 if(!groups.length)return '<p class="muted">No obligation is held for this financial year.</p>';
 return groups.map(g=>`<div class="tax-period-group"><h4>${esc(g.label)} <small>${esc(g.frequency)}${g.counts.overdue?` · <b>${esc(String(g.counts.overdue))} overdue</b>`:''}</small></h4>
  <ul class="tax-period-list">${g.periods.map(p=>`<li><button type="button" class="tax-period${p.key===selectedKey?' on':''}" aria-pressed="${p.key===selectedKey}" data-taxarea="period" data-id="${esc(p.key)}"><span>${esc(periodName(p))}</span>${stateBadge(p,esc)}</button></li>`).join('')||'<li class="muted">No periods yet.</li>'}</ul></div>`).join('');
}

// The right pane. `button` is the suite's button helper, so opening, preparing and amending go through the existing screens and rights.
// Excise duty months: the figure is the excise schedule for the month, prepared and reviewed by a different Manager or Partner on the
// excise schedule screen; filing is recorded on its return task. Nothing here changes the schedule.
const fmtMoney=v=>Number(v||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
export function exciseHtml(p,esc=defaultEsc){
 const x=p.excise;
 if(!x)return '<p class="info">No excise schedule for this month yet. Prepare it on the excise schedule screen: pick each excise rule and enter the quantity sold or the value of sales. A different Manager or Partner reviews it.</p>';
 return `<h4>Excise schedule</h4><dl class="facts"><dt>Excise duty for the month</dt><dd>KES ${esc(fmtMoney(x.total_duty))}</dd><dt>Schedule</dt><dd>${esc(x.schedule_status)}${x.schedule_status==='Reviewed'?'':' (needs review by a different Manager or Partner)'}</dd>
  <dt>Return task</dt><dd>${x.task_id?esc(x.task_status||'Open'):'Not created yet'}</dd></dl>
  ${x.rules_status!=='CONFIRMED'?'<p class="info"><b>TESTING — NOT FOR FILING.</b> A rule in this schedule is for tests only or still waits for the Tax Lead’s written confirmation.</p>':''}
  <p class="muted">The month counts as filed when its return task is completed. The rates come only from the dated excise rules.</p>`;
}

export function periodDetailHtml(p,{esc=defaultEsc,button=()=>'',canPrepare=false,canAmend=false,form=null,clientId=null}={}){
 if(!p)return '<p class="muted">Choose a period on the left to see its return.</p>';
 const facts=[['Obligation',p.label],['Period',`${p.starts_on} to ${p.ends_on}`],['KRA due date',p.due_on?`${p.due_on}${p.due_confirmed?' (confirmed on iTax)':' (statutory date, not yet confirmed on iTax)'}`:'Within days of each payment (no fixed period date)'],
  ['Status',null],['Filed on',p.filed_on||'Not filed'],['iTax acknowledgment no.',p.itax_reference||'—'],['Payment reference (PRN)',p.prn||'—']];
 const amendments=p.amendments.length?`<h4>Amendments</h4><ol>${p.amendments.map(a=>`<li>Amendment ${esc(String(a.amendment_no))} · ${esc(a.status)}${a.filed_on?` · filed ${esc(a.filed_on)}`:''}${a.itax_reference?` · iTax ${esc(a.itax_reference)}`:''}${a.reason?`<small>${esc(a.reason)}</small>`:''} ${button('tax-open','Open',a.case_id)}</li>`).join('')}</ol>`:'';
 const actions=[p.case_id?button('tax-open','Open return and filing pack',p.case_id,'class="primary"'):'',
  p.code==='Excise duty'&&clientId?button('xsched-schedule','Open excise schedules',clientId,p.excise?'':'class="primary"'):'',
  !p.case_id&&p.code!=='Excise duty'&&p.state!=='not_open'&&canPrepare?`<button type="button" class="primary" data-taxarea="prepare" data-id="${esc(p.key)}">Prepare this return</button>`:'',
  p.filed_on&&canAmend&&p.latest_case_id?button('tax-amend','Amend this filed return',p.latest_case_id):''].join('');
 return `<div class="section-head"><h3>${esc(p.label)} · ${esc(periodName(p))}</h3><div class="actions">${actions}</div></div>
  <dl class="facts">${facts.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${v===null?stateBadge(p,esc):esc(v)}</dd>`).join('')}</dl>
  ${p.nil_declared?'<p class="info">The client declared there was nothing to report for this period on at least one source. A nil return still needs a reviewed and filed tax period.</p>':''}
  ${amendments}
  ${p.code==='Excise duty'?exciseHtml(p,esc):''}
  ${returnFormHtml(form,{esc,button,caseId:p.latest_case_id,canDraft:canPrepare})}
  <p class="muted">Figures, schedules, review and filing are in the return’s filing pack. Its data comes only from records already reviewed or posted through the existing intake screens (Excel import, direct entry, credit register).</p>`;
}

// TB effect (step 4): what the return does to the trial balance. For VAT, one transfer journal moves the input VAT and VAT withheld
// claimed on the return into 21020, so 21020 shows the net VAT payable. It is drafted here and posted on the ledger by a different
// Manager or Partner once the return is filed.
export function tbHtml(tb,{esc=defaultEsc,n=v=>esc(String(v)),caseId='',canDraft=false}={}){
 if(!tb)return '';
 if(!tb.applies)return `<h4>TB effect</h4><p class="muted">${esc(tb.note)}</p>`;
 const rows=(tb.lines||[]).map(l=>`<tr><td>${esc(l.account_code)}</td><td>${esc(l.description||'')}</td><td>${Number(l.debit)?n(l.debit):''}</td><td>${Number(l.credit)?n(l.credit):''}</td></tr>`).join('');
 const status=tb.journal?`<p>Transfer journal <b>${esc(tb.journal.reference)}</b>: <span class="badge ${tb.journal.status==='Posted'?'good':'warn'}">${esc(tb.journal.status)}</span>${tb.journal.status!=='Posted'?' · submit and post it on the client ledger (Journals).':''}</p>`:'';
 const action=tb.can_draft&&canDraft?(tb.ledger_period_id?`<button type="button" class="primary" data-taxarea="tb-draft" data-id="${esc(caseId)}">Draft the VAT transfer journal</button>`:'<p class="info">Open the client year on the ledger first, then draft the transfer.</p>'):'';
 return `<h4>TB effect</h4>${status}${rows?`<div class="scroll"><table><thead><tr><th>Account</th><th>${tb.journal?'Journal line':'Proposed line'}</th><th>Debit</th><th>Credit</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="muted">The return claims no input VAT or withholding credit, so nothing is transferred.</p>'}
  <p class="muted">${esc(tb.note)} After the transfer, 21020 shows the return’s net VAT: payable KES ${n(tb.payable)}${tb.carry_forward?`, credit carried forward KES ${n(tb.carry_forward)}`:''}. The VAT itself reached the TB from the sales and purchase journals; payments clear 21020 through the bank.</p>${action}`;
}

// Return form by iTax section (step 2): sections with where each figure comes from, the return summary, internal checks and the
// blockers that stop Submit. Read only: a wrong figure is corrected on its intake screen, reached from the filing pack.
export function returnFormHtml(f,{esc=defaultEsc,button=()=>'',caseId='',canDraft=false}={}){
 if(!f)return '';
 if(f.loading)return '<p class="muted">Loading the return form…</p>';
 if(f.error)return `<p class="info">${esc(f.error)}</p>`;
 const n=v=>v==null?'—':esc(new Intl.NumberFormat('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v)));
 const isVat=f.form==='VAT3';
 const sections=f.sections.map(x=>`<tr><th scope="row">${esc(x.section)}<small>${esc(x.label)}</small></th>${isVat?`<td>${esc(String(x.lines))}</td><td>${x.taxable==null?'':n(x.taxable)}</td><td>${n(x.input??x.vat)}</td>`:`<td>${esc(String(x.lines))} figures</td>`}<td>${esc(x.comes_from?.screen||'')}<small>${esc(x.comes_from?.detail||'')}</small></td></tr>`).join('');
 const head=isVat?'<tr><th>Section</th><th>Lines</th><th>Taxable value</th><th>VAT (purchases: before section O apportionment)</th><th>Comes from</th></tr>':'<tr><th>Part</th><th>Figures</th><th>Comes from</th></tr>';
 const summary=f.summary.map(x=>`<tr><th scope="row">${esc(x.label)}</th><td>${n(x.value)}</td></tr>`).join('');
 const checks=f.checks.length?`<h4>Internal checks</h4><ul class="tax-checks">${f.checks.map(c=>`<li><span class="badge ${c.ok?'good':'bad'}">${c.ok?'Pass':'Check'}</span> ${esc(c.label)} <small>${esc(c.detail)}</small></li>`).join('')}</ul>`:'';
 const blockers=f.blockers.length?`<div class="tax-blockers" role="alert"><h4>Before this return can be submitted (${esc(String(f.blocker_count))})</h4>${f.blockers.map(g=>`<p><b>${esc(g.label)}</b></p><ul>${g.items.map(i=>`<li>${esc(i)}</li>`).join('')}</ul>`).join('')}<p class="muted">Clear these on the intake screens and in the filing pack. ${button('tax-open','Open the filing pack',caseId)}</p></div>`:
  ['Draft','Returned'].includes(f.status)?'<p class="info">No blockers: the preparer can submit this return for review, with a return note.</p>':'';
 return `<div class="tax-return-form"><h4>${esc(isVat?'VAT3 return by section':`${f.kind} return`)}${f.nil?' <span class="badge">Nil return</span>':''}</h4>
  <div class="scroll"><table><thead>${head}</thead><tbody>${sections}</tbody></table></div>${isVat&&f.outside_scope_lines?`<p class="muted">${esc(String(f.outside_scope_lines))} line(s) are outside the scope of VAT and are not on the VAT3 return.</p>`:''}
  ${summary?`<div class="scroll"><table><thead><tr><th>Return summary</th><th>KES</th></tr></thead><tbody>${summary}</tbody></table></div>`:''}${checks}${blockers}
  ${f.return_note?`<p><b>Preparer’s return note:</b> ${esc(f.return_note)}</p>`:''}${tbHtml(f.tb,{esc,n,caseId,canDraft})}${packHtml(f.pack,{esc,caseId})}${historyHtml(f.history,{esc,button})}</div>`;
}

// Filing & acknowledgment (step 5): the pack's internal reference, the SHA-256 of the locked snapshot, who prepared and who
// approved (a Partner self-approval is shown as such), and the iTax acknowledgment and PRN once the return is filed.
export function packHtml(k,{esc=defaultEsc,caseId=''}={}){
 if(!k)return '';
 const rows=[['Internal reference',k.internal_ref],['Client',`${k.client_name||''}${k.kra_pin?` · PIN ${k.kra_pin}`:''}`],['Prepared by',k.prepared_by||'—'],
  ['Approved by',k.reviewed_by?`${k.reviewed_by}${k.reviewed_at?` on ${String(k.reviewed_at).slice(0,10)}`:''}`:'Not yet approved'],
  ['Locked snapshot SHA-256',k.snapshot_sha256||'Shown once the return is approved and locked'],
  ['Filed on iTax',k.filing?`${k.filing.filed_on}${k.filing.itax_reference?` · acknowledgment ${k.filing.itax_reference}`:''}${k.filing.prn?` · PRN ${k.filing.prn}`:''}`:'Not filed']];
 return `<h4>Filing &amp; acknowledgment</h4>${k.watermark?`<p class="badge warn">${esc(k.watermark)}</p>`:''}
  ${k.self_approval?`<p class="info"><span class="badge warn">Partner self-approval</span> Locked by ${esc(k.self_approval.partner_name||'')} without an independent reviewer, under the Sole Practitioner Exemption. Reason: ${esc(k.self_approval.reason||'')}</p>`:''}
  <dl class="facts">${rows.map(([a,b])=>`<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
  <div class="actions"><button type="button" data-taxarea="pack-print" data-id="${esc(caseId)}">Print filing pack cover</button></div>
  <p class="muted">The SHA-256 is worked out from the locked computation, so any later change would show a different value. The ERP never invents an acknowledgment number or PRN: both come from iTax and are saved in the linked task.</p>`;
}

// History (step 5): the original return and its amendments, the sales and payroll amendments made over the period, and the
// statutory files generated for it. Nothing is overwritten: an earlier return stays as filed, an earlier file is marked replaced.
export function historyHtml(h,{esc=defaultEsc,button=()=>''}={}){
 if(!h)return '';
 const chain=(h.chain||[]).map(c=>`<li>${esc(c.label)} · ${esc(c.status)}${c.filed_on?` · filed ${esc(c.filed_on)}`:''}${c.itax_reference?` · iTax ${esc(c.itax_reference)}`:''}${c.superseded_by?` · <span class="badge">amended by amendment ${esc(String(c.superseded_by))}</span>`:''}${c.reason?`<small>Reason: ${esc(c.reason)}</small>`:''} ${button('tax-open','Open',c.case_id)}</li>`).join('');
 const src=(h.source_amendments||[]).map(x=>`<tr><td>${esc(x.kind)}</td><td>${esc(x.outcome)}</td><td>${esc(x.reason_type)}<small>${esc(x.reason||'')}</small></td><td>${esc(x.status)}</td><td>${esc(String(x.requested_at||'').slice(0,10))}</td></tr>`).join('');
 const files=(h.statutory_files||[]).map(x=>`<tr><td>${esc(x.file_kind)}</td><td>${esc(String(x.month).slice(0,7))}</td><td>${esc(String(x.generated_at||'').slice(0,10))}<small>${esc(x.generated_by_name||'')}</small></td><td>${x.replaced?'<span class="badge">Replaced by a later file</span>':'<span class="badge good">Current</span>'}</td><td><small>${esc(String(x.content_sha256||'').slice(0,16))}…</small></td></tr>`).join('');
 return `<h4>History</h4>${chain?`<ol class="tax-history">${chain}</ol>`:''}
  ${src?`<h5>Sales and payroll amendments over this period</h5><div class="scroll"><table><thead><tr><th>Source</th><th>Outcome</th><th>Reason</th><th>Status</th><th>Requested</th></tr></thead><tbody>${src}</tbody></table></div><p class="muted">Made on the sales and payroll intake screens. If a filed return used the amended figures, amend the return here.</p>`:''}
  ${files?`<h5>Statutory files</h5><div class="scroll"><table><thead><tr><th>File</th><th>Month</th><th>Generated</th><th>Status</th><th>SHA-256</th></tr></thead><tbody>${files}</tbody></table></div>`:''}`;
}

// A printable cover for the filing pack, with the watermark across it until the return is filed.
export function packPrintHtml(f,{esc=defaultEsc}={}){
 const k=f?.pack||{};const n=v=>v==null?'—':esc(new Intl.NumberFormat('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v)));
 const rows=[['Internal reference',k.internal_ref],['Client',k.client_name],['KRA PIN',k.kra_pin||'—'],['Status',k.status],['Prepared by',k.prepared_by],['Approved by',k.reviewed_by||'—'],
  ['Partner self-approval',k.self_approval?`Yes. Reason: ${k.self_approval.reason}`:'No'],['Locked snapshot SHA-256',k.snapshot_sha256||'—'],['iTax acknowledgment',k.filing?.itax_reference||'—'],['PRN',k.filing?.prn||'—'],['Filed on',k.filing?.filed_on||'—']];
 return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(k.internal_ref||'Filing pack')}</title><style>body{font:14px system-ui,sans-serif;margin:32px;color:#1d2733}h1{font-size:20px}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #c9d2dc;padding:6px;text-align:left}.wm{position:fixed;top:40%;left:0;right:0;text-align:center;font-size:48px;color:rgba(200,40,40,.18);transform:rotate(-24deg);pointer-events:none}</style></head><body>
  ${k.watermark?`<div class="wm">${esc(k.watermark)}</div>`:''}<h1>${esc(f?.kind||'')} return filing pack · ${esc(f?.starts_on||'')} to ${esc(f?.ends_on||'')}</h1>
  <table><tbody>${rows.map(([a,b])=>`<tr><th>${esc(a)}</th><td>${esc(String(b??''))}</td></tr>`).join('')}</tbody></table>
  <table><thead><tr><th>Return summary</th><th>KES</th></tr></thead><tbody>${(f?.summary||[]).map(x=>`<tr><td>${esc(x.label)}</td><td>${n(x.value)}</td></tr>`).join('')}</tbody></table>
  ${f?.return_note?`<p><b>Preparer’s return note:</b> ${esc(f.return_note)}</p>`:''}${k.review_note?`<p><b>Review conclusion:</b> ${esc(k.review_note)}</p>`:''}
  <p style="color:#5b6773">Working pack from the ERP. It is not an official KRA return or receipt.</p></body></html>`;
}


// KRA penalty and interest journals (18 Dec 2026): Dr 65040 penalty / 65045 interest, Cr 21618 / 21619. Drafted here from the charge KRA
// raised, then submitted and posted on the client ledger (Journals) by a different Manager or Partner.
export function penaltyHtml(x,{esc=defaultEsc,canPenalty=false,open=false}={}){
 const rows=(x.penalties||[]).map(j=>`<tr><td>${esc(j.reference)}</td><td>${esc(j.tax_head||'')} ${esc(j.period_month||'')}</td><td>${esc(j.journal_date||'')}</td><td>${money(j.penalty)}</td><td>${money(j.interest)}</td><td><span class="badge ${j.status==='Posted'?'good':'warn'}">${esc(j.status)}</span></td></tr>`).join('');
 const heads=(x.penalty_heads||[]).map(h=>`<option>${esc(h)}</option>`).join('');
 const canDraft=canPenalty&&(x.ledgers||[]).length>0;
 const form=open&&canDraft?`<form class="filters" data-taxarea-penaltyform><label>Tax head<select name="tax_head" required><option value="">Choose…</option>${heads}</select></label>
  <label>Tax period (month)<input type="month" name="period_month" required></label><label>Date KRA raised the charge<input type="date" name="journal_date" required></label>
  <label>Penalty (KES)<input type="number" name="penalty" min="0" step="0.01"></label><label>Interest (KES)<input type="number" name="interest" min="0" step="0.01"></label>
  <label class="full">KRA source (iTax ledger, assessment or notice reference)<input name="evidence" minlength="10" maxlength="1000" required></label>
  <button type="submit" class="primary">Draft the penalty journal</button><button type="button" data-taxarea="penalty-cancel">Cancel</button></form>`:'';
 const action=canDraft&&!open?'<button type="button" data-taxarea="penalty-open">Record a KRA penalty or interest charge</button>':'';
 const noLedger=canPenalty&&!(x.ledgers||[]).length?'<p class="info">Open the client year on the ledger first, then record the charge.</p>':'';
 return `<h4>KRA penalties and interest</h4>${rows?`<div class="scroll"><table><thead><tr><th>Journal</th><th>Tax head and period</th><th>Date</th><th>Penalty</th><th>Interest</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="muted">No penalty or interest journal yet.</p>'}
  ${action}${form}${noLedger}<p class="muted">The journal debits 65040 (penalty) and 65045 (interest), both added back for income tax, and credits 21618 / 21619. A different Manager or Partner posts it on the client ledger (Journals). The payment clears 21618 / 21619 through the bank; it is never linked to a return’s tax.</p>`;
}

// Below the monthly reconciliation: the balances of the last iTax check, and the penalty and interest journals.
export function ledgerHtml(x,{esc=defaultEsc,canPenalty=false,penaltyOpen=false}={}){
 const k=x.itax_check,pen=penaltyHtml(x,{esc,canPenalty,open:penaltyOpen});
 if(!k)return '<p class="info">No iTax check is recorded for this client yet. Record one after reading the iTax ledger.</p>'+pen;
 const rows=(k.balances||[]).map(b=>`<tr><th scope="row">${esc(b.tax_head)}</th><td class="num">${money(b.main_balance)}</td><td class="num">${money(b.penalty_interest)}</td><td class="num">${money(b.advance_payment)}</td></tr>`).join('');
 return `<h4>Total balances at the last iTax check, ${esc(k.checked_on)}</h4>${rows?`<div class="scroll"><table><thead><tr><th>Tax head</th><th class="num">Principal</th><th class="num">Penalty and interest</th><th class="num">Advance / credit</th></tr></thead><tbody>${rows}</tbody></table></div><p class="muted">A positive amount is owed to KRA.</p>`:'<p class="muted">No balances were recorded on that check.</p>'}${pen}`;
}

// TCC as last seen on iTax, for the client heading.
export function tccBadge(k,today,esc=defaultEsc){
 if(!k)return '<span class="badge">TCC not checked</span>';
 const late=k.tcc_expires_on&&k.tcc_expires_on<today,ok=k.tcc_status==='Valid'&&!late;
 const text=ok?`TCC valid to ${k.tcc_expires_on}`:late||k.tcc_status==='Expired'?`TCC expired${k.tcc_expires_on?` ${k.tcc_expires_on}`:''}`:k.tcc_status==='None held'?'No TCC held':k.tcc_status==='Application in process'?'TCC application in process':'TCC not checked';
 return `<span class="badge ${ok?'good':/expired|No TCC/.test(text)?'bad':/process/.test(text)?'warn':''}" title="From the iTax check of ${esc(k.checked_on)}">${esc(text)}</span>`;
}

export function certificatesHtml(x,{esc=defaultEsc}={}){
 const k=x.itax_check;
 if(!k)return '<p class="info">No iTax check is recorded yet, so the Tax Compliance Certificate status is unknown.</p>';
 return `<dl class="facts"><dt>TCC status</dt><dd>${esc(k.tcc_status)}</dd><dt>Serial</dt><dd>${esc(k.tcc_serial||'—')}</dd><dt>Expires</dt><dd>${esc(k.tcc_expires_on||'—')}</dd><dt>Checked on</dt><dd>${esc(k.checked_on)}</dd></dl>
  <p class="muted">From the latest iTax check. Withholding certificates are kept in the credit register.</p>`;
}

export function noticesHtml(x,{esc=defaultEsc,button=()=>''}={}){
 if(!x.notices.length)return `<p class="muted">No KRA notices are logged for this client.</p>${button('kra-open','KRA notices')}`;
 return `<div class="scroll"><table><thead><tr><th>Notice</th><th>Tax head / period</th><th>Dated</th><th>Deadline</th><th>Status</th></tr></thead><tbody>${x.notices.map(n=>`<tr><th scope="row">${esc(n.notice_type)}<small>${esc(n.notice_reference)}</small></th><td>${esc(n.tax_head)}<small>${esc(n.period_start||'')} to ${esc(n.period_end||'')}</small></td><td>${esc(n.notice_date||'')}</td><td>${esc(n.deadline_date||'—')}</td><td>${esc(n.status)}</td></tr>`).join('')}</tbody></table></div>${button('kra-open','Open KRA notices')}`;
}

export function paymentsHtml(x,{esc=defaultEsc}={}){
 const k=x.itax_check;
 return `<p class="info">Tax payments are recorded today through the client’s bank lines, mapped to the tax payable accounts. A payments register linked to each return and its PRN comes in the next update.</p>
  ${k&&k.payment_plan!=null?`<p>Payment plan on iTax at ${esc(k.checked_on)}: ${money(k.payment_plan)}.</p>`:''}`;
}

// Payments tab (step 3): the returns of the year with what is due and paid, and the client's bank lines that pay tax.
// A bank line is linked to the return it pays, with the KRA PRN. Linking never posts anything: the payment is already in the books.
export function paymentsTabHtml(x,{esc=defaultEsc,canLink=false,linkRow='',unlink=''}={}){
 if(!x)return '<p class="muted">Loading payments…</p>';
 if(x.error)return `<p class="info">${esc(x.error)}</p>`;
 const n=v=>v==null?'—':esc(new Intl.NumberFormat('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v)));
 const tone={paid:'good',nothing_due:'',part_paid:'warn',unpaid:'bad',overpaid:'warn',no_figure:''};
 const t=x.totals;
 const pages=(record,count,action,label)=>record&&(record.page>0||record.has_more)?`<nav class="actions" aria-label="${label}"><button type="button" data-taxarea="${action}" data-id="${record.page-1}" ${record.page===0?'disabled':''}>Previous page</button>
  <span>${count?record.page*record.page_size+1:0}–${count?record.page*record.page_size+count:0} of ${record.total} records</span>
  <button type="button" data-taxarea="${action}" data-id="${record.page+1}" ${record.has_more?'':'disabled'}>Next page</button></nav>`:'';
 const returns=x.returns.length?`<div class="scroll"><table><thead><tr><th>Return</th><th>Status</th><th>Due (KES)</th><th>Paid (KES)</th><th>Balance (KES)</th><th>Payment</th></tr></thead><tbody>${x.returns.map(r=>`<tr><th scope="row">${esc(r.kind)}<small>${esc(r.starts_on)} to ${esc(r.ends_on)}${r.amended?' · amended':''}</small></th><td>${esc(r.status)}</td><td>${n(r.due)}</td><td>${n(r.paid)}</td><td>${n(r.balance)}</td><td><span class="badge ${tone[r.state]||''}">${esc(r.state_label)}</span>${r.prns.length?`<small>PRN ${esc(r.prns.join(', '))}</small>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">No returns are prepared for this year yet.</p>';
 const options=x.cases.map(c=>`<option value="${esc(c.case_id)}">${esc(c.kind)} ${esc(c.starts_on)} to ${esc(c.ends_on)}${Number(c.amendment_no)?` (amendment ${esc(String(c.amendment_no))})`:''} · ${esc(c.status)}</option>`).join('');
 const linkForm=p=>`<tr><td colspan="6"><form class="filters" data-taxarea-linkform data-row="${esc(p.row_id)}"><label>Return it pays<select name="case_id" required><option value="">Choose…</option>${options}</select></label>
  <label>Amount (KES)<input name="amount" type="number" step="0.01" min="0.01" max="${esc(String(p.unlinked))}" value="${esc(String(p.unlinked))}" required></label><label>KRA PRN<input name="prn" maxlength="60" placeholder="Payment registration number"></label>
  <button type="submit" class="primary">Link payment</button><button type="button" data-taxarea="pay-cancel">Cancel</button></form></td></tr>`;
 const unlinkForm=l=>`<form class="filters" data-taxarea-unlinkform data-link="${esc(l.link_id)}"><label>Why remove this link? (at least 10 characters)<input name="reason" minlength="10" maxlength="1000" required></label><button type="submit">Remove link</button><button type="button" data-taxarea="pay-cancel">Cancel</button></form>`;
 const rows=x.payments.map(p=>`<tr><td>${esc(p.date||'')}</td><td>${esc(p.description)}<small>${esc(p.reference)}</small></td><td>${esc(p.head)}<small>${esc(p.account_code)}</small></td><td>${n(p.paid)}</td>
  <td>${p.links.map(l=>`<div>${esc(l.label)}: ${n(l.amount)}${l.prn?` · PRN ${esc(l.prn)}`:''} ${canLink&&!l.schedule&&unlink!==l.link_id?`<button type="button" data-taxarea="pay-unlink" data-id="${esc(l.link_id)}">Remove</button>`:''}${unlink===l.link_id?unlinkForm(l):''}</div>`).join('')||'<span class="muted">Not linked</span>'}</td>
  <td>${p.unlinked>0&&canLink&&linkRow!==p.row_id?`<button type="button" data-taxarea="pay-link" data-id="${esc(p.row_id)}">Link to a return</button>`:p.unlinked>0?'':'<span class="badge good">Fully linked</span>'}</td></tr>${linkRow===p.row_id?linkForm(p):''}`).join('');
 return `<p>Payments from the bank in ${esc(x.window.from)} to ${esc(x.window.to)}: <b>KES ${n(t.paid)}</b>${t.unlinked>0?` · <span class="badge warn">KES ${n(t.unlinked)} not linked to a return</span>`:''}${t.unpaid_returns?` · <span class="badge bad">${esc(String(t.unpaid_returns))} return(s) not fully paid, KES ${n(t.balance_due)}</span>`:''}</p>
  <h4>Returns and payments</h4>${returns}${pages(x.return_page,x.returns.length,'pay-return-page','Tax payment return pages')}
  <h4>Tax payments from the bank</h4>${x.payments.length?`<div class="scroll"><table><thead><tr><th>Date</th><th>Bank line</th><th>Tax account</th><th>Paid (KES)</th><th>Linked to</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="muted">No bank line in this window is mapped to a tax account. Map tax payments on the bank lines first (Bank close).</p>'}
  ${pages(x.bank_page,x.payments.length,'pay-bank-page','Tax bank payment pages')}
  <p class="muted">A payment is a bank line mapped to a tax account and posted through the bank close. Linking it to a return records which return it pays and its PRN; it never posts anything, so a payment is never counted twice. Payments entered from the client’s KRA ledger are listed under KRA ledger, and count in the returns above.</p>`;
}

// Reports tab (step 6): week, month, quarter, financial year or custom dates. Two columns only: This period and Year to date from
// the client's own financial year start. Weekly and custom reports, and any period not yet ended, are marked provisional.
export const REPORT_BASES=Object.freeze([['week','Week'],['month','Month'],['quarter','Quarter'],['year','Financial year'],['custom','Custom dates']]);
export function reportHtml(r,{esc=defaultEsc,basis='month',on='',from='',to=''}={}){
 const n=v=>v==null?'—':esc(new Intl.NumberFormat('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v)));
 const form=`<form class="filters" data-taxarea-reportform><label>Report<select name="basis">${REPORT_BASES.map(([v,l])=>`<option value="${v}" ${v===basis?'selected':''}>${esc(l)}</option>`).join('')}</select></label>
  ${basis==='custom'?`<label>From<input type="date" name="from" value="${esc(from)}" required></label><label>To<input type="date" name="to" value="${esc(to)}" required></label>`:`<label>Date in the period<input type="date" name="on" value="${esc(on)}"></label>`}
  <button type="submit" class="primary">Show report</button></form>`;
 if(!r)return form+'<p class="muted">Loading the report…</p>';
 if(r.error)return form+`<p class="info">${esc(r.error)}</p>`;
 const w=r.window,h=r.tax_heads,t=r.returns;
 const heads=h.rows.length?`<div class="scroll"><table><thead><tr><th rowspan="2">Tax head</th><th colspan="3">This period</th><th colspan="3">Year to date</th><th rowspan="2">Balance at ${esc(w.ends_on)}</th></tr>
  <tr><th>Charged</th><th>Paid / cleared</th><th>Net</th><th>Charged</th><th>Paid / cleared</th><th>Net</th></tr></thead><tbody>${h.rows.map(x=>`<tr><th scope="row">${esc(x.tax_head)}<small>${esc(x.account_code)}</small></th><td>${n(x.period.charged)}</td><td>${n(x.period.cleared)}</td><td>${n(x.period.net)}</td><td>${n(x.ytd.charged)}</td><td>${n(x.ytd.cleared)}</td><td>${n(x.ytd.net)}</td><td>${n(x.closing)}</td></tr>`).join('')}
  <tr><th scope="row">Total</th><td>${n(h.totals.period.charged)}</td><td>${n(h.totals.period.cleared)}</td><td>${n(h.totals.period.net)}</td><td>${n(h.totals.ytd.charged)}</td><td>${n(h.totals.ytd.cleared)}</td><td>${n(h.totals.ytd.net)}</td><td></td></tr></tbody></table></div>`:'<p class="muted">No posted ledger lines on tax accounts in this window.</p>';
 const cell=x=>`<td>${esc(String(x.returns))}</td><td>${esc(String(x.filed))}${x.filed_late?`<small>${esc(String(x.filed_late))} late</small>`:''}</td><td>${esc(String(x.outstanding))}${x.overdue?`<small class="bad">${esc(String(x.overdue))} overdue</small>`:''}</td><td>${n(x.due)}</td><td>${n(x.paid)}</td>`;
 const returns=t.by_kind.length?`<div class="scroll"><table><thead><tr><th rowspan="2">Return</th><th colspan="5">This period</th><th colspan="5">Year to date</th></tr><tr>${'<th>Returns</th><th>Filed</th><th>Outstanding</th><th>Due (KES)</th><th>Paid (KES)</th>'.repeat(2)}</tr></thead>
  <tbody>${t.by_kind.map(k=>`<tr><th scope="row">${esc(k.kind)}</th>${cell(k.period)}${cell(k.ytd)}</tr>`).join('')}<tr><th scope="row">All returns</th>${cell(t.period)}${cell(t.ytd)}</tr></tbody></table></div>`:'<p class="muted">No returns end in this window.</p>';
 return `${form}<h4>${esc(w.label)}${w.provisional?' <span class="badge warn">Provisional</span>':''}</h4>
  <p class="muted">This period ${esc(w.starts_on)} to ${esc(w.ends_on)} · Year to date from ${esc(w.ytd_starts_on)} (start of the client’s financial year ending ${esc(w.fy_ends_on)}).</p>
  <h4>Tax accounts in the ledger</h4>${heads}<h4>Returns and payments</h4>${returns}<p class="muted">${esc(r.note)}</p>`;
}

// Alerts tab (step 7): the compliance alert register across the clients the person can see. Red = act now, amber = coming up.
// No alert compares the ERP with return data downloaded from KRA. A Manager or Partner can send today's red alerts to each client's owner
// and tax leads (once a day per alert).
export function alertsHtml(x,{esc=defaultEsc,sent=null}={}){
 if(!x)return '<p class="muted">Loading alerts…</p>';
 if(x.error)return `<p class="info">${esc(x.error)}</p>`;
 const t=x.totals;
 const rows=x.alerts.map(a=>`<tr><td><span class="badge ${a.tone==='red'?'bad':'warn'}">${esc(x.tones?.[a.tone]||a.tone)}</span></td><th scope="row">${esc(a.company_name)}<small>${esc(a.owner_name?`Owner ${a.owner_name}`:'')}</small></th><td>${esc(a.kind_label)}</td><td>${esc(a.title)}<small>${esc(a.detail)}</small></td><td>${esc(a.date||'')}</td><td><button type="button" data-taxarea="open-client" data-id="${esc(a.client_id)}">Open tax area</button></td></tr>`).join('');
 return `<p>${t.red?`<span class="badge bad">${esc(String(t.red))} act now</span> `:''}${t.amber?`<span class="badge warn">${esc(String(t.amber))} coming up</span> `:''}${!t.red&&!t.amber?'<span class="badge good">No alerts</span>':''} <span class="muted">${esc(String(t.clients))} client(s)</span></p>
  ${x.can_notify&&t.red?`<div class="actions"><button type="button" class="primary" data-taxarea="alerts-notify">Send red alerts to owners and tax leads</button></div>`:''}
  ${sent?`<p class="info" role="status">${esc(String(sent.notifications_sent))} notification(s) sent for ${esc(String(sent.red_alerts))} red alert(s). Each alert goes once a day.</p>`:''}
  ${rows?`<div class="scroll"><table><thead><tr><th>Priority</th><th>Client</th><th>Alert</th><th>Details</th><th>Date</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:''}
  <p class="muted">${esc(x.note||'')}</p>`;
}

// Instalment tax planner (step 8), under Payments: 25% of the lower of this year's estimate and 110% of last year's tax, due on the
// 20th of months 4, 6, 9 and 12 of the client's financial year, against the posted payments to 10140. Read only.
export function instalmentHtml(x,{esc=defaultEsc,estimate=''}={}){
 const n=v=>v==null?'—':esc(new Intl.NumberFormat('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v)));
 const form=`<form class="filters" data-taxarea-instform><label>This year’s estimated income tax (KES)<input type="number" name="estimate" min="0" step="0.01" value="${esc(String(estimate??''))}"></label><button type="submit">Work out instalments</button></form>`;
 if(!x)return `<h4>Instalment tax planner</h4>${form}<p class="muted">Loading…</p>`;
 if(x.error)return `<h4>Instalment tax planner</h4>${form}<p class="info">${esc(x.error)}</p>`;
 const tone={covered:'good',to_pay:'',due_today:'warn',late:'bad'};
 const basis=x.basis==='estimate'?'this year’s estimate':x.basis==='prior_110'?'110% of last year’s tax':'';
 return `<h4>Instalment tax planner</h4>${form}
  <p>${x.prior_return?`Last year’s tax (${esc(x.prior_return.kind)} return, ${esc(x.prior_return.status)}): KES ${n(x.prior_return.tax)} · 110%: KES ${n(x.prior_110)}`:'No filed or approved income tax return for last year in the ERP.'}${x.estimate!=null?` · Estimate: KES ${n(x.estimate)}`:''}</p>
  <div class="actions"><button type="button" data-suite="tax-plan-open">Open tax planning</button></div>
  ${x.problem?`<p class="info">${esc(x.problem)}</p>`:`<p>Based on ${esc(basis)}: KES ${n(x.base)}, so each instalment is KES ${n(x.per_instalment)}.</p>
  <div class="scroll"><table><thead><tr><th>Instalment</th><th>Due</th><th>Amount (KES)</th><th>Required to date</th><th>Paid to date</th><th>Short</th><th>Status</th></tr></thead><tbody>${x.rows.map(r=>`<tr><th scope="row">${esc(String(r.no))} (month ${esc(String(r.month))})</th><td>${esc(r.due_on)}</td><td>${n(r.required)}</td><td>${n(r.cumulative_required)}</td><td>${n(r.paid_to_date)}</td><td>${n(r.shortfall)}</td><td><span class="badge ${tone[r.state]||''}">${esc(x.states?.[r.state]||r.state)}</span></td></tr>`).join('')}</tbody></table></div>`}
  <p class="muted">${esc(x.note||'Payments are the posted debits to the instalment tax account (10140) in the year.')}</p>`;
}

export function createTaxAreaUI({request,esc=defaultEsc,button=()=>'',clientOptions=()=>[],firm=()=>'',canPrepare=()=>false,canAmend=()=>false,canLink=()=>false,canPenalty=()=>false,prepare=async()=>{},onRouteChange=()=>{},canItaxCheck=()=>false,canReconcile=()=>false,canSignOff=()=>false,canKraLedger=()=>false,reportOutputs=null,canVat=()=>true,canPayroll=()=>true,canPayrollAction=()=>true,payrollScope=()=>null,notice=()=>{},kitWith={},doc=globalThis.document}={}){
 const vatRecon=createVatReconUI({request,esc,can:canVat,kitWith:{document:doc,notice,...kitWith}});
 const clientPayroll=createClientPayrollUI({request,esc,notice,can:canPayrollAction,scope:payrollScope,kitWith:kitWith.person?{document:doc,...kitWith}:null});
 const areaTabs=()=>AREA_TABS.filter(t=>t!==PAYROLL||canPayroll());
 const ledger=createTaxLedgerUI({request,esc,canRecord:canReconcile,canDecide:canSignOff,onChange:()=>{if(tab===CLIENT&&itab==='Ledger')redraw();}});
 const kraLedger=createKraLedgerUI({request,esc,doc,canEnter:canKraLedger,onChange:()=>{if(tab===CLIENT&&itab==='KRA ledger')redraw();}});
 const clientReport=createClientTaxReportUI({request,esc,outputs:reportOutputs});
 const nowMonth=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date()).slice(0,7);
 let tab=CALENDAR,itab='Returns',clientId='',projectId='',year='',month=nowMonth(),selected='',area=null,calendar=null;const forms=new Map();let pay=null,linkRow='',unlinkId='';let rep=null,rq={basis:'month',on:'',from:'',to:''};let alerts=null,sent=null,penaltyOpen=false;let inst=null,estimate='',picking=false;
 let wantedPeriod='';
 let entryPage=0,calendarPage=0,calendarQuery='',calendarKey='',calendarPending=null,areaPending=null,bankPage=0,paymentReturnPage=0;
 let calendarLook={view:'all',size:25},registerLook={view:'all',sort:'due',size:50,code:''},registerOffset=0;
 // The register is the usual layout. A person's choice is kept in this browser.
 const LAYOUT_KEY='pcl-tax-layout-v1';let layout='return';try{if(globalThis.localStorage?.getItem(LAYOUT_KEY)==='client')layout='client';}catch{/* the choice is only a convenience */}
 const host=()=>doc?.querySelector?.('#taxAreaCard');
 const calendarKit=kitWith.person?createListKit({list:'taxcal',document:doc,esc,notice,...kitWith,get:()=>calendarLook,set:change=>{calendarLook={...calendarLook,...change};calendarPage=0;void paint();},move:to=>{calendarPage=Math.floor(to/calendarLook.size);void paint();},exportFile:()=>request({action:'tax_calendar_read',month,query:calendarQuery,firm_id:firm()||null,...calendarLook,export:true})}):null;
 const registerAsk=()=>({action:'tax_calendar_read',by:'return',month,query:calendarQuery,firm_id:firm()||null,...registerLook});
 const registerKit=kitWith.person?createListKit({list:'taxreg',document:doc,esc,notice,...kitWith,get:()=>registerLook,set:change=>{registerLook={...registerLook,...change};registerOffset=0;void paint();},move:to=>{registerOffset=to;void paint();},exportFile:()=>request({...registerAsk(),export:true})}):null;
 const LABELS={[CALENDAR]:'Tax register'};
 const tabBar=(name,values,current)=>pageTabs({label:name==='tab'?'Tax & Returns':'Client tax area',attribute:'data-id',data:{'data-taxarea':name},panel:'taxAreaBody',active:current,tabs:values.map(v=>({code:v,label:LABELS[v]||v})),esc});
 // A save can clear the cached client (the workspace refreshes after it), so read it again instead of waiting on "Loading".
 const redraw=()=>area?render():void paint();
 const saveRoute=()=>onRouteChange({tab,itab,clientId,year,month});
 const clearPaymentPages=()=>{bankPage=0;paymentReturnPage=0;pay=null;linkRow='';unlinkId='';};
 const paymentKey=()=>JSON.stringify([clientId,area?.financial_year.ends_on,bankPage,paymentReturnPage]);
 // Opened from a project with no year chosen, the area shows that project's own financial year. Nexus works the year out from the project's schedule.
 function shell(scopeClientId='',saved=null,scopeProjectId=''){
  if(scopeProjectId!==projectId){projectId=scopeProjectId;if(!saved)year='';if(!year){area=null;entryPage=0;selected='';clearPaymentPages();}}
  if(saved){
   const nextTab=areaTabs().includes(saved.tab)?saved.tab:scopeClientId?CLIENT:CALENDAR;
   const nextPane=ITAX_TABS.includes(saved.itab)?saved.itab:'Returns';
   const validClient=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(saved.clientId||'');
   const nextClient=validClient?saved.clientId:scopeClientId;
   const nextYear=/^(?:20[2-9]\d|2100)$/.test(saved.year||'')?saved.year:'';
   const nextMonth=/^\d{4}-(0[1-9]|1[0-2])$/.test(saved.month||'')?saved.month:nowMonth();
   if(nextPane!==itab||nextClient!==clientId||nextYear!==year){area=null;entryPage=0;selected='';}
   if(nextClient!==clientId||nextYear!==year)clearPaymentPages();
   if(nextMonth!==month){calendarPage=0;registerOffset=0;}
   tab=nextTab;itab=nextPane;clientId=nextClient;year=nextYear;month=nextMonth;
  }else if(scopeClientId&&scopeClientId!==clientId){clientId=scopeClientId;tab=CLIENT;area=null;entryPage=0;selected='';clearPaymentPages();}
  return `<div id="taxAreaCard" aria-live="polite">${tabBar('tab',areaTabs(),tab)}<p class="muted">Loading…</p></div>`;
 }
 const findPeriod=key=>area?.groups.flatMap(g=>g.periods).find(p=>p.key===key)||null;
 function clientBody(){
  const picker=`<div class="filters tax-client-pick"><label>Client<select data-taxarea-client><option value="">Choose a client…</option>${clientOptions().map(([id,name])=>`<option value="${esc(id)}" ${id===clientId?'selected':''}>${esc(name)}</option>`).join('')}</select></label>${clientId?'<button type="button" data-taxarea="client-keep">Cancel</button>':''}</div>`;
  if(!clientId)return picker+'<p class="muted">Choose a client to open its tax area.</p>';
  if(!area)return (picking?picker:'')+'<p class="muted">Loading…</p>';
  const s=area.summary||{},flags=`${s.overdue?`<span class="badge bad">${esc(String(s.overdue))} overdue</span> `:''}${s.returned?`<span class="badge bad">${esc(String(s.returned))} returned</span> `:''}${s.awaiting_review?`<span class="badge warn">${esc(String(s.awaiting_review))} awaiting review</span> `:''}${s.awaiting_filing?`<span class="badge warn">${esc(String(s.awaiting_filing))} awaiting filing</span> `:''}${s.next_due?`<span class="badge info">Next due ${esc(s.next_due.due_on)} · ${esc(s.next_due.label)}</span>`:''}`;
  const head=`<div class="section-head tax-client-head"><div><h2>${esc(area.client.company_name)}</h2><p class="muted">KRA PIN ${esc(area.client.kra_pin||'not recorded')} · year ${esc(area.financial_year.starts_on)} to ${esc(area.financial_year.ends_on)} ${tccBadge(area.itax_check,area.today||'',esc)}</p></div>
   <div class="actions">${area.years?.length>1?`<select data-taxarea-year aria-label="Financial year">${area.years.map(y=>`<option value="${esc(String(y))}" ${String(y)===area.financial_year.ends_on.slice(0,4)?'selected':''}>Year ending in ${esc(String(y))}</option>`).join('')}</select>`:''}${button('internal-code','Internal code',clientId)}${picking?'':'<button type="button" data-taxarea="client-change">Change client</button>'}</div></div>${picking?picker:''}${flags?`<p>${flags}</p>`:''}`;
  let body='';
  if(itab==='Profile & obligations')body=registerHtml(area,{esc});
  else if(itab==='Returns'){const p=findPeriod(selected);body=`<div class="tax-two-pane"><nav class="tax-pane-list" aria-label="Return periods">${periodListHtml(area.groups,selected,{esc})}</nav><div class="tax-pane-detail">${periodDetailHtml(p,{esc,button,clientId,canPrepare:canPrepare(),canAmend:canAmend(),form:p?.latest_case_id?forms.get(p.latest_case_id)||{loading:true}:null})}</div></div>`;
   if(p?.latest_case_id&&!forms.has(p.latest_case_id))void loadForm(p.latest_case_id);}
  else if(itab==='Payments'){const key=paymentKey();body=paymentsTabHtml(pay?.key===key?pay.data:null,{esc,canLink:canLink(),linkRow,unlink:unlinkId});
   if(pay?.key!==key)void loadPayments(key);
   const ik=`${clientId}|${area.financial_year.ends_on}|${estimate}`;body+=instalmentHtml(inst&&inst.key===ik?inst.data:null,{esc,estimate});if(!inst||inst.key!==ik)void loadInstalments();}
  else if(itab==='Reports'){const key=`${clientId}|${JSON.stringify(rq)}`;body=reportHtml(rep&&rep.key===key?rep.data:null,{esc,...rq})+'<section class="card section-space" data-client-tax-report></section>';if(!rep||rep.key!==key)void loadReport();}
  else if(itab==='KRA ledger')body=kraLedger.html(clientId,Number(area.financial_year.ends_on.slice(0,4)));
  else if(itab==='Ledger')body=ledger.html(clientId,Number(area.financial_year.ends_on.slice(0,4)),{checkButton:canItaxCheck()?`<button type="button" data-itax-record="${esc(clientId)}">Record an iTax check</button>`:''})+ledgerHtml(area,{esc,canPenalty:canPenalty(),penaltyOpen});
  else if(itab==='Certificates')body=certificatesHtml(area,{esc});
  else body=noticesHtml(area,{esc,button});
  const p=area.entries_page,n=itab==='Returns'?area.groups.reduce((count,group)=>count+group.periods.length,0):itab==='Ledger'?area.penalties?.length:area.notices?.length;
  const pagination=p&&(p.page>0||p.has_more)?`<nav class="actions" aria-label="Client tax record pages"><button type="button" data-taxarea="entry-page" data-id="${p.page-1}" ${p.page===0?'disabled':''}>Previous page</button>
   <span>${n?p.page*p.page_size+1:0}–${n?p.page*p.page_size+n:0} of ${p.total} records</span>
   <button type="button" data-taxarea="entry-page" data-id="${p.page+1}" ${p.has_more?'':'disabled'}>Next page</button></nav>`:'';
  return head+tabBar('itab',ITAX_TABS,itab)+body+pagination;
 }
 function render(){
  const h=host();if(!h)return;
  const body=tab===CALENDAR?(calendar?calendar.lines?taxRegisterHtml(calendar,{esc,kit:registerKit}):calendarHtml(calendar,{esc,kit:calendarKit,layout}):`<p class="muted">Loading the ${layout==='return'?'tax register':'compliance calendar'}…</p>`):tab===ALERTS?alertsHtml(alerts,{esc,sent}):tab===VAT?'<div data-vat-recon data-unfolded></div>':tab===PAYROLL?'<div data-client-payroll data-unfolded></div>':tab===CLIENT?clientBody():'';
  h.innerHTML=`${tabBar('tab',areaTabs(),tab)}<div id="taxAreaBody" role="tabpanel">${body}</div>`;
  ledger.bind(h,showError);
  kraLedger.bind(h,showError);
  mountClientReport(h);
  const vat=tab===VAT&&h.querySelector('[data-vat-recon]');if(vat)vatRecon.mount(vat);
  const payroll=tab===PAYROLL&&h.querySelector('[data-client-payroll]');if(payroll)clientPayroll.mount(payroll);
  h.querySelector('[data-taxarea-calendar-search]')?.addEventListener('submit',e=>{e.preventDefault();calendarQuery=String(new FormData(e.target).get('query')||'').trim();calendarPage=0;registerOffset=0;void paint();});
  h.querySelector('[data-taxarea-client]')?.addEventListener('change',e=>{clientId=e.target.value;picking=false;year='';entryPage=0;area=null;selected='';clearPaymentPages();saveRoute();void paint();});
  h.querySelector('[data-taxarea-linkform]')?.addEventListener('submit',async e=>{e.preventDefault();const f=e.target,v=Object.fromEntries(new FormData(f));
   try{await request({action:'tax_payment_link',bank_row_id:f.dataset.row,case_id:v.case_id,amount:Number(v.amount),prn:v.prn||null});linkRow='';pay=null;forms.clear();redraw();}catch(err){showError(f,err);}});
  h.querySelector('[data-taxarea-penaltyform]')?.addEventListener('submit',async e=>{e.preventDefault();const f=e.target,v=Object.fromEntries(new FormData(f));
   const l=(area?.ledgers||[]).find(x=>x.starts_on<=v.journal_date&&x.ends_on>=v.journal_date);
   if(!l){showError(f,{message:'No client ledger year covers that date. Open the year on the ledger first.'});return;}
   try{await request({action:'ledger_tax_penalty_create',project_id:l.project_id,period_id:l.period_id,tax_head:v.tax_head,period_month:v.period_month,journal_date:v.journal_date,penalty:v.penalty||0,interest:v.interest||0,evidence:v.evidence});
    penaltyOpen=false;area=null;await paint();}catch(err){showError(f,err);}});
  h.querySelector('[data-taxarea-unlinkform]')?.addEventListener('submit',async e=>{e.preventDefault();const f=e.target;
   try{await request({action:'tax_payment_unlink',link_id:f.dataset.link,reason:new FormData(f).get('reason')});unlinkId='';pay=null;redraw();}catch(err){showError(f,err);}});
  h.querySelector('[data-taxarea-reportform] select[name=basis]')?.addEventListener('change',e=>{rq={...rq,basis:e.target.value};if(rq.basis!=='custom')render();else{rep={key:`${clientId}|${JSON.stringify(rq)}`,data:{error:'Enter the start and end dates, then Show report.'}};render();}});
  h.querySelector('[data-taxarea-reportform]')?.addEventListener('submit',e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.target));rq={basis:v.basis||'month',on:v.on||'',from:v.from||'',to:v.to||''};rep=null;render();});
  h.querySelector('[data-taxarea-instform]')?.addEventListener('submit',e=>{e.preventDefault();estimate=String(new FormData(e.target).get('estimate')||'');render();});
  h.querySelector('[data-taxarea-year]')?.addEventListener('change',e=>{year=e.target.value;entryPage=0;area=null;selected='';clearPaymentPages();saveRoute();void paint();});
 }
 // The one-page client tax report sits under the period tables and follows the same dates.
 function mountClientReport(h){
  const el=h.querySelector('[data-client-tax-report]');if(!el)return;
  const key=`${clientId}|${JSON.stringify(rq)}`,r=rep?.key===key?rep.data:null;
  if(!r||r.error){el.hidden=true;return;}
  if(!r.ledger){el.innerHTML='<h4>One-page client tax report</h4><p class="info">Open this client’s ledger for the financial year first. The report is read from it.</p>';return;}
  clientReport.mount(el,{...r.ledger,basis:rq.basis,...(rq.basis==='custom'?{from:rq.from,to:rq.to}:rq.on?{on:rq.on}:{})});
 }
 async function loadPayments(key){
  const pending={key,data:null};pay=pending;
  try{pending.data=await request({action:'tax_payments_read',client_id:clientId,year:Number(area.financial_year.ends_on.slice(0,4)),bank_page:bankPage,return_page:paymentReturnPage});}
  catch(e){pending.data={error:e?.message||'Payments could not be loaded.'};}
  if(pay===pending&&paymentKey()===key&&itab==='Payments')render();
 }
 async function loadReport(){
  const key=`${clientId}|${JSON.stringify(rq)}`;rep={key,data:null};
  try{rep={key,data:await request({action:'tax_report_read',client_id:clientId,basis:rq.basis,...(rq.basis==='custom'?{from:rq.from,to:rq.to}:rq.on?{on:rq.on}:{})})};}catch(e){rep={key,data:{error:e?.message||'The report could not be loaded.'}};}
  if(itab==='Reports')render();
 }
 async function loadInstalments(){
  const key=`${clientId}|${area.financial_year.ends_on}|${estimate}`;inst={key,data:null};
  try{inst={key,data:await request({action:'tax_instalment_plan_read',client_id:clientId,year:Number(area.financial_year.ends_on.slice(0,4)),...(estimate!==''?{estimate:Number(estimate)}:{})})};}catch(e){inst={key,data:{error:e?.message||'The instalment plan could not be loaded.'}};}
  if(itab==='Payments')render();
 }
 async function loadForm(caseId){
  forms.set(caseId,{loading:true});
  try{forms.set(caseId,await request({action:'tax_return_form_read',case_id:caseId}));}catch(e){forms.set(caseId,{error:e?.message||'The return form could not be loaded.'});}
  if(findPeriod(selected)?.latest_case_id===caseId)render();
 }
 function showError(f,err){let p=f.querySelector('.error');if(!p){p=doc.createElement('p');p.className='error';p.setAttribute('role','alert');f.append(p);}p.textContent=err?.message||'That did not work.';}
 function fail(e){const h=host();if(h)h.innerHTML=`${tabBar('tab',areaTabs(),tab)}<p class="error" role="alert">${esc(e?.message||'The tax working area could not be loaded.')}</p>`;}
 const areaKey=()=>JSON.stringify([clientId,projectId,year,itab,entryPage]);
 const calendarRequestKey=()=>JSON.stringify([layout,month,calendarQuery,firm(),...(layout==='return'?[registerOffset,registerLook]:[calendarPage,calendarLook])]);
 async function paint(){
  if(!host())return;
  if(tab===CALENDAR&&calendarKey!==calendarRequestKey())calendar=null;
  render();
  if(tab===CALENDAR&&!calendar){
   const key=calendarRequestKey();
   if(calendarPending?.key===key)return;
   const pending={key};calendarPending=pending;
   try{
    const lines=layout==='return',result=await request(lines?{...registerAsk(),offset:registerOffset}:{action:'tax_calendar_read',month,page:calendarPage,query:calendarQuery,firm_id:firm()||null,view:calendarLook.view,size:calendarLook.size});
    if(!Array.isArray(lines?result?.lines:result?.rows)||!Array.isArray(result.codes)||!result.totals)throw Error(`The ${lines?'tax register':'compliance calendar'} returned an incomplete response.`);
    if(calendarPending===pending&&calendarRequestKey()===key){calendar=result;calendarKey=key;if(tab===CALENDAR)render();}
   }catch(e){if(calendarPending===pending&&calendarRequestKey()===key&&tab===CALENDAR)fail(e);}
   finally{if(calendarPending===pending)calendarPending=null;}
  }else if(tab===ALERTS&&!alerts){
   try{alerts=await request({action:'tax_alerts_read'});}catch(e){alerts={error:e?.message||'Alerts could not be loaded.'};}
   if(tab===ALERTS)render();
  }else if(tab===CLIENT&&clientId&&!area){
   const key=areaKey();
   if(areaPending?.key===key)return;
   const pending={key};areaPending=pending;
   try{
    const result=await request({action:'tax_area_read',client_id:clientId,pane:itab,...(['Returns','Ledger','Notices'].includes(itab)?{page:entryPage}:{}),...(itab==='Returns'&&wantedPeriod?{period:wantedPeriod}:{}),...(year?{year:Number(year)}:projectId?{project_id:projectId}:{})});
    if(areaPending!==pending||areaKey()!==key)return;
    area=result;if(wantedPeriod){wantedPeriod='';entryPage=result.entries_page?.page??entryPage;}
    if(itab==='Returns'&&!findPeriod(selected)){
     const periods=area.groups.flatMap(group=>group.periods);
     selected=(periods.find(p=>p.overdue)||periods.find(p=>p.state!=='not_open')||periods[0])?.key||'';
    }
    if(tab===CLIENT)render();
   }catch(e){if(areaPending===pending&&areaKey()===key&&tab===CLIENT)fail(e);}
   finally{if(areaPending===pending)areaPending=null;}
  }
 }
 async function handle(action,id){
  if(action==='tab'){if(areaTabs().includes(id)){tab=id;saveRoute();await paint();}return true;}
  if(action==='client-change'||action==='client-keep'){picking=action==='client-change';render();if(picking)host()?.querySelector('[data-taxarea-client]')?.focus();return true;}
  if(ledger.handle(action,id))return true;
  if(action==='itab'){if(ITAX_TABS.includes(id)&&itab!==id){itab=id;entryPage=0;area=null;saveRoute();await paint();}return true;}
  if(action==='entry-page'){
   const page=Number(id);
   if(Number.isInteger(page)&&page>=0&&page<=10000){entryPage=page;area=null;await paint();}
   return true;
  }
  if(action==='layout'){layout=id==='client'?'client':'return';try{globalThis.localStorage?.setItem(LAYOUT_KEY,layout);}catch{/* kept until the page closes */}await paint();host()?.querySelector(`[data-taxarea="layout"][data-id="${layout}"]`)?.focus();return true;}
  if(action==='month'){month=id;calendarPage=0;registerOffset=0;saveRoute();await paint();return true;}
  if(action==='calendar-page'){const page=Number(id);if(Number.isSafeInteger(page)&&page>=0){calendarPage=page;await paint();}return true;}
  if(action==='open-return'){const [cid,y,key]=String(id).split('|');clientId=cid;picking=false;tab=CLIENT;itab='Returns';entryPage=0;area=null;selected=key;wantedPeriod=key;year=/^\d{4}$/.test(y)?y:'';clearPaymentPages();saveRoute();await paint();return true;}
  if(action==='open-client'){wantedPeriod='';clientId=id;picking=false;tab=CLIENT;entryPage=0;area=null;selected='';year='';clearPaymentPages();saveRoute();await paint();return true;}
  if(action==='pay-bank-page'||action==='pay-return-page'){
   const page=Number(id);
   if(Number.isInteger(page)&&page>=0&&page<=10000){
    if(action==='pay-bank-page')bankPage=page;else paymentReturnPage=page;
    linkRow='';unlinkId='';render();
   }
   return true;
  }
  if(action==='period'){selected=id;render();return true;}
  if(action==='pay-link'){linkRow=id;unlinkId='';render();return true;}
  if(action==='pay-unlink'){unlinkId=id;linkRow='';render();return true;}
  if(action==='penalty-open'){penaltyOpen=true;render();return true;}
  if(action==='penalty-cancel'){penaltyOpen=false;render();return true;}
  if(action==='pay-cancel'){linkRow='';unlinkId='';render();return true;}
  if(action==='tb-draft'){const f=forms.get(id);if(!f?.tb?.ledger_period_id)return true;
   await request({action:'ledger_tax_transfer_create',project_id:f.tb.ledger_project_id,period_id:f.tb.ledger_period_id,case_id:id});forms.delete(id);await loadForm(id);return true;}
  if(action==='pack-print'){const f=forms.get(id);const w=f?.pack&&globalThis.open?.('','_blank');if(w){w.document.write(packPrintHtml(f,{esc}));w.document.close();w.focus?.();w.print?.();}return true;}
  if(action==='alerts-notify'){sent=await request({action:'tax_alerts_notify'});render();return true;}
  if(action==='prepare'){const p=findPeriod(id);if(p)await prepare({client_id:clientId,kind:p.code,starts_on:p.starts_on,ends_on:p.ends_on,due_on:p.due_on});return true;}
  return false;
 }
 doc?.addEventListener?.('click',async e=>{const b=e.target.closest?.('[data-taxarea]');if(!b||!host()?.contains(b))return;try{await handle(b.dataset.taxarea,b.dataset.id);}catch(err){fail(err);}});
 doc?.addEventListener?.('pcl:itax-check-saved',e=>{if(e.detail?.client_id!==clientId||!host())return;area=null;areaPending=null;void paint();});
 // A saved change elsewhere (a new period, a review) makes the cached view stale.
 const refresh=()=>{area=null;areaPending=null;calendar=null;calendarPending=null;forms.clear();pay=null;rep=null;alerts=null;sent=null;inst=null;ledger.refresh();kraLedger.refresh();clientReport.refresh();vatRecon.refresh();clientPayroll.refresh();};
 return {shell,paint,handle,refresh,loadForm,state:()=>({tab,itab,clientId,year,month,selected})};
}
