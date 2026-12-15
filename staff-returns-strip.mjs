// Card 2 "Obligations and returns" on the client file Overview (client file step 5c, 11 Dec 2026).
// One row per registered monthly return with a 12-month strip (filed on time, filed late, not filed, not yet due, amended), the income tax
// returns with the last year filed and the next due date, the iTax obligations the client does not hold, and amended returns and KRA
// assessments beneath. Built from our own filing records; iTax does not mark nil returns, so the strip never says "nil".
export function createReturnsStripUI(ctx){
 const {esc,request,shortDate}=ctx;
 const when=v=>v?esc(shortDate?shortDate(v):String(v).slice(0,10)):'';
 const MONTH=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 const mon=k=>MONTH[Number(String(k).slice(5,7))-1]||k;
 const MARK={on_time:'✓',late:'L',not_filed:'✗',not_due:'·'};
 function cell(c,states){
  const tip=[`${mon(c.month)} ${c.month.slice(0,4)}: ${states[c.state]}`,c.filed_on?`filed ${c.filed_on}`:'',`due ${c.due_on}${c.due_confirmed?'':' (suggested)'}`,c.itax_reference?`iTax ${c.itax_reference}`:'',c.amended?`amended ${c.amended_on}`:''].filter(Boolean).join(' · ');
  return `<td class="strip-cell strip-${c.state}${c.amended?' strip-amended':''}" title="${esc(tip)}"><span aria-hidden="true">${MARK[c.state]}${c.amended?'*':''}</span><span class="sr-only">${esc(tip)}</span></td>`;
 }
 function html(x){
  const states=x.states||{};
  const head=`<tr><th>Return</th>${x.months.map(k=>`<th scope="col">${esc(mon(k))}</th>`).join('')}<th>Next due</th></tr>`;
  const rows=x.monthly.map(r=>`<tr><th scope="row">${esc(r.label)}</th>${r.cells.map(c=>cell(c,states)).join('')}<td>${when(r.next_due)}</td></tr>`).join('');
  const annual=x.annual.map(r=>`<li><b>${esc(r.label)}</b> · ${r.last_period_end?`last year filed: year to ${when(r.last_period_end)} (filed ${when(r.last_filed_on)}${r.itax_reference?`, iTax ${esc(r.itax_reference)}`:''})`:'no return recorded yet'} · next due ${when(r.next_due)}</li>`).join('');
  const legend=`<p class="muted strip-legend">✓ ${esc(states.on_time||'Filed on time')} · L ${esc(states.late||'Filed late')} · ✗ ${esc(states.not_filed||'Not filed')} · · ${esc(states.not_due||'Not yet due')} · * ${esc(states.amended||'Amended')}. From our filing records; a return filed outside the firm shows as not filed until it is recorded.</p>`;
  const changes=[...x.amendments.map(a=>`<li>Amended ${esc(a.label)} return for ${when(a.starts_on)} to ${when(a.ends_on)}, filed ${when(a.filed_on)}${a.itax_reference?` (iTax ${esc(a.itax_reference)})`:''}</li>`),
   ...x.assessments.map(a=>`<li>KRA ${esc(a.notice_type.toLowerCase())} on ${esc(a.tax_head)} for ${when(a.period_start)} to ${when(a.period_end)}, dated ${when(a.notice_date)} · ${esc(a.status)}${['Open','Responded'].includes(a.status)?` · deadline ${when(a.deadline_date)}`:''}</li>`)];
  const badges=[x.overdue?`<span class="badge bad">${esc(String(x.overdue))} not filed</span>`:'',x.open_assessments?`<span class="badge warn">${esc(String(x.open_assessments))} open KRA assessment${x.open_assessments===1?'':'s'}</span>`:''].join(' ');
  return `<section class="card section-space" id="clientReturnsCard"><div class="section-head"><h3>Obligations and returns</h3>${badges}</div>
   ${rows?`<div class="scroll"><table class="returns-strip"><thead>${head}</thead><tbody>${rows}</tbody></table></div>${legend}`:'<p class="muted">No monthly return (VAT, PAYE, TOT or MRI) is registered on the tax profile.</p>'}
   ${annual?`<ul>${annual}</ul>`:''}
   ${x.not_held.length?`<p><b>Not registered:</b> ${x.not_held.map(esc).join(', ')}.</p>`:''}
   ${changes.length?`<h4>Amended returns and KRA assessments</h4><ul>${changes.join('')}</ul>`:''}
   <p class="muted">Filing records, tax periods and KRA notices are in Tax &amp; Returns (Related: Tax periods).</p></section>`;
 }
 async function paint(host,cid){
  host.innerHTML='<p class="muted">Loading returns…</p>';
  try{host.innerHTML=html(await request({action:'client_returns_read',client_id:cid}));}
  catch(e){host.innerHTML=`<section class="card section-space" id="clientReturnsCard"><h3>Obligations and returns</h3><p class="info">${esc(e.message||'The returns could not be loaded.')}</p></section>`;}
 }
 return {paint,html};
}
