// Weekly eTIMS update (screen). Opened from a client's week or month-end close: upload the export, see what Nexus already has, decide the matches, download a
// template with only the missing invoices, fill the two codes and upload it through the normal purchase upload. The server and the database hold every rule.
const PORTAL='https://etims.kra.go.ke';
const money=n=>n==null?'':Number(n).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const day=v=>v?`${Number(String(v).slice(8,10))} ${MONTHS[Number(String(v).slice(5,7))-1]} ${String(v).slice(0,4)}`:'';
const count=(n,w)=>`${n} ${w}${Number(n)===1?'':'s'}`;
const time=v=>new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'}).format(new Date(v));
const EVENTS={RAW_ETIMS_UPLOADED:'eTIMS export uploaded',COVERAGE_COMPARED:'Compared with Nexus',DUPLICATE_FLAGGED:'Matches flagged',DUPLICATE_IGNORED:'Match ignored',DUPLICATE_CORRECTION_REQUESTED:'Correction requested',DUPLICATE_CORRECTED:'Correction approved',DUPLICATE_DELETED:'Earlier line deleted',DUPLICATE_KEEP_REQUESTED:'Asked to keep both lines',DUPLICATE_KEPT:'Both lines kept',DUPLICATE_REFUSED:'Request refused',UNUPDATED_TEMPLATE_DOWNLOADED:'Template downloaded',FILLED_TEMPLATE_UPLOADED:'Filled template uploaded'};
const STATE={Open:'Not posted',Reviewed:'VAT already reviewed','Week confirmed':'In a confirmed week','In a journal':'In a journal, not posted','Return submitted':'Return submitted or filed','Used elsewhere':'Used by another record'};
const CHANGEABLE=['Open','Reviewed','Week confirmed'];
// What staff may do with one match. The server checks it again.
export function choicesFor(x){
 if(x.status==='OTHER_CLIENT'||x.decision)return [];
 const state=x.recorded?.state,list=[['Ignore','Ignore: it is the same invoice, keep what Nexus has']];
 if(CHANGEABLE.includes(state))list.push(['Correct','Correct: replace the earlier line with this one (a reviewer approves)']);
 if(state==='Open')list.push(['Delete earlier','Delete the earlier line: it was entered in error']);
 list.push(['Not a duplicate',x.status==='SAME_NUMBER'?'Not a duplicate: a different supplier used the same number':'Not a duplicate: keep both lines (a reviewer approves)']);
 return list;
}
// One sentence in plain words: which weeks are confirmed, what the file covers and what will be added.
export function coverageLine(c){
 const cleared=c.weeks.filter(w=>w.status==='Cleared').map(w=>w.label.replace('Week ','')),covered=c.weeks.filter(w=>w.in_file).map(w=>w.label);
 return `${cleared.length?`Week${cleared.length===1?'':'s'} ${cleared.join(', ').replace(/, (\d)$/,' and $1')} already confirmed. `:''}This file runs from ${day(c.file_from)} to ${day(c.file_to)}${covered.length?` and covers ${covered.join(', ').replace(/, ([^,]+)$/,' and $1')}`:''}. ${c.to_import.lines?`${count(c.to_import.lines,'line')} not in Nexus yet will be added.`:'Nexus already has every line up to the end of this week.'}`;
}
export function createEtimsWeekUI(ctx){
 const {esc,modal,request,notice,importWorkbook,openMonth=null,document:doc=globalThis.document}=ctx;
 let st={};
 const el=()=>doc.querySelector('#etimsWeek');
 const coverageBlock=(r)=>{const c=r.coverage,n=c.counts;return `<p id="ewSummary" role="status"><strong>${esc(coverageLine(c))}</strong></p>${r.wrong_client?'<p class="page-alert bad" role="alert">Most of these invoices are already recorded elsewhere in Nexus. Check that this export belongs to this client before you go on.</p>':''}
  <div class="scroll"><table><thead><tr><th>Week</th><th>Status</th><th>Lines in the file</th><th>Already in Nexus</th><th>Not in Nexus</th></tr></thead><tbody>${c.weeks.map(w=>`<tr><td>${esc(w.label)}<small>${esc(day(w.start))} to ${esc(day(w.end))}</small></td><td>${esc(w.status)}</td><td>${w.in_file}</td><td>${w.recorded}</td><td>${w.missing}</td></tr>`).join('')}</tbody></table></div>
  <ul>${[[n.NEW,'new in this week'],[n.LATE,'from an earlier week of this month that reached eTIMS late; added now'],[n.EXISTING,'already in Nexus; left out'],[n.IGNORED,'already decided as the same invoice; left out'],[n.REPEATED,'repeated in the file; counted once'],[n.LATER,'dated after this week; they come in with the next week'],[n.EARLIER_MONTH,'dated before this month; left out unless you tick the box in step 4'],[n.CHANGED+n.SAME_NUMBER+n.OTHER_CLIENT,'to decide below; left out until decided'],[n.PROBLEM,'that cannot be read; listed below']].filter(([k])=>k).map(([k,t])=>`<li>${count(k,'line')} ${esc(t)}.</li>`).join('')}</ul>
  <p>To be added: net KES ${money(c.to_import.net)}, VAT KES ${money(c.to_import.vat)}.</p>`;};
 const heldRow=x=>{const list=choicesFor(x),old=x.recorded;
  return `<tr data-ew-line="${x.index}"><td><b>${esc(x.invoice)}</b><small>${esc(x.party)} · ${esc(x.pin)}</small></td><td>${esc(day(x.date))}<small>net ${money(x.net)}, VAT ${money(x.vat)}</small></td><td>${old?`${esc(day(old.date))}<small>net ${money(old.net)}, VAT ${old.vat==null?'not known':money(old.vat)}, ${esc(old.rate)}${old.party?' · '+esc(old.party):''}</small><small>${esc(STATE[old.state]||old.state||'')}</small>`:'Not shown'}</td><td>${esc(String(x.reason).replace(/\d{4}-\d\d-\d\d/g,day))}${old?.state==='Posted'?'<small>The earlier line is posted. To correct it, reverse its journal first.</small>':''}</td><td>${x.decision?`Waiting for a reviewer: ${esc(x.decision.decision)}<small>${esc(x.decision.reason)}</small>`:list.length?`<form data-ew-decide="${x.index}"><label>Decision<select name="decision" required><option value="">Choose…</option>${list.map(([v,l])=>`<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></label><label>Reason<input name="reason" minlength="10" maxlength="1000" required></label><button type="submit">Save</button></form>`:'Held for a Manager'}</td></tr>`;};
 const heldBlock=r=>`${r.held.length?`<div class="scroll"><table><thead><tr><th>Invoice</th><th>In this file</th><th>In Nexus</th><th>Why it is held</th><th>Decision</th></tr></thead><tbody>${r.held.map(heldRow).join('')}</tbody></table></div>${r.held_total>r.held.length?`<p>Showing the first ${r.held.length} of ${r.held_total}.</p>`:''}`:'<p>No matches need a decision.</p>'}${r.problems.length?`<details open><summary>${count(r.coverage.counts.PROBLEM,'line')} not read</summary><ul>${r.problems.map(x=>`<li>Row ${x.source_row}${x.invoice?' · '+esc(x.invoice):''}${x.party?' · '+esc(x.party):''}: ${esc(x.reason)}</li>`).join('')}</ul></details>`:''}`;
 const choiceBlock=r=>{const list=r.suppliers.filter(s=>s.open||st.early),known=list.filter(s=>s.last&&!st.choices[s.pin]);return `${r.coverage.counts.EARLIER_MONTH?`<label><input type="checkbox" id="ewEarlier"${st.early?' checked':''}> Also add ${count(r.coverage.counts.EARLIER_MONTH,'line')} dated before this month. Their VAT is claimed in this month.</label>`:''}
  ${list.length?`<p>eTIMS shows no VAT for these suppliers but does not say whether the supply is zero-rated or exempt. Choose for each one.</p>${known.length?`<p><button type="button" id="ewLast">Use the category last recorded for ${count(known.length,'supplier')}</button></p>`:''}<div class="scroll"><table><thead><tr><th>Supplier</th><th>Lines</th><th>Net KES</th><th>Category</th></tr></thead><tbody>${list.map(s=>`<tr><td>${esc(s.party)}<small>${esc(s.pin)}${s.last?` · last recorded as ${esc(s.last)}`:''}</small></td><td>${s.lines}</td><td>${money(s.net)}</td><td><select data-ew-rate="${esc(s.pin)}" aria-label="${esc('VAT category for '+s.party)}"><option value="">Choose…</option>${['0%','Exempt'].map(v=>`<option${st.choices[s.pin]===v?' selected':''}>${v}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>`:''}<button type="button" class="primary" id="ewTemplate">Download the template</button>`;};
 const waitingBlock=w=>!w.waiting.length?'':`<section><h3>Waiting for a reviewer</h3><div class="scroll"><table><thead><tr><th>Invoice</th><th>In the file</th><th>In Nexus</th><th>Request</th><th></th></tr></thead><tbody>${w.waiting.map(x=>`<tr><td><b>${esc(x.line.invoice)}</b><small>${esc(x.line.party)}</small></td><td>${esc(day(x.line.date))}<small>net ${money(x.line.net)}, VAT ${money(x.line.vat)}</small></td><td>${esc(day(x.recorded.date))}<small>net ${money(x.recorded.net)}, VAT ${money(x.recorded.vat)}</small></td><td>${esc(x.decision==='Correct'?'Replace the earlier line':'Keep both lines')}<small>${esc(x.reason)}</small><small>${esc(x.decided_by_name)}, ${esc(time(x.decided_at))}</small></td><td>${w.reviewer&&(!x.mine||w.alone)?`<form data-ew-review="${esc(x.decision_id)}"><label>Note${x.mine?' (why you are approving your own request)':' (needed to refuse)'}<input name="note" maxlength="1000"></label><button type="submit" class="primary" value="yes">Approve</button> <button type="submit" value="no">Refuse</button></form>`:'A different Supervisor, Manager or Partner decides this.'}</td></tr>`).join('')}</tbody></table></div></section>`;
 const historyBlock=w=>!w.events.length?'':`<details><summary>History</summary><ul>${w.events.map(e=>`<li>${esc(time(e.at))} · ${esc(e.actor)} · ${esc(EVENTS[e.event]||e.event)}${e.details?.invoice?' · '+esc(e.details.invoice):''}${e.details?.lines?` · ${count(e.details.lines,'line')}`:''}${e.reason?`<small>${esc(e.reason)}</small>`:''}</li>`).join('')}</ul></details>`;
 function html(){
  const w=st.read,r=st.result,name=w.kind==='Week'?`Week ${w.week_no}`:'Month-end close';
  const steps=!w.open?`<p class="page-alert wait" role="status">${esc(w.why||'This week is closed.')}</p>`:`<ol class="ew-steps">
   <li><h3>Open the eTIMS portal</h3><p>Sign in as ${esc(w.client_name)} and download the purchases export for the month to date. Do not open it in Excel before uploading.</p><a class="button" href="${PORTAL}" target="_blank" rel="noopener noreferrer">Open eTIMS portal</a></li>
   <li><h3>Upload the eTIMS export</h3><form id="ewRaw"><label>Export from eTIMS or iTax (CSV, Excel or ZIP)<input type="file" name="file" accept=".csv,.xlsx,.zip"${w.run?'':' required'}></label>${w.run?`<p>Last uploaded: ${esc(w.run.file_name)}, ${esc(time(w.run.uploaded_at))}. Leave the box empty to compare it again.</p>`:''}<label><input type="checkbox" name="mine" required${st.confirmed?' checked':''}> This export belongs to ${esc(w.client_name)}${w.client_pin?`, PIN ${esc(w.client_pin)}`:''}. The file does not name the buyer.</label><button type="submit" class="primary">Compare with Nexus</button></form></li>
   <li><h3>Review coverage and matches</h3>${r?coverageBlock(r)+heldBlock(r):'<p class="muted">Upload the export first.</p>'}</li>
   <li><h3>Download the template</h3>${r?r.coverage.to_import.lines||r.coverage.counts.EARLIER_MONTH?choiceBlock(r):'<p>There is nothing to add.</p>':'<p class="muted">Upload the export first.</p>'}</li>
   <li><h3>Fill the Routing and T.B codes</h3><p>Fill the yellow cells in the Excel file and correct the description where it helps. Leave the other columns as they are.</p></li>
   <li><h3>Upload the filled template</h3>${w.run?`<form id="ewFilled"><label>Filled template (Excel)<input type="file" name="file" accept=".xlsx" required></label><button type="submit" class="primary">Upload and check</button></form><p>The normal purchase check opens next. Mapping, review and posting stay as they are.</p>`:'<p class="muted">Upload the export first.</p>'}</li></ol>`;
  return `<div id="etimsWeek"><p><b>${esc(w.client_name)}</b> · ${esc(name)} · ${esc(day(w.starts))} to ${esc(day(w.ends))}</p><p class="muted">Purchases, expenses and assets only. Sales are entered as category totals.</p>${steps}${waitingBlock(w)}${historyBlock(w)}${openMonth?'<p><button type="button" id="ewBack">Back to Monthly work</button></p>':''}</div>`;
 }
 function paint(){modal('eTIMS update',html(),null,null,{refreshWorkspace:false});wire();}
 async function refresh(){st.read=await request({action:'etims_week_read',task_id:st.task});paint();}
 // One request at a time: the pressed button stays off until the answer is in, and an answer for a screen that was left is dropped.
 async function busy(button,label,fn){
  if(st.busy)return;st.busy=true;const text=button?.textContent,mine=st,host=el();if(button){button.disabled=true;button.textContent=label;}
  try{await fn(()=>st===mine&&el()===host);}catch(e){if(st===mine)notice(e.message||'That could not be done.',true);}
  finally{mine.busy=false;if(button?.isConnected){button.disabled=false;button.textContent=text;}}
 }
 const send=async(file)=>{const w=st.read,f=new FormData();for(const [k,v] of Object.entries({client_id:w.client_id,firm_id:w.firm_id,project_id:w.project_id,task_id:w.task_id,category:'Import Sources',import_purpose:'General'}))f.set(k,v);f.set('file',file);return (await request(f,{file:true})).document_id;};
 function save(x){const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(x.base64),c=>c.charCodeAt(0))],{type:x.mime_type})),a=doc.createElement('a');a.href=url;a.download=x.file_name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function wire(){
  const h=el();if(!h)return;const q=s=>h.querySelector(s),each=(s,fn)=>h.querySelectorAll(s).forEach(fn);
  if(q('#ewBack'))q('#ewBack').onclick=()=>void openMonth(st.read.project_id);
  if(q('#ewRaw'))q('#ewRaw').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),file=f.get('file'),task=st.task;void busy(e.target.querySelector('button'),'Comparing…',async here=>{
   const id=file&&file.size?await send(file):st.read.run?.document_id;if(!id)throw Error('Choose the export first.');
   const result=await request({action:'etims_week_check',task_id:task,document_id:id,confirmed_client_id:f.has('mine')?st.read.client_id:null});if(!here())return;
   st.result=result;st.confirmed=true;await refresh();notice('Compared with Nexus. Nothing was added yet.');});};
  each('[data-ew-decide]',form=>form.onsubmit=e=>{e.preventDefault();const f=new FormData(form),x=st.result.held.find(l=>l.index===Number(form.dataset.ewDecide));void busy(form.querySelector('button'),'Saving…',async here=>{
   const result=await request({action:'etims_week_resolve',task_id:st.task,document_id:st.result.document_id,index:x.index,row_id:x.recorded.row_id,decision:f.get('decision'),reason:f.get('reason')});if(!here())return;
   st.result=result;await refresh();notice(result.decided==='Waiting'?'Sent to a reviewer. The line stays out until it is approved.':'Saved.');});});
  each('[data-ew-review]',form=>form.onsubmit=e=>{e.preventDefault();const approve=e.submitter?.value==='yes';void busy(e.submitter,'Saving…',async here=>{
   await request({action:'etims_week_approve',decision_id:form.dataset.ewReview,approve,note:new FormData(form).get('note')});if(!here())return;
   st.result=null;await refresh();notice(approve?'Approved. Compare the file again to refresh the list.':'Refused. The recorded line stays as it is.');});});
  each('[data-ew-rate]',s=>s.onchange=()=>{st.choices[s.dataset.ewRate]=s.value;});
  if(q('#ewEarlier'))q('#ewEarlier').onchange=e=>{st.early=e.target.checked;paint();};
  if(q('#ewLast'))q('#ewLast').onclick=()=>{for(const s of st.result.suppliers)if(s.last&&!st.choices[s.pin])st.choices[s.pin]=s.last;paint();};
  if(q('#ewTemplate'))q('#ewTemplate').onclick=e=>void busy(e.target,'Preparing…',async here=>{
   const x=await request({action:'etims_week_template',task_id:st.task,document_id:st.result.document_id,choices:Object.fromEntries(Object.entries(st.choices).filter(([,v])=>v)),include_earlier:!!st.early});if(!here())return;
   save(x);notice(`${count(x.lines,'line')} in the template. Fill the yellow Routing and T.B code cells, then upload it here.`);});
  if(q('#ewFilled'))q('#ewFilled').onsubmit=e=>{e.preventDefault();const file=new FormData(e.target).get('file');void busy(e.target.querySelector('button'),'Uploading…',async here=>{
   const w=st.read,id=await send(file);await request({action:'etims_week_filled',run_id:w.run.run_id,document_id:id});if(!here())return;
   await importWorkbook(id,{selected_dataset:'Purchases',...(w.kind==='Week'?{period_kind:'Week',week_start:w.starts}:{period_kind:'Month',reporting_month:w.starts.slice(0,7)})});});};
 }
 return {open:async task=>{st={task,choices:{},result:null,early:false};const mine=st,read=await request({action:'etims_week_read',task_id:task});if(st!==mine)return;st.read=read;paint();},_test:{html,set:x=>{st={choices:{},...x};}}};
}
