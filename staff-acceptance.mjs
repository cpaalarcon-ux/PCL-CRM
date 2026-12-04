// Client acceptance screens. Pure markup; the rules and decisions are in the database (acceptance_pack_*).
// Acceptance is separate from service readiness and statement release: nothing on these screens activates an engagement.
const STEP_LABEL={Manager:'Manager review',MLRO:'MLRO (AML) review',Partner:'Partner decision'};
const STATE_NOTE={None:'No pack yet',Returned:'Returned',Declined:'Declined'};
export const nextStepLabel=s=>STEP_LABEL[s]||'';
export function queueHtml(r,{esc,shortDate}){
 const c=r.counts||{},chip=(k,l)=>`<span class="badge">${esc(l)}: ${esc(c[k]||0)}</span> `;
 const waiting=(r.waiting||[]).map(x=>`<tr><td>${esc(x.company_name)}</td><td>v${esc(x.version)}</td><td>${esc(x.status.replace('Pending ','Waiting for '))}</td><td>${esc(x.prepared_by_name||'')} · ${esc(shortDate(x.prepared_at))}</td><td><button type="button" data-accept-open="${esc(x.client_id)}">Open</button></td></tr>`).join('');
 const stale=(r.stale||[]).map(x=>`<tr><td>${esc(x.company_name)}</td><td>v${esc(x.version)}</td><td>${esc(x.status)}, then the client information changed</td><td><button type="button" data-accept-open="${esc(x.client_id)}">Open</button></td></tr>`).join('');
 const none=(r.none||[]).map(x=>`<option value="${esc(x.client_id)}">${esc(x.company_name)}</option>`).join('');
 return `<p class="info">Each client gets one acceptance pack: Manager, then MLRO, then Partner. A pack is approved against the exact information it was submitted with; if identity, risk, PEP status, owners or services change, it goes stale and a new version is submitted. Accepting a client does not activate an engagement.</p>
 <p>${chip('Accepted','Accepted')}${chip('Stale','Stale')}${['Pending Manager','Pending MLRO','Pending Partner'].map(k=>chip(k,k.replace('Pending ','Waiting for '))).join('')}${chip('Returned','Returned')}${chip('Declined','Declined')}${chip('None','No pack yet')}</p>
 <h3>Waiting for a decision (${esc((r.waiting||[]).length)})</h3>${waiting?`<div class="scroll"><table><thead><tr><th>Client</th><th>Version</th><th>Waiting for</th><th>Prepared by</th><th></th></tr></thead><tbody>${waiting}</tbody></table></div>`:'<p class="muted">Nothing is waiting.</p>'}
 ${stale?`<h3>Needs a new version (${esc((r.stale||[]).length)})</h3><div class="scroll"><table><thead><tr><th>Client</th><th>Version</th><th>Why</th><th></th></tr></thead><tbody>${stale}</tbody></table></div>`:''}
 <h3>Prepare a pack</h3>${none?`<label>Client<select id="acceptPick"><option value="">Choose a client…</option>${none}</select></label><div class="actions"><button type="button" class="primary" id="acceptPickGo">Open</button></div>`:'<p class="muted">Every client has a pack.</p>'}`;
}
export function packHtml(s,{esc,shortDate}){
 const pk=s.pack,checks=(s.checks||[]).map(c=>`<li>${c.ok===true?'✔':c.ok===false?'✖':'•'} ${esc(c.label)}${c.ok===false?(c.blocking?' <b>(required before submitting)</b>':' <span class="muted">(shown to the reviewer)</span>'):''}</li>`).join('');
 const steps=(s.steps||[]).map(x=>`<tr><td>${esc(STEP_LABEL[x.step]||x.step)}</td><td>${esc(x.decision)}${x.dual_hat?' <span class="badge" title="The same person gave more than one step. Each is recorded separately.">dual-hat</span>':''}</td><td>${esc(x.by_name||'')} · ${esc(shortDate(x.at))}</td><td>${esc(x.note||'')}</td></tr>`).join('');
 const snap=pk?.snapshot||{},id=snap.identity||{},rk=snap.risk||{},ow=snap.owners||{};
 const head=pk?`<p><b>Version ${esc(pk.version)}</b> · ${esc(pk.status)}${s.stale?' · <b>STALE: the client information changed after this was submitted</b>':''}<br><span class="muted">Prepared by ${esc(pk.prepared_by_name||'')} · ${esc(shortDate(pk.prepared_at))}${pk.prepare_note?' · '+esc(pk.prepare_note):''}</span></p>
  <p class="muted">Approved against: ${esc(id.legal_structure||'')} · ${esc(id.legal_subtype||'')} · year end month ${esc(id.year_end_month??'')} · risk ${esc(rk.risk_rating||'')} · PEP status ${esc(rk.pep_status||'not recorded')} · ${esc(ow.count??0)} owner(s) · services ${esc((snap.services||[]).join(', ')||'none')}</p>`:'<p class="muted">No pack has been submitted for this client.</p>';
 let act='';
 const open=pk&&['Pending Manager','Pending MLRO','Pending Partner'].includes(pk.status)&&!s.stale;
 if(open&&s.can_decide){
  const mlro=s.next_step==='MLRO';
  act=`<h3>Your decision: ${esc(STEP_LABEL[s.next_step])}</h3>${s.sole_partner?'<p class="info">You are the firm’s only active Partner, so you may give each step. Each is recorded separately and labelled dual-hat.</p>':''}
  <label>Decision<select id="acceptDecision"><option>Approved</option><option>Returned</option>${mlro?'<option>Not applicable</option>':''}${s.next_step!=='Manager'?'<option>Declined</option>':''}</select></label>
  <label>Note (a reason is required to return, decline or mark not applicable)<textarea id="acceptNote" maxlength="2000"></textarea></label>
  ${mlro?'<p class="muted">Approve needs the client’s AML profile decided as Accept. If no statutory POCAMLA branch applies, choose Not applicable and give the reason.</p>':''}
  <div class="actions"><button type="button" class="primary" id="acceptDecide" data-pack="${esc(pk.pack_id)}">Record decision</button></div>`;
 }else if(open&&!s.can_decide)act=`<p class="info">Waiting for ${esc(STEP_LABEL[s.next_step]||'')}. You cannot give this step: you prepared the pack or gave an earlier step, or your role does not allow it.</p>`;
 const canSubmit=!pk||s.stale||['Returned','Declined','Accepted'].includes(pk.status);
 const submit=canSubmit?`<h3>${pk?'Submit a new version':'Submit for review'}</h3><label>Note for the reviewers (optional)<input id="acceptSubmitNote" maxlength="1000"></label><div class="actions"><button type="button" class="primary" id="acceptSubmit">Submit pack</button></div>`:'';
 return `<h3>${esc(s.company_name)}</h3>${head}<h3>Checks (worked out now)</h3><ul>${checks}</ul>${steps?`<h3>Decisions on this version</h3><div class="scroll"><table><thead><tr><th>Step</th><th>Decision</th><th>By</th><th>Note</th></tr></thead><tbody>${steps}</tbody></table></div>`:''}${act}${submit}`;
}
