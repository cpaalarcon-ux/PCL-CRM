// Clients → Contacts (30 Dec 2026): one searchable list over the three places contacts are kept. Nothing is copied. A client contact stays in the
// client file, a lead's contact on the lead and a third party in the firm's directory, and row security decides which of them a person sees.
import {fail,text,uuid,choice,date,revision} from './validation.mjs';
import {one,leader} from './suite-actions.ts';
import {workList} from './work-list-rules.mjs';

export const CONTACT_VIEWS=['all','client','lead','third','review','archived'];
export const CHANNELS_PREFERRED=['Email','WhatsApp','Phone call','Letter'];
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const same=(a:any,b:any)=>String(a||'').trim().toLowerCase().replace(/\s+/g,' ')===String(b||'').trim().toLowerCase().replace(/\s+/g,' ');

// When and how somebody checked the details. Both or neither.
export function checkedDetails(p:any){
 const on=date(p.verified_on),source=text(p.verified_source||'',300,false)||null;
 if(on&&on>today())fail(400,'The date the details were checked cannot be in the future.');
 if(!!on!==!!source)fail(400,'Give both the date the details were checked and how they were checked.');
 return {on,source};
}

// The contact of a lead that became a client. An email or phone that is already on the client is the same contact; a name alone never is.
// Nothing on the client is overwritten here: a difference waits for a Manager or Partner on the Contacts page.
export async function linkLeadContact(tx:any,a:any,lead:any,cid:string,insert:()=>Promise<string|null>){
 if(!lead.contact_name&&!lead.email&&!lead.phone)return null;
 const [done]=await tx`select state from erp_private.lead_contact_links where lead_id=${lead.lead_id}`;
 if(done){
  // The contact was archived since and the client has nobody left: the confirmed handoff adds it again.
  if(done.state==='Linked'&&lead.contact_name&&!(await tx`select 1 from erp_private.client_contacts where client_id=${cid} and deleted_at is null limit 1`).length)await insert();
  return done.state;
 }
 const rows=await tx`select contact_id,full_name,email_address,phone_number,
   (${lead.email||''}<>'' and lower(btrim(email_address))=lower(btrim(${lead.email||''}))) by_email,
   (erp_private.whatsapp_recipient(${lead.phone||''})<>'' and erp_private.whatsapp_recipient(phone_number)=erp_private.whatsapp_recipient(${lead.phone||''})) by_phone
  from erp_private.client_contacts where client_id=${cid} and deleted_at is null order by is_primary desc,created_at,contact_id`;
 const hits=rows.filter((r:any)=>r.by_email||r.by_phone),match=hits.find((r:any)=>same(r.full_name,lead.contact_name))||hits[0],named=rows.find((r:any)=>lead.contact_name&&same(r.full_name,lead.contact_name));
 let state='Linked',contact=match?.contact_id||null,reason='The client already had this email or phone';
 if(match){
  const other=lead.contact_name&&!same(match.full_name,lead.contact_name)?'name':lead.email&&!match.by_email?'email':lead.phone&&!match.by_phone?'phone':'';
  if(other){state='To review';reason=`The lead and the client have a different ${other} for this contact`;}
 }else if(named){state='To review';contact=named.contact_id;reason='The client has a contact with this name but another email and phone';}
 else if(!lead.contact_name){state='To review';reason='The lead has contact details without a name';}
 else{contact=await insert();reason='Added from the lead';if(!contact)return null;}
 await tx`insert into erp_private.lead_contact_links(lead_id,client_id,contact_id,state,reason,created_by) values(${lead.lead_id},${cid},${contact},${state},${reason},${a.staff_id}) on conflict(lead_id) do nothing`;
 return state;
}

export async function contactIndexAction(tx:any,a:any,p:any,can:(action:string)=>Promise<boolean>){
 if(typeof p.action!=='string'||!p.action.startsWith('contact_index_'))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Contacts are not part of your role.');
 if(p.action==='contact_index_list'){
  const q=workList('contacts',p,'all',25),size=q.size,page=!q.out&&Number.isInteger(p.page)&&p.page>=0&&p.page<4000?p.page:0,query=text(p.query||'',150,false),firm=p.firm_id?uuid(p.firm_id):null,view=choice(p.view||'all',CONTACT_VIEWS),only=p.contact_id?uuid(p.contact_id):null;
  const [leads,third]=await Promise.all([can('lead_intake_read'),can('correspondence_contacts')]);
  const digits=query.replace(/[^0-9]/g,''),phoneQuery=digits.length>=5?digits.replace(/^0/,''):'';
  const [r]=await tx`with rows as materialized(
    select 'client' source,k.contact_id id,k.client_id link_id,c.company_name entity,k.full_name person,k.job_title job,k.role_in_decision role_note,k.email_address email,k.phone_number phone,
     array(select l.firm_id from erp_private.client_firm_links l where l.client_id=k.client_id and l.deleted_at is null) firms,k.is_primary,k.preferred_channel,k.verified_on,null::date next_check_on,
     'Work for this client' purpose,k.deleted_at is not null archived,null::text stage,k.revision::text revision,k.verified_source check_note,null::text review_reason,null::jsonb match
    from erp_private.client_contacts k join erp_private.clients c on c.client_id=k.client_id
    union all select 'lead',l.lead_id,l.lead_id,l.company_name,l.contact_name,null,null,l.email,l.phone,array[l.firm_id],false,null,null,null,'Reply to an enquiry or proposal',
     l.stage='Lost' or (coalesce(x.state,'')<>'To review' and exists(select 1 from erp_private.lead_archives z where z.lead_id=l.lead_id)),l.stage,l.revision::text,null,case when x.state='To review' then x.reason end,
     case when x.state='To review' then (select jsonb_build_object('client_id',c.client_id,'client',c.company_name,'person',m.full_name,'email',m.email_address,'phone',m.phone_number,'archived',m.deleted_at is not null) from erp_private.clients c left join erp_private.client_contacts m on m.contact_id=x.contact_id where c.client_id=x.client_id) end
    from erp_private.leads l left join erp_private.lead_contact_links x on x.lead_id=l.lead_id
    where ${leads} and l.deleted_at is null and (l.contact_name<>'' or l.email<>'' or l.phone<>'') and (l.stage<>'Converted' or x.state='To review')
    union all select 'third',d.directory_id,d.client_id,d.organisation,d.contact_name,d.designation,d.category,d.email,d.phone,array[d.firm_id],false,null,d.verified_on,d.next_check_on,d.reuse_purpose,d.status='Archived',null,d.revision::text,d.source,null,null
    from erp_private.letter_directory d where ${third}
   ),keyed as(select r.*,nullif(lower(btrim(r.email)),'') email_key,nullif(erp_private.whatsapp_recipient(r.phone),'') phone_key from rows r where ${firm}::uuid is null or ${firm}::uuid=any(r.firms)),
   dup as(select email_key k from keyed where not archived and email_key is not null group by 1 having count(*)>1 union select phone_key from keyed where not archived and phone_key is not null group by 1 having count(*)>1),
   marked as(select k.*,not k.archived and (k.email_key in(select k from dup) or k.phone_key in(select k from dup)) shared from keyed k),
   found as(select * from marked m where (${only}::uuid is null or m.source='client' and m.id=${only}::uuid) and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',m.entity,m.person,m.email,m.phone,m.job)))>0 or (${phoneQuery}<>'' and position(${phoneQuery} in m.phone_key)>0))),
   listed as(select * from found where case when ${only}::uuid is not null then true else case ${view} when 'archived' then archived when 'review' then review_reason is not null else not archived and (${view}='all' or source=${view}) end end)
   select (select count(*)::int from listed) total,
    (select jsonb_build_object('all',count(*) filter(where not archived),'client',count(*) filter(where not archived and source='client'),'lead',count(*) filter(where not archived and source='lead'),'third',count(*) filter(where not archived and source='third'),'review',count(*) filter(where review_reason is not null),'archived',count(*) filter(where archived)) from found) counts,
    coalesce((select jsonb_agg(to_jsonb(x)-'email_key'-'phone_key'-'place'||jsonb_build_object('check_overdue',coalesce(x.next_check_on<${today()}::date,false),'opted_out',x.phone_key is not null and erp_private.whatsapp_opt_in_state(x.phone_key,x.firms[1])='Opted out') order by x.place)
     from(select l.*,row_number() over(order by case when ${q.sort}='person' then lower(coalesce(nullif(person,''),'~')) end,case when ${q.sort}='check' then coalesce(verified_on,'0001-01-01'::date) end,lower(entity),is_primary desc,lower(person),id) place from listed l order by place limit ${size} offset ${page*size}) x),'[]'::jsonb) rows`;
  if(q.out){
   const {workListFile}=await import('./work-list-export.ts'),kind={client:'Client',lead:'Prospective client',third:'Third party'} as any;
   return {file:await workListFile(tx,a,'contacts',r.rows.map((x:any)=>({...x,source:kind[x.source],opted_out:x.opted_out?'Opted out':'',shared:x.shared?'Yes':''})),['List: '+view,query?'Search: '+query:''])};
  }
  return {...r,page,page_size:size,view,sort:q.sort,query,firm_id:firm,has_more:(page+1)*size<r.total,sources:{lead:leads,third}};
 }
 leader(a);
 if(p.action==='contact_index_archive'||p.action==='contact_index_restore'){
  const away=p.action==='contact_index_archive',rows=await tx`update erp_private.client_contacts set deleted_at=${away?new Date().toISOString():null}::timestamptz where contact_id=${uuid(p.contact_id)} and revision=${revision(p.revision)} and (deleted_at is null)=${away} returning contact_id`;
  if(!rows.length)fail(409,'This contact changed. Refresh before saving.');return {ok:true};
 }
 if(p.action==='contact_index_decide'){
  if(!await can('lead_intake_read'))fail(403,'Leads are not open to your account.');
  const decision=choice(p.decision,['keep','lead','add']),id=uuid(p.lead_id);
  const x=one(await tx`select * from erp_private.lead_contact_links where lead_id=${id} for update`);if(x.state!=='To review')fail(409,'This contact has already been decided.');
  const l=one(await tx`select contact_name,email,phone from erp_private.leads where lead_id=${id}`);let contact=x.contact_id;
  if(decision==='add'){
   if(!l.contact_name)fail(400,'The lead has no contact name. Add the contact in the client file instead.');
   contact=one(await tx`insert into erp_private.client_contacts(client_id,full_name,email_address,phone_number) values(${x.client_id},${l.contact_name},${l.email},${l.phone}) returning contact_id`).contact_id;
  }else{
   if(!contact)fail(400,'There is no client contact to compare with. Add the lead’s contact as a new one.');
   const [k]=await tx`select contact_id from erp_private.client_contacts where contact_id=${contact} and deleted_at is null`;if(!k)fail(409,'The client contact was archived. Add the lead’s contact as a new one.');
   if(decision==='lead'){
    // Details already on the client are replaced only by details somebody has just checked.
    const c=checkedDetails(p);if(!c.on)fail(400,'Say when and how you checked the lead’s details before they replace the client’s.');
    await tx`update erp_private.client_contacts set full_name=coalesce(nullif(${l.contact_name},''),full_name),email_address=coalesce(nullif(${l.email},''),email_address),phone_number=coalesce(nullif(${l.phone},''),phone_number),verified_on=${c.on},verified_source=${c.source} where contact_id=${contact}`;
   }
  }
  await tx`update erp_private.lead_contact_links set state='Linked',contact_id=${contact},decided_by=${a.staff_id},decided_at=now(),decision=${({keep:'Kept the client’s details',lead:'Used the lead’s details',add:'Added as another contact'} as any)[decision]} where lead_id=${id}`;
  return {ok:true};
 }
 fail(400,'Unknown contact action.');
}
