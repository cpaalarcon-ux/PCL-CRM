import {fail} from './validation.mjs';

export const clientProfileRegisterRights:Record<string,string> = {
 contacts:'contacts.view',
 owners:'kycfile.view',
 evidence:'kycfile.view',
 permanent_files:'files.view',
 other_files:'files.view',
};

export async function readClientProfilePage(tx:any,{
 client, register, page, query, options, fileAccess, kycAccess,
}:{client:string,register:string,page:number,query:string,options:boolean,fileAccess:boolean,kycAccess:boolean}) {
 const size=25;
 const [person]=await tx`select client_id,doc_request_contact_id,report_delivery_contact_id from erp_private.clients
  where client_id=${client} and deleted_at is null and erp_private.client_allowed(client_id)`;
 if(!person)fail(403,'The client is unavailable.');
 let source,worth=null;
 switch(register){
 case 'contacts':
  source=tx`select c.*,lower(c.full_name) order_text,c.contact_id order_id from erp_private.client_contacts c
   where c.client_id=${client} and c.deleted_at is null and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',c.full_name,c.job_title,c.role_in_decision,c.email_address)))>0)`;
  break;
 case 'owners':
  source=tx`select o.*,lower(o.full_name) order_text,o.owner_id order_id from erp_private.beneficial_owners o
   where o.client_id=${client} and o.deleted_at is null and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',o.full_name,o.kra_pin,o.control_basis)))>0)`;
  [worth]=await tx`select coalesce(sum(ownership_percentage),0) owner_total from erp_private.beneficial_owners where deleted_at is null and client_id=${client}`;
  break;
 case 'evidence':
  source=tx`select e.evidence_id,d.document_id,e.document_type,e.evidence_form,e.physical_location,e.online_reference,
   d.doc_ref,d.file_name,coalesce(e.created_at::text,'') order_text,e.evidence_id order_id
   from erp_private.client_kyc_evidence e left join erp_private.documents d on ${fileAccess} and d.document_id=e.document_id
    and d.client_id=e.client_id and d.category='Permanent File' and d.project_id is null
    and d.deleted_at is null and d.archived_at is null
   where e.client_id=${client} and e.deleted_at is null and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',e.document_type,e.document_reference,d.file_name)))>0)`;
  break;
 case 'permanent_files':
 case 'other_files':
  source=tx`select d.document_id,d.file_name,d.doc_ref,d.category,d.uploaded_at,d.file_removed_at,d.uploaded_at::text order_text,d.document_id order_id
   from erp_private.documents d where d.client_id=${client} and d.project_id is null and d.deleted_at is null and d.archived_at is null
    and (d.category='Permanent File')=${register==='permanent_files'}
    and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',d.file_name,d.doc_ref,d.category)))>0)`;
  break;
 default:
  throw Error('Unknown client profile register');
 }
 const descending=['evidence','permanent_files','other_files'].includes(register);
 const sort=descending?tx`order_text desc,order_id`:tx`order_text,order_id`;
 const [result]=await tx`with visible as materialized (${source}), requested as (
   select * from visible order by ${sort} limit ${size} offset ${page*size}
  )
  select (select count(*)::int from visible) total,
   coalesce((select jsonb_agg(to_jsonb(r)-'order_text'-'order_id' order by ${sort}) from requested r),'[]'::jsonb) rows`;
 const routing=register==='contacts'?await tx`select contact_id,client_id,full_name,email_address from erp_private.client_contacts
  where deleted_at is null and client_id=${client}
   and (${options} or contact_id in (${person.doc_request_contact_id},${person.report_delivery_contact_id}))
  order by lower(full_name),contact_id`:[];
 const [kyc_check]=kycAccess?await tx`select verified_at from erp_private.client_compliance where client_id=${client} and deleted_at is null`:[];
 return {...result,routing,...worth,kyc_check:kyc_check||null,page,page_size:size,has_more:(page+1)*size<result.total};
}
