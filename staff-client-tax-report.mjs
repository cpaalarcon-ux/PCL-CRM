// One-page client tax report on the client's Reports tab: preview, create the PDF, confirm, then print, download, email or WhatsApp.
// The server owns every figure and rule. This file draws the page it returns and sends the clicks. Email and WhatsApp stay closed until a
// Manager or Partner has confirmed the report, and the server refuses the file for sending as well.
const defaultEsc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const day=v=>String(v||'').slice(0,10);
const btn=(esc,action,label,id='',cls='',off='')=>`<button type="button" data-ctr="${action}" data-id="${esc(id)}" ${cls?`class="${cls}"`:''} ${off?`disabled title="${esc(off)}"`:''}>${esc(label)}</button>`;

export function pageHtml(page,mark='',{esc=defaultEsc}={}){
 const sections=page.sections.map(s=>`<table class="ctr-table"><thead><tr><th scope="col"><span class="ctr-no">${esc(s.no)}</span>${esc(s.title)}</th>${s.heads.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
  <tbody>${s.rows.map(r=>`<tr${r.total?' class="ctr-total"':''}><th scope="row">${esc(r.label)}</th>${r.cells.map(c=>`<td${c.tone?` class="ctr-${c.tone}"`:''}>${esc(c.text)}</td>`).join('')}</tr>`).join('')}</tbody></table>`).join('');
 return `<div class="scroll"><article class="ctr-page" aria-label="Client tax report preview"><div class="ctr-head"><h3>${esc(page.title)}</h3><p><b>${esc(page.subtitle)}</b>${mark?` <strong class="ctr-mark">${esc(mark)}</strong>`:''}<span>${esc(page.firm)}</span></p>
  <dl>${page.facts.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><p class="ctr-unit">Amounts in KES</p></div>${sections}<div class="ctr-foot">${page.notes.map(n=>`<p>${esc(n)}</p>`).join('')}</div></article></div>`;
}
export function reportCardHtml(x,{esc=defaultEsc,canShare=false,canSend=true}={}){
 if(!x)return '<p class="muted">Preparing the one-page report…</p>';
 if(x.error)return `<p class="info">${esc(x.error)}</p>`;
 const c=x.current,wait=!c?'Create the report first.':x.send_needs_confirmation&&!c.confirmed?'A Manager or Partner confirms the report first.':'';
 const state=!c?'<span class="badge warn">Not created yet</span>':c.confirmed?`<span class="badge ${c.is_final===false?'warn':'good'}">${c.is_final===false?'Checked as provisional':'Confirmed'}</span> <small class="muted">${esc(c.confirmed_name||'')} · ${esc(day(c.confirmed_at))}</small>`:'<span class="badge warn">Waiting for a Manager or Partner</span>';
 const main=!c?(x.can_generate?btn(esc,'generate','Create report','','primary'):'<span class="muted">Staff who prepare reports create it.</span>')
  :!c.confirmed&&c.can_confirm&&c.needs_reason?'':!c.confirmed&&c.can_confirm?btn(esc,'confirm',x.provisional?'Check as provisional':'Confirm report',c.pack_id,'primary'):'';
 const outputs=c?btn(esc,'print','Print',c.pack_id)+btn(esc,'pdf','Download PDF',c.pack_id)+(canSend?btn(esc,'email','Email',c.pack_id,'',wait)+btn(esc,'whatsapp','WhatsApp',c.pack_id,'',wait)+(canShare?btn(esc,'share','Share PDF…',c.pack_id,'',wait):''):''):'';
 const earlier=x.register.filter(r=>r.pack_id!==c?.pack_id);
 return `<div class="section-head"><div><h4>One-page client tax report</h4><p>${c?`<b>${esc(c.reference)}</b> `:''}${state}${x.provisional?' <span class="badge warn">Provisional</span>':''}</p></div><div class="actions">${main}${outputs}</div></div>
  ${c&&!c.confirmed&&!c.can_confirm&&c.confirm_blocked?`<p class="muted">${esc(c.confirm_blocked)}</p>`:''}${c&&wait&&canSend?`<p class="muted">Email and WhatsApp open once a Manager or Partner confirms the report. Printed copies are marked Draft until then.</p>`:''}
  ${x.provisional_reasons.length?`<details class="section-space"${c&&!c.confirmed&&c.can_confirm?' open':''}><summary>Why it is provisional</summary><ul>${x.provisional_reasons.map(r=>`<li>${esc(r)}</li>`).join('')}</ul>${x.open_checks.length?`<p><b>Open checks (staff only)</b></p><ul>${x.open_checks.map(r=>`<li>${esc(r)}</li>`).join('')}</ul>`:''}</details>`:''}
  ${c&&!c.confirmed&&c.can_confirm&&c.needs_reason?`<form data-ctr-self="${esc(c.pack_id)}" class="info"><p>You prepared this report yourself. As the sole practitioner you may confirm it with a reason. It is recorded as a self-approval, not an independent review.</p><label>Reason (20+ characters)<textarea name="reason" required minlength="20" maxlength="2000" rows="2"></textarea></label><button class="primary">${x.provisional?'Check as provisional':'Confirm my own report'}</button></form>`:''}
  ${pageHtml(x.page,x.mark,{esc})}
  ${earlier.length?`<details class="section-space"><summary>Other reports this financial year (${earlier.length})</summary><div class="scroll"><table><thead><tr><th>Reference</th><th>Dates</th><th>Created</th><th>Confirmation</th></tr></thead><tbody>${earlier.map(r=>`<tr><td>${esc(r.reference)}</td><td>${esc(r.report_kind)}<small>${esc(day(r.window?.starts_on))} to ${esc(r.as_of)}</small></td><td>${esc(r.generated_name||'')}<small>${esc(day(r.generated_at))}</small></td><td>${r.confirmed?`<span class="badge ${r.is_final===false?'warn':'good'}">${r.is_final===false?'Checked as provisional':'Confirmed'}</span><small>${esc(r.confirmed_name||'')} · ${esc(day(r.confirmed_at))}</small>`:'<span class="badge">Not confirmed</span>'}</td></tr>`).join('')}</tbody></table></div></details>`:''}
  <details class="section-space"><summary>Look up a printed reference</summary><form class="filters" data-ctr-lookup><label>Reference<input name="reference" required maxlength="40" placeholder="CTR-P000000000X-20261031-01"></label><button type="submit">Look up</button></form><div data-ctr-found role="status"></div></details>`;
}
export function lookupHtml(r,{esc=defaultEsc}={}){
 const names={Confirmed:'Confirmed',TaxLeadConfirmed:'Confirmed',Signed:'Signed',Filed:'Filed'};
 return `<p><b>${esc(r.reference)}</b> as of ${esc(day(r.as_of))} · ${esc(r.pack_kind||'')} <span class="badge ${r.confirmed?'good':'warn'}">${r.confirmed?'Confirmed':'Not confirmed'}</span></p><p>Created by ${esc(r.generated_by_name||'')} (${esc(r.generated_by_staff_id||'')}) on ${esc(day(r.generated_at))}</p>
  <ul>${(r.events||[]).map(e=>`<li>${esc(names[e.event]||e.event)} by ${esc(e.by||'')} (${esc(e.staff_id||'')}) on ${esc(day(e.at))}</li>`).join('')}</ul><p class="muted"><small>Fingerprint ${esc(r.fingerprint)}. ${esc(r.note||'')}</small></p>`;
}

// outputs: {toBlob,print,download,share,canShare,send}. send(channel,record) opens the existing Email / WhatsApp form.
export function createClientTaxReportUI({request,esc=defaultEsc,outputs=null,confirmBox=text=>globalThis.confirm?.(text)===true}){
 let key='',params=null,data=null,busy=false,host=null;
 const draw=()=>{if(host)host.innerHTML=reportCardHtml(data,{esc,canShare:!!outputs?.canShare?.(),canSend:!!outputs?.send})+'<p class="error" data-ctr-error role="alert" hidden></p>';};
 const problem=e=>{const p=host?.querySelector('[data-ctr-error]');if(p){p.textContent=e?.message||'That did not work.';p.hidden=false;p.scrollIntoView?.({block:'nearest'});}};
 async function load(){
  const mine=key;
  try{const x=await request({action:'ledger_ctr_read',...params});if(mine===key)data=x;}catch(e){if(mine===key)data={error:e?.message||'The one-page report could not be loaded.'};}
  if(mine===key)draw();
 }
 // Called after every redraw of the Reports tab. The report is read again only when the client or the dates change.
 function mount(el,next){
  host=el;if(!el)return;
  if(!el.dataset.ctrBound){el.dataset.ctrBound='1';el.addEventListener('click',onClick);el.addEventListener('submit',onSubmit);}
  const k=JSON.stringify(next);if(k!==key){key=k;params=next;data=null;draw();void load();}else draw();
 }
 async function onClick(e){
  const b=e.target.closest?.('[data-ctr]');if(!b||b.disabled||busy)return;
  busy=true;b.disabled=true;const id=b.dataset.id,action=b.dataset.ctr;
  try{
   if(action==='generate'){await request({action:'ledger_ctr_generate',...params});await load();}
   else if(action==='confirm'){
    const provisional=!!data?.provisional;
    if(confirmBox(provisional?'This report is provisional. It can be sent to the client, but every copy stays marked PROVISIONAL and it is not a final report. Continue?':'Confirm these tax figures? The report can then be sent to the client.')){await request({action:'ledger_ctr_confirm',project_id:params.project_id,period_id:params.period_id,pack_id:id,...(provisional?{as_provisional:true}:{})});await load();}
   }else{
    const sending=['email','whatsapp','share'].includes(action);
    const file=await request({action:sending?'ledger_ctr_send':'ledger_ctr_file',project_id:params.project_id,period_id:params.period_id,pack_id:id}),pdf=outputs.toBlob(file);
    if(action==='print')outputs.print(pdf.blob);else if(action==='pdf')outputs.download(pdf.blob,pdf.fileName);
    else{const facts=Object.fromEntries(data.page.facts),record={client_id:data.client_id,firm_id:data.firm_id,project_id:data.project_id,label:'tax report',number:file.reference,warn:'',messageKind:'taxreport',
      text:{number:file.reference,clientName:data.page.title,firmName:data.page.firm,period:facts['Period covered'],provisional:file.provisional},pdf:async()=>pdf};
     if(action==='share')await outputs.share(record,pdf);else await outputs.send(action==='email'?'Email':'WhatsApp',record);}
   }
  }catch(error){if(b.isConnected)b.disabled=false;problem(error);}
  finally{busy=false;if(b.isConnected)b.disabled=false;}
 }
 async function onSubmit(e){
  const own=e.target.closest?.('[data-ctr-self]');
  if(own){e.preventDefault();if(busy)return;busy=true;try{await request({action:'ledger_ctr_confirm',project_id:params.project_id,period_id:params.period_id,pack_id:own.dataset.ctrSelf,self_approval_reason:own.elements.reason.value,...(data?.provisional?{as_provisional:true}:{})});await load();}catch(error){problem(error);}finally{busy=false;}return;}
  const f=e.target.closest?.('[data-ctr-lookup]');if(!f)return;e.preventDefault();const out=host.querySelector('[data-ctr-found]');
  try{out.innerHTML=lookupHtml(await request({action:'ledger_ctr_lookup',project_id:params.project_id,period_id:params.period_id,reference:f.elements.reference.value}),{esc});}catch(error){out.innerHTML=`<p class="info">${esc(error?.message||'Report reference not found.')}</p>`;}
 }
 return {mount,refresh:()=>{key='';data=null;}};
}
