// iTax check cards on the client file Overview (client file step 5b, 11 Dec 2026): Card 3 "KRA account" and Card 4 "TCC and notices".
// Staff read the client's iTax account and record what they saw. Evidence is the iTax reference OR an attached PDF; the PDF is never
// mandatory. A check is never changed; a correction is a new check. The ERP never logs in to iTax and never files.
// The server and the database enforce every rule again; this file only shows what they allow.
export function createItaxCheckUI(ctx){
 const {esc,field,select,form,modal,request,notice,shortDate}=ctx;
 const state={cid:null,host:null,data:null};
 const kes=v=>v==null?'':new Intl.NumberFormat('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v));
 const when=v=>v?esc(shortDate?shortDate(v):String(v).slice(0,10)):'';
 const evidence=c=>[c.evidence_reference?`iTax reference ${esc(c.evidence_reference)}`:'',c.document_id?(c.document_name?`PDF ${esc(c.document_name)}`:'PDF attached'):''].filter(Boolean).join(' · ');
 const source=c=>`<p class="muted">Checked on iTax ${when(c.checked_on)} by ${esc(c.checked_by_name||'a team member')} · ${evidence(c)}</p>`;
 const recordBtn=(label='Record iTax check')=>`<button type="button" data-itax-record="${esc(state.cid||'')}">${esc(label)}</button>`;

 function accountCard(x){
  const c=x.latest,s=x.state;
  if(!c)return `<section class="card section-space" id="clientKraAccountCard"><div class="section-head"><h3>KRA account</h3>${recordBtn()}</div>
   <p class="info">No iTax check is recorded yet. Open My Ledger → General Ledger on iTax for each tax head, then record the balances here. A reference number is enough; the PDF is optional.</p></section>`;
  const rows=c.balances.map(b=>`<tr><td>${esc(b.tax_head)}</td><td class="num">${kes(b.main_balance)}</td><td class="num">${kes(b.penalty_interest)}</td><td class="num">${kes(b.advance_payment)}</td></tr>`).join('');
  const other=[['Refund payable',c.refund_payable],['Refund application',c.refund_application],['Payment plan',c.payment_plan],['Legacy',c.legacy_balance]].filter(([,v])=>v!=null&&Number(v)!==0).map(([l,v])=>`${esc(l)} ${kes(v)}`).join(' · ');
  return `<section class="card section-space${s.stale?' itax-stale':''}" id="clientKraAccountCard"><div class="section-head"><h3>KRA account</h3>${recordBtn('Record a new check')}</div>
   ${s.stale?`<p class="missing">Last checked ${esc(String(s.age_days))} days ago. Check iTax again (every ${esc(String(x.stale_after_days))} days).</p>`:''}
   ${rows?`<div class="scroll"><table><thead><tr><th>Tax head</th><th>Main account</th><th>Penalty and interest</th><th>Advance payment</th></tr></thead><tbody>${rows}
    <tr><th>Total</th><th class="num">${kes(x.totals.main_balance)}</th><th class="num">${kes(x.totals.penalty_interest)}</th><th class="num">${kes(x.totals.advance_payment)}</th></tr></tbody></table></div>`:'<p class="muted">No tax head balances were recorded in this check.</p>'}
   ${other?`<p>${other}</p>`:''}${c.note?`<p>${esc(c.note)}</p>`:''}${source(c)}
   ${x.history.length?`<details><summary>Earlier checks (${esc(String(x.history.length))})</summary><ul>${x.history.map(h=>`<li>${when(h.checked_on)} · ${esc(h.checked_by_name||'')} · main ${kes(h.balances.reduce((t,b)=>t+Number(b.main_balance||0),0))} · ${evidence(h)}</li>`).join('')}</ul></details>`:''}</section>`;
 }
 function tccCard(x){
  const c=x.latest,t=x.state.tcc;
  const badge=t.status==='Valid'?(t.alert?'warn':'good'):t.status==='Application in process'?'warn':t.status==='Not checked'?'':'bad';
  const detail=c&&c.tcc_serial?`<div class="scroll"><table><tbody><tr><th>Serial number</th><td>${esc(c.tcc_serial)}</td></tr><tr><th>Issued</th><td>${when(c.tcc_issued_on)}</td></tr><tr><th>Expires</th><td>${when(c.tcc_expires_on)}${t.days_left!=null?` · ${t.days_left<0?`expired ${esc(String(-t.days_left))} days ago`:`${esc(String(t.days_left))} days left`}`:''}</td></tr></tbody></table></div>`:'';
  const alert=t.status==='Valid'&&t.alert?`<p class="missing">The TCC expires within ${esc(String(x.tcc_alert_days))} days. iTax does not accept a new application while one is valid or in process.</p>`:t.status==='Expired'||t.status==='None held'?'<p class="missing">The client has no valid TCC.</p>':'';
  return `<section class="card section-space" id="clientTccCard"><div class="section-head"><h3>Tax compliance certificate</h3>${badge?`<span class="badge ${badge}">${esc(t.status)}</span>`:''}</div>
   ${c?`${detail}${alert}${x.earlier_tcc_count?`<p class="muted">${esc(String(x.earlier_tcc_count))} earlier certificate${x.earlier_tcc_count===1?'':'s'} seen in past checks.</p>`:''}${source(c)}`:'<p class="info">Not checked yet. Open Certificates → Consult and Reprint TCC on iTax and record it with the next iTax check.</p>'}
   <p class="muted">KRA notices for this client are in Tax &amp; Returns.</p></section>`;
 }
 const html=x=>accountCard(x)+tccCard(x);

 async function paint(host,cid){
  state.cid=cid;state.host=host;host.innerHTML='<p class="muted">Loading the iTax check…</p>';
  try{state.data=await request({action:'itax_checks_read',client_id:cid});host.innerHTML=html(state.data);}
  catch(e){host.innerHTML=`<p class="info">${esc(e.message||'The iTax check could not be loaded.')}</p>`;}
 }
 const repaint=()=>state.host&&state.cid?paint(state.host,state.cid):null;

 // The form starts with the tax heads of the last check (or VAT, PAYE and Income Tax Company) so a repeat check is quick.
 function headRow(i,heads,b={}){
  return `<fieldset class="full itax-head"><legend>Tax head ${i+1}</legend>${select(`head_${i}`,'Tax head',[['','Not used'],...heads.map(h=>[h,h])],b.tax_head||'')}
   ${field(`main_${i}`,'Main account (KES)',b.main_balance??'','text','inputmode="decimal"')}${field(`pen_${i}`,'Penalty and interest (KES)',b.penalty_interest??'','text','inputmode="decimal"')}${field(`adv_${i}`,'Advance payment (KES)',b.advance_payment??'','text','inputmode="decimal"')}</fieldset>`;
 }
 // Opened from the client file (already loaded) or from the client's tax area (read first, so the last tax heads and TCC are filled in).
 async function record(cid){
  const x=state.data&&state.cid===cid?state.data:await request({action:'itax_checks_read',client_id:cid}),heads=x?.tax_heads||['Income Tax Company','PAYE','VAT'],last=x?.latest;
  const start=last?.balances?.length?last.balances.map(b=>({tax_head:b.tax_head})):[{tax_head:'VAT'},{tax_head:'PAYE'},{tax_head:'Income Tax Company'}];
  const rows=[...start,{},{}].slice(0,Math.max(start.length+1,4));
  const today=x?.today||new Date().toISOString().slice(0,10);
  const body=`<p class="info full">Read the client's iTax account (My Ledger → General Ledger, and Certificates → Consult and Reprint TCC) and record what it shows today. Give the iTax reference you read, or attach the iTax PDF. One of the two is enough.</p>
   ${field('checked_on','Date you read iTax *',today,'date',`required max="${esc(today)}"`)}
   ${field('evidence_reference','iTax reference (ledger or TCC reference)','','text','maxlength="120"')}
   ${field('file','iTax PDF (optional)','','file','accept="application/pdf,.pdf"')}
   ${rows.map((b,i)=>headRow(i,heads,b)).join('')}
   ${field('refund_payable','Refund payable (KES)','','text','inputmode="decimal"')}${field('refund_application','Refund application (KES)','','text','inputmode="decimal"')}
   ${field('payment_plan','Payment plan (KES)','','text','inputmode="decimal"')}${field('legacy_balance','Legacy balance (KES)','','text','inputmode="decimal"')}
   ${select('tcc_status','TCC on iTax *',(x?.tcc_statuses||['Valid','Expired','None held','Application in process','Not checked']).map(s=>[s,s]),last?.tcc_status&&last.tcc_status!=='Not checked'?last.tcc_status:'Not checked')}
   ${field('tcc_serial','TCC serial number',last?.tcc_serial||'','text','maxlength="60"')}${field('tcc_issued_on','TCC issued on',last?.tcc_issued_on||'','date')}${field('tcc_expires_on','TCC expires on',last?.tcc_expires_on||'','date')}
   <label class="full">Note<textarea name="note" maxlength="1000"></textarea></label>`;
  modal('Record iTax check',form(body,'Save iTax check'),async f=>{
   const file=f.get('file'),reference=String(f.get('evidence_reference')||'').trim();
   const hasFile=file&&typeof file==='object'&&file.name&&file.size>0;
   if(!reference&&!hasFile)throw Error('Give the iTax reference you read, or attach the iTax PDF. One of the two is enough.');
   let document_id=null;
   if(hasFile){
    if(!x?.upload_firm_id)throw Error('The PDF cannot be filed because the client has no firm yet. Give the iTax reference instead.');
    const up=new FormData();up.set('file',file);up.set('client_id',cid);up.set('firm_id',x.upload_firm_id);up.set('category','Tax Returns');
    document_id=(await request(up,{file:true}))?.document_id||null;
   }
   const balances=rows.map((_,i)=>({tax_head:f.get(`head_${i}`),main_balance:f.get(`main_${i}`),penalty_interest:f.get(`pen_${i}`),advance_payment:f.get(`adv_${i}`)})).filter(b=>b.tax_head);
   const payload={action:'itax_check_save',client_id:cid,checked_on:f.get('checked_on'),evidence_reference:reference,document_id,balances,tcc_status:f.get('tcc_status'),
    tcc_serial:f.get('tcc_serial'),tcc_issued_on:f.get('tcc_issued_on'),tcc_expires_on:f.get('tcc_expires_on'),note:f.get('note')};
   for(const k of ['refund_payable','refund_application','payment_plan','legacy_balance'])payload[k]=f.get(k);
   return await request(payload);
  },()=>{globalThis.document?.dispatchEvent?.(new CustomEvent('pcl:itax-check-saved',{detail:{client_id:cid}}));return repaint();},{refreshWorkspace:false,successMessage:'iTax check saved.'});
 }
 if(typeof document!=='undefined')document.addEventListener('click',e=>{const b=e.target.closest?.('[data-itax-record]');if(!b)return;e.preventDefault();record(b.dataset.itaxRecord).catch(err=>notice(err.message,true));});
 return {paint,html,record};
}
