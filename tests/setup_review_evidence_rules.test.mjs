import test from 'node:test';import assert from 'node:assert/strict';
import {evidenceBatch,sameEvidenceRow} from '../supabase/functions/staff-workspace-v12/setup-review-evidence-rules.mjs';
import {requestTooLarge,REQUEST_MAX} from '../supabase/functions/staff-workspace-v12/request-size.mjs';
import {rightsForRequest} from '../staff-action-rights.mjs';
import {evidencePreviewHtml,evidenceRegisterHtml,evidenceExportRows,readEvidenceFile} from '../staff-setup-evidence.mjs';
import {collectDecisions} from '../staff-setup-review.mjs';
const id=()=>crypto.randomUUID(),section=id(),event=id(),proof=id();
const row={section_id:section,event_id:event,expected_revision:'3',expected_section_digest:'abc123'.padEnd(32,'0'),outcome:'approval_documented',basis:'verified_existing_records',note:'Checked recorded evidence; no original personally inspected.',evidence:[{evidence_id:proof,revision:'1'}],expected_kyc_revision:'2'};
const batch={schema_version:1,batch_ref:'QA-EVIDENCE-01',review_date:'2026-12-29',source_ref:'Fictional working paper',rows:[row]};
test('the import has a bounded, strict source and exact section/event/revision anchors',()=>{
 const b=evidenceBatch(batch);assert.deepEqual(b,batch);
 assert.throws(()=>evidenceBatch({...batch,rows:[row,row]}),/twice/);
 assert.throws(()=>evidenceBatch({...batch,rows:[{...row,event_id:'not a UUID'}]}),/Invalid record/);
 assert.throws(()=>evidenceBatch({...batch,rows:[{...row,expected_section_digest:'changed'}]}),/digest/);
 assert.throws(()=>evidenceBatch({...batch,rows:[{...row,note:'short'}]}),/at least 10/);
 assert.throws(()=>evidenceBatch({...batch,rows:[{...row,evidence:[]}]}),/independently verified/);
 assert.throws(()=>evidenceBatch({...batch,rows:[{...row,evidence:[row.evidence[0],row.evidence[0]]}]}),/twice/);
 assert.throws(()=>evidenceBatch({...batch,rows:[{...row,outcome:'edited_excluded',basis:'excluded_no_review'}]}),/must not assert/);
 assert.throws(()=>evidenceBatch({...batch,rows:[{...row,outcome:'held'}]}),/valid review outcome/);
 assert.throws(()=>evidenceBatch({...batch,batch_ref:'<not safe>'}),/uppercase/);
 assert.throws(()=>evidenceBatch({...batch,review_date:'2026-02-31'}),/valid date/);
 assert.ok(sameEvidenceRow(row,Object.fromEntries(Object.entries(row).reverse())));
 assert.ok(!sameEvidenceRow(row,{...row,note:'Another conclusion'}));
});
test('existing role restrictions are preserved for register view and write',()=>{
 const list=rightsForRequest({action:'client_setup_evidence_list'},'clients');
 assert.ok(list.includes('setupevidence.view'));assert.ok(list.includes('clientsetup.view'));assert.ok(list.includes('kycfile.view'));assert.ok(list.includes('compliance.view'));
 const record=rightsForRequest({action:'client_setup_evidence_record'},'clients');
 assert.ok(record.includes('setupevidence.review'));assert.ok(record.includes('clientsetup.review'));assert.ok(record.includes('setupevidence.view'));
});
test('preview requires an explicit confirmation and shows actual references without trusting HTML',async()=>{
 const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),shortDate=x=>String(x||'');
 const snapshot={company_name:'Fictional <script>',section_code:'identity',event_at:'2026-12-29',event_actor_name:'Fictional Partner',evidence:[{document_reference:'FAKE-REG-01',evidence_form:'physical',copy_type:'Certified copy'}]};
 const preview={batch_ref:batch.batch_ref,new_count:1,existing_count:0,rows:[{section_id:section,outcome:'approval_documented',snapshot}]};
 const html=evidencePreviewHtml(preview,batch,{esc,shortDate});
 assert.match(html,/Record evidence only/);assert.match(html,/id="setupEvidenceApply" disabled/);assert.match(html,/FAKE-REG-01/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);
 assert.match(evidenceRegisterHtml({rows:[]},{esc,shortDate}),/Import a verified evidence register/);
 const records=[{...row,section_code:'identity',batch_ref:batch.batch_ref,review_date:batch.review_date,source_ref:batch.source_ref,snapshot}];assert.equal(evidenceExportRows(records).length,1);
 assert.deepEqual(await readEvidenceFile(new Blob([JSON.stringify(batch)])),batch);
 await assert.rejects(()=>readEvidenceFile(new Blob(['invalid'])),/not an approval evidence register/);
});
test('selected approval notes cannot be confused with return comments',()=>{
 const host={querySelectorAll:()=>[{checked:true,dataset:{pick:section+'|identity'}}],querySelector:s=>({value:s==='#setupApprovalNote'?'Actual reviewed source':'Return comment only'})};
 assert.equal(collectDecisions(host,'Approved')[0].decisions[0].note,'Actual reviewed source');
 assert.equal(collectDecisions(host,'Returned')[0].decisions[0].note,'Return comment only');
});
test('a full batch of 100 sections fits in one request, and no other action gets a larger limit',()=>{
 const full={...batch,rows:Array.from({length:100},()=>({...row,section_id:id(),event_id:id(),note:'n'.repeat(2000),evidence:Array.from({length:20},()=>({evidence_id:id(),revision:'12'}))}))};
 assert.equal(evidenceBatch(full).rows.length,100);
 const size=JSON.stringify({action:'client_setup_evidence_record',batch:full,confirmed:true}).length;
 assert.ok(size<=REQUEST_MAX,`${size} characters`);
 for(const action of ['client_setup_evidence_preview','client_setup_evidence_record'])assert.equal(requestTooLarge(size,action),false);
 for(const action of ['client_setup_section_decide','client_setup_evidence_list',undefined,'constructor']){assert.equal(requestTooLarge(30000,action),false);assert.equal(requestTooLarge(30001,action),true);}
 assert.equal(requestTooLarge(60000,'settings_approval_batch_approve'),false);assert.equal(requestTooLarge(60001,'settings_approval_batch_approve'),true);
});
