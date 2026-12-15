// Project tab "Client notes & access": living notes about the client and the status of the KRA portal logins.
// Optional and never a gate. No password is kept anywhere. Pure markup; the requests live in staff-workspace-v6.mjs.
export const SECTIONS=[
 ['business','What the business does and how it earns'],
 ['people','Who decides and who we deal with'],
 ['records','Where the records come from (eTIMS, bank, M-Pesa, payroll)'],
 ['risks','Known risks and past issues (KRA notices, late filing, cash-heavy)'],
 ['other','Anything unusual to remember'],
];
export const STATUSES=['Working','Not checked','Reset needed','Locked','Client holds it','Not applicable'];
export const HELD_BY=['Firm','Client','Both','Not known'];
const day=v=>v?String(v).slice(0,10):'';
const tone=r=>!r.recorded?'info':['Reset needed','Locked'].includes(r.status)||r.attention==='Check is due'?'missing':r.status==='Working'?'badge good':'info';

export function accessHtml(rows,{esc,canEdit}){
 const body=(rows||[]).map(r=>`<tr><td><b>${esc(r.portal)}</b></td>
  <td><span class="${tone(r)}">${esc(r.recorded?r.status:'Not recorded')}</span>${r.attention&&r.recorded?` <small class="missing">${esc(r.attention)}</small>`:''}</td>
  <td>${esc(r.recorded?r.held_by:'')}</td><td>${esc(day(r.checked_on))}</td><td>${esc(day(r.next_check_on))}</td>
  <td>${esc(r.note||'')}${r.recorded?`<br><small class="muted">${esc(r.recorded_by_name||'')} · ${esc(day(r.recorded_at))}</small>`:''}</td>
  <td>${canEdit?`<button type="button" data-v6="wn-access" data-portal="${esc(r.portal)}">${r.recorded?'Update status':'Record status'}</button>`:''}</td></tr>`).join('');
 return `<div class="scroll"><table><thead><tr><th>Portal</th><th>Status</th><th>Login held by</th><th>Last checked</th><th>Next check</th><th>Note</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`;
}
export function notesHtml(d,{esc,canEdit}){
 const cur=d.current;
 const nudge=d.review?.state==='due'?`<p class="info">These notes were last updated more than 12 months ago. Please read them through and update anything that has changed.</p>`:'';
 const secs=cur?SECTIONS.filter(([k])=>cur.sections?.[k]).map(([k,l])=>`<h4>${esc(l)}</h4><p style="white-space:pre-wrap">${esc(cur.sections[k])}</p>`).join(''):'<p class="muted">No notes yet. They are optional: add what would help the next person who works on this client.</p>';
 const meta=cur?`<p class="muted">Version ${esc(cur.version_no)} · ${esc(cur.recorded_by_name||'')} · ${esc(day(cur.recorded_at))}${cur.change_note?' · '+esc(cur.change_note):''}</p>`:'';
 const hist=(d.history||[]).length?`<details><summary>Earlier versions (${d.history.length})</summary>${d.history.map(h=>`<p class="muted">Version ${esc(h.version_no)} · ${esc(h.recorded_by_name||'')} · ${esc(day(h.recorded_at))}${h.change_note?' · '+esc(h.change_note):''}</p>`).join('')}</details>`:'';
 return `<section><h4>Client working notes</h4>${nudge}${secs}${meta}${canEdit?`<div class="actions"><button type="button" class="primary" data-v6="wn-edit">${cur?'Update notes':'Add notes'}</button></div>`:''}${hist}</section>`;
}
export function panelHtml(d,{esc,canEdit=true}){
 return `<div class="info"><b>Optional.</b> Nothing here blocks activation, scheduling or filing. Every update is kept as a new dated version. The approved Understanding the Client and the Permanent File are under the client's Set-up.</div>
 ${notesHtml(d,{esc,canEdit})}
 <section><h4>KRA portal access status</h4><p class="muted">Whether the login works, who holds it and when it was last checked. <b>Never type a password or code here.</b></p>${accessHtml(d.access,{esc,canEdit})}</section>`;
}
export function notesFormHtml(cur,{esc}){
 const s=cur?.sections||{};
 return SECTIONS.map(([k,l])=>`<label class="full">${esc(l)}<textarea name="${k}" rows="3" maxlength="2000">${esc(s[k]||'')}</textarea></label>`).join('')+`<label class="full">What changed (optional)<input name="change_note" maxlength="300"></label><p class="muted full">Never type a password or code here. Say where the login is held instead.</p>`;
}
