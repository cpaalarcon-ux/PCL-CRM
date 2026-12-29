// Append-only working paper records. No command in this screen approves or changes a section.
const OUTCOMES={approval_documented:'Existing approval documented',held:'Held — insufficient evidence',edited_excluded:'Edited submission excluded'};
const BASES={verified_existing_records:'Existing independently verified KYC and physical-file references',reviewer_source_statement:'Reviewer source statement (not a new KYC verification)',insufficient_evidence:'Insufficient evidence',excluded_no_review:'Excluded; no document-level review'};
export const outcomeLabel=v=>OUTCOMES[v]||v;
const vals=e=>[e.document_reference||e.online_reference||e.document_id||e.evidence_id,e.document_type,e.evidence_form,e.copy_type,e.physical_location,e.sighted_at&&'Sighted '+e.sighted_at+(e.sighted_by_name?' by '+e.sighted_by_name:''),e.expires_on&&'Expiry '+e.expires_on].filter(Boolean);
const refs=(s,esc)=>(s?.evidence||[]).length?(s.evidence||[]).map(x=>esc(vals(x).join(' · '))).join('<br>'):'—';
const kycText=s=>s?.kyc?[s.kyc.verified_by_name,s.kyc.verified_at&&String(s.kyc.verified_at).slice(0,10),s.kyc.review_due&&'Next review '+s.kyc.review_due,s.kyc.risk_rating,s.kyc.is_pep?'PEP — '+(s.kyc.edd_approved_at?'EDD approval recorded':'EDD approval not recorded'):null].filter(Boolean).join(' · '):'Not part of this review';
export function evidenceExportRows(rows){
 return (rows||[]).map(r=>[r.batch_ref,r.snapshot?.company_name,r.section_code,outcomeLabel(r.outcome),BASES[r.basis]||r.basis,r.review_date,r.source_ref,r.snapshot?.event_at,r.snapshot?.event_actor_name,r.event_id,r.section_id,r.note,(r.snapshot?.evidence||[]).map(e=>vals(e).join(' · ')).join('; '),kycText(r.snapshot),r.recorded_by_name,r.recorded_at]);
}
export const EVIDENCE_HEADERS=['Batch','Client','Section','Decision recorded','Evidence basis','Review date','Working paper','Original event date','Original reviewer','Event ID','Section ID','Review conclusion','Evidence references','KYC review record','Recorded by','Recorded at'];
export function evidenceRegisterHtml(r,{esc,shortDate,clientId='',batch='',candidates=null,today=''}){
 const rows=r.rows||[];
 const summary=`<p class="info">Evidence records do not approve, return, re-submit or edit any onboarding section. Original approval events and the actual later evidence-recording time are preserved separately.</p>`;
 const list=rows.length?`<div class="scroll"><table><thead><tr><th>Client / section</th><th>Conclusion</th><th>Original event / recording</th></tr></thead><tbody>${rows.map(x=>`<tr><td><b>${esc(x.snapshot?.company_name||'Client')}</b><small>${esc(x.section_code)} · ${esc(x.batch_ref)}</small><small>${esc(x.source_ref)}</small></td><td><b>${esc(outcomeLabel(x.outcome))}</b><p>${esc(x.note)}</p><details><summary>Evidence and KYC record</summary><p>${esc(BASES[x.basis]||x.basis)}</p><p>${refs(x.snapshot,esc)}</p><small>${esc(kycText(x.snapshot))}</small></details></td><td><small>Original: ${esc(shortDate(x.snapshot?.event_at))} · ${esc(x.snapshot?.event_actor_name||'')}</small><small>Review dated: ${esc(x.review_date)}</small><small>Recorded: ${esc(shortDate(x.recorded_at))} · ${esc(x.recorded_by_name||'')}</small><details><summary>Audit references</summary><small>Event: ${esc(x.event_id)}</small><small>Section: ${esc(x.section_id)}</small><small>Entry: ${esc(x.entry_id)}</small></details></td></tr>`).join('')}</tbody></table></div>`:'<p>No evidence records are recorded for this selection.</p>';
 const common=`<label>Batch reference<input name="batch_ref" required maxlength="80" placeholder="PCL-ONB-YYYYMMDD-01"></label><label>Actual review date<input type="date" name="review_date" required value="${esc(today)}"></label><label class="full">Supporting working paper reference<input name="source_ref" required minlength="5" maxlength="500" placeholder="Existing file or working-paper reference"></label>`;
 const single=candidates?.candidates?.length?`<details open><summary>Record evidence for this client</summary><form id="setupEvidenceManual" class="grid">${common}
  <label class="full">Existing review event<select name="section_id" required>${candidates.candidates.map(x=>`<option value="${esc(x.section_id)}">${esc(x.label)} — ${esc(outcomeLabel(x.outcome))}</option>`).join('')}</select></label>
  <label class="full" id="setupEvidenceBasis">Evidence basis<select name="basis"><option value="reviewer_source_statement">Describe the evidence actually reviewed</option><option value="verified_existing_records">Existing independently verified KYC / physical-file references</option></select></label>
  <div class="full"><p>Only tick records actually reviewed. The register stores the recorded metadata, not a claim that you personally inspected an original.</p>${candidates.evidence.map(x=>`<label class="check"><input type="checkbox" name="evidence" value="${esc(x.evidence_id)}"> ${esc(vals(x).join(' · '))}</label>`).join('')||'<p>No current KYC evidence records on file.</p>'}</div>
  <label class="full">Review conclusion or required evidence<textarea name="note" required minlength="10" maxlength="2000" rows="4"></textarea></label><button type="submit" class="primary">Preview evidence record</button></form></details>`:clientId?'<p>No current approval or pending submission can be documented here. Do not manufacture a review event.</p>':'';
 const bulk=!clientId?`<details><summary>Import a verified evidence register (JSON)</summary><form id="setupEvidenceImport"><label>Private evidence file<input type="file" name="file" accept=".json,application/json" required></label><p class="muted">The preview checks exact section/event IDs, document revisions, contents and your client access. No approval or evidence record is saved until you confirm.</p><button type="submit" class="primary">Preview evidence import</button></form></details>`:'';
 return summary+`<div class="actions"><button type="button" data-v3="${clientId?'setup-review':'setup-queue'}" data-id="${esc(clientId)}">Back to ${clientId?'client setup review':'pending setup'}</button></div>
 <form id="setupEvidenceFilter" class="actions"><label>Batch reference (optional)<input name="batch_ref" maxlength="80" value="${esc(batch)}" placeholder="PCL-ONB-YYYYMMDD-01"></label><button type="submit">Filter evidence records</button></form>
 <h3>Evidence register (${rows.length}${r.more?'+':''})</h3>${r.more?'<p class="warning">Showing the latest 200 records. Filter by batch for the full review working paper.</p>':''}${list}${single}${bulk}`;
}
export function collectManualEvidence(form,candidates){
 const data=new FormData(form),c=candidates.candidates.find(x=>x.section_id===data.get('section_id'));
 if(!c)throw new Error('Select an available section review event.');
 const excluded=c.outcome==='edited_excluded';
 const evidence=candidates.evidence.filter(x=>data.getAll('evidence').includes(x.evidence_id)).map(x=>({evidence_id:x.evidence_id,revision:String(x.revision)}));
 if(excluded&&evidence.length)throw new Error('An edited exclusion cannot claim reviewed evidence. Untick the evidence records.');
 return {schema_version:1,batch_ref:String(data.get('batch_ref')).trim(),review_date:String(data.get('review_date')),source_ref:String(data.get('source_ref')).trim(),
  rows:[{section_id:c.section_id,event_id:c.event_id,expected_revision:String(c.expected_revision),expected_section_digest:c.expected_section_digest,outcome:c.outcome,
   basis:c.outcome==='approval_documented'?String(data.get('basis')):excluded?'excluded_no_review':'insufficient_evidence',note:String(data.get('note')).trim(),evidence,expected_kyc_revision:excluded?null:candidates.kyc?String(candidates.kyc.revision):null}]};
}
export async function readEvidenceFile(file){
 if(!file||typeof file.text!=='function'||file.size>512*1024)throw new Error('Choose a private JSON file no larger than 512 KB.');
 try{const b=JSON.parse(await file.text());if(b?.schema_version!==1||!Array.isArray(b.rows))throw Error();return b;}catch{throw new Error('This is not an approval evidence register JSON file.');}
}
export function evidencePreviewHtml(preview,batch,{esc,shortDate}){
 const r=preview.rows||[],by=new Map(batch.rows.map(x=>[x.section_id,x]));
 const n=key=>r.filter(x=>x.outcome===key).length;
 return `<p class="info"><b>${esc(preview.batch_ref)}</b> · ${r.length} records · ${preview.new_count} new · ${preview.existing_count} already recorded. No approval has been changed.</p>
 <p>Existing approvals documented: ${n('approval_documented')} · Held: ${n('held')} · Edited exclusions: ${n('edited_excluded')}</p>
 <div class="scroll"><table><thead><tr><th>Client / section</th><th>Conclusion</th><th>Actual evidence references</th></tr></thead><tbody>${r.map(x=>`<tr><td>${esc(x.snapshot?.company_name||'')}<small>${esc(x.snapshot?.section_code||'')} · ${esc(shortDate(x.snapshot?.event_at))}</small></td><td>${esc(outcomeLabel(x.outcome))}${x.already_recorded?' · already recorded':''}<p>${esc(by.get(x.section_id)?.note||'')}</p></td><td>${refs(x.snapshot,esc)}<small>${esc(kycText(x.snapshot))}</small></td></tr>`).join('')}</tbody></table></div>
 <label class="check"><input type="checkbox" id="setupEvidenceConfirm"> I checked the listed review outcomes and supporting records. I am documenting prior review, not making new approvals.</label>
 <div class="actions"><button type="button" class="primary" id="setupEvidenceApply" disabled>Record evidence only</button><button type="button" id="setupEvidenceBack">Back without recording</button></div>`;
}
