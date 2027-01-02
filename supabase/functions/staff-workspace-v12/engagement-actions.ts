import {teamGapMessage} from './project-team-actions.ts';
import {fail,text,uuid,choice,date,revision} from './validation.mjs';
import {clientMinimum,MINIMUM} from './client-glance-actions.ts';
import {confirmedLetterOnFile,confirmedLetterReferenceOnFile} from './letter-reference-actions.ts';
import {currentSectors} from './activity-sectors.ts';
import {applyDependencyTasks} from './dependency-tasks.ts';
import {releaseWaiting} from './service-template-actions.ts';
import {number,day} from './suite-rules.mjs';
import {one,leader,today} from './suite-actions.ts';

// KYC evidence records (client_kyc_evidence) replace the five legacy document-link columns.
// One evidence record can cover several requirements. Upload, physical and online forms are supported.
// Before verification, edits are free. After verification, only a real change reopens review: it is
// written as a dated change version naming the changed items, and a different Manager or Partner
// verifies again (Gate A).
const PEP_STATUSES=['Not a PEP','PEP','Family member or close associate of a PEP'];
const KYC_FIELDS=['entity_type','risk_rating','is_pep','pep_status','sanctions_date','sanctions_result','conflict_checked','review_due','notes'];
const LEGACY_DOCS:[string,string][]=[['incorporation_document','REGISTRATION_IDENTITY'],['pin_document','KRA_PIN'],['directors_document','DIRECTORS_CR12'],['members_document','REGISTER_MEMBERS'],['bo_document','BENEFICIAL_OWNERSHIP']];
const isoDay=(v:any)=>v?String(v instanceof Date?v.toISOString():v).slice(0,10):null;
export async function kycRules(tx:any){return await tx`select rule_code,label,accepted_forms,renewal_days,required_for_entities from erp_private.kyc_evidence_rules where rule_status<>'Retired' order by rule_code`;}
export async function kycSnapshot(tx:any,cid:string){
 const compliance=(await tx`select entity_type,risk_rating,is_pep,pep_status,sanctions_date,sanctions_result,conflict_checked,review_due,notes from erp_private.client_compliance where client_id=${cid}`)[0]||null;
 const evidence=await tx`select evidence_id,document_type,evidence_form,covered_items,document_id,document_reference,evidence_date,expires_on from erp_private.client_kyc_evidence where client_id=${cid} and deleted_at is null order by evidence_id`;
 const owners=await tx`select owner_id,full_name,ownership_percentage,control_basis from erp_private.beneficial_owners where client_id=${cid} and deleted_at is null order by owner_id`;
 const parties=await tx`select party_id,role,full_name,holder_client_id,shareholding_percentage,appointed_on from erp_private.client_parties where client_id=${cid} and ceased_on is null order by party_id`;
 const group=(await tx`select group_status,ultimate_parent_client_id,ultimate_parent_name,ultimate_parent_country,operates_in_other_countries from erp_private.client_group_profile where client_id=${cid}`)[0]||null;
 return {compliance,evidence,owners,parties,group};
}
export async function kycChanged(tx:any,a:any,cid:string,before:any,changed:string[],reason:string){
 if(!changed.length)return null;
 await tx`update erp_private.client_compliance set last_edited_by=${a.staff_id} where client_id=${cid}`;
 const c=(await tx`select verified_by from erp_private.client_compliance where client_id=${cid} for update`)[0];
 if(!c?.verified_by)return null;
 await tx`select pg_advisory_xact_lock(hashtextextended(${cid+':kyc-version'},0))`;
 const n=Number((await tx`select coalesce(max(version_number),0)::int as n from erp_private.client_kyc_change_versions where client_id=${cid}`)[0].n)+1;
 const after=await kycSnapshot(tx,cid);
 await tx`insert into erp_private.client_kyc_change_versions(client_id,version_number,before_snapshot,proposed_snapshot,changed_items,change_reason,recorded_by) values(${cid},${n},${tx.json(before)},${tx.json(after)},${tx.array(changed)},${reason.length>=3?reason:'KYC details updated'},${a.staff_id})`;
 await tx`update erp_private.client_compliance set verified_by=null,verified_at=null,edd_approved_by=null,edd_approved_at=null where client_id=${cid}`;
 return n;
}
function kycCurrent(e:any,rule:any,on:string){
 if(!rule.accepted_forms.includes(e.evidence_form))return false;
 if(e.expires_on&&isoDay(e.expires_on)!<on)return false;
 if(rule.renewal_days&&new Date(new Date(isoDay(e.evidence_date)+'T00:00:00Z').getTime()+rule.renewal_days*864e5).toISOString().slice(0,10)<on)return false;
 return true;
}
// Build 2: a client with a Legal structure + Subcategory is checked against that pair's own "Required" list; a client without one
// (or a pair with no rows) falls back to the older entity-type list. "If applicable" and "Permanent file" items never block.
export async function kycRequiredCodes(tx:any,structure:string|null,subtype:string|null):Promise<string[]|null>{
 if(!structure||!subtype)return null;
 const rows=await tx`select rule_code,requirement from erp_private.legal_structure_requirements where structure=${structure} and subtype=${subtype}`;
 return rows.length?rows.filter((r:any)=>r.requirement==='Required').map((r:any)=>r.rule_code):null;
}
export function kycGaps(entityType:string,rules:any[],evidence:any[],on:string,requiredCodes:string[]|null=null){
 return rules.filter((r:any)=>requiredCodes?requiredCodes.includes(r.rule_code):r.required_for_entities.includes(entityType||'Company')).filter((r:any)=>!evidence.some((e:any)=>(e.covered_items||[]).includes(r.rule_code)&&kycCurrent(e,r,on))).map((r:any)=>r.label);
}
// extra is passed only by the Excel evidence loader: the colleague who sighted or checked the document and the date they did so.
// The normal action never reads it, so nobody can name another person as the one who sighted a document through the ordinary screens.
export async function addEvidence(tx:any,a:any,cid:string,p:any,rules:any[],extra:any={}){
 const type=choice(p.document_type,rules.map((r:any)=>r.rule_code)),rule=rules.find((r:any)=>r.rule_code===type),sourceForm=choice(p.evidence_form,['upload','physical','physical_returned','online']),form=sourceForm==='physical_returned'?'physical':sourceForm;
 if(!rule.accepted_forms.includes(form))fail(400,`${rule.label} cannot be evidenced by a ${form} record under the current KYC rule.`);
 const covered=[...new Set([type,...(Array.isArray(p.covered_items)?p.covered_items:[]).map((x:any)=>String(x))])];
 for(const x of covered)if(!rules.some((r:any)=>r.rule_code===x))fail(400,'Choose covered requirements from the KYC evidence list.');
 const evidenceDate=date(p.evidence_date),expires=date(p.expires_on);if(!evidenceDate||evidenceDate>today())fail(400,'Enter the evidence date (not in the future).');if(expires&&expires<evidenceDate)fail(400,'The expiry date cannot be before the evidence date.');
 let doc=null,ref=text(p.document_reference||'',200,false)||null,location=null,copy=null,onlineSource=null,onlineRef=null;
 if(form==='upload'){doc=uuid(p.document_id);
  // A file proposed by an Assistant or Supervisor sits in 'KYC Pending' and becomes evidence only when a Manager or Partner approves the proposal that carries it.
  const pending=(await tx`select document_id from erp_private.documents where document_id=${doc} and client_id=${cid} and category='KYC Pending' and deleted_at is null`).length>0;
  if(pending){if(!p.proposal_applied)fail(400,'This file was proposed by a colleague. Approve the proposal to record it as evidence.');await tx`select erp_private.kyc_promote_document(${doc}::uuid,${cid}::uuid)`;}
  one(await tx`select document_id from erp_private.documents where document_id=${doc} and client_id=${cid} and category='Permanent File' and is_locked and deleted_at is null and archived_at is null`);}
 if(sourceForm==='physical_returned'){
  const returnedOn=date(p.returned_on);
  if(!returnedOn||returnedOn<evidenceDate||returnedOn>today())fail(400,'Enter the date the original was returned, on or after the sighting date and no later than today.');
  ref=ref||'RETURNED-'+evidenceDate+'-'+returnedOn;
  location='Original seen and returned to client on '+returnedOn+'.';
  copy='Original';
 }else if(form==='physical'){ref=text(p.document_reference,200);location=text(p.physical_location,200);copy=choice(p.copy_type,['Original','Certified copy']);}
 if(form==='online'){onlineSource=text(p.online_source,200);onlineRef=text(p.online_reference,200);}
 return one(await tx`insert into erp_private.client_kyc_evidence(client_id,document_type,evidence_form,covered_items,document_id,document_reference,evidence_date,expires_on,physical_location,copy_type,sighted_by,sighted_at,online_source,online_reference,checked_by,checked_at,recorded_by)
  values(${cid},${type},${form},${tx.array(covered)},${doc},${ref},${evidenceDate},${expires},${location},${copy},${form==='physical'?(extra.by||a.staff_id):null},${form==='physical'?(extra.on||evidenceDate):null},${onlineSource},${onlineRef},${form==='online'?(extra.by||a.staff_id):null},${form==='online'?(extra.on||evidenceDate):null},${a.staff_id}) returning evidence_id,covered_items`);
}
export async function engagementAction(tx:any,a:any,p:any):Promise<any>{
 if(!['compliance_save','compliance_evidence_save','compliance_evidence_remove','compliance_verify','edd_approve','owner_add','owner_share_amend','party_add','party_end','group_profile_save','licence_add','licence_end','engagement_checklist','reference_service_add','reference_service_confirm','engagement_read','engagement_save','engagement_save_activate','engagement_activate','engagement_finalize','owner_pin_amend'].includes(p.action))return undefined;
 leader(a);
 if(p.action==='owner_add'){
  const cid=uuid(p.client_id);one(await tx`select client_id from erp_private.clients where client_id=${cid}`);const before=await kycSnapshot(tx,cid);
  // The onboarding form records that an identity document was sighted, never its number. These fields are optional, so other screens behave as before.
  const idType=p.identity_type?choice(p.identity_type,['National ID','Passport','Alien ID']):null,holding=p.holding_type?choice(p.holding_type,['Direct','Indirect']):null,pepStatus=p.pep_status?choice(p.pep_status,['Yes','No','To confirm']):null;
  const sightKnown=p.identity_sighted===true||p.identity_sighted===false,sighted=p.identity_sighted===true,sightedOn=sighted?date(p.identity_sighted_on):null,sightedBy=sighted?text(p.identity_sighted_by||'',120,false):null;
  if(sighted&&(!sightedOn||sightedOn>today()||String(sightedBy||'').trim().length<2))fail(400,'Say when and by whom the identity document was sighted (the date cannot be in the future).');
  await tx`insert into erp_private.beneficial_owners(client_id,full_name,identity_reference,kra_pin,ownership_percentage,control_basis,identity_type,nationality,holding_type,pep_status,identity_sighted,identity_sighted_on,identity_sighted_by,created_by) values(${cid},${text(p.full_name,160)},${text(p.identity_reference,100)},${text(p.kra_pin||'',11,false)||null},${number(p.ownership_percentage,0,100)},${text(p.control_basis,1000)},${idType},${text(p.nationality||'',80,false)||null},${holding},${pepStatus},${sightKnown?sighted:null},${sightedOn},${sightedBy?.trim()||null},${a.staff_id})`;
  await kycChanged(tx,a,cid,before,['BENEFICIAL_OWNERSHIP'],text(p.change_reason||'',2000,false)||'Owner or controller added');return {ok:true};
 }
 if(p.action==='owner_pin_amend'){
  const cid=uuid(p.client_id),ownerId=uuid(p.owner_id),expected=revision(p.revision);
  const pin=text(p.kra_pin,11).toUpperCase(),source=text(p.evidence_reference,200);
  if(!/^[A-Z][0-9]{9}[A-Z]$/.test(pin))fail(400,'Enter a KRA PIN with one letter, nine digits and one letter.');
  const owner=one(await tx`select o.revision,o.kra_pin from erp_private.beneficial_owners o
   join erp_private.clients c using(client_id)
   where o.owner_id=${ownerId} and o.client_id=${cid} and o.deleted_at is null and c.deleted_at is null
    and erp_private.client_allowed(o.client_id) for update of o`);
  if(owner.kra_pin===pin)return {ok:true,unchanged:true};
  if(String(owner.revision)!==expected)fail(409,'This owner record changed. Refresh it before correcting the PIN.');
  const before=await kycSnapshot(tx,cid);
  const updated=one(await tx`update erp_private.beneficial_owners set kra_pin=${pin},updated_by=${a.staff_id}
   where owner_id=${ownerId} and client_id=${cid} returning revision`);
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values)
   values(${a.auth_user_id},current_user,'beneficial_owners','PIN_AMENDED',${ownerId},
   ${tx.json({client_id:cid,revision:String(updated.revision),evidence_reference:source})})`;
  await kycChanged(tx,a,cid,before,['BENEFICIAL_OWNER_PIN'],`Owner KRA PIN corrected. Source: ${source}`);
  return {ok:true};
 }
 // Change the share of an owner already on the record. The new share, the evidence it rests on and who sighted it are recorded with the change.
 // The owners of a client may not add up to more than 100%. A client that is verified goes back for re-verification (kycChanged).
 if(p.action==='owner_share_amend'){
  const row=one(await tx`select * from erp_private.beneficial_owners where owner_id=${uuid(p.owner_id)} and deleted_at is null for update`);
  if(p.revision!==undefined&&p.revision!==null&&String(row.revision)!==String(p.revision))fail(409,'This owner record changed after the amendment was proposed. Check the record and propose the amendment again.');
  const share=number(p.ownership_percentage,0.01,100),ref=text(p.evidence_reference||'',200,false).trim();
  if(ref.length<5)fail(400,'Say which document supports the new share, for example “CR12 dated 20 Nov 2026”.');
  const on=date(p.sighted_on),by=text(p.sighted_by||'',120,false).trim();
  if(!on||on>today())fail(400,'Enter the date the evidence was sighted (not in the future).');if(by.length<2)fail(400,'Say who sighted the evidence.');
  const others=Number((await tx`select coalesce(sum(coalesce(ownership_percentage,0)),0) t from erp_private.beneficial_owners where client_id=${row.client_id} and deleted_at is null and owner_id<>${row.owner_id}`)[0].t);
  if(others+share>100.00001)fail(400,`The owners of this client would hold ${Math.round((others+share)*100)/100}%. Their shares cannot add to more than 100%.`);
  const before=await kycSnapshot(tx,row.client_id),old=Number(row.ownership_percentage||0);
  await tx`update erp_private.beneficial_owners set ownership_percentage=${share},updated_by=${a.staff_id} where owner_id=${row.owner_id}`;
  await kycChanged(tx,a,row.client_id,before,['BENEFICIAL_OWNERSHIP'],`Share of ${row.full_name} changed from ${old}% to ${share}%. Evidence: ${ref}; sighted by ${by} on ${on}. ${text(p.change_reason||'',1000,false)}`.trim().slice(0,2000));
  return {ok:true,owner_id:row.owner_id,from:old,to:share};
 }
 // Step 3: directors, shareholders and trustees as data, the ownership link between entities, and the group profile. The database repeats
 // every rule below (see 20261109260000_ownership_parties.sql); these messages are the friendly versions.
 if(p.action==='party_add'){
  const cid=uuid(p.client_id);one(await tx`select client_id from erp_private.clients where client_id=${cid} and deleted_at is null`);const before=await kycSnapshot(tx,cid);
  const role=choice(p.role,['Director','Shareholder','Trustee']),kind=choice(p.party_kind,['Individual','Entity']),appointed=date(p.appointed_on);
  if(!appointed||appointed>today())fail(400,'Enter the date the person or entity was appointed or acquired the shares (not in the future).');
  const holder=p.holder_client_id?uuid(p.holder_client_id):null;
  if(holder){if(role!=='Shareholder'||kind!=='Entity')fail(400,'Only a shareholder that is an entity can be linked to another client.');if(holder===cid)fail(400,'A client cannot be its own shareholder.');one(await tx`select client_id from erp_private.clients where client_id=${holder} and deleted_at is null`);
   if((await tx`select erp_private.ownership_reaches(${holder}::uuid,${cid}::uuid) as loop`)[0].loop)fail(400,'That would make the ownership chain a loop: this client already holds that shareholder, directly or through other entities.');}
  const identity=text(p.identity_reference||'',100,false)||null;if(kind==='Individual'&&!identity)fail(400,'Record the identity reference (national ID or passport) of the individual.');
  let pct:number|null=null;
  if(role==='Shareholder'){pct=number(p.shareholding_percentage,0.0001,100);const total=Number((await tx`select coalesce(sum(shareholding_percentage),0) as t from erp_private.client_parties where client_id=${cid} and role='Shareholder' and ceased_on is null`)[0].t);if(total+pct>100.00001)fail(400,`Current shareholdings already add up to ${total} percent; adding ${pct} would exceed 100 percent.`);}
  else if(p.shareholding_percentage!==undefined&&p.shareholding_percentage!==''&&p.shareholding_percentage!==null)fail(400,'A shareholding percentage applies to shareholders only.');
  const evidence=p.evidence_id?uuid(p.evidence_id):null;if(evidence)one(await tx`select evidence_id from erp_private.client_kyc_evidence where evidence_id=${evidence} and client_id=${cid} and deleted_at is null`);
  const [row]=await tx`insert into erp_private.client_parties(client_id,role,party_kind,full_name,identity_reference,kra_pin,holder_client_id,shareholding_percentage,share_class,appointed_on,evidence_id,created_by)
   values(${cid},${role},${kind},${text(p.full_name,160)},${identity},${text(p.kra_pin||'',11,false)||null},${holder},${pct},${role==='Shareholder'?(text(p.share_class||'',60,false)||null):null},${appointed},${evidence},${a.staff_id}) returning party_id`;
  await kycChanged(tx,a,cid,before,['PARTIES_'+role.toUpperCase()],text(p.change_reason||'',2000,false)||(role+' recorded'));return {ok:true,party_id:row.party_id};
 }
 if(p.action==='party_end'){
  const row=one(await tx`select * from erp_private.client_parties where party_id=${uuid(p.party_id)} for update`);if(String(row.revision)!==revision(p.revision))fail(409,'This record changed. Refresh first.');
  if(row.ceased_on)fail(400,'This record has already ended.');const before=await kycSnapshot(tx,row.client_id);
  const ended=date(p.ceased_on);if(!ended||ended>today())fail(400,'Enter the end date (not in the future).');if(ended<String(row.appointed_on).slice(0,10))fail(400,'The end date cannot be before the appointment date.');
  const reason=text(p.end_reason,1000);if(reason.length<10)fail(400,'Record why this ended or was entered in error (at least 10 characters).');
  await tx`update erp_private.client_parties set ceased_on=${ended},end_reason=${reason},ended_by=${a.staff_id} where party_id=${row.party_id}`;
  await kycChanged(tx,a,row.client_id,before,['PARTIES_'+String(row.role).toUpperCase()],reason);return {ok:true};
 }
 if(p.action==='group_profile_save'){
  const cid=uuid(p.client_id);one(await tx`select client_id from erp_private.clients where client_id=${cid} and deleted_at is null`);const before=await kycSnapshot(tx,cid);
  const old=(await tx`select * from erp_private.client_group_profile where client_id=${cid} for update`)[0];if(old&&String(old.revision)!==revision(p.revision))fail(409,'The group profile changed. Refresh first.');
  const status=choice(p.group_status,['Standalone','Part of a group']),other=choice(p.operates_in_other_countries||'To confirm',['Yes','No','To confirm']);
  const parentClient=status==='Part of a group'&&p.ultimate_parent_client_id?uuid(p.ultimate_parent_client_id):null;
  if(parentClient){if(parentClient===cid)fail(400,'A client cannot be its own ultimate parent.');one(await tx`select client_id from erp_private.clients where client_id=${parentClient} and deleted_at is null`);}
  const pname=status==='Part of a group'?(text(p.ultimate_parent_name||'',200,false)||null):null,pcountry=status==='Part of a group'?(text(p.ultimate_parent_country||'',100,false)||null):null;
  if(status==='Part of a group'&&!parentClient&&(!pname||!pcountry))fail(400,'Name the ultimate parent and its country, or choose the parent from your clients.');
  await tx`insert into erp_private.client_group_profile(client_id,group_status,ultimate_parent_client_id,ultimate_parent_name,ultimate_parent_country,operates_in_other_countries,note,assessed_by)
   values(${cid},${status},${parentClient},${pname},${pcountry},${other},${text(p.note||'',2000,false)},${a.staff_id})
   on conflict(client_id) do update set group_status=excluded.group_status,ultimate_parent_client_id=excluded.ultimate_parent_client_id,ultimate_parent_name=excluded.ultimate_parent_name,ultimate_parent_country=excluded.ultimate_parent_country,operates_in_other_countries=excluded.operates_in_other_countries,note=excluded.note,assessed_by=excluded.assessed_by`;
  await kycChanged(tx,a,cid,before,['GROUP_PROFILE'],text(p.change_reason||'',2000,false)||'Group profile updated');return {ok:true};
 }
 // Step 4: licences and permits per client. The database repeats the rules below (see 20261109261000_client_licences.sql).
 // A licence change does not send the KYC file back for re-verification: a yearly renewal should not undo a verified KYC file.
 if(p.action==='licence_add'){
  const cid=uuid(p.client_id);one(await tx`select client_id from erp_private.clients where client_id=${cid} and deleted_at is null`);
  const type=one(await tx`select type_code,authority from erp_private.licence_types where type_code=${text(p.licence_type,30)} and rule_status<>'Retired'`);
  const number=text(p.licence_number,100);if(number.length<2)fail(400,'Enter the licence or permit number.');
  const authority=text(p.issuing_authority||'',200,false)||String(type.authority||'');if(authority.length<2)fail(400,'Enter the issuing authority.');
  const description=text(p.description||'',300,false)||'';if(type.type_code==='OTHER'&&description.length<3)fail(400,'Describe what this licence or permit is for.');
  const issued=p.issued_on?date(p.issued_on):null,expires=date(p.expires_on);
  if(!expires)fail(400,'Enter the expiry date.');if(issued&&issued>today())fail(400,'The issue date cannot be in the future.');if(issued&&expires<=issued)fail(400,'The expiry date must be after the issue date.');
  const evidence=p.evidence_id?uuid(p.evidence_id):null;if(evidence)one(await tx`select evidence_id from erp_private.client_kyc_evidence where evidence_id=${evidence} and client_id=${cid} and deleted_at is null`);
  const renews=p.renews_licence_id?uuid(p.renews_licence_id):null;
  let old:any=null;
  if(renews){old=one(await tx`select * from erp_private.client_licences where licence_id=${renews} and client_id=${cid} and ended_on is null for update`);
   if(old.licence_type!==type.type_code)fail(400,'A renewal must be for the same type of licence.');if(String(expires)<=String(old.expires_on).slice(0,10))fail(400,'A renewal must expire after the licence it renews.');}
  // The old entry is ended first, so a renewal can keep the same licence number (only one current entry per number is allowed).
  if(old)await tx`update erp_private.client_licences set ended_on=${today()},end_reason=${'Renewed by licence '+number+', expiring '+expires},ended_by=${a.staff_id} where licence_id=${old.licence_id}`;
  const [row]=await tx`insert into erp_private.client_licences(client_id,licence_type,licence_number,issuing_authority,description,issued_on,expires_on,evidence_id,renews_licence_id,created_by)
   values(${cid},${type.type_code},${number},${authority},${description},${issued},${expires},${evidence},${renews},${a.staff_id}) returning licence_id`;
  return {ok:true,licence_id:row.licence_id};
 }
 if(p.action==='licence_end'){
  const row=one(await tx`select * from erp_private.client_licences where licence_id=${uuid(p.licence_id)} for update`);if(String(row.revision)!==revision(p.revision))fail(409,'This record changed. Refresh first.');
  if(row.ended_on)fail(400,'This licence has already been ended.');
  const reason=text(p.end_reason,1000);if(reason.length<10)fail(400,'Record why this licence is being ended: surrendered, cancelled, no longer needed or entered in error (at least 10 characters).');
  await tx`update erp_private.client_licences set ended_on=${today()},end_reason=${reason},ended_by=${a.staff_id} where licence_id=${row.licence_id}`;
  return {ok:true};
 }
 // Step 5: service profiles, the references for each service and the project file checklist. The checklist only shows what is present or
 // missing; it blocks nothing. The database repeats the Partner rules (see 20261109262000_service_profiles.sql).
 if(p.action==='engagement_checklist'){
  const pid=uuid(p.project_id);const project=one(await tx`select p.project_id,p.client_id,p.service_code,p.status,s.service_name,s.service_group from erp_private.projects p join erp_private.services s using(service_code) where p.project_id=${pid} and p.deleted_at is null and erp_private.project_allowed(p.project_id)`);
  const profile=(await tx`select engine,engine_state,note from erp_private.service_profiles where service_code=${project.service_code}`)[0]||null;
  const references=await tx`select reference_id,kind,reference,rule_status,source_note,confirmed_at,revision from erp_private.service_references where service_code=${project.service_code} and rule_status<>'Retired' order by kind,reference`;
  const fileItems=await tx`select * from erp_private.project_file_checklist(${pid}::uuid)`;
  const letter=fileItems.find((x:any)=>x.item_key==='letter');
  const billingLocked=!!letter&&!letter.present;
  const physicalReference=billingLocked?await confirmedLetterReferenceOnFile(tx,project.client_id,today()):null;
  const items=physicalReference===null?fileItems:fileItems.map((item:any)=>item.item_key==='letter'
   ?{...item,present:true,label:'Confirmed physical engagement letter on file',check_kind:'Record'}:item);
  const missing=items.filter((x:any)=>x.required&&!x.present).length;
  return {service:{service_code:project.service_code,service_name:project.service_name,service_group:project.service_group},profile,references,items,required_missing:missing,billing_locked:billingLocked};
 }
 if(p.action==='reference_service_add'){
  if(a.category_code!=='PARTNER')fail(403,'Only a Partner can add a standard or law reference to a service.');
  const svc=one(await tx`select service_code from erp_private.services where service_code=${text(p.service_code,20)}`);
  const kind=choice(p.kind,['Standard','Law','Guidance']),ref=text(p.reference,500);if(ref.length<3)fail(400,'Describe the standard, law or guidance.');
  const [row]=await tx`insert into erp_private.service_references(service_code,kind,reference,created_by) values(${svc.service_code},${kind},${ref},${a.staff_id}) returning reference_id`;
  return {ok:true,reference_id:row.reference_id};
 }
 if(p.action==='reference_service_confirm'){
  if(a.category_code!=='PARTNER')fail(403,'Only a Partner can record the Compliance Lead\'s confirmation of a reference.');
  const row=one(await tx`select * from erp_private.service_references where reference_id=${uuid(p.reference_id)} for update`);if(String(row.revision)!==revision(p.revision))fail(409,'This reference changed. Refresh first.');
  if(row.rule_status==='Retired')fail(400,'A retired reference stays retired.');
  const status=choice(p.rule_status,['Confirmed','Retired']);if(status==='Confirmed'&&row.rule_status==='Confirmed')fail(400,'This reference is already confirmed.');
  const source=text(p.source_note,1000);if(source.length<10)fail(400,status==='Confirmed'?'Record where the Compliance Lead confirmed this in writing (for example a memo and its date), at least 10 characters.':'Record why this reference is retired, at least 10 characters.');
  await tx`update erp_private.service_references set rule_status=${status},source_note=${source},confirmed_by=${a.staff_id} where reference_id=${row.reference_id}`;
  return {ok:true};
 }
 if(p.action==='compliance_evidence_save'||p.action==='compliance_evidence_remove'){
  const cid=uuid(p.client_id);one(await tx`select client_id from erp_private.clients where client_id=${cid}`);
  if(!(await tx`select client_id from erp_private.client_compliance where client_id=${cid}`).length)fail(400,'Save the client KYC profile first, then record its evidence.');
  const before=await kycSnapshot(tx,cid),rules=await kycRules(tx),reason=text(p.change_reason||'',2000,false);
  if(p.action==='compliance_evidence_save'){const row=await addEvidence(tx,a,cid,p,rules);await kycChanged(tx,a,cid,before,row.covered_items,reason||'Evidence added');return {ok:true,evidence_id:row.evidence_id};}
  const row=one(await tx`select * from erp_private.client_kyc_evidence where evidence_id=${uuid(p.evidence_id)} and client_id=${cid} and deleted_at is null for update`);
  if(String(row.revision)!==revision(p.revision))fail(409,'This evidence record changed. Refresh first.');
  await tx`update erp_private.client_kyc_evidence set deleted_at=now() where evidence_id=${row.evidence_id}`;
  await kycChanged(tx,a,cid,before,row.covered_items,reason||'Evidence removed');return {ok:true};
 }
 if(p.action==='compliance_save'){
  const cid=uuid(p.client_id);one(await tx`select client_id from erp_private.clients where client_id=${cid}`);const old=(await tx`select * from erp_private.client_compliance where client_id=${cid} for update`)[0];if(old&&String(old.revision)!==revision(p.revision))fail(409,'The compliance file changed. Refresh first.');
  // Every client is screened for PEP status, whatever its sector or risk rating. A profile without a recorded status is not saved, so it never reaches the Manager.
  const pepStatus=PEP_STATUSES.includes(String(p.pep_status||''))?String(p.pep_status):null;if(!pepStatus)fail(400,'Record the PEP status: not a PEP, a PEP, or a family member or close associate of a PEP.');
  const pepNote=text(p.pep_note||'',1000,false);if(pepStatus!=='Not a PEP'&&pepNote.length<10)fail(400,'Record who the PEP is and the relationship, in at least 10 characters.');
  const before=await kycSnapshot(tx,cid),inc=date(p.incorporation_date);if(inc&&inc>today())fail(400,'Incorporation date cannot be in the future.');
  // Step 2: when the client has a Legal structure + Subcategory, the KYC entity type follows it (the database enforces this); a client without one still chooses.
  const master=(await tx`select t.kyc_entity_type from erp_private.clients c join erp_private.legal_structure_types t on t.structure=c.legal_structure and t.subtype=c.legal_subtype where c.client_id=${cid}`)[0];
  const next:any={entity_type:master?master.kyc_entity_type:choice(p.entity_type,['Company','Partnership','Sole proprietor','Other']),risk_rating:choice(p.risk_rating,['Low','Medium','High']),pep_status:pepStatus,is_pep:pepStatus!=='Not a PEP',sanctions_date:date(p.sanctions_date),sanctions_result:text(p.sanctions_result||'',2000,false),conflict_checked:p.conflict_checked===true,review_due:date(p.review_due),notes:text(p.notes||'',4000,false)};
  const client=one(await tx`select incorporation_date,is_pie,sme_audit_exempt,audit_requested from erp_private.clients where client_id=${cid}`);
  const changed=KYC_FIELDS.filter(k=>{const was=old?.[k],now=next[k];return ['sanctions_date','review_due'].includes(k)?isoDay(was)!==now:String(was??'')!==String(now??'');});
  if(isoDay(client.incorporation_date)!==inc||client.is_pie!==(p.is_pie===true)||client.sme_audit_exempt!==(p.sme_audit_exempt===true)||client.audit_requested!==(p.audit_requested===true))changed.push('client_profile');
  await tx`update erp_private.clients set incorporation_date=${inc},is_pie=${p.is_pie===true},sme_audit_exempt=${p.sme_audit_exempt===true},audit_requested=${p.audit_requested===true} where client_id=${cid}`;
  await tx`insert into erp_private.client_compliance(client_id,entity_type,risk_rating,is_pep,pep_status,pep_note,pep_screened_on,pep_screened_by,sanctions_date,sanctions_result,conflict_checked,review_due,notes,last_edited_by)
   values(${cid},${next.entity_type},${next.risk_rating},${next.is_pep},${next.pep_status},${pepNote||null},current_date,${a.staff_id},${next.sanctions_date},${next.sanctions_result},${next.conflict_checked},${next.review_due},${next.notes},${a.staff_id})
   on conflict(client_id) do update set entity_type=excluded.entity_type,risk_rating=excluded.risk_rating,is_pep=excluded.is_pep,pep_status=excluded.pep_status,pep_note=excluded.pep_note,pep_screened_on=excluded.pep_screened_on,pep_screened_by=excluded.pep_screened_by,sanctions_date=excluded.sanctions_date,sanctions_result=excluded.sanctions_result,conflict_checked=excluded.conflict_checked,review_due=excluded.review_due,notes=excluded.notes`;
  // Legacy callers may still send document links; they become upload-form evidence records.
  const rules=await kycRules(tx);
  for(const [key,rule] of LEGACY_DOCS)if(p[key]){const doc=uuid(p[key]);if(!(await tx`select evidence_id from erp_private.client_kyc_evidence where client_id=${cid} and document_type=${rule} and document_id=${doc} and deleted_at is null`).length){const d=one(await tx`select uploaded_at from erp_private.documents where document_id=${doc} and client_id=${cid} and category='Permanent File' and is_locked`);await addEvidence(tx,a,cid,{document_type:rule,evidence_form:'upload',document_id:doc,evidence_date:isoDay(d.uploaded_at)},rules);changed.push(rule);}}
  if(!old)return {ok:true};
  const version=await kycChanged(tx,a,cid,before,changed,text(p.change_reason||'',2000,false)||('Updated: '+changed.join(', ')));
  return {ok:true,changed_items:changed,change_version:version};
 }
 if(p.action==='compliance_verify'||p.action==='edd_approve'){
  const c=one(await tx`select x.*,c.missing_fields,c.legal_structure,c.legal_subtype from erp_private.client_compliance x join erp_private.clients c using(client_id) where client_id=${uuid(p.client_id)} for update of x`);
  if(String(c.revision)!==revision(p.revision))fail(409,'Compliance details changed. Refresh first.');
  if(p.action==='edd_approve'){if(!(await tx`select erp_private.is_mlro() as ok`)[0].ok)fail(403,'Only the Engagement Partner or the appointed MLRO may approve enhanced due diligence.');if(!c.verified_by)fail(400,'Verify the KYC file first.');await tx`update erp_private.client_compliance set edd_approved_by=${a.staff_id},edd_approved_at=now(),notes=notes||E'\nEDD: '||${text(p.reason,2000)} where client_id=${c.client_id}`;return {ok:true};}
  if(!c.pep_status)fail(400,'Record the PEP status before verifying this KYC file.');
  if(c.last_edited_by===a.staff_id)fail(403,'You made the latest KYC change. A different Manager or Partner must verify this file.');
  const pending=await tx`select version_id,recorded_by from erp_private.client_kyc_change_versions where client_id=${c.client_id} and status='Pending review' for update`;
  if(pending.some((v:any)=>v.recorded_by===a.staff_id))fail(403,'You recorded a pending KYC change. A different Manager or Partner must verify this file.');
  if(c.missing_fields.length||!c.legal_structure||!c.conflict_checked||!c.sanctions_date||!c.sanctions_result||!c.review_due)fail(400,'Complete client fields, conflict review, screening and next review date.');
  const evidence=await tx`select * from erp_private.client_kyc_evidence where client_id=${c.client_id} and deleted_at is null`,required=await kycRequiredCodes(tx,c.legal_structure,c.legal_subtype),gaps=kycGaps(c.entity_type,await kycRules(tx),evidence,today(),required);
  if(gaps.length)fail(400,'Current KYC evidence is missing or expired for: '+gaps.join(', ')+'.');
  if((required?required.includes('BENEFICIAL_OWNERSHIP'):c.entity_type==='Company')&&!(await tx`select owner_id from erp_private.beneficial_owners where client_id=${c.client_id} and deleted_at is null`).length)fail(400,'This client’s KYC requires at least one beneficial owner or controller record.');
  // The owners of a client account for the whole of it. A file with owners recorded is verified only when their shares total 100%.
  const shares=(await tx`select count(*)::int n,coalesce(sum(ownership_percentage),0)::float8 total from erp_private.beneficial_owners where client_id=${c.client_id} and deleted_at is null`)[0];
  if(shares.n&&Math.abs(Number(shares.total)-100)>0.02)fail(400,`The recorded owners’ shares add to ${Math.round(Number(shares.total)*100)/100}%. They must total 100% before the KYC file is verified. Correct the owners on the client record first.`);
  await tx`update erp_private.client_kyc_change_versions set status='Approved',reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${text(p.review_note||'',2000,false)||'Verified with the KYC file'} where client_id=${c.client_id} and status='Pending review'`;
  await tx`update erp_private.client_compliance set verified_by=${a.staff_id},verified_at=now() where client_id=${c.client_id}`;return {ok:true};
 }
 const project=one(await tx`select p.*,c.is_pie,c.primary_sector,c.sme_audit_exempt,c.audit_requested from erp_private.projects p join erp_private.clients c using(client_id) where project_id=${uuid(p.project_id)} for update of p`);
 const e=(await tx`select * from erp_private.engagement_controls where project_id=${project.project_id} for update`)[0];
 if(p.action==='engagement_read'){
  const k=(await tx`select * from erp_private.client_compliance where client_id=${project.client_id}`)[0];
  const iso=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10);
  const physicalReference=await confirmedLetterReferenceOnFile(tx,project.client_id,today());
  const checks=[{label:'Current client KYC verified',ok:!!k?.verified_by&&!!k.review_due&&iso(k.review_due)>=today()},{label:'Enhanced due diligence (if required)',ok:!k?.is_pep&&k?.risk_rating!=='High'||!!k?.edd_approved_by},{label:'Signed engagement letter verified by PDF or physical reference',ok:physicalReference!==null||!!e?.signed_letter_id&&!!e.letter_verified_by&&(!e.letter_expires_on||iso(e.letter_expires_on)>=today())}];
  {const gate=(await tx`select erp_private.aml_gate_enforced() as on,erp_private.aml_cleared(${project.client_id}) as ok`)[0];checks.push({label:'POCAMLA: MLRO decision'+(gate.on?'':' (not yet required by the firm)'),ok:!gate.on||!!gate.ok});}
  if(project.service_code.startsWith('AUD-')&&project.sme_audit_exempt)checks.push({label:'Optional audit requested by client',ok:project.audit_requested});
  {const gaps=(await tx`select erp_private.project_team_gaps(${project.project_id}::uuid) g`)[0].g as string[];checks.push({label:'Project team: at least one Assistant, Supervisor, Manager and Partner'+(gaps.length?` (missing ${gaps.map((g:string)=>g.toLowerCase()).join(', ')})`:''),ok:gaps.length===0});}
  if(project.budget_required){const why=(await tx`select erp_private.project_budget_block(${project.project_id}::uuid) why`)[0].why;checks.push({label:'Project budget approved'+(why?'. '+why:''),ok:!why});}
  return {checks,physical_letter_reference:physicalReference,is_audit:project.service_code.startsWith('AUD-'),controls:e||null};
 }
 if(p.action==='engagement_save_activate'){
  await engagementAction(tx,a,{...p,action:'engagement_save'});
  return await engagementAction(tx,a,{...p,action:'engagement_activate'});
 }
 if(p.action==='engagement_save'){
  if(e&&String(e.revision)!==revision(p.revision))fail(409,'Engagement controls changed. Refresh first.');if(e?.stage==='Finalized')fail(400,'The engagement is finalized.');
  const letter=p.signed_letter_id?uuid(p.signed_letter_id):null;if(letter)one(await tx`select document_id from erp_private.documents where document_id=${letter} and project_id=${project.project_id} and category='Signed Engagement Letters' and mime_type='application/pdf' and is_locked`);
  const sectors=await currentSectors(tx,project.client_id);
  const isAudit=project.service_code.startsWith('AUD-'),required=isAudit&&(project.is_pie||[...sectors,project.primary_sector].some((x:any)=>['Financial Services','Public Sector'].includes(x))||p.eqr_required===true);
  const reviewer=isAudit&&p.eqr_reviewer_id?uuid(p.eqr_reviewer_id):null,clearance=isAudit&&p.eqr_document_id?uuid(p.eqr_document_id):null;
  const preservedClearance=clearance&&e?.eqr_document_id===clearance&&e?.eqr_reviewer_id===reviewer&&e?.eqr_cleared_by;
  if(clearance&&!preservedClearance){if(a.category_code!=='PARTNER')fail(403,'Only the Engagement Partner can record EQR clearance.');if(!reviewer||reviewer===a.staff_id)fail(400,'Choose an independent reviewer.');one(await tx`select staff_id from erp_private.assignment_candidates() where staff_id=${reviewer} and category_code in ('PARTNER','MANAGER') and firm_id=${project.handling_firm_id}`);
   if((await tx`select staff_id from erp_private.project_assignments where project_id=${project.project_id} and staff_id=${reviewer} and deleted_at is null`).length)fail(400,'The EQR reviewer must be independent of the engagement team.');
   one(await tx`select document_id from erp_private.documents where document_id=${clearance} and project_id=${project.project_id} and category in ('Current Year Audit','Final Reports')`);
  }
  await tx`insert into erp_private.engagement_controls(project_id,signed_letter_id,letter_verified_by,letter_expires_on,stage,eqr_required,eqr_reviewer_id,eqr_document_id,eqr_cleared_by,notes)
   values(${project.project_id},${letter},${letter?a.staff_id:null},${date(p.letter_expires_on)},${choice(p.stage,isAudit?['Scoping','Proposal','Accepted','Planning','Fieldwork','Manager Review','EQR']:['Scoping','Proposal','Accepted','Planning','Fieldwork','Manager Review'])},${required},${reviewer},${clearance},${clearance?(preservedClearance?e.eqr_cleared_by:a.staff_id):null},${text(p.notes||'',4000,false)})
   on conflict(project_id) do update set signed_letter_id=excluded.signed_letter_id,letter_verified_by=excluded.letter_verified_by,letter_expires_on=excluded.letter_expires_on,stage=excluded.stage,eqr_required=excluded.eqr_required,eqr_reviewer_id=excluded.eqr_reviewer_id,eqr_document_id=excluded.eqr_document_id,eqr_cleared_by=excluded.eqr_cleared_by,notes=excluded.notes`;
  return {ok:true};
 }
 if(p.action==='engagement_activate'){
  // A pending client activity change is a routine set-up review. It no longer stops activation; it is reported back and stays on the set-up review screen.
  const pendingSetupChange=(await tx`select change_id from erp_private.client_setup_change_sets where client_id=${project.client_id} and status='Pending review' limit 1`).length>0;
  const k=(await tx`select * from erp_private.client_compliance where client_id=${project.client_id}`)[0];
  const iso=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10);
  // Partner decision 30 Nov 2026: the opening TB no longer blocks activation. Ledger-based services are blocked at first posting instead (opening-tb-gate-rules.mjs).
  if(!k?.verified_by||!k.review_due||iso(k.review_due)<today())fail(400,'Verify the current client KYC file before activation. Open Clients → KYC / contacts.');
  if((k.is_pep||k.risk_rating==='High')&&!k.edd_approved_by)fail(400,'The Engagement Partner must approve enhanced due diligence.');
  // Partner decision 29 Nov 2026: the activation minimum is legal identity, owners and KYC, services and activities, and a year end a Manager confirmed against a source.
  const clientRow=(await tx`select client_id,company_name,kra_pin,legal_entity_type,year_end_month from erp_private.clients where client_id=${project.client_id}`)[0],minimum=await clientMinimum(tx,project.client_id,clientRow);
  const unmet=MINIMUM.filter(([key])=>minimum.states[key]!=='Done').map(([,label])=>label);
  if(unmet.length)fail(400,'Complete the client set-up before activation: '+unmet.join(', ')+'. Open the client file and look at the At a glance tab.');
  // A letter held in the physical file counts once it is recorded by reference and confirmed by a different Manager or Partner (letter_reference actions).
  const pdfLetterOk=!!(e?.signed_letter_id&&e.letter_verified_by&&!(e.letter_expires_on&&iso(e.letter_expires_on)<today()));
  if(!pdfLetterOk&&!(await confirmedLetterOnFile(tx,project.client_id,today())))fail(400,'Record the engagement letter and have it confirmed by a Manager or Partner (by reference or signed PDF) before activation.');
  if(project.sme_audit_exempt&&project.service_code.startsWith('AUD-')&&!project.audit_requested)fail(400,'Confirm that the client has requested an optional audit before activating it.');
  {const gaps=(await tx`select erp_private.project_team_gaps(${project.project_id}::uuid) g`)[0].g as string[];if(gaps.length)fail(400,teamGapMessage(gaps));}
  if(project.budget_required){const why=(await tx`select erp_private.project_budget_block(${project.project_id}::uuid) why`)[0].why;if(why)fail(400,why+' Open Finance & Billing, Budgets & WIP.');}
  await tx`update erp_private.projects set status='Active' where project_id=${project.project_id}`;
  const dependencies=await applyDependencyTasks(tx,a,project.project_id,today());
  await tx`select erp_private.ensure_project_channel(${project.project_id}::uuid)`;
  const [generated]=await tx`select erp_private.generate_project_tasks(${project.project_id}::uuid) generated`;
  const setups=await releaseWaiting(tx,a,project.project_id);
  const warnings=pendingSetupChange?['A client activity change is still waiting for review. The engagement is active; the change joins the dependency map when a Manager or Partner approves it.']:[];
  if(dependencies.skipped)warnings.push(dependencies.skipped);
  for(const why of setups.held)warnings.push('The tasks of the service template are still waiting. '+why);
  return {ok:true,project_status:'Active',generated:Number(generated.generated||0)+setups.created,warnings};
 }
 if(p.action==='engagement_finalize'){
  if(project.tax_master&&(await tx`select project_id from erp_private.project_schedules where project_id=${project.project_id} and enabled and ends_on>=(now() at time zone 'Africa/Nairobi')::date and frequency<>'Once-off'`).length)fail(400,'Archive closed monthly periods from Projects & tasks. End or pause the ongoing service schedule before finalising the master engagement.');
  if(project.service_code.startsWith('AUD-')&&a.category_code!=='PARTNER')fail(403,'The Engagement Partner must finalize an audit engagement.');
  if(project.status!=='Active'||!e)fail(400,'Activate the engagement and complete its review controls first.');
  if(project.service_code.startsWith('AUD-')&&e.eqr_required&&(!e.eqr_document_id||!e.eqr_cleared_by))fail(400,'Independent EQR clearance is required.');
  if((await tx`select task_id from erp_private.tasks where project_id=${project.project_id} and status not in ('Completed','Cancelled') and deleted_at is null`).length)fail(400,'Complete or cancel outstanding engagement tasks first.');
  if(project.service_code.startsWith('AUD-')&&!(await tx`select document_id from erp_private.documents where project_id=${project.project_id} and category='Final Reports' and is_locked`).length)fail(400,'Upload the final signed report first.');
  await tx`update erp_private.engagement_controls set stage='Finalized',finalized_by=${a.staff_id},finalized_at=now() where project_id=${project.project_id}`;
  await tx`update erp_private.projects set status='Archived' where project_id=${project.project_id}`;return {ok:true};
 }
}
