// The Pack tab of a client month (screen): the 14 sections with their state and reason, and the one decision that covers them all. The server works out every state (month-pack-actions.ts).
const TONE={Ready:'ok','Not ready':'bad','Not applicable':'none'};
const money=n=>n==null?'':Number(n).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const OPEN={vat:['vat','Open'],purchases:['vat','Open'],journals:['journals','Open'],changes:['journals','Open'],sales:['journals','Open']};
export function packPane(r,esc){
 if(!r)return '<p class="muted" role="status">Loading…</p>';
 const c=r.close,n=r.count,left=n.not_ready;
 const row=s=>`<tr><td><b>${esc(s.label)}</b></td><td><span class="mw-state ${TONE[s.state]}">${esc(s.state)}</span></td><td>${esc(s.reason)}${s.figures.filter(f=>f[1]!=null||f[2]).map(f=>`<small>${esc(f[0])}: ${f[1]==null?esc(f[2]):money(f[1])}</small>`).join('')}</td><td>${OPEN[s.key]?`<button type="button" data-mj-tab="${OPEN[s.key][0]}" aria-label="Open ${esc(s.label)}">${OPEN[s.key][1]}</button>`:''}</td></tr>`;
 const said=!r.opened?'This month is not opened in Monthly work, so the pack cannot be approved yet.':!c?'This month was opened before month-end closes began.':r.filed?'The return is filed, so this month is locked.':
  ({Open:'The preparer has not submitted the pack yet.',Submitted:'Submitted by the preparer.',Checked:'Checked by the Supervisor. A Manager or Partner approves it.',Returned:'Returned: '+(c.return_note||''),Reopened:'Reopened for late work.',Closed:'Approved.','Changed after close':'The approval ended, because the records changed after it. The preparer submits the pack again.'})[c.status]||c.status;
 const form=c?.can?`<form class="mj-decide" data-mj-pack><label>${c.needs_reason?'Your reason for approving without the usual check (at least 20 characters)':'Your note'}<textarea name="note" rows="2" maxlength="2000"${c.needs_reason?' data-needs-reason':''}></textarea></label>${left?`<p class="page-alert wait" role="status">${left} section${left===1?' is':'s are'} not ready.</p>`:''}<div class="actions"><button type="submit" class="primary" value="yes">${c.can==='check'?'Mark the pack as checked':'Approve the whole pack'}</button><button type="submit" value="no">Return to the preparer</button></div></form>`:'';
 return `<p><strong>${n.ready} ready, ${left} not ready</strong>${n.not_applicable?`, ${n.not_applicable} not applicable`:''}. ${esc(said)}</p>
  <div class="scroll mw-weeks"><table><thead><tr><th>Section</th><th>State</th><th>Why</th><th></th></tr></thead><tbody>${r.sections.map(row).join('')}</tbody></table></div>
  ${c&&!r.filed&&c.outstanding?.length&&c.status!=='Closed'?`<p class="page-alert wait" role="status">The month-end close still stops on: ${esc(c.outstanding.join('; '))}.</p>`:''}${form}`;
}
