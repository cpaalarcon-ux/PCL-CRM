// Onboarding run screen. Pure markup; the read is client_setup_onboarding_run and nothing on this screen changes a record.
export function runHtml(r,{esc,open=''}){
 const stages=r.stages||[],counts=r.counts||{},active=counts.DONE||0;
 const waiting=stages.filter(s=>s.key!=='DONE'&&counts[s.key]>0);
 const rows=waiting.map(s=>{
  const n=counts[s.key],names=(r.rows||[]).filter(row=>row.stage===s.key);
  const button=s.action?`<button type="button" data-run-go="${esc(s.action)}" data-run-op="${esc(s.op||'')}" data-run-stage="${esc(s.key)}" aria-label="${esc(s.label)}">Open</button>`:'';
  const clients=`<details${open===s.key?' open':''}><summary>${esc(n)} client${n===1?'':'s'}</summary><div class="scroll"><ul class="client-run-list">${names.slice(0,200).map(x=>`<li>${x.client_id?`<button type="button" class="link" data-run-client="${esc(x.client_id)}">${esc(x.company_name)}</button>`:esc(x.company_name)}</li>`).join('')}</ul>${names.length>200?`<p class="muted">Showing 200 of ${esc(names.length)}. Use the client register to find the rest.</p>`:''}</div></details>`;
  return `<tr><td><b>${esc(s.label)}</b><div class="muted">${esc(s.help)}</div></td><td>${clients}</td><td>${button}</td></tr>`;
 }).join('');
 const total=r.total||0;
 return `<p class="muted">${esc(total-active)} waiting · ${esc(active)} active</p>
 ${rows?`<div class="scroll"><table><thead><tr><th scope="col">Next step</th><th scope="col">Clients</th><th scope="col">Action</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="info">No clients are waiting for a set-up step.</p>'}`;
}
// The one main button, at the top right of the page. The rest is in the More menu beside it.
export function runActions(r){
 const counts=r.counts||{},ready=counts.SEND>0||counts.CHART_PREPARE>0;
 return {primaryHtml:ready?'<button type="button" class="primary" data-run-go="bulk-setup" data-run-op="ONBOARD_RUN">Prepare next steps</button>':'',moreHtml:'<button type="button" data-run-go="acceptance">Acceptance packs</button>'};
}
