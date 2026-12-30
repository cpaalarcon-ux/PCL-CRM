import {fail,text,uuid,choice,date,revision,branches} from './validation.mjs';
import {one,leader} from './suite-actions.ts';
import {cleanScoping,leadFacts} from './lead-scoping-rules.mjs';
import {leadQualificationChecks,publicSourceUrl} from './lead-intake-rules.mjs';
import {leadIntakeAction} from './lead-intake-actions.ts';
import {linkLeadContact} from './contact-index-actions.ts';
import {leadDocumentAction,copyLeadDocuments} from './lead-document-actions.ts';
export async function leadAction(tx:any,a:any,p:any,run?:(input:any)=>Promise<any>,storage?:any):Promise<any>{
 if(['lead_documents_read','lead_document_remove'].includes(p.action))return leadDocumentAction(tx,a,p);
 if(!['lead_save','lead_convert'].includes(p.action))return leadIntakeAction(tx,a,p,run);
 if(p.action==='lead_convert')leader(a);else if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Your role cannot work on leads.');
 if(p.lead_id&&a.category_code==='ASSISTANT')fail(403,'An Assistant adds leads. A Supervisor, Manager or Partner updates them.');
 const old=p.lead_id?one(await tx`select * from erp_private.leads where lead_id=${uuid(p.lead_id)} for update`):null;
 if(p.action==='lead_convert'&&old?.stage==='Converted')return {client_id:old.client_id,already_converted:true};
 if(old&&String(old.revision)!==revision(p.revision))fail(409,'This lead changed. Refresh before saving.');
 if(p.action==='lead_save'){
  const codes=(await tx`select code from erp_private.activity_codes where is_active`).map((r:any)=>r.code),sc=cleanScoping(p,codes);if(!sc.ok)fail(400,sc.error);const q=sc.value;
  const intake={...old?.intake};
  for(const key of ['secondary_activity','ownership_reference','tax_obligations','kyc_references','aml_reference']){
   if(Object.hasOwn(p,key))intake[key]=text(p[key]||'',key.endsWith('references')?1500:500,false);
  }
  if(Object.hasOwn(p,'year_end_day')){
   const day=p.year_end_day?Number(p.year_end_day):null;
   if(day!==null&&(!q.expected_year_end||!Number.isInteger(day)||day<1||day>new Date(Date.UTC(2000,q.expected_year_end,0)).getUTCDate()))fail(400,'Check the year-end day and month.');
   intake.year_end_day=day;
  }
  const saveScoping=(id:string)=>tx`update erp_private.leads set expected_year_end=${q.expected_year_end},entity_type=${q.entity_type},
   registration_number=${q.registration_number},directors=${tx.array(q.directors)},activity_code=${q.activity_code},engagement_scope=${q.engagement_scope},
   proposed_fee=${q.proposed_fee},fee_frequency=${q.fee_frequency},intake=${tx.json(intake)} where lead_id=${id}`;
  if(old?.stage==='Converted'){
   leader(a);
   if(!old.client_id)fail(400,'The client link is missing.');
   one(await tx`select client_id from erp_private.clients where client_id=${old.client_id} and deleted_at is null and erp_private.client_allowed(client_id)`);
   if((await tx`select 1 from erp_private.lead_intake_handoffs where lead_id=${old.lead_id}`).length)fail(409,'This handoff is confirmed. Record later changes through Client Set-up.');
   if(intake.brs_verification&&(q.registration_number!==old.registration_number||q.entity_type!==old.entity_type))fail(409,'Record changes to the verified identity through Client Set-up.');
   await saveScoping(old.lead_id);
   return {lead_id:old.lead_id};
  }
  const firm=uuid(p.firm_id),name=text(p.company_name,200),sector=text(p.primary_sector,100),branch=choice(p.branch_location,branches),service=text(p.service_code,80),pin=p.kra_pin?text(p.kra_pin,11).toUpperCase():null;
  const [uatScope]=await tx`select erp_private.uat_scope_enabled() enabled`,isUatFixture=!!uatScope.enabled&&/^UAT Fictional\b/i.test(name);
  if(uatScope.enabled&&!old&&!isUatFixture)fail(400,'This staging workspace accepts fictional test leads only. Start the company name with “UAT Fictional”.');
  if(pin&&!/^[A-Z][0-9]{9}[A-Z]$/.test(pin))fail(400,'Check the KRA PIN format.');
  const email=text(p.email||'',200,false);if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Check the contact email address.');
  one(await tx`select firm_id from erp_private.firms where firm_id=${firm} and is_active and deleted_at is null and erp_private.firm_allowed(firm_id)`);
  one(await tx`select sector_id from erp_private.sectors where name=${sector} and deleted_at is null`);
  one(await tx`select service_code from erp_private.services where service_code=${service}`);
  if(old&&old.firm_id!==firm)fail(400,'Keep the same handling firm or create a separate lead.');
  const stage=choice(p.stage||'New Lead',['New Lead','Contacted','Scoping & KYC','Proposal Sent','Negotiation','Accepted','Lost']),temperature=choice(p.temperature||'Cold',['Cold','Warm','Hot']),source=choice(p.lead_source,['Referral','Website','Networking','Existing Client (Cross-sell)','Tender','Other']),contact=text(p.contact_name||'',160,false),phone=text(p.phone||'',40,false),notes=text(p.notes||'',8000,false),followup=date(p.followup_date);
  const sourceUrl=Object.hasOwn(p,'public_source_url')?publicSourceUrl(p.public_source_url):old?.public_source_url;
  if(p.public_source_url&&!sourceUrl)fail(400,'Enter an HTTPS public source URL.');
  if(old?.public_source_url&&!sourceUrl)fail(400,'Keep the original public source on the lead.');
  const sourceRef=text(p.public_source_reference??old?.public_source_reference??'',200,false);
  const seenOn=date(p.public_source_seen_on??old?.public_source_seen_on);
  if(sourceUrl&&!old&&stage!=='New Lead')fail(400,'Add public source leads to the inbox before qualifying them.');
  if(sourceUrl&&(!sourceRef||!seenOn))fail(400,'Record the public item reference and date found.');
  const changedIdentity=old&&(old.company_name!==name||old.registration_number!==q.registration_number||old.entity_type!==q.entity_type||old.kra_pin!==pin);
  if(changedIdentity)delete intake.brs_verification;
  if(p.confirm_brs==='yes'){
   leader(a);
   if(!sourceUrl||!q.registration_number||!q.entity_type)fail(400,'Record the public source, registered entity type and BRS registration number first.');
   intake.brs_verification={reference:text(p.brs_reference,250),company_name:name,registration_number:q.registration_number,
    entity_type:q.entity_type,verified_by:a.staff_id,verified_at:new Date().toISOString()};
  }
  const courtReference=Object.hasOwn(p,'court_reference')?text(p.court_reference,250,false):intake.court_review?.reference;
  if(intake.court_review&&!courtReference)fail(400,'Keep the court matter reference so the review stays on record.');
  if(courtReference&&(courtReference!==intake.court_review?.reference||changedIdentity)){
   intake.court_review={reference:courtReference,reported_by:a.staff_id,reported_at:new Date().toISOString()};
  }
  if(p.clear_court==='yes'){
   if(a.category_code!=='PARTNER')fail(403,'Only a Partner can clear a court matter.');
   const court=intake.court_review;
   if(!court||court.reported_by===a.staff_id)fail(400,'A different Partner must review the recorded court matter.');
   intake.court_review={...court,review_reference:text(p.court_review_reference,250),
    reviewed_by:a.staff_id,reviewed_at:new Date().toISOString()};
  }
  if(stage==='Accepted'&&old?.stage!=='Accepted'){
   const hold=leadQualificationChecks({public_source_url:sourceUrl,company_name:name,registration_number:q.registration_number,entity_type:q.entity_type,intake}).find(c=>!c.ok);
   if(hold)fail(400,hold.pending);
  }
  if(Object.hasOwn(p,'public_source_url')||old?.public_source_url){
   await tx`select pg_advisory_xact_lock(hashtextextended(${'lead-inbox:'+firm},0))`;
   if(sourceUrl&&(await tx`select lead_id from erp_private.leads where firm_id=${firm} and deleted_at is null
    and lead_id is distinct from ${old?.lead_id??null}::uuid and request_id is distinct from ${p.request_id??null}::uuid and (
     (public_source_url=${sourceUrl} and lower(public_source_reference)=lower(${sourceRef}))
     or (${pin}::text is not null and kra_pin=${pin})
     or (${email}<>'' and lower(email)=lower(${email}))
     or (${phone.replace(/\D/g,'')}<>'' and regexp_replace(phone,'[^0-9]','','g')=${phone.replace(/\D/g,'')})
    ) limit 1`).length)fail(409,'A lead already matches this source item, PIN or contact. Check the inbox before adding it again.');
  }
  const saveSource=(id:string)=>tx`update erp_private.leads set
   public_source_url=${sourceUrl??null},public_source_reference=${sourceUrl?sourceRef:null},
   public_source_seen_on=${sourceUrl?seenOn:null} where lead_id=${id}`;
  if(old){await saveScoping(old.lead_id);
  if(sourceUrl||old.public_source_url)await saveSource(old.lead_id);
  await tx`update erp_private.leads set company_name=${name},kra_pin=${pin},contact_name=${contact},email=${email},phone=${phone},primary_sector=${sector},branch_location=${branch},service_code=${service},lead_source=${source},temperature=${temperature},stage=${stage},notes=${notes},followup_date=${followup} where lead_id=${old.lead_id}`;return {lead_id:old.lead_id};}
  const request=uuid(p.request_id),exists=await tx`select lead_id from erp_private.leads where request_id=${request}`;if(exists.length)return exists[0];
  const made=one(await tx`insert into erp_private.leads(request_id,firm_id,company_name,kra_pin,contact_name,email,phone,primary_sector,branch_location,service_code,lead_source,temperature,stage,notes,followup_date,owner_id,is_uat_fixture) values(${request},${firm},${name},${pin},${contact},${email},${phone},${sector},${branch},${service},${source},${temperature},${stage},${notes},${followup},${a.staff_id},${isUatFixture}) returning lead_id`);
  if(sourceUrl)await saveSource(made.lead_id);
  await saveScoping(made.lead_id);return made;
 }
 if(!old)fail(400,'Choose a lead to convert.');
 if(old.stage==='Lost')fail(400,'Reopen this lead before preparing a client record.');
 const hold=leadQualificationChecks(old).find(c=>!c.ok);
 if(hold)fail(400,hold.pending);
 let cid=p.client_id?uuid(p.client_id):null;
 if(cid){const client=one(await tx`select client_id,kra_pin from erp_private.clients where client_id=${cid}`);if(old.kra_pin&&client.kra_pin&&old.kra_pin!==client.kra_pin)fail(400,'The selected client has a different KRA PIN.');}
 else {
  // Serialise the duplicate check with other lead conversions; the PIN index also protects CRM imports.
  await tx`select pg_advisory_xact_lock(hashtextextended(${old.kra_pin||old.company_name.toLowerCase().replace(/\s+/g,' ')},0))`;
  if((await tx`select client_id from erp_private.clients where deleted_at is null and ((${old.kra_pin}::text is not null and kra_pin=${old.kra_pin}) or lower(regexp_replace(trim(company_name),'[[:space:]]+',' ','g'))=lower(regexp_replace(trim(${old.company_name}),'[[:space:]]+',' ','g')))` ).length)fail(409,'A matching client exists. Choose Link existing client to avoid a duplicate.');
  cid=crypto.randomUUID();await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,record_status,owner_staff_id,is_uat_fixture) values(${cid},${old.company_name},${old.kra_pin},${old.primary_sector},${old.branch_location},'Lead',${a.staff_id},${old.is_uat_fixture===true})`;
 }
 await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${cid},${old.firm_id}) on conflict(client_id,firm_id) do nothing`;
 one(await tx`select client_id from erp_private.client_firm_links where client_id=${cid} and firm_id=${old.firm_id} and deleted_at is null`);
 if(!p.client_id&&!old.public_source_url)for(const f of leadFacts(old)){await tx`insert into erp_private.client_field_facts(client_id,field_key,value,source_kind,source_reference,recorded_by) values(${cid},${f.field_key},${f.value},'Client statement',${'Lead '+old.lead_id},${a.staff_id})`;}
 await tx`update erp_private.leads set stage='Converted',client_id=${cid},converted_at=now() where lead_id=${old.lead_id}`;
 // A contact found in a public source is added only once the handoff confirms it.
 const contact=old.public_source_url?null:await linkLeadContact(tx,a,old,cid!,async()=>one(await tx`insert into erp_private.client_contacts(client_id,full_name,email_address,phone_number) values(${cid},${old.contact_name},${old.email},${old.phone}) returning contact_id`).contact_id);
 // Partner decision 29 Nov 2026: lead documents are copied, never moved, into the client's Permanent File.
 const copied=await copyLeadDocuments(tx,a,old,cid,storage);
 return {client_id:cid,documents_copied:copied,message:'Client record prepared.'+(copied?` ${copied} lead document${copied===1?' was':'s were'} copied to the Permanent File.`:'')+(contact==='To review'?' The lead’s contact differs from the client’s: decide it under Clients, Contacts, To review.':'')+' Complete KYC and the signed engagement letter before activating a project.'};
}
