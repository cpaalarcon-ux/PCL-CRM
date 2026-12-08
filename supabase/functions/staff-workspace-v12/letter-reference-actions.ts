import {fail,uuid} from './validation.mjs';
import {readLetterLines,readLetterFields,canConfirm} from './letter-reference-rules.mjs';
// Engagement letters in the physical file: recorded by reference, confirmed by another Manager or Partner. The reference alone is never treated as sighted.
const ACTIONS=['letter_ref_list','letter_ref_record','letter_ref_add','letter_ref_confirm'];
const audit=(tx:any,a:any,action:string,key:string,after:any)=>tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'client_letter_records',${action},${key},${tx.json(after)})`;
// Project review and activation use the same confirmed, current physical letters.
export async function confirmedLetterReferenceOnFile(tx:any,clientId:string,today:string):Promise<string|null>{
 const [letter]=await tx`select reference from erp_private.client_letter_records
  where client_id=${clientId} and confirmed_by is not null and superseded_at is null
    and (expires_on is null or expires_on>=${today}::date)
  order by signed_on desc nulls last,confirmed_at desc nulls last,record_id limit 1`;
 return letter?.reference??null;
}
export async function confirmedLetterOnFile(tx:any,clientId:string,today:string){
 return (await confirmedLetterReferenceOnFile(tx,clientId,today))!==null;
}
export async function letterReferenceAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'Only a Manager or Partner records or confirms engagement letters.');
 if(p.action==='letter_ref_list'){
  const cid=p.client_id?uuid(p.client_id):null;
  const rows=await tx`select r.record_id,r.client_id,c.company_name,c.kra_pin,r.reference,r.signed_on,r.expires_on,r.physical_location,r.recorded_by,r.recorded_at,r.confirmed_at,
   (select full_name from erp_private.active_staff_names() s where s.staff_id=r.recorded_by) recorded_by_name,(select full_name from erp_private.active_staff_names() s where s.staff_id=r.confirmed_by) confirmed_by_name
   from erp_private.client_letter_records r join erp_private.clients c using(client_id) where r.superseded_at is null and (${cid}::uuid is null or r.client_id=${cid}::uuid) order by (r.confirmed_by is null) desc,c.company_name limit 500`;
  const sole=!!(await tx`select erp_private.sole_active_partner() as ok`)[0]?.ok;
  for(const r of rows){r.mine=r.recorded_by===a.staff_id;r.can_confirm=!r.confirmed_at&&canConfirm({confirmerId:a.staff_id,recorderId:r.recorded_by,category:a.category_code,sole}).ok;}
  return {rows,pending:rows.filter((r:any)=>!r.confirmed_at).length,confirmed:rows.filter((r:any)=>r.confirmed_at).length};
 }
 if(p.action==='letter_ref_record'){
  const {records,errors}=readLetterLines(p.lines);
  if(!records.length&&!errors.length)fail(400,'Paste one letter per line: KRA PIN, reference, signed date, expiry date, where it is kept.');
  const found=records.length?await tx`select client_id,kra_pin,company_name from erp_private.clients where deleted_at is null and kra_pin=any(${tx.array([...new Set(records.map((r:any)=>r.pin))])}) and erp_private.client_allowed(client_id)`:[];
  const byPin=new Map(found.map((c:any)=>[String(c.kra_pin).toUpperCase(),c]));
  for(const r of records)if(!byPin.has(r.pin))errors.push({line:r.line,issue:`${r.pin} is not a client you can open.`});
  if(errors.length)return {status:'VALIDATION_FAILED',message:'Nothing was recorded. Fix these lines and try again.',errors};
  let added=0;const already:string[]=[];
  for(const r of records){
   const c=byPin.get(r.pin);
   const dup=await tx`select 1 from erp_private.client_letter_records where client_id=${c.client_id} and lower(btrim(reference))=lower(btrim(${r.reference})) and superseded_at is null`;
   if(dup.length){already.push(c.company_name);continue;}
   await tx`insert into erp_private.client_letter_records(client_id,reference,signed_on,expires_on,physical_location,recorded_by) values(${c.client_id},${r.reference},${r.signed_on},${r.expires_on},${r.physical_location},${a.staff_id})`;added++;
  }
  await audit(tx,a,'ENGAGEMENT_LETTER_REFERENCES_RECORDED',crypto.randomUUID(),{added,already:already.length});
  return {status:'RECORDED',added,already_recorded:already,message:`${added} letter reference${added===1?'':'s'} recorded${already.length?`, ${already.length} already on file`:''}. A different Manager or Partner confirms them.`};
 }
 if(p.action==='letter_ref_add'){
  const cid=uuid(p.client_id);
  const one=readLetterFields(p);if(one.error)fail(400,one.error);
  const [c]=await tx`select client_id,company_name from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`;
  if(!c)fail(404,'That client is not one you can open.');
  const r=one.record;
  if(p.replace_record_id){
   // Correct a reference nobody has confirmed yet. A confirmed letter is never replaced here.
   const gone=await tx`update erp_private.client_letter_records set superseded_at=now() where record_id=${uuid(p.replace_record_id)} and client_id=${cid} and confirmed_by is null and superseded_at is null returning record_id`;
   if(!gone.length)fail(409,'That reference has already been confirmed or replaced, so it cannot be corrected here.');
  }
  const dup=await tx`select 1 from erp_private.client_letter_records where client_id=${cid} and lower(btrim(reference))=lower(btrim(${r.reference})) and superseded_at is null`;
  if(dup.length)fail(409,'This reference is already recorded for the client.');
  const [row]=await tx`insert into erp_private.client_letter_records(client_id,reference,signed_on,expires_on,physical_location,recorded_by) values(${cid},${r.reference},${r.signed_on},${r.expires_on},${r.physical_location},${a.staff_id}) returning record_id`;
  await audit(tx,a,p.replace_record_id?'ENGAGEMENT_LETTER_REFERENCE_CORRECTED':'ENGAGEMENT_LETTER_REFERENCE_RECORDED',row.record_id,{client_id:cid,reference:r.reference,replaced:p.replace_record_id??null});
  return {status:'RECORDED',record_id:row.record_id,message:'Letter reference recorded. A different Manager or Partner confirms it.'};
 }
 const ids=Array.isArray(p.record_ids)?tx.array(p.record_ids.map((x:any)=>uuid(x)).slice(0,500)):null;
 const sole=!!(await tx`select erp_private.sole_active_partner() as ok`)[0]?.ok;
 const rows=await tx`select record_id,recorded_by,client_id from erp_private.client_letter_records where confirmed_by is null and superseded_at is null and (${ids}::uuid[] is null or record_id=any(${ids}::uuid[])) order by recorded_at limit 500`;
 let confirmed=0;const left:any[]=[];
 for(const r of rows){
  const ok=canConfirm({confirmerId:a.staff_id,recorderId:r.recorded_by,category:a.category_code,sole});
  if(!ok.ok){left.push({record_id:r.record_id,reason:ok.error});continue;}
  await tx`update erp_private.client_letter_records set confirmed_by=${a.staff_id},confirmed_at=now() where record_id=${r.record_id} and confirmed_by is null`;confirmed++;
 }
 await audit(tx,a,'ENGAGEMENT_LETTER_REFERENCES_CONFIRMED',crypto.randomUUID(),{confirmed,left:left.length,sole_partner:sole});
 return {confirmed,left_for_someone_else:left.length,message:`${confirmed} letter${confirmed===1?'':'s'} confirmed${left.length?`; ${left.length} were recorded by you, so another Manager or Partner confirms them`:''}.`};
}
