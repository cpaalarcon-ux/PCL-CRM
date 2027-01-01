// Year close and next-year opening screen. Shows the closing position, the draft Year close journal and how the next year's opening compares.
export function yearCloseBody(x,h){
 const {esc,money,table,btn,leader}=h;
 if(!x)return '<h3>Year close</h3><p class="muted">Loading…</p>';
 if(x.error)return `<h3>Year close</h3><p class="error" role="alert">${esc(x.error)}</p>`;
 const c=x.close,o=x.opening_proposal,v=x.variance,j=c.journal;
 let closeBox;
 if(c.posted)closeBox=`<p class="info"><b>Year close posted.</b> Profit and loss accounts for the year to ${esc(x.ends_on)} are closed to ${esc(x.target?.label||'equity')}.</p>${btn('journal','Open the posted journal',j.journal_id)}`;
 else if(j)closeBox=`<p class="info"><b>Year close ${esc(String(j.status).toLowerCase())}.</b> A different Manager or Partner reviews and posts it from the entry register.</p>${btn('journal','Open the draft',j.journal_id)}`;
 else if(c.blockers.length)closeBox=`<p class="error" role="alert"><b>Not ready to close.</b></p><ul>${c.blockers.map(b=>`<li>${esc(b)}</li>`).join('')}</ul>`;
 else if(!c.ok)closeBox=`<p class="info">${esc(c.reason)}</p>`;
 else closeBox=`<p>Net ${c.profit>=0?'profit':'loss'} for the year: <b>${money(Math.abs(c.profit))}</b>, closed to ${esc(x.target.label)} (${esc(x.target.code)}).</p>${table(['Account','Debit','Credit'],c.lines.map(l=>[esc(l.account_code+(l.source_name?' '+l.source_name:'')),l.debit?money(l.debit):'',l.credit?money(l.credit):'']))}${leader?btn('yc-prepare','Prepare the year close draft'):'<p class="muted">A Manager or Partner prepares the year close.</p>'}`;
 let vBox;
 if(!o.ok)vBox=`<p class="info">${esc(o.reason)}</p>`;
 else{
  const tone=v.state==='Agrees'?'info':v.state==='Differs'?'error':'info';
  vBox=`<p class="${tone}" role="status"><b>${esc(v.state)}.</b> ${esc(v.detail)}</p>`
   +(v.rows?.length?table(['Account','Proposed','Loaded','Difference'],v.rows.map(d=>[esc(d.account_code+(d.name?' '+d.name:'')),money(d.proposed),money(d.loaded),`<b>${money(d.difference)}</b>`]))+'<p class="muted">The loaded opening is never overwritten here. Correct it through the opening trial balance, or confirm the difference with the client.</p>':'')
   +(o.lines.length?'<h4>Proposed opening for the next year</h4>'+table(['Account','Debit','Credit'],o.lines.map(l=>[esc(l.account_code+(l.source_name?' '+l.source_name:'')),l.debit?money(l.debit):'',l.credit?money(l.credit):'']))+(o.balanced?'':`<p class="error" role="alert">The closing position does not balance (difference ${money(o.difference)}).</p>`):'');
 }
 return `<h3>Year close</h3><p class="muted">${esc(x.starts_on)} to ${esc(x.ends_on)} · ${esc(x.entity_type||'')}</p>${closeBox}<h3>Next year's opening</h3>${o.next_period?`<p class="muted">Next year ${esc(o.next_period.starts_on)} to ${esc(o.next_period.ends_on)}.</p>`:''}${vBox}`;
}
// Closing the year through its six gates (1 Jan 2027). The server works the gates out again at every step; this only shows them.
const KIND={done:['Done',''],na:['Not needed',''],approve:['To approve','warn'],work:['To finish','warn'],none:['Nothing recorded','warn']};
const openChecks=x=>x.gates.flatMap(g=>g.checks.filter(c=>!['done','na'].includes(c.kind)));
export const claimChecks=x=>openChecks(x).filter(c=>c.can_claim);
export function yearGatesBody(x,h){
 const {esc,money,table,btn}=h;
 if(!x)return '<h3>Close the year</h3><p class="muted">Loading the closing checks…</p>';
 if(x.error)return `<h3>Close the year</h3><p class="error" role="alert">${esc(x.error)}</p>`;
 const live=x.closures.find(c=>['Submitted','Approved'].includes(c.status)),last=x.closures[0],left=openChecks(x),claim=claimChecks(x),p=x.previous,n=x.next?.opening;
 const state=live?.status==='Approved'?`<p class="info"><b>Year closed.</b> Approved by ${esc(live.reviewed_name||'')}. Version ${live.version}. Nothing more can be posted in this year.</p>`
  :live?`<p class="info"><b>Waiting for approval.</b> Asked by ${esc(live.prepared_name||'')}: ${esc(live.note)}${x.needs_partner?' A Partner decides, because a check was marked as not applicable.':' A different Manager or Partner decides.'}</p>`
  :left.length?`<p class="info"><b>${left.length} ${left.length===1?'check is':'checks are'} still open.</b>${x.can.ask?' The year can be closed only with a reason why each of them does not apply, and then a Partner approves.':''}</p>`:'<p class="info"><b>Every check is met.</b> The year can be closed.</p>';
 const back=!live&&last?.status==='Returned'?`<p class="error" role="alert"><b>Returned by ${esc(last.reviewed_name||'')}.</b> ${esc(last.review_note||'')}</p>`:!live&&last?.status==='Reopened'?`<p class="info"><b>Reopened by ${esc(last.reopened_name||'')}.</b> ${esc(last.reopen_reason||'')}</p>`:'';
 const actions=[x.can.ask&&btn('yg-submit','Ask to close the year'),x.can.decide&&btn('yg-review','Approve or return'),x.can.withdraw&&btn('yg-withdraw','Withdraw the request'),x.can.reopen&&btn('yg-reopen','Reopen the year'),btn('yg-export','Download the closing pack')].filter(Boolean).join(' ');
 const gates=x.gates.map(g=>`<details class="card"${g.met?'':' open'}><summary><b>${g.no}. ${esc(g.label)}</b> <span class="badge${g.met?'':' warn'}">${g.met?'Met':g.checks.filter(c=>!['done','na'].includes(c.kind)).length+' open'}</span></summary>${table(['Check','State','Detail'],g.checks.map(c=>[esc(c.label),`<span class="badge ${KIND[c.kind][1]}">${KIND[c.kind][0]}</span>`,esc(c.detail||'')]))}</details>`).join('');
 const diff=(c,own)=>c?.state!=='Differs'?'':`<p class="error" role="alert"><b>The opening balances ${own?'of this year':`from ${esc(x.next.starts_on)}`} do not agree with the approved closing before them.</b></p>${table(['Account','Closing','Opening','Difference'],c.rows.map(r=>[esc(r.account_code),money(r.closing),money(r.opening),`<b>${money(r.difference)}</b>`]))}${c.waiting?'<p class="muted">An adjustment is waiting in the entry register.</p>':own&&h.leader&&c.opening==='Posted'&&x.status==='Open'?btn('yg-adjust','Prepare an adjustment draft'):own?'':'<p class="muted">Open the next year to prepare the adjustment.</p>'}`;
 const before=p&&!p.closed?`<p class="info">The year to ${esc(p.ends_on)} is not closed yet. Opening balances carried from it can be prepared now, but are posted only after it is closed.</p>`:'';
 return `<h3>Close the year</h3><p class="muted">${esc(x.starts_on)} to ${esc(x.ends_on)}</p>${state}${back}<div class="actions">${actions}</div>${before}${diff(p,true)}${diff(n,false)}${gates}`;
}
