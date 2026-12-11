import {uuid} from './validation.mjs';
import {one} from './suite-actions.ts';
import {minimumState,nextActions,readyForActivation,MINIMUM} from './client-glance-rules.mjs';
import {clientsWithUsableContact} from './client-contact-readiness.ts';
export {MINIMUM};
// Section A address of the iTax profile (11 Dec 2026): shown on the client file Overview. Recorded on Set-up as client-master facts.
export const ADDRESS_KEYS=['lr_number','building','street_road','city_town','county','district','locality','descriptive_address','po_box','postal_code','postal_town'];
// Client at a glance (29 Nov 2026): one read that gathers what is already recorded about a client and says what is still needed.
// It changes nothing. Every staff role that can see the client can read it; the flags and the year-end history are shown to Managers and Partners only.
export async function clientGlanceAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action!=='client_glance')return undefined;
 const cid=uuid(p.client_id),leader=['PARTNER','MANAGER'].includes(a.category_code);
 const c=one(await tx`select client_id,company_name,kra_pin,primary_sector,branch_location,record_status,legal_entity_type,year_end_month,year_end_day from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
 const {states,facts,kyc,owners,activities,obligations,lead,ye}=await clientMinimum(tx,cid,c);
 const names=new Map((await tx`select staff_id,full_name from erp_private.active_staff_names()`).map((r:any)=>[r.staff_id,r.full_name]));
 const flags=leader?await tx`select flag_id,flag_type,description,created_at from erp_private.client_data_flags where client_id=${cid} and status='OPEN' order by created_at`:[];
 return {client:c,can_manage:leader,minimum:states,ready_for_activation:readyForActivation(states),next_actions:nextActions(states,flags),
  kyc:kyc?{risk_rating:kyc.risk_rating,pep_status:kyc.pep_status,review_due:kyc.review_due,verified:!!kyc.verified_by,verified_at:kyc.verified_at}:null,owners,activities,obligations,
  lead:lead?{...lead,proposed_fee:lead.proposed_fee===null?null:String(lead.proposed_fee)}:null,
  year_end:ye?{month:ye.year_end_month,source:ye.source,reference:ye.source_reference,confirmed_by_name:names.get(ye.confirmed_by)||'',confirmed_at:ye.confirmed_at}:null,flags,
  address:facts.filter((f:any)=>ADDRESS_KEYS.includes(f.field_key)).map((f:any)=>({field_key:f.field_key,value:f.value,status:f.status}))};
}

// The facts the activation minimum is judged on. Shared by the glance page and the activation check so both say the same thing.
export async function clientMinimum(tx:any,cid:string,c:any){
 const facts=await tx`select field_key,value,source_kind,status from erp_private.client_field_facts where client_id=${cid} and status in('Recorded','Verified')`;
 const fact=(k:string)=>facts.find((x:any)=>x.field_key===k)||null;
 const kyc=(await tx`select k.risk_rating,k.pep_status,k.review_due,k.verified_by,k.verified_at,exists (
   select 1 from erp_private.client_kyc_evidence e
   where e.client_id=k.client_id and e.deleted_at is null and e.document_type='REGISTRATION_IDENTITY'
     and e.evidence_form='physical' and nullif(btrim(e.document_reference),'') is not null
     and nullif(btrim(e.physical_location),'') is not null and e.copy_type in ('Original','Certified copy')
     and e.sighted_by is not null and e.sighted_by<>k.verified_by and e.sighted_at is not null
     and e.updated_at<=k.verified_at
     and (e.expires_on is null or e.expires_on>=(now() at time zone 'Africa/Nairobi')::date)
 ) registration_reference_verified from erp_private.client_compliance k where k.client_id=${cid} and k.deleted_at is null`)[0]||null;
 const owners=Number((await tx`select count(*)::int n from erp_private.beneficial_owners where client_id=${cid} and deleted_at is null`)[0].n);
 const activities=await tx`select pack_code,activity_name,income_stream,effective_from from erp_private.client_activities where client_id=${cid} order by effective_from desc limit 10`;
 const obligations=await tx`select obligation_code,applicable,registered from erp_private.client_tax_obligations where client_id=${cid} and is_selected order by obligation_code`;
 const lead=(await tx`select lead_id,expected_year_end,entity_type,registration_number,directors,activity_code,engagement_scope,proposed_fee,fee_frequency,service_code from erp_private.leads where client_id=${cid} and deleted_at is null limit 1`)[0]||null;
 const ye=(await tx`select year_end_month,source,source_reference,confirmed_by,confirmed_at from erp_private.client_year_end_confirmations where client_id=${cid} order by confirmed_at desc limit 1`)[0]||null;
 const reg=fact('registration_number');
 const states=minimumState({company_name:c.company_name,kra_pin:c.kra_pin,usable_contact:(await clientsWithUsableContact(tx,[cid])).has(cid),entity:c.legal_entity_type||lead?.entity_type,registration_number:reg?.value||lead?.registration_number,registration_source:reg?.source_kind||(lead?.registration_number?'Client statement':null),registration_reference_verified:kyc?.registration_reference_verified,
  owners,kyc_verified:!!kyc?.verified_by,pep_status:kyc?.pep_status,activities:activities.length,lead_activity_code:lead?.activity_code,year_end_confirmed:!!ye,year_end_known:!!(c.year_end_month||lead?.expected_year_end)});
 return {states,facts,kyc,owners,activities,obligations,lead,ye};
}
