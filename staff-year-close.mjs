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
