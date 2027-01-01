// Evidence beside a journal: the files it was made from, what supports the amounts, who did what, and why it can or cannot be posted yet.
const STATE={ok:['good','Yes'],look:['warn','Look'],stop:['bad','Stops posting']};
export const figure=v=>v==null?'':Number(v).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const file=(x,esc)=>x.document_id&&x.can_open!==false&&x.file_name?`<button type="button" class="link" data-evidence-file="${esc(x.document_id)}" data-name="${esc(x.file_name)}">${esc(x.file_name)}</button>`:esc(x.file_name||'');
export function journalEvidenceHtml(r,{esc,shortDate}){
 const grid=(head,rows)=>`<div class="scroll"><table><thead><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(c=>`<tr>${c.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const badge=s=>`<span class="badge ${STATE[s][0]}">${STATE[s][1]}</span>`,sales=r.kind==='Sales';
 const top=r.problem?`<p class="error" role="status"><b>This journal cannot be posted yet.</b> ${esc(r.problem)}</p>`:r.posted?'':'<p class="info">Nothing is missing for posting. The reviewer still decides.</p>';
 const files=r.sources.length?`<ul>${r.sources.map(x=>`<li>${file(x,esc)}${x.sheet?' · '+esc(x.sheet):''}${x.starts_on?` · ${esc(shortDate(x.starts_on))} to ${esc(shortDate(x.ends_on))}`:''}${x.lines?` · ${x.lines} line${x.lines===1?'':'s'}`:''}</li>`).join('')}</ul>`:'<p class="muted">No file in Nexus.</p>';
 const found=r.evidence.length?grid(['Evidence',...(sales?['Net KES','VAT KES']:[]),'Recorded by',''],r.evidence.map(e=>[`${esc(e.evidence_type)}<small>${[file(e,esc),esc(e.reference),esc(e.note)].filter(Boolean).join(' · ')}</small>${e.withdrawn_at?`<small>Withdrawn by ${esc(e.withdrawn_name||'')}: ${esc(e.withdrawn_reason||'')}</small>`:''}`,...(sales?[figure(e.net),figure(e.vat)]:[]),`${esc(e.recorded_name||'')}<small>${esc(shortDate(e.recorded_at))}</small>`,e.can_withdraw?`<button type="button" data-evidence-withdraw="${esc(e.evidence_id)}">Withdraw</button>`:''])):'<p class="muted">No evidence recorded.</p>';
 const fields=!r.can_record?'':`<details${r.problem?' open':''}><summary>Record evidence</summary><form id="journalEvidenceForm" class="record-comment-form">
  <label>What is it? *<select name="evidence_type" required><option value="">Choose</option>${r.types.map(t=>`<option>${esc(t)}</option>`).join('')}</select></label>
  <label>File of this client<select name="document_id"><option value="">No file, I write where it is kept</option>${r.documents.map(d=>`<option value="${esc(d.document_id)}">${esc(d.file_name)} · ${esc(d.category)}</option>`).join('')}</select></label>
  <label>Invoice numbers, acknowledgement number or where it is kept<input name="reference" maxlength="500" autocomplete="off"></label>
  ${sales?`<p>Type the net sales and the VAT that the evidence shows. Leave a month empty if this evidence does not cover it.</p>${grid(['Month','Net sales KES','VAT KES'],r.months.map(m=>[`${esc(m.month)}<small>${esc(m.reference)}</small>`,`<input data-evidence-net="${esc(m.journal_id)}" inputmode="decimal" autocomplete="off" aria-label="Net sales ${esc(m.month)}">`,`<input data-evidence-vat="${esc(m.journal_id)}" inputmode="decimal" autocomplete="off" aria-label="VAT ${esc(m.month)}">`]))}`:''}
  <label>Note<textarea name="note" maxlength="2000" rows="2"></textarea></label>
  <p role="alert" class="error" data-evidence-error hidden></p><button type="submit" class="primary">Save evidence</button></form></details>`;
 const trail=`<ol>${r.trail.map(t=>`<li><b>${esc(t.step)}</b>, ${esc(t.who||'')}${t.at?' · '+esc(shortDate(t.at)):''}${t.note?`<small> ${esc(t.note)}</small>`:''}</li>`).join('')}</ol>`;
 return `<h4>Evidence for this journal</h4>${top}<p><b>Debit</b> ${figure(r.debit)} · <b>Credit</b> ${figure(r.credit)}${sales?` · <b>Net sales</b> ${figure(r.net)} · <b>VAT</b> ${figure(r.vat)}`:''}</p>
  ${grid(['Check','Result','Detail'],r.checks.map(c=>[esc(c.label),badge(c.state),esc(c.detail)]))}<h5>Made from</h5><p>${esc(r.basis)}</p>${files}<h5>Recorded evidence</h5>${found}${fields}<h5>Who did what</h5>${trail}`;
}
export function createJournalEvidence({request,esc,shortDate}){
 async function mount(host,journalId){
  if(!host)return;
  const paint=async()=>{
   let r;try{r=await request({action:'ledger_evidence_read',journal_id:journalId});}
   catch(e){host.innerHTML=`<h4>Evidence for this journal</h4><p class="error" role="alert">${esc(e.message||'The evidence could not be loaded.')}</p>`;return;}
   host.innerHTML=journalEvidenceHtml(r,{esc,shortDate});
   const form=host.querySelector('#journalEvidenceForm');
   form?.addEventListener('submit',async ev=>{
    ev.preventDefault();const f=form.elements,err=form.querySelector('[data-evidence-error]'),b=form.querySelector('[type=submit]');
    const items=r.kind==='Sales'?r.months.map(m=>({journal_id:m.journal_id,net:form.querySelector(`[data-evidence-net="${m.journal_id}"]`).value.trim(),vat:form.querySelector(`[data-evidence-vat="${m.journal_id}"]`).value.trim()})).filter(x=>x.net||x.vat):[];
    b.disabled=true;err.hidden=true;
    try{await request({action:'ledger_evidence_add',journal_id:journalId,evidence_type:f.evidence_type.value,document_id:f.document_id.value,reference:f.reference.value,note:f.note.value,items});await paint();}
    catch(e){err.textContent=e.message||'The evidence could not be saved.';err.hidden=false;b.disabled=false;}
   });
  };
  host.addEventListener('click',async ev=>{
   const open=ev.target.closest?.('[data-evidence-file]'),gone=ev.target.closest?.('[data-evidence-withdraw]');if(!open&&!gone)return;const b=open||gone;
   if(gone&&!gone.dataset.ready){gone.dataset.ready='1';gone.insertAdjacentHTML('beforebegin','<label>Why? *<input data-evidence-reason maxlength="1000" autocomplete="off"></label>');gone.textContent='Confirm withdrawal';return;}
   b.disabled=true;
   try{
    if(open){const blob=await request({action:'download',document_id:open.dataset.evidenceFile},{blob:true}),url=URL.createObjectURL(blob),a=host.ownerDocument.createElement('a');a.href=url;a.download=open.dataset.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    else{await request({action:'ledger_evidence_withdraw',evidence_id:gone.dataset.evidenceWithdraw,reason:gone.parentElement.querySelector('[data-evidence-reason]').value});await paint();return;}
   }catch(e){b.insertAdjacentHTML('afterend',`<small class="error" role="alert">${esc(e.message||'That did not work.')}</small>`);}
   b.disabled=false;
  });
  await paint();
 }
 return {mount};
}
