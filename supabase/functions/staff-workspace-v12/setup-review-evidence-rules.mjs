import {fail,uuid,text,revision,date} from './validation.mjs';

export const EVIDENCE_MAX_ROWS=100;
export const EVIDENCE_BASES={
 approval_documented:['verified_existing_records','reviewer_source_statement'],
 held:['insufficient_evidence'],
 edited_excluded:['excluded_no_review'],
};
export function batchRef(v){
 const ref=text(v,80);
 if(!/^[A-Z0-9][A-Z0-9._-]{2,79}$/.test(ref))fail(400,'Use an uppercase batch reference (letters, digits, dots, underscores or hyphens).');
 return ref;
}
export function evidenceBatch(p){
 if(!p||p.schema_version!==1)fail(400,'Choose an approval evidence register JSON file (schema version 1).');
 const batch_ref=batchRef(p.batch_ref),review_date=date(p.review_date),source_ref=text(p.source_ref,500);
 if(!review_date||source_ref.length<5)fail(400,'Give the actual review date and supporting working paper reference.');
 if(!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>EVIDENCE_MAX_ROWS)fail(400,'Choose between 1 and 100 section records.');
 const seen=new Set();
 const rows=p.rows.map(r=>{
  if(!r||typeof r!=='object'||Array.isArray(r))fail(400,'Invalid evidence register row.');
  const section_id=uuid(r.section_id).toLowerCase(),event_id=uuid(r.event_id).toLowerCase();
  if(seen.has(section_id))fail(400,'A section occurs twice in this batch.');seen.add(section_id);
  const expected_revision=revision(r.expected_revision);
  const expected_section_digest=text(r.expected_section_digest,32);
  if(!/^[a-f0-9]{32}$/.test(expected_section_digest))fail(400,'Refresh the section digest before recording evidence.');
  const outcome=r.outcome,basis=r.basis;
  if(!Object.hasOwn(EVIDENCE_BASES,outcome)||!EVIDENCE_BASES[outcome].includes(basis))fail(400,'Choose a valid review outcome and evidence basis.');
  const note=text(r.note,2000);
  if(note.length<10)fail(400,'Record the real verification conclusion or required action, at least 10 characters.');
  if(!Array.isArray(r.evidence)||r.evidence.length>20)fail(400,'Choose at most 20 existing evidence references per section.');
  const evidenceSeen=new Set();
  const evidence=r.evidence.map(e=>{
   if(!e||typeof e!=='object')fail(400,'Invalid evidence reference.');
   const evidence_id=uuid(e.evidence_id).toLowerCase(),rev=revision(e.revision);
   if(evidenceSeen.has(evidence_id))fail(400,'An evidence reference occurs twice.');evidenceSeen.add(evidence_id);
   return {evidence_id,revision:rev};
  });
  const expected_kyc_revision=r.expected_kyc_revision===null?null:revision(r.expected_kyc_revision);
  if(outcome==='edited_excluded'&&(evidence.length||expected_kyc_revision!==null))fail(400,'An edited exclusion must not assert reviewed evidence.');
  if(basis==='verified_existing_records'&&(!evidence.length||expected_kyc_revision===null))fail(400,'Choose independently verified existing KYC evidence, or describe the actual source without claiming KYC verification.');
  return {section_id,event_id,expected_revision,expected_section_digest,outcome,basis,note,evidence,expected_kyc_revision};
 });
 return {schema_version:1,batch_ref,review_date,source_ref,rows};
}
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
export const sameEvidenceRow=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
