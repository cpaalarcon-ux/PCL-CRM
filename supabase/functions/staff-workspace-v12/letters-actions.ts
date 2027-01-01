// Official letters: the register, the review step, the stored signed PDF, issue, withdrawal, sending records, the third-party directory
// and the public check. The rules themselves are enforced by the database (20270307100000_official_letters.sql); this file asks for them
// in order, stores the file and gives clear messages.
import {letterPdf} from './letter-pdf.mjs';
import {certificatePdf,certificateRecord} from './letter-certificate.mjs';
import {checkFinalPdf} from './pdf-safety.mjs';
import {newLink,tokenHash,codeHash,linkUrl,waRecipient,waValid,longNumbers,sendLetterEmail,sendLetterWhatsApp,TEMPLATES} from './letter-delivery.mjs';
import {openClientPassword} from './credential-vault-crypto.mjs';
import {fail,text,uuid,choice,date,revision,fileType} from './validation.mjs';
import {workList,WORK_VIEWS} from './work-list-rules.mjs';
import {day} from './suite-rules.mjs';
import {pdfLib} from './suite-actions.ts';

const KINDS=['Client','Third party for a client','Third party for the firm','Prospective client'];
const forClient=(kind:string)=>kind===KINDS[0]||kind===KINDS[1];
const CATEGORIES=['Government or regulator','Bank','Legal practitioner','Supplier or customer','Professional adviser','Other'];
const CLASSES=['Routine','Sensitive','Legal'];
const CHANNELS=['Email','WhatsApp','Client portal','Hand delivery','Courier','Regulatory portal'];
const STATUSES=['Sent','Delivered','Read','Acknowledged','Failed','Unknown'];
const PERMISSIONS=['Sign letters','Issue routine letters','Issue sensitive and legal letters','Send by email','Send by WhatsApp','Send by other channels','View letters sent by email','View letters sent by WhatsApp','View letters sent by other channels'];
const BASES=['Consent','Contract','Legal obligation','Vital interests','Public interest task','Public authority task','Legitimate interests','Historical, statistical or research purpose'];
const roleLabels:any={PARTNER:'Engagement Partner',MANAGER:'Manager',SUPERVISOR:'Supervisor',ASSISTANT:'Assistant'};
const OPEN=['Draft','In review','Reviewed'];
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const iso=(v:any)=>v instanceof Date?v.toISOString():String(v);
const hash=async(bytes:Uint8Array)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes as any))].map(b=>b.toString(16).padStart(2,'0')).join('');
const base64=(bytes:Uint8Array)=>{let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s);};
const optional=(v:any,max:number)=>text(v||'',max,false)||null;
const digits=(v:any)=>String(v||'').replace(/[^0-9]/g,'');
const email=(v:any)=>{const e=optional(v,200);if(e&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))fail(400,'Check the email address.');return e;};
const phone=(v:any)=>{const n=optional(v,30);if(n&&!/^\+?[0-9 ()-]{7,30}$/.test(n))fail(400,'Check the phone number.');return n;};
const pdfName=(l:any,extra='')=>`${String(l.reference).replace(/[^A-Za-z0-9]+/g,'_')}_v${l.version}${extra}.pdf`;
const plusYears=(d:string,n:number)=>{const [y,m,rest]=[Number(d.slice(0,4))+n,d.slice(5,7),d.slice(8,10)];const feb=m==='02'&&rest==='29'&&!(y%4===0&&(y%100!==0||y%400===0));return feb?`${y}-03-01`:`${y}-${m}-${rest}`;};

// A refusal that must be remembered. Throwing would undo the log entry together with the rest, so the caller gets a marked answer instead
// and index.ts turns it into "403" after the entry is saved.
class Refused extends Error{record:string;constructor(record:string){super('This letter is not available to your account.');this.record=record;}}
const audit=(tx:any,a:any,action:string,key:string,values:any={},table='letters')=>tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,${table},${action},${key},${tx.json(values)})`;
async function letter(tx:any,id:any,lock=false){
 const key=uuid(id),rows=lock?await tx`select to_jsonb(l) l from erp_private.letters l where l.letter_id=${key} for update`:await tx`select to_jsonb(l) l from erp_private.letters l where l.letter_id=${key}`;
 if(!rows.length)throw new Refused(key);
 return rows[0].l;
}
const current=(l:any,p:any)=>{if(String(l.revision)!==revision(p.revision))fail(409,'This letter changed. Refresh before saving.');};
const mayEdit=(a:any,l:any)=>{if(l.prepared_by!==a.staff_id&&!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'The person who prepared the letter, a Manager or a Partner can change it.');};
const verifyUrl=(site:string,l:any)=>site?`${site}/verify#${l.verify_code}`:'';
const notify=(tx:any,l:any,to:any,event:string)=>to?tx`select erp_private.letter_notify(${l.letter_id}::uuid,${to}::uuid,${event})`:null;

async function letterNumber(tx:any,firm:string,when:string){
 const year=Number(when.slice(0,4)),[f]=await tx`select firm_code from erp_private.firms where firm_id=${firm} and deleted_at is null`;if(!f)fail(403,'This firm is not available to your account.');
 const [n]=await tx`insert into erp_private.number_sequences(firm_id,kind,year,last_value) values(${firm},'COR',${year},1) on conflict(firm_id,kind,year) do update set last_value=number_sequences.last_value+1 returning last_value`;
 return `${f.firm_code}/COR/${year}/${String(n.last_value).padStart(5,'0')}`;
}

// The recipient as it will stand on the letter. Later changes to the contact do not reach letters already prepared.
async function recipient(tx:any,p:any,kind:string,firm:string,client:string|null,lead:string|null){
 if(lead){
  const [l]=await tx`select company_name,contact_name,email,phone from erp_private.leads where lead_id=${lead} and firm_id=${firm} and deleted_at is null`;if(!l)fail(403,'This lead is not available to your account.');
  if(!l.contact_name)fail(400,'Add the contact person on the lead before writing to it.');
  const checked=date(p.recipient_checked_on);if(checked&&checked>today())fail(400,'The date you checked the details cannot be in the future.');
  return {contact_id:null,directory_id:null,recipient_category:null,recipient_name:l.company_name,recipient_person:l.contact_name,recipient_designation:optional(p.recipient_designation,120),recipient_address:optional(p.recipient_address,300),recipient_email:l.email||null,recipient_phone:l.phone||null,recipient_checked_on:checked,recipient_check_note:optional(p.recipient_check_note,300)};
 }
 if(kind==='Client'){
  const [c]=await tx`select company_name from erp_private.clients where client_id=${client}`;if(!c)fail(403,'This client is not available to your account.');
  const contact=p.contact_id?(await tx`select contact_id,full_name,job_title,email_address,phone_number from erp_private.client_contacts where contact_id=${uuid(p.contact_id)} and client_id=${client} and deleted_at is null`)[0]:null;
  if(p.contact_id&&!contact)fail(400,'Choose a contact of this client.');
  return {contact_id:contact?.contact_id||null,directory_id:null,recipient_category:null,recipient_name:c.company_name,recipient_person:contact?.full_name||null,recipient_designation:contact?.job_title||null,
   recipient_address:optional(p.recipient_address,300),recipient_email:contact?.email_address||email(p.recipient_email),recipient_phone:contact?.phone_number||phone(p.recipient_phone),recipient_checked_on:null,recipient_check_note:null};
 }
 if(p.directory_id){
  const [d]=await tx`select to_jsonb(d) d from erp_private.letter_directory d where d.directory_id=${uuid(p.directory_id)} and d.firm_id=${firm} and d.status='Active'`;if(!d)fail(400,'Choose an active contact from this firm’s directory.');
  const x=d.d;return {contact_id:null,directory_id:x.directory_id,recipient_category:x.category,recipient_name:x.organisation,recipient_person:x.contact_name,recipient_designation:x.designation,recipient_address:x.postal_address,recipient_email:x.email,recipient_phone:x.phone,recipient_checked_on:x.verified_on,recipient_check_note:x.source};
 }
 const checked=date(p.recipient_checked_on);if(checked&&checked>today())fail(400,'The date you checked the details cannot be in the future.');
 return {contact_id:null,directory_id:null,recipient_category:choice(p.recipient_category,CATEGORIES),recipient_name:text(p.recipient_name,200),recipient_person:optional(p.recipient_person,160),recipient_designation:optional(p.recipient_designation,120),
  recipient_address:optional(p.recipient_address,300),recipient_email:email(p.recipient_email),recipient_phone:phone(p.recipient_phone),recipient_checked_on:checked,recipient_check_note:optional(p.recipient_check_note,300)};
}

function contactValues(p:any){
 const verified=day(p.verified_on),notice=day(p.notice_on);if(verified>today()||notice>today())fail(400,'The verification and notice dates cannot be in the future.');
 const next=date(p.next_check_on)||plusYears(verified,1);if(next<=verified)fail(400,'The next check must be after the verification date.');
 return {category:choice(p.category,CATEGORIES),organisation:text(p.organisation,200),contact_name:optional(p.contact_name,160),designation:optional(p.designation,120),postal_address:optional(p.postal_address,300),email:email(p.email),phone:phone(p.phone),
  source:text(p.source,300),reuse_purpose:text(p.reuse_purpose,500),lawful_basis:choice(p.lawful_basis,BASES),notice_given:text(p.notice_given,500),notice_on:notice,verified_on:verified,next_check_on:next};
}
const duplicates=(tx:any,firm:string,v:any,except:string|null)=>tx`select directory_id,organisation,contact_name from erp_private.letter_directory where firm_id=${firm} and status='Active' and directory_id is distinct from ${except}::uuid
 and ((lower(btrim(organisation))=lower(${v.organisation}) and lower(coalesce(btrim(contact_name),''))=lower(${v.contact_name||''})) or (${v.email}::text is not null and lower(email)=lower(${v.email}::text)) or (${digits(v.phone)}<>'' and regexp_replace(coalesce(phone,''),'[^0-9]','','g')=${digits(v.phone)})) limit 5`;
async function saveContact(tx:any,a:any,p:any,v:any,firm:string,client:string|null){
 const except=p.directory_id?uuid(p.directory_id):null,same=await duplicates(tx,firm,v,except);
 if(same.length&&p.confirm_duplicate!==true&&p.confirm_duplicate!=='on')fail(409,`A contact like this is already saved: ${same.map((x:any)=>[x.organisation,x.contact_name].filter(Boolean).join(', ')).join('; ')}. Use it, or tick “Save anyway” if this is a different contact.`);
 if(except){
  const rows=await tx`update erp_private.letter_directory set category=${v.category},organisation=${v.organisation},contact_name=${v.contact_name},designation=${v.designation},postal_address=${v.postal_address},email=${v.email},phone=${v.phone},source=${v.source},reuse_purpose=${v.reuse_purpose},lawful_basis=${v.lawful_basis},notice_given=${v.notice_given},notice_on=${v.notice_on},verified_on=${v.verified_on},next_check_on=${v.next_check_on}
   where directory_id=${except} and firm_id=${firm} and revision=${revision(p.revision)} and status='Active' returning directory_id`;
  if(!rows.length)fail(409,'This contact changed or is not available. Refresh before saving.');return rows[0];
 }
 if(client&&!(await tx`select 1 from erp_private.clients where client_id=${client}`).length)fail(403,'This client is not available to your account.');
 return (await tx`insert into erp_private.letter_directory(firm_id,category,organisation,contact_name,designation,postal_address,email,phone,client_id,source,reuse_purpose,lawful_basis,notice_given,notice_on,verified_on,next_check_on,created_by)
  values(${firm},${v.category},${v.organisation},${v.contact_name},${v.designation},${v.postal_address},${v.email},${v.phone},${client},${v.source},${v.reuse_purpose},${v.lawful_basis},${v.notice_given},${v.notice_on},${v.verified_on},${v.next_check_on},${a.staff_id}) returning directory_id`)[0];
}

export const LETTER_LISTS=WORK_VIEWS.letters;
// The one register, read for its page, for a client, project or lead, and for the export. Every filter works on what row security already allows.
// A letter to a lead stays with the lead and is also found under the client the lead became: there is never a second copy.
async function list(tx:any,a:any,p:any,all=false){
 const look=workList('letters',{view:p.view,sort:p.sort,size:p.size},'all',25),{view,sort}=look,size=all?5001:look.size,page=!all&&Number.isInteger(p.page)&&p.page>=0&&p.page<4000?p.page:0,query=text(p.query||'',150,false),key=(v:any)=>v?uuid(v):null;
 const firm=key(p.firm_id),client=key(p.client_id),project=key(p.project_id),lead=key(p.lead_id),person=key(p.staff_id),level=p.confidentiality?choice(p.confidentiality,CLASSES):null,channel=p.channel?choice(p.channel,CHANNELS):null,from=date(p.from),to=date(p.to);
 if(from&&to&&from>to)fail(400,'The first date comes before the last date.');
 // One read of what this person may see; the counts and the page come from the same rows.
 const [r]=await tx`with seen as materialized(
   select l.*,c.company_name,(select jsonb_build_object('channel',d.channel,'status',case when d.status='Queued' and d.created_at<now()-interval '10 minutes' then 'Unknown' else d.status end,'sent_on',d.sent_on) from erp_private.letter_dispatches d where d.letter_id=l.letter_id order by d.created_at desc limit 1) last_dispatch,
    l.issued_at is not null and exists(select 1 from erp_private.letter_dispatches d where d.letter_id=l.letter_id and erp_private.letter_proof_missing(d.dispatch_id,d.channel,d.status)) no_proof,
    exists(select 1 from erp_private.letter_dispatches d where d.letter_id=l.letter_id and d.channel in('Hand delivery','Courier','Client portal','Regulatory portal') and d.status in('Sent','Unknown') and d.sent_on<=${today()}::date-7) not_confirmed
   from erp_private.letters l left join erp_private.clients c on c.client_id=l.client_id where (${firm}::uuid is null or l.firm_id=${firm}::uuid)
    and (${client}::uuid is null or l.client_id=${client}::uuid or l.lead_id in(select x.lead_id from erp_private.leads x where x.client_id=${client}::uuid))
    and (${project}::uuid is null or l.project_id=${project}::uuid) and (${lead}::uuid is null or l.lead_id=${lead}::uuid)
    and (${level}::text is null or l.confidentiality=${level}::text) and (${from}::date is null or l.letter_date>=${from}::date) and (${to}::date is null or l.letter_date<=${to}::date)
    and (${channel}::text is null or exists(select 1 from erp_private.letter_dispatches d where d.letter_id=l.letter_id and d.channel=${channel}::text))
  ),chosen as(select * from seen where ${person}::uuid is null or prepared_by=${person}::uuid),
  marked as(select s.*,case when s.status in('Draft') then 'drafts' when s.status='In review' then 'review' when s.status='Reviewed' and s.final_file_id is null then 'signature' when s.status='Reviewed' then 'to_issue' when s.status in('Superseded','Revoked','Cancelled') then 'closed' end queue,
   s.status='Issued' and s.response_on is null and s.followup_date is not null waiting,s.status='Issued' and s.response_on is null and s.followup_date<${today()}::date overdue,
   s.status='Issued' and coalesce(s.last_dispatch->>'status','Awaiting dispatch')='Awaiting dispatch' unsent,s.status='Issued' and s.no_proof proof,s.status='Issued' and s.not_confirmed ack,
   s.status in('Draft','In review','Reviewed') and (s.created_at at time zone 'Africa/Nairobi')::date<=${today()}::date-7 stalled,
   s.status='Issued' and s.last_dispatch->>'status' in('Failed','Unknown') failed,date_trunc('month',(s.last_dispatch->>'sent_on')::date)=date_trunc('month',${today()}::date) and s.last_dispatch->>'status' not in('Failed','Awaiting dispatch') sent_month from chosen s),
  filtered as(select * from marked m where (${view}='all' or m.queue=${view} or (${view}='sent' and m.sent_month) or (${view}='unsent' and m.unsent) or (${view}='waiting' and m.waiting) or (${view}='overdue' and m.overdue) or (${view}='failed' and m.failed) or (${view}='proof' and m.proof) or (${view}='ack' and m.ack) or (${view}='stalled' and m.stalled))
   and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',m.reference,m.subject,m.recipient_name,m.recipient_person,m.company_name,m.external_reference,m.previous_reference)))>0))
  select (select count(*)::int from filtered) total,
   (select jsonb_build_object('all',count(*),'drafts',count(*) filter(where queue='drafts'),'review',count(*) filter(where queue='review'),'signature',count(*) filter(where queue='signature'),'to_issue',count(*) filter(where queue='to_issue'),'sent',count(*) filter(where sent_month),'unsent',count(*) filter(where unsent),'failed',count(*) filter(where failed),'waiting',count(*) filter(where waiting),'overdue',count(*) filter(where overdue),'closed',count(*) filter(where queue='closed'),
    'proof',count(*) filter(where proof),'ack',count(*) filter(where ack),'stalled',count(*) filter(where stalled)) from marked) counts,
   coalesce((select jsonb_agg(jsonb_build_object('staff_id',x.prepared_by,'label',erp_private.staff_label(x.prepared_by))) from(select distinct prepared_by from seen) x),'[]'::jsonb) preparers,
   coalesce((select jsonb_agg(jsonb_build_object('letter_id',x.letter_id,'reference',x.reference,'version',x.version,'firm_id',x.firm_id,'recipient_kind',x.recipient_kind,'recipient_name',x.recipient_name,'company_name',x.company_name,'subject',x.subject,'confidentiality',x.confidentiality,'letter_date',x.letter_date,'status',x.status,
    'attachment',case when x.final_file_id is not null then 'Signed PDF' when x.draft_file_id is not null then 'Draft PDF' end,'no_proof',x.proof,'self_reviewed',x.review_waived_reason is not null,'legal_hold',x.legal_hold,'followup_date',x.followup_date,'response_on',x.response_on,'overdue',x.overdue,'owner',erp_private.staff_label(x.prepared_by),'last_dispatch',x.last_dispatch) order by x.place)
    from (select *,row_number() over(order by case when ${sort}::text='oldest' then letter_date end,case when ${sort}::text='oldest' then created_at end,case when ${sort}::text='client' then lower(recipient_name) end,
      case when ${sort}::text='due' and response_on is null then followup_date end nulls last,letter_date desc,created_at desc,letter_id) place from filtered order by place limit ${size} offset ${page*size}) x),'[]'::jsonb) rows`;
 // A search that finds nothing here may still be about a letter from before the register.
 const earlier=query&&!all&&a.category_code!=='ASSISTANT'?(await tx`select count(*)::int n from erp_private.letter_history where removed_at is null and (${firm}::uuid is null or firm_id=${firm}::uuid) and position(lower(${query}) in lower(concat_ws(' ',original_reference,subject,recipient_name)))>0`)[0].n:0;
 return {...r,page,page_size:size,view,sort,query,firm_id:firm,earlier,has_more:(page+1)*size<r.total};
}
const cell=(v:any)=>{const t=String(v??'').replace(/[\r\n]+/g,' ');return '"'+(/^[=+\-@\t]/.test(t)?"'":'')+t.replaceAll('"','""')+'"';};
async function exportRegister(tx:any,a:any,p:any){
 if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner downloads the register.');
 const r=await list(tx,a,p,true);if(r.total>5000)fail(400,'More than 5,000 letters match. Choose a shorter period.');
 const firms=new Map((await tx`select firm_id,firm_code from erp_private.firms`).map((f:any)=>[f.firm_id,f.firm_code])),d=(v:any)=>v?String(v).slice(0,10):'';
 const lines=[['Reference','Version','Firm','Letter date','Kind of recipient','Recipient','Client','Subject','Confidentiality','Stage','Prepared by','File','Last sent by','Sent on','Delivery','Proof missing','Follow-up','Answered'],
  ...r.rows.map((x:any)=>[x.reference,x.version,firms.get(x.firm_id),d(x.letter_date),x.recipient_kind,x.recipient_name,x.company_name,x.subject,x.confidentiality,{Superseded:'Replaced',Revoked:'Withdrawn'}[x.status as string]||x.status,x.owner,x.attachment,x.last_dispatch?.channel,d(x.last_dispatch?.sent_on),x.last_dispatch?.status||(x.status==='Issued'?'Not sent':''),x.no_proof?'Yes':'',d(x.followup_date),d(x.response_on)])];
 await audit(tx,a,'LETTER_REGISTER_EXPORTED',a.staff_id,{rows:r.total,view:r.view,firm_id:r.firm_id,from:p.from||null,to:p.to||null});
 return {file_name:`official_letters_${today()}.csv`,mime_type:'text/csv',base64:base64(new TextEncoder().encode('\ufeff'+lines.map(l=>l.map(cell).join(',')).join('\r\n')))};
}

async function open(tx:any,a:any,p:any,site:string){
 const l=await letter(tx,p.letter_id),[files,dispatches,people,reviewers,versions,may,checks]=[
  (await tx`select to_jsonb(f)-'object_key'-'device' x from erp_private.letter_files f where f.letter_id=${l.letter_id} order by f.uploaded_at desc`).map((r:any)=>r.x),
  (await tx`select to_jsonb(d)||jsonb_build_object('proof_missing',erp_private.letter_proof_missing(d.dispatch_id,d.channel,d.status),'proofs',coalesce((select jsonb_agg(jsonb_build_object('file_id',f.file_id,'file_name',f.file_name,'note',f.note,'uploaded_at',f.uploaded_at,'by',erp_private.staff_label(f.uploaded_by)) order by f.uploaded_at) from erp_private.letter_dispatch_files f where f.dispatch_id=d.dispatch_id),'[]'::jsonb)) x from erp_private.letter_dispatches d where d.letter_id=${l.letter_id} order by d.created_at desc`).map((r:any)=>r.x),
  await tx`select * from erp_private.letter_people(${l.letter_id})`,
  OPEN.includes(l.status)?await tx`select * from erp_private.letter_reviewers(${l.letter_id})`:[],
  (await tx`select jsonb_build_object('letter_id',letter_id,'version',version,'status',status,'issued_at',issued_at) x from erp_private.letters where reference=${l.reference} order by version desc`).map((r:any)=>r.x),
  (await tx`select erp_private.letter_may_issue(${l.firm_id}::uuid,${l.confidentiality}) issue,${tx.json(CHANNELS)}::jsonb channels`)[0],
  (await tx`select count(*)::int total,count(*) filter(where result='Integrity mismatch')::int mismatches,max(checked_at) last_at from erp_private.letter_checks where letter_id=${l.letter_id}`)[0]];
 const record:string[]=[];if(l.issued_at)for(const ch of CHANNELS)if((await tx`select erp_private.letter_may_send(${l.firm_id}::uuid,${ch}) ok`)[0].ok)record.push(ch);
 const send=l.status==='Issued'?record:[];
 // A lead that became a client keeps its letters. The letter says which client that is now.
 const became=l.lead_id?(await tx`select c.client_id,c.company_name from erp_private.leads x join erp_private.clients c on c.client_id=x.client_id where x.lead_id=${l.lead_id}`)[0]||null:null;
 const project=l.project_id?(await tx`select project_name from erp_private.projects where project_id=${l.project_id}`)[0]?.project_name||null:null;
 const contact=l.directory_id?(await tx`select next_check_on::text,status from erp_private.letter_directory where directory_id=${l.directory_id}`)[0]||null:null;
 // WhatsApp: the number on the letter, and for a client also the chats linked to it on this firm's number (a username hides the phone).
 const number=waRecipient(l.recipient_phone),[ch]=await tx`select to_jsonb(c) c from erp_private.letter_channels c where c.firm_id=${l.firm_id}`,auto=ch?.c||{};
 const chats=l.recipient_kind==='Client'&&auto.whatsapp_account_id?await tx`select contact_id,contact_name from erp_private.social_conversations where account_id=${auto.whatsapp_account_id} and client_id=${l.client_id} order by last_message_at desc limit 20`:[];
 const people_wa:any[]=[];for(const x of [{contact_id:number,contact_name:l.recipient_person||l.recipient_name},...chats])if(waValid(x.contact_id)&&!people_wa.some(y=>y.contact_id===x.contact_id))
  people_wa.push({...x,opt_in:(await tx`select erp_private.whatsapp_opt_in_state(${x.contact_id},${l.firm_id}::uuid) s`)[0].s});
 const wa=people_wa.find(x=>x.contact_id===number)?.opt_in||null,links=l.issued_at?await tx`select link_id,expires_at,wrong_codes,opens,last_opened_at,acknowledged_at,closed_at,created_at,created_by,revision from erp_private.letter_links where letter_id=${l.letter_id} order by created_at desc`:[];
 const me=a.staff_id,mine=[l.prepared_by,l.signatory_id].includes(me),lead=['PARTNER','MANAGER'].includes(a.category_code);
 // The signed engagement letters kept in the physical file have their own older register. They are named here, never renumbered.
 const engagement=l.recipient_kind==='Client'?await tx`select reference,signed_on::text,expires_on::text from erp_private.client_letter_records where client_id=${l.client_id} and superseded_at is null order by signed_on desc nulls last,reference limit 5`:[];
 const {verify_code:_,certificate,...shown}=l;
 return {letter:{...shown,certificate_ready:!!certificate,verify_url:verifyUrl(site,l)},files,dispatches,people,reviewers,versions,checks,contact,engagement,became,project_name:project,whatsapp:wa,whatsapp_people:people_wa,links,nexus_sends:{Email:!!auto.email_on,WhatsApp:!!auto.whatsapp_on},
  can:{edit:OPEN.includes(l.status)&&(lead||l.prepared_by===me),review:l.status==='In review'&&reviewers.some((r:any)=>r.staff_id===me),waive:a.category_code==='PARTNER'&&mine&&['Draft','In review'].includes(l.status),
   draft:l.status==='Draft'&&(lead||l.prepared_by===me),record,upload:l.status==='Reviewed',issue:l.status==='Reviewed'&&!!l.final_file_id&&may.issue&&(l.prepared_by!==me||a.category_code==='PARTNER'),
   withdraw:['Issued','Superseded'].includes(l.status)&&(a.category_code==='PARTNER'||a.category_code==='MANAGER'&&l.confidentiality==='Routine'&&l.issued_by===me),
   replace:['Issued','Revoked'].includes(l.status)&&!l.superseded_by&&!versions.some((v:any)=>OPEN.includes(v.status)),hold:!!l.issued_at&&a.category_code==='PARTNER',send}};
}

async function save(tx:any,a:any,p:any,can:Can){
 const firm=uuid(p.firm_id),kind=choice(p.recipient_kind,KINDS),client=forClient(kind)?uuid(p.client_id):null,lead=kind===KINDS[3]?uuid(p.lead_id):null,project=client&&p.project_id?uuid(p.project_id):null,when=day(p.letter_date);
 if(when>today())fail(400,'Use today or a past date for the letter.');
 if(lead&&!await can('lead_intake_read'))fail(403,'Leads are not open to your account.');
 if(client&&!(await tx`select 1 from erp_private.client_firm_links where client_id=${client} and firm_id=${firm} and deleted_at is null`).length)fail(400,'This client is not linked to the issuing firm.');
 if(project&&!(await tx`select 1 from erp_private.projects where project_id=${project} and client_id=${client} and handling_firm_id=${firm} and deleted_at is null`).length)fail(400,'The project must belong to the client and the issuing firm.');
 const v:any={...await recipient(tx,p,kind,firm,client,lead),cc:optional(p.cc,300),authority_note:kind===KINDS[1]?optional(p.authority_note,500):null,external_reference:optional(p.external_reference,120),previous_reference:optional(p.previous_reference,120),subject:text(p.subject,200),purpose:text(p.purpose,1000),body:text(p.body||'',8000,false)||null,
  confidentiality:choice(p.confidentiality||'Routine',CLASSES),letter_date:when,followup_date:date(p.followup_date),signatory_id:uuid(p.signatory_id)};
 if(v.followup_date&&v.followup_date<when)fail(400,'The follow-up date comes after the letter date.');
 // "Should Nexus retain this contact for future correspondence?" The default is no.
 if((kind===KINDS[1]||kind===KINDS[2])&&!v.directory_id&&p.keep_contact==='save'){
  if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'Ask a Supervisor, Manager or Partner to save this contact. You can use it for this letter only.');
  v.directory_id=(await saveContact(tx,a,{confirm_duplicate:p.confirm_duplicate},contactValues({category:v.recipient_category,organisation:v.recipient_name,contact_name:v.recipient_person,designation:v.recipient_designation,postal_address:v.recipient_address,email:v.recipient_email,phone:v.recipient_phone,
   source:p.recipient_check_note,verified_on:p.recipient_checked_on,reuse_purpose:p.reuse_purpose,lawful_basis:p.lawful_basis,notice_given:p.notice_given,notice_on:p.notice_on,next_check_on:p.next_check_on}),firm,client)).directory_id;
 }
 if(p.letter_id){
  const l=await letter(tx,p.letter_id,true);current(l,p);mayEdit(a,l);
  if(l.issued_at)fail(409,'This letter has been issued and is locked. Prepare a new version for any change.');
  if(l.status!=='Draft')fail(409,'Return the letter to draft before changing it. It then needs a new review.');
  if(l.firm_id!==firm||l.recipient_kind!==kind||l.client_id!==client||l.project_id!==project||l.lead_id!==lead)fail(400,'The firm, client and kind of recipient do not change. Cancel this letter and prepare another.');
  await tx`update erp_private.letters set contact_id=${v.contact_id},directory_id=${v.directory_id},recipient_category=${v.recipient_category},recipient_name=${v.recipient_name},recipient_person=${v.recipient_person},recipient_designation=${v.recipient_designation},recipient_address=${v.recipient_address},recipient_email=${v.recipient_email},recipient_phone=${v.recipient_phone},recipient_checked_on=${v.recipient_checked_on},recipient_check_note=${v.recipient_check_note},
   external_reference=${v.external_reference},previous_reference=${v.previous_reference},subject=${v.subject},purpose=${v.purpose},body=${v.body},confidentiality=${v.confidentiality},letter_date=${v.letter_date},followup_date=${v.followup_date},signatory_id=${v.signatory_id},cc=${v.cc},authority_note=${v.authority_note} where letter_id=${l.letter_id}`;
  return {letter_id:l.letter_id,reference:l.reference};
 }
 const rid=uuid(p.request_id),done=await tx`select letter_id,reference from erp_private.letters where request_id=${rid}`;if(done.length)return done[0];
 let reference,version=1,replaces=null;
 if(p.replaces_id){
  const old=await letter(tx,p.replaces_id,true);reference=old.reference;replaces=old.letter_id;
  if(when.slice(0,4)!==String(old.letter_date).slice(0,4))fail(400,'A new version keeps the reference, so its date must be in the same year. For another year, prepare a new letter and give this reference as the previous one.');
  version=Number((await tx`select max(version) v from erp_private.letters where reference=${reference}`)[0].v)+1;
 }else reference=await letterNumber(tx,firm,when);
 return (await tx`insert into erp_private.letters(request_id,reference,version,replaces_id,firm_id,recipient_kind,client_id,project_id,contact_id,directory_id,recipient_category,recipient_name,recipient_person,recipient_designation,recipient_address,recipient_email,recipient_phone,recipient_checked_on,recipient_check_note,external_reference,previous_reference,subject,purpose,body,confidentiality,letter_date,followup_date,signatory_id,prepared_by,lead_id,cc,authority_note)
  values(${rid},${reference},${version},${replaces},${firm},${kind},${client},${project},${v.contact_id},${v.directory_id},${v.recipient_category},${v.recipient_name},${v.recipient_person},${v.recipient_designation},${v.recipient_address},${v.recipient_email},${v.recipient_phone},${v.recipient_checked_on},${v.recipient_check_note},${v.external_reference},${v.previous_reference},${v.subject},${v.purpose},${v.body},${v.confidentiality},${v.letter_date},${v.followup_date},${v.signatory_id},${a.staff_id},${lead},${v.cc},${v.authority_note}) returning letter_id,reference`)[0];
}

async function draftPdf(tx:any,a:any,l:any,site:string){
 if(!OPEN.includes(l.status))fail(400,'This letter is no longer being prepared. Open the issued file instead.');
 if(!String(l.body||'').trim())fail(400,'This letter has no text in Nexus. Download the QR and place it on the Word letterhead, or type the letter text first.');
 if(!site)fail(500,'The public web address is not set up, so the QR cannot be made.');
 const [firm]=await tx`select legal_name,physical_address,phone,email,kra_pin from erp_private.firms where firm_id=${l.firm_id}`,signer=(await tx`select * from erp_private.letter_people(${l.letter_id})`).find((x:any)=>x.staff_id===l.signatory_id);
 if(!firm||!signer)fail(400,'The letter needs its firm and signatory records.');
 const lib=pdfLib();if(!lib)fail(500,'Letter PDF generation is not available.');
 const bytes=await letterPdf({reference:l.reference,version:l.version,subject:l.subject,purpose:l.purpose,details:l.body,firm,addressed_to:l.recipient_name,address:l.recipient_address,their_reference:l.external_reference,attention:[l.recipient_person,l.recipient_designation].filter(Boolean).join(', '),
  letter_date_text:new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(String(l.letter_date).slice(0,10)+'T00:00:00Z')),signatory_name:signer.full_name,signatory_role:roleLabels[signer.category_code]||'',issued_at:l.updated_at,cc:l.cc,
  verify:site.replace(/^https:\/\//,'')+'/verify',draft:l.status!=='Reviewed',qr_text:verifyUrl(site,l)},lib);
 await audit(tx,a,l.status==='Reviewed'?'LETTER_PRINTED_FOR_SIGNATURE':'LETTER_DRAFT_PRINTED',l.letter_id);
 return {file_name:pdfName(l,l.status==='Reviewed'?'_for_signature':'_draft'),mime_type:'application/pdf',base64:base64(bytes)};
}

async function stored(tx:any,l:any,storage:any,draft=false){
 const [f]=await tx`select to_jsonb(f) f from erp_private.letter_files f where f.file_id=${draft?l.draft_file_id:l.final_file_id}`;if(!f)fail(404,draft?'No draft PDF is stored for this letter.':'No signed PDF is stored for this letter.');
 const got=await storage.download(f.f.object_key);if(got.error||!got.data)fail(502,'The stored PDF could not be read. Try again; if it fails again, tell the Partner.');
 const bytes=new Uint8Array(await got.data.arrayBuffer()),sha256=await hash(bytes);
 return {file:f.f,bytes,sha256,intact:sha256===f.f.sha256&&(draft||!l.issued_sha256||sha256===l.issued_sha256)};
}

async function issue(tx:any,a:any,p:any,storage:any,release:string){
 const l=await letter(tx,p.letter_id,true);current(l,p);
 if(l.issued_at)fail(409,'This letter is already issued.');
 if(l.status!=='Reviewed')fail(400,'The letter must be reviewed before it is issued.');
 if(!l.final_file_id)fail(400,'Upload the final signed PDF before issuing the letter.');
 if(p.confirm!==true&&p.confirm!=='on')fail(400,'Confirm that you have opened the signed PDF and checked it.');
 if(p.same_text!==true&&p.same_text!=='on')fail(400,'Confirm that the signed PDF has the same text as the letter that was reviewed. For any change, return it to draft for a new review.');
 const kept=await stored(tx,l,storage);if(!kept.intact)fail(409,'The stored PDF is not the file that was uploaded. Do not issue it. Upload the signed PDF again and tell the Partner.');
 // Nexus does not read the text of a PDF. It does see a different number of pages, and then asks why.
 const draft=l.draft_file_id?(await tx`select sha256,page_count from erp_private.letter_files where file_id=${l.draft_file_id}`)[0]:null,pages=optional(p.page_note,500);
 if(draft&&Number(draft.page_count)!==Number(kept.file.page_count)&&(!pages||pages.length<10))fail(409,`The reviewed draft has ${draft.page_count} page(s) and the signed PDF has ${kept.file.page_count}. If the text changed, return it to draft. If not, write why the pages differ (at least 10 characters).`);
 const reviewed=draft?{draft_sha256:draft.sha256,draft_pages:draft.page_count,page_note:pages}:{text_sha256:await hash(new TextEncoder().encode(String(l.body||'')))};
 const [{t}]=await tx`select date_trunc('second',now()) t`,at=iso(t),people=(await tx`select * from erp_private.letter_people(${l.letter_id})`).map((x:any)=>({...x,role:roleLabels[x.category_code]||''}));
 if(!people.some((x:any)=>x.staff_id===a.staff_id))people.push({staff_id:a.staff_id,full_name:a.full_name,role:roleLabels[a.category_code]||''});
 const [firm]=await tx`select legal_name,physical_address,phone,email,kra_pin from erp_private.firms where firm_id=${l.firm_id}`,[client]=l.client_id?await tx`select company_name from erp_private.clients where client_id=${l.client_id}`:[null];
 const signer=people.find((x:any)=>x.staff_id===l.signatory_id),issuedOn=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date(at));
 // What was true on the day of issue, so that a later change of name, address or role cannot alter the record.
 const details={firm_name:firm.legal_name,firm_address:firm.physical_address,firm_email:firm.email,firm_phone:firm.phone,client_name:client?.company_name||null,signatory_name:signer?.full_name,signatory_role:signer?.role,reviewed};
 const certificate=certificateRecord({letter:{...l,issued_by:a.staff_id},file:kept.file,people,firm,issued_at:at,release});
 await tx`update erp_private.letters set status='Issued',issued_at=${at}::timestamptz,issued_by=${a.staff_id},issued_sha256=${kept.sha256},issued_details=${tx.json(details)}::jsonb,certificate=${tx.json(certificate)}::jsonb,retention_until=${plusYears(issuedOn,7)} where letter_id=${l.letter_id}`;
 if(l.replaces_id)await tx`update erp_private.letters set status=case when status='Issued' then 'Superseded' else status end,superseded_by=${l.letter_id} where letter_id=${l.replaces_id}`;
 await audit(tx,a,'LETTER_ISSUED',l.letter_id,{reference:l.reference,version:l.version,sha256:kept.sha256});await notify(tx,l,l.prepared_by,'issued');
 return {ok:true,letter_id:l.letter_id,sha256:kept.sha256};
}

// Records a sending. With sent_with "Nexus" the entry is only queued here; index.ts sends it after this is saved, so a letter is never
// sent without a record and a repeated request finds the first one.
async function dispatch(tx:any,a:any,p:any,site:string){
 const l=await letter(tx,p.letter_id),rid=uuid(p.request_id),done=await tx`select dispatch_id,status from erp_private.letter_dispatches where request_id=${rid}`;if(done.length)return {ok:true,dispatch_id:done[0].dispatch_id,status:done[0].status,repeated:true};
 const channel=choice(p.channel,CHANNELS),nexus=p.sent_with==='Nexus',asLink=p.format==='Link',evidence=optional(p.evidence,500),reason=optional(p.override_reason,500),problems:string[]=[];
 let destination=text(p.destination,300);if(channel==='WhatsApp'){destination=waRecipient(destination);if(!waValid(destination))fail(400,'Give the WhatsApp number with its country code, for example 254712345678.');}
 if(nexus&&!['Email','WhatsApp'].includes(channel))fail(400,'Nexus sends by email or WhatsApp. Record any other way of sending.');
 if(nexus&&channel==='Email')destination=String(email(destination));
 if(!nexus&&!asLink&&channel==='Courier'&&!evidence)fail(400,'Give the courier and its tracking number.');
 if(!nexus&&!asLink&&channel==='Regulatory portal'&&!evidence)fail(400,'Give the submission or acknowledgement number of the portal.');
 if(!nexus&&!asLink&&channel==='Hand delivery'&&!evidence)fail(400,'Say what shows the delivery, for example the stamped copy.');
 if(!asLink&&l.confidentiality!=='Routine'&&['Email','WhatsApp'].includes(channel))fail(400,'A sensitive or legal letter goes as a restricted link, not as an attachment.');
 if(channel==='WhatsApp'&&!asLink){
  if(longNumbers(l.subject)||longNumbers(l.body)||longNumbers(l.external_reference))fail(400,'This letter seems to hold a full account, ID or PIN number, which WhatsApp does not allow. Send a restricted link instead.');
  if(p.no_long_numbers!==true&&p.no_long_numbers!=='on')fail(400,'Confirm that the letter shows no full account, card or ID number.');
 }
 const known=channel==='WhatsApp'&&l.client_id&&l.recipient_kind==='Client'&&(await tx`select 1 from erp_private.social_conversations v join erp_private.letter_channels c on c.whatsapp_account_id=v.account_id and c.firm_id=${l.firm_id} where v.client_id=${l.client_id} and v.contact_id=${destination}`).length>0;
 const differs=channel==='Email'?destination.toLowerCase()!==String(l.recipient_email||'').toLowerCase():channel==='WhatsApp'?!known&&destination!==waRecipient(l.recipient_phone):false;
 if(differs)problems.push(`this is not the ${channel==='Email'?'email address':'number'} on the letter’s recipient record`);
 if(l.recipient_kind!=='Client'&&!l.recipient_checked_on)problems.push('nobody has recorded checking the recipient’s details');
 if(l.directory_id&&(await tx`select 1 from erp_private.letter_directory where directory_id=${l.directory_id} and (status<>'Active' or next_check_on<${today()}::date)`).length)problems.push('the saved contact is archived or overdue for an accuracy check');
 // Two people sending the same letter at the same moment wait for each other here.
 await tx`select pg_advisory_xact_lock(hashtextextended(${'letter-send:'+l.letter_id},0))`;
 const before=(await tx`select status from erp_private.letter_dispatches where letter_id=${l.letter_id} and channel=${channel} and lower(destination)=lower(${destination}) and status<>'Failed'`).map((x:any)=>x.status);
 if(before.length)problems.push(before.some((s:string)=>['Queued','Unknown'].includes(s))?'an earlier sending to this address has no certain result, so the recipient may already have it':'it was already sent to this address by this channel');
 if(problems.length&&(!reason||reason.length<10))fail(409,`Check before sending: ${problems.join('; ')}. Correct it, or write why it is right to send (at least 10 characters).`);
 let link:any=null,made:any=null;
 if(asLink){
  if(!site)fail(500,'The public web address is not set up, so a link cannot be made.');
  const days=Number(p.link_days||7);if(!Number.isInteger(days)||days<1||days>30)fail(400,'A link works for 1 to 30 days.');
  made=newLink();
  const [k]=await tx`insert into erp_private.letter_links(letter_id,token_hash,code_hash,expires_at,created_by) values(${l.letter_id},${await tokenHash(made.token)},${await codeHash(made.token,made.code)},now()+make_interval(days=>${days}),${a.staff_id}) returning link_id`;link=k.link_id;
 }
 const status=nexus?'Queued':asLink?'Awaiting dispatch':'Sent',sentOn=nexus||asLink?today():day(p.sent_on),sentTime=!nexus&&!asLink&&p.sent_time?String(p.sent_time):null;
 if(sentTime&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(sentTime))fail(400,'Give the time as hours and minutes, for example 14:30.');
 const [d]=await tx`insert into erp_private.letter_dispatches(request_id,letter_id,channel,destination,sent_on,status,evidence,override_reason,sent_by,sent_with,link_id,sent_time) values(${rid},${l.letter_id},${channel},${destination},${sentOn},${status},${nexus||asLink?null:evidence},${problems.length?reason:null},${a.staff_id},${nexus?'Nexus':'Staff'},${link},${sentTime}) returning dispatch_id`;
 return {ok:true,dispatch_id:d.dispatch_id,status,...(made?{access_code:made.code,...(nexus?{send_url:linkUrl(site,made.token)}:{link_url:linkUrl(site,made.token)})}:{})};
}

// The second half of a sending from Nexus, after the queued entry is saved. db is the server's own connection. The claim hands the entry out once.
export async function deliverLetter(db:any,out:any,{storage,mail,env,off=false,fetcher=fetch}:{storage:any,mail:any,env:(n:string)=>string|undefined,off?:boolean,fetcher?:typeof fetch}){
 const {send_url,...answer}=out;if(out.status!=='Queued'||out.repeated)return answer;
 const [{j}]=await db`select erp_private.letter_send_claim(${out.dispatch_id}::uuid) j`;if(!j)return answer;
 let r:any;
 try{r=await deliver(j,send_url,{storage,mail,env,off,fetcher});}catch(e){console.error('letter sending failed',{type:(e as any)?.name||'Error'});r={status:'Unknown',problem:'Nexus met an error while sending. Check with the recipient before you send it again.'};}
 await db`select erp_private.letter_send_result(${out.dispatch_id}::uuid,${r.status},${r.provider_id||null},${r.problem||null})`;
 return {...answer,status:r.status,...(r.problem?{problem:r.problem}:{})};
}
async function deliver(j:any,url:string,{storage,mail,env,off,fetcher}:any){
 if(off)return {status:'Failed',problem:'This is the test system. It does not send letters.'};
 let file:any=null;
 if(!j.as_link){
  const got=await storage.download(j.object_key);if(got.error||!got.data)return {status:'Failed',problem:'The stored PDF could not be read. Nothing was sent.'};
  const bytes=new Uint8Array(await got.data.arrayBuffer());if(await hash(bytes)!==j.sha256)return {status:'Failed',problem:'The stored PDF no longer matches the issued letter. Nothing was sent. Tell the Partner.'};
  file={bytes,base64:base64(bytes),name:pdfName(j)};
 }
 if(j.channel==='Email')return await sendLetterEmail(mail,j,url,file,fetcher);
 if(!j.token_ciphertext||!j.external_id)return {status:'Failed',problem:'The firm’s WhatsApp account is switched off or has no access token. Nothing was sent.'};
 let token='';
 try{token=await openClientPassword(env('PCL_CLIENT_VAULT_KEY_'+j.token_key_version),j.firm_id,`META_TOKEN:WhatsApp:${j.external_id}`,j.token_key_version,{nonce:j.token_nonce,ciphertext:j.token_ciphertext});}
 catch{return {status:'Failed',problem:'The saved WhatsApp token could not be opened. Nothing was sent. Ask a Partner to check the connected account.'};}
 return await sendLetterWhatsApp(token,j,url,file,env('META_GRAPH_VERSION'),fetcher);
}

// The restricted link, opened without a sign-in. Both the link and the code are needed; the answer for a wrong one says nothing about the letter.
export async function openLetterLink(db:any,p:any,visitor:string,storage:any){
 const token=typeof p.token==='string'&&/^[0-9a-f]{48}$/.test(p.token)?p.token:'',code=String(p.code||'').replace(/[^0-9]/g,'').slice(0,12);if(!token)return {state:'Unavailable'};
 const [{r}]=await db`select erp_private.letter_link_open(${await tokenHash(token)},${await codeHash(token,code)},${visitor}) r`;if(r.state!=='Open')return {state:r.state};
 const shown={state:'Open',reference:r.reference,firm:r.firm,verify_code:r.verify_code};
 if(p.acknowledge===true){await db`select erp_private.letter_link_served(${r.link_id}::uuid,${visitor},true)`;return {...shown,acknowledged:true};}
 const got=await storage.download(r.object_key);if(got.error||!got.data)fail(502,'The letter could not be read. Try again, or call the firm.');
 const bytes=new Uint8Array(await got.data.arrayBuffer());if(await hash(bytes)!==r.sha256)fail(409,'The letter could not be shown. Call the firm.');
 await db`select erp_private.letter_link_served(${r.link_id}::uuid,${visitor},false)`;
 return {...shown,file_name:pdfName(r),mime_type:'application/pdf',base64:base64(bytes)};
}

async function monitor(tx:any,a:any,p:any){
 if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'Supervisors, Managers and Partners see letter monitoring.');
 const firm=p.firm_id?uuid(p.firm_id):null,to=date(p.to)||today(),from=date(p.from)||new Date(Date.parse(to+'T00:00:00Z')-6*864e5).toISOString().slice(0,10);
 if(from>to||Date.parse(to)-Date.parse(from)>366*864e5)fail(400,'Choose a period of up to one year.');
 const [r]=await tx`with l as materialized(select x.*,c.company_name,erp_private.staff_label(x.prepared_by) owner,(select case when d.status='Queued' and d.created_at<now()-interval '10 minutes' then 'Unknown' else d.status end from erp_private.letter_dispatches d where d.letter_id=x.letter_id order by d.created_at desc limit 1) last_status,
    (select min(d.sent_on) from erp_private.letter_dispatches d where d.letter_id=x.letter_id and d.status not in('Failed','Awaiting dispatch','Queued')) first_sent
   from erp_private.letters x left join erp_private.clients c on c.client_id=x.client_id where ${firm}::uuid is null or x.firm_id=${firm}::uuid),
  m as(select l.*,(issued_at at time zone 'Africa/Nairobi')::date between ${from}::date and ${to}::date issued_in,first_sent between ${from}::date and ${to}::date sent_in,response_on between ${from}::date and ${to}::date answered_in,
    status in('Draft','In review','Reviewed') open_,status='Issued' and coalesce(last_status,'Awaiting dispatch')='Awaiting dispatch' unsent,status='Issued' and last_status in('Failed','Unknown') failed,
    status='Issued' and response_on is null and followup_date is not null waiting,status='Issued' and response_on is null and followup_date<${today()}::date overdue,case when first_sent is not null and response_on>=first_sent then response_on-first_sent end days from l),
  by_staff as(select owner name,count(*) filter(where open_)::int open_,count(*) filter(where issued_in)::int issued,count(*) filter(where sent_in)::int sent,count(*) filter(where unsent)::int unsent,count(*) filter(where failed)::int failed,count(*) filter(where waiting)::int waiting,count(*) filter(where overdue)::int overdue,count(*) filter(where answered_in)::int answered from m group by owner),
  by_client as(select company_name name,count(*) filter(where sent_in)::int sent,count(*) filter(where unsent)::int unsent,count(*) filter(where failed)::int failed,count(*) filter(where waiting)::int waiting,count(*) filter(where overdue)::int overdue,count(*) filter(where answered_in)::int answered,round(avg(days) filter(where answered_in),1)::text days from m where client_id is not null group by client_id,company_name)
  select coalesce((select jsonb_agg(to_jsonb(s) order by s.overdue desc,s.failed desc,s.name) from by_staff s where open_+issued+sent+unsent+failed+waiting+overdue+answered>0),'[]'::jsonb) staff,
   coalesce((select jsonb_agg(to_jsonb(c) order by c.overdue desc,c.failed desc,c.name) from(select * from by_client where sent+unsent+failed+waiting+overdue+answered>0 order by overdue desc,failed desc,name limit 200) c),'[]'::jsonb) clients`;
 return {...r,from,to};
}

async function readFile(storage:any,f:any){
 const got=await storage.download(f.object_key);if(got.error||!got.data)fail(502,'The stored file could not be read. Try again; if it fails again, tell the Partner.');
 const bytes=new Uint8Array(await got.data.arrayBuffer());if(await hash(bytes)!==f.sha256)fail(409,'The stored file is not the one that was uploaded. Do not rely on it. Tell the Partner.');
 return {file_name:f.file_name,mime_type:f.mime_type,base64:base64(bytes)};
}
// Letters from before 2027. They keep their own reference and date, take no Nexus number, and cannot be issued or sent from here.
async function historyList(tx:any,a:any,p:any){
 if(a.category_code==='ASSISTANT')fail(403,'Supervisors, Managers and Partners see earlier letters.');
 const size=25,page=Number.isInteger(p.page)&&p.page>=0&&p.page<4000?p.page:0,query=text(p.query||'',150,false),firm=p.firm_id?uuid(p.firm_id):null,client=p.client_id?uuid(p.client_id):null;
 const [r]=await tx`with f as materialized(select h.*,c.company_name from erp_private.letter_history h left join erp_private.clients c on c.client_id=h.client_id where (${firm}::uuid is null or h.firm_id=${firm}::uuid) and (${client}::uuid is null or h.client_id=${client}::uuid)
   and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',h.original_reference,h.subject,h.recipient_name,c.company_name)))>0))
  select (select count(*)::int from f) total,coalesce((select jsonb_agg(to_jsonb(x)-'object_key'-'sha256'-'request_id'||jsonb_build_object('has_file',x.sha256 is not null,'recorded',erp_private.staff_label(x.recorded_by)) order by x.letter_date desc,x.created_at desc) from(select * from f order by letter_date desc,created_at desc,history_id limit ${size} offset ${page*size}) x),'[]'::jsonb) rows`;
 return {...r,page,page_size:size,query,has_more:(page+1)*size<r.total,can_edit:['PARTNER','MANAGER'].includes(a.category_code)};
}

type Can=(action:string)=>Promise<boolean>;
export async function lettersAction(tx:any,a:any,p:any,{storage,site,release='',can=async()=>true}:{storage:any,site:string,release?:string,can?:Can}){
 if(typeof p.action!=='string'||!p.action.startsWith('correspondence_'))return undefined;
 try{return await run(tx,a,p,storage,site,release,can);}
 catch(e){if(!(e instanceof Refused))throw e;await audit(tx,a,'LETTER_ACCESS_DENIED',e.record,{action:p.action});return {letter_refused:e.message};}
}
async function run(tx:any,a:any,p:any,storage:any,site:string,release:string,can:Can):Promise<any>{
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Official letters are not part of your role.');
 switch(p.action){
 case 'correspondence_list':return await list(tx,a,p);
 case 'correspondence_open':return await open(tx,a,p,site);
 case 'correspondence_save':return await save(tx,a,p,can);
 case 'correspondence_draft_pdf':return await draftPdf(tx,a,await letter(tx,p.letter_id),site);
 case 'correspondence_submit':{
  const l=await letter(tx,p.letter_id,true);current(l,p);mayEdit(a,l);if(l.status!=='Draft')fail(409,'Only a draft is sent for review.');
  const people=await tx`select * from erp_private.letter_reviewers(${l.letter_id})`,to=p.reviewer_id?uuid(p.reviewer_id):null;
  if(to&&!people.some((x:any)=>x.staff_id===to))fail(400,'Choose a reviewer from the list.');
  if(!people.length)fail(400,'Nobody else is available to review this letter. A Partner may proceed with a written reason.');
  await tx`update erp_private.letters set status='In review',submitted_at=now(),reviewer_id=${to},return_note=null where letter_id=${l.letter_id}`;await notify(tx,l,to,'review');return {ok:true};
 }
 case 'correspondence_review':{
  const l=await letter(tx,p.letter_id,true);current(l,p);if(l.status!=='In review')fail(409,'This letter is not waiting for review.');
  if([l.prepared_by,l.signatory_id].includes(a.staff_id))fail(403,'The reviewer cannot be the person who prepared or signs the letter.');
  if(choice(p.decision,['Approve','Return'])==='Return'){await tx`update erp_private.letters set status='Draft',return_note=${text(p.note,1000)} where letter_id=${l.letter_id}`;await notify(tx,l,l.prepared_by,'returned');return {ok:true};}
  if(l.draft_file_id&&p.read_draft!==true&&p.read_draft!=='on')fail(400,'Open the draft PDF and read it before you approve the letter.');
  await tx`update erp_private.letters set status='Reviewed',reviewed_by=${a.staff_id},reviewed_at=now() where letter_id=${l.letter_id}`;await notify(tx,l,l.prepared_by,'reviewed');return {ok:true};
 }
 case 'correspondence_waive_review':{
  const l=await letter(tx,p.letter_id,true);current(l,p);const why=text(p.reason,1000);if(why.length<10)fail(400,'Write why no second person is available, in at least 10 characters.');
  await tx`update erp_private.letters set status='Reviewed',reviewed_by=${a.staff_id},reviewed_at=now(),review_waived_reason=${why} where letter_id=${l.letter_id}`;
  await audit(tx,a,'LETTER_SELF_REVIEW',l.letter_id,{reference:l.reference,reason:why});return {ok:true};
 }
 case 'correspondence_return':{
  const l=await letter(tx,p.letter_id,true);current(l,p);mayEdit(a,l);if(!['In review','Reviewed'].includes(l.status))fail(409,'This letter cannot go back to draft.');
  await tx`update erp_private.letters set status='Draft',return_note=${optional(p.note,1000)} where letter_id=${l.letter_id}`;return {ok:true};
 }
 case 'correspondence_cancel':{
  const l=await letter(tx,p.letter_id,true);current(l,p);mayEdit(a,l);if(!OPEN.includes(l.status))fail(409,'Only a letter that was not issued can be cancelled.');
  const why=text(p.reason,1000);if(why.length<10)fail(400,'Write the reason in at least 10 characters.');
  await tx`update erp_private.letters set status='Cancelled',closed_by=${a.staff_id},closed_at=now(),closed_reason=${why} where letter_id=${l.letter_id}`;return {ok:true};
 }
 case 'correspondence_issue':return await issue(tx,a,p,storage,release);
 case 'correspondence_withdraw':{
  const l=await letter(tx,p.letter_id,true);current(l,p);const why=text(p.reason,1000);if(why.length<10)fail(400,'Write the reason in at least 10 characters.');
  await tx`update erp_private.letters set status='Revoked',closed_by=${a.staff_id},closed_at=now(),closed_reason=${why} where letter_id=${l.letter_id}`;await audit(tx,a,'LETTER_WITHDRAWN',l.letter_id,{reference:l.reference,version:l.version});await notify(tx,l,l.prepared_by,'withdrawn');return {ok:true};
 }
 case 'correspondence_file':{
  const l=await letter(tx,p.letter_id),draft=p.which==='draft';if(draft){
   if(!l.draft_file_id)fail(400,'No draft PDF has been uploaded for this letter.');const d=await stored(tx,l,storage,true);if(!d.intact)fail(409,'The stored draft is not the file that was uploaded. Upload it again.');
   await audit(tx,a,'LETTER_DRAFT_OPENED',l.letter_id,{sha256:d.sha256});return {file_name:pdfName(l,'_draft_for_review'),mime_type:'application/pdf',base64:base64(d.bytes),sha256:d.sha256};
  }
  if(!l.final_file_id)fail(400,'No signed PDF has been uploaded for this letter.');
  const kept=await stored(tx,l,storage);
  if(!kept.intact){await audit(tx,a,'LETTER_FILE_MISMATCH',l.letter_id,{sha256:kept.sha256});return {integrity_failed:true,error:'The stored file no longer matches the issued letter. Do not send it. Tell the Partner.'};}
  await audit(tx,a,'LETTER_DOWNLOADED',l.letter_id,{sha256:kept.sha256});return {file_name:pdfName(l,l.issued_at?'':'_signed_not_issued'),mime_type:'application/pdf',base64:base64(kept.bytes),sha256:kept.sha256};
 }
 case 'correspondence_export':return await exportRegister(tx,a,p);
 case 'correspondence_proof':{
  const l=await letter(tx,p.letter_id),[f]=await tx`select object_key,file_name,mime_type,sha256 from erp_private.letter_dispatch_files where file_id=${uuid(p.file_id)} and letter_id=${l.letter_id}`;if(!f)fail(404,'This file is not available.');
  const out=await readFile(storage,f);await audit(tx,a,'LETTER_PROOF_OPENED',l.letter_id,{file_id:p.file_id});return out;
 }
 case 'correspondence_history_list':return await historyList(tx,a,p);
 case 'correspondence_history_file':{
  const [f]=await tx`select object_key,file_name,sha256,'application/pdf' mime_type from erp_private.letter_history where history_id=${uuid(p.history_id)}`;if(!f)fail(404,'This letter is not available to your account.');if(!f.object_key)fail(400,'No PDF was stored with this letter.');
  const out=await readFile(storage,f);await audit(tx,a,'LETTER_HISTORY_OPENED',p.history_id,{},'letter_history');return out;
 }
 case 'correspondence_history_remove':{
  if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner keeps the list of earlier letters.');const why=text(p.reason,500);if(why.length<10)fail(400,'Write the reason in at least 10 characters.');
  const rows=await tx`update erp_private.letter_history set removed_at=now(),removed_by=${a.staff_id},removed_reason=${why} where history_id=${uuid(p.history_id)} and revision=${revision(p.revision)} and removed_at is null returning history_id`;if(!rows.length)fail(409,'This entry changed. Refresh before saving.');return {ok:true};
 }
 case 'correspondence_certificate':{
  const l=await letter(tx,p.letter_id);if(!l.certificate)fail(400,'The certificate is prepared when the letter is issued.');
  const [s]=await tx`select certificate_signatory_id id from erp_private.letter_settings`;if(!s?.id)fail(400,'A Partner first names the person responsible for Nexus, who signs certificates (Letters, Permissions).');
  if(a.category_code!=='PARTNER'&&a.staff_id!==s.id)fail(403,'A Partner or the named certificate signatory exports a certificate.');
  const fault=choice(p.fault,['None known','Recorded fault'])==='Recorded fault'?text(p.fault_note,1000):null,[who]=await tx`select full_name,category_code from erp_private.certificate_signatory()`;
  if(!who)fail(400,'The named certificate signatory is no longer active. A Partner names another person.');
  const kept=await stored(tx,l,storage);if(!kept.intact)fail(409,'The stored file no longer matches the issued letter, so a certificate cannot be made. Tell the Partner.');
  const lib=pdfLib();if(!lib)fail(500,'PDF generation is not available.');
  const bytes=await certificatePdf(l.certificate,{signatory:{full_name:who.full_name,role:roleLabels[who.category_code]||''},fault,exported_at:new Date().toISOString(),exported_by:a.full_name,status:l.status==='Revoked'?'withdrawn':l.status==='Superseded'?'replaced by a later version':'issued and current'},lib);
  await audit(tx,a,'LETTER_CERTIFICATE_EXPORTED',l.letter_id,{fault:!!fault});return {file_name:pdfName(l,'_evidence_certificate'),mime_type:'application/pdf',base64:base64(bytes)};
 }
 case 'correspondence_response':{
  const l=await letter(tx,p.letter_id,true);current(l,p);if(l.status!=='Issued')fail(400,'Follow-up is recorded on a current issued letter.');
  const got=date(p.response_on);if(got&&(got>today()||got<iso(l.issued_at).slice(0,10)))fail(400,'The response date is between the day of issue and today.');
  await tx`update erp_private.letters set followup_date=${date(p.followup_date)},response_on=${got},response_note=${optional(p.response_note,500)} where letter_id=${l.letter_id}`;return {ok:true};
 }
 case 'correspondence_hold':{
  const l=await letter(tx,p.letter_id,true);current(l,p);const on=choice(p.hold,['on','off'])==='on';
  await tx`update erp_private.letters set legal_hold=${on},legal_hold_reason=${text(p.reason,500)} where letter_id=${l.letter_id}`;return {ok:true};
 }
 case 'correspondence_dispatch':return await dispatch(tx,a,p,site);
 case 'correspondence_link_close':{
  const l=await letter(tx,p.letter_id),rows=await tx`update erp_private.letter_links set closed_by=${a.staff_id},closed_at=now() where link_id=${uuid(p.link_id)} and letter_id=${l.letter_id} and closed_at is null returning link_id`;if(!rows.length)fail(409,'This link has already ended.');
  await audit(tx,a,'LETTER_LINK_CLOSED',l.letter_id,{link_id:rows[0].link_id});return {ok:true};
 }
 case 'correspondence_monitor':return await monitor(tx,a,p);
 case 'correspondence_channels':{
  if(a.category_code!=='PARTNER')fail(403,'A Partner manages how letters are sent.');
  return {channels:(await tx`select to_jsonb(c) c from erp_private.letter_channels c`).map((r:any)=>r.c),accounts:await tx`select account_id,firm_id,display_name from erp_private.social_accounts where channel='WhatsApp' and is_active order by display_name`,templates:TEMPLATES};
 }
 case 'correspondence_channel_save':{
  if(a.category_code!=='PARTNER')fail(403,'A Partner manages how letters are sent.');
  const on=(v:any)=>v===true||v==='on',firm=uuid(p.firm_id),v={email_on:on(p.email_on),email_from:email(p.email_from),email_reply_to:email(p.email_reply_to),whatsapp_on:on(p.whatsapp_on),account:p.whatsapp_account_id?uuid(p.whatsapp_account_id):null,help:phone(p.help_phone),
   doc:optional(p.document_template,512),link:optional(p.link_template,512),language:optional(p.template_language,10),approved:date(p.templates_approved_on),purpose:optional(p.template_purpose,300)};
  if(v.email_on&&!(v.email_from&&v.email_reply_to))fail(400,'Give the sending address and the reply address before you switch email on.');
  for(const t of [v.doc,v.link])if(t&&!/^[a-z0-9_]{1,512}$/.test(t))fail(400,'Copy the template name exactly as Meta shows it: small letters, numbers and underscores.');
  if(v.language&&!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(v.language))fail(400,'Give the template language as Meta shows it, for example en or en_GB.');
  if(v.whatsapp_on){
   const missing=[[v.account,'the WhatsApp account'],[v.help,'the phone number people can call'],[v.doc,'the document template'],[v.link,'the link template'],[v.language,'the template language'],[v.approved,'the date Meta approved the templates'],[v.purpose&&v.purpose.length>=5,'the purpose of the templates'],[on(p.confirm_texts),'your confirmation that the texts at Meta are the ones shown here']].filter(x=>!x[0]).map(x=>x[1]);
   if(missing.length)fail(400,`WhatsApp stays off until this is complete: ${missing.join(', ')}.`);
  }
  if(p.revision){
   const rows=await tx`update erp_private.letter_channels set email_on=${v.email_on},email_from=${v.email_from},email_reply_to=${v.email_reply_to},whatsapp_on=${v.whatsapp_on},whatsapp_account_id=${v.account},help_phone=${v.help},document_template=${v.doc},link_template=${v.link},template_language=${v.language},templates_approved_on=${v.approved},template_purpose=${v.purpose},updated_by=${a.staff_id} where firm_id=${firm} and revision=${revision(p.revision)} returning firm_id`;
   if(!rows.length)fail(409,'These settings changed. Refresh before saving.');return {ok:true};
  }
  const rows=await tx`insert into erp_private.letter_channels(firm_id,email_on,email_from,email_reply_to,whatsapp_on,whatsapp_account_id,help_phone,document_template,link_template,template_language,templates_approved_on,template_purpose,updated_by)
   values(${firm},${v.email_on},${v.email_from},${v.email_reply_to},${v.whatsapp_on},${v.account},${v.help},${v.doc},${v.link},${v.language},${v.approved},${v.purpose},${a.staff_id}) on conflict(firm_id) do nothing returning firm_id`;
  if(!rows.length)fail(409,'These settings changed. Refresh before saving.');return {ok:true};
 }
 case 'correspondence_dispatch_status':{
  const l=await letter(tx,p.letter_id),status=choice(p.status,STATUSES),evidence=optional(p.evidence,500);
  if(['Delivered','Read','Acknowledged'].includes(status)&&!evidence)fail(400,'Say what shows this: a delivery note, a stamped copy, a read receipt or a reply. Sending alone is not evidence of delivery.');
  const rows=await tx`update erp_private.letter_dispatches set status=${status},evidence=${evidence} where dispatch_id=${uuid(p.dispatch_id)} and letter_id=${l.letter_id} and revision=${revision(p.revision)} returning dispatch_id`;if(!rows.length)fail(409,'This entry changed. Refresh before saving.');return {ok:true};
 }
 case 'correspondence_contacts':{
  const firm=uuid(p.firm_id),rows=(await tx`select to_jsonb(d)||jsonb_build_object('client_id',case when d.client_id is null or erp_private.client_allowed(d.client_id) then d.client_id end,'overdue',d.next_check_on<${today()}::date,
    'whatsapp',case when erp_private.whatsapp_recipient(d.phone) ~ '^[1-9][0-9]{7,14}$' then erp_private.whatsapp_opt_in_state(erp_private.whatsapp_recipient(d.phone),d.firm_id) end) x
   from erp_private.letter_directory d where d.firm_id=${firm} and (d.status='Active' or ${p.archived===true}) order by lower(d.organisation),lower(coalesce(d.contact_name,'')) limit 500`).map((r:any)=>r.x);
  return {contacts:rows,signatories:await tx`select * from erp_private.letter_signatories(${firm})`,can_edit:a.category_code!=='ASSISTANT'};
 }
 case 'correspondence_contact_save':return {ok:true,...await saveContact(tx,a,p,contactValues(p),uuid(p.firm_id),p.client_id?uuid(p.client_id):null)};
 case 'correspondence_contact_check':{
  const on=day(p.verified_on);if(on>today())fail(400,'The check cannot be in the future.');
  const rows=await tx`update erp_private.letter_directory set verified_on=${on},source=${text(p.source,300)},next_check_on=${date(p.next_check_on)||plusYears(on,1)} where directory_id=${uuid(p.directory_id)} and revision=${revision(p.revision)} and status='Active' returning directory_id`;if(!rows.length)fail(409,'This contact changed. Refresh before saving.');return {ok:true};
 }
 case 'correspondence_contact_archive':{
  const rows=await tx`update erp_private.letter_directory set status='Archived' where directory_id=${uuid(p.directory_id)} and revision=${revision(p.revision)} and status='Active' returning directory_id`;if(!rows.length)fail(409,'This contact changed. Refresh before saving.');return {ok:true};
 }
 case 'correspondence_consent':{
  const number=waRecipient(p.phone),kind=choice(p.kind,['Opt-in','Opt-out']),on=day(p.given_on);if(!waValid(number))fail(400,'Give the WhatsApp number with its country code, for example 254712345678.');if(on>today())fail(400,'The date cannot be in the future.');
  await tx`insert into erp_private.whatsapp_consents(phone_digits,kind,firm_id,method,given_on,evidence,recorded_by) values(${number},${kind},${kind==='Opt-in'?uuid(p.firm_id):null},${text(p.method,200)},${on},${text(p.evidence,500)},${a.staff_id})`;return {ok:true};
 }
 case 'correspondence_permissions':{
  if(a.category_code!=='PARTNER')fail(403,'A Partner manages letter permissions.');
  const [s]=await tx`select certificate_signatory_id,revision from erp_private.letter_settings`;
  return {permissions:await tx`select p.permission_id,p.staff_id,s.full_name,p.firm_id,p.permission,p.reason,p.expires_on::text,p.granted_at,p.revision,coalesce(p.expires_on<${today()}::date,false) expired from erp_private.letter_permissions p join erp_private.staff_members s using(staff_id) where p.revoked_at is null order by s.full_name,p.permission`,
   staff:await tx`select s.staff_id,s.full_name,s.category_code,array_agg(f.firm_id) firms from erp_private.staff_members s join erp_private.staff_firm_access f on f.staff_id=s.staff_id and f.deleted_at is null where s.access_status='Active' and s.deleted_at is null and s.category_code in('MANAGER','SUPERVISOR','ASSISTANT') group by s.staff_id,s.full_name,s.category_code order by s.full_name`,
   signatories:await tx`select staff_id,full_name from erp_private.staff_members where category_code in('PARTNER','MANAGER') and access_status='Active' and deleted_at is null order by full_name`,options:PERMISSIONS,settings:s};
 }
 case 'correspondence_permission_add':{
  if(a.category_code!=='PARTNER')fail(403,'A Partner manages letter permissions.');
  const until=date(p.expires_on);if(until&&until<today())fail(400,'The end date is in the past.');const sid=uuid(p.staff_id),firm=uuid(p.firm_id),what=choice(p.permission,PERMISSIONS);
  await tx`update erp_private.letter_permissions set revoked_at=now(),revoked_by=${a.staff_id} where staff_id=${sid} and firm_id=${firm} and permission=${what} and revoked_at is null`;
  await tx`insert into erp_private.letter_permissions(staff_id,firm_id,permission,reason,expires_on,granted_by) values(${sid},${firm},${what},${text(p.reason,500)},${until},${a.staff_id})`;return {ok:true};
 }
 case 'correspondence_permission_end':{
  const rows=await tx`update erp_private.letter_permissions set revoked_at=now(),revoked_by=${a.staff_id} where permission_id=${uuid(p.permission_id)} and revoked_at is null returning permission_id`;if(!rows.length)fail(409,'This permission has already ended.');return {ok:true};
 }
 case 'correspondence_settings_save':{
  const rows=await tx`update erp_private.letter_settings set certificate_signatory_id=${uuid(p.certificate_signatory_id)},updated_by=${a.staff_id} where revision=${revision(p.revision)} returning singleton`;if(!rows.length)fail(409,'This setting changed. Refresh before saving.');return {ok:true};
 }
 }
 fail(404,'Unknown action.');
}

// Uploads. Each kind has its own right. Files are kept in private storage under their own key; nothing overwrites a stored file.
export const LETTER_UPLOADS:Record<string,string>={signed:'correspondence_upload',draft:'correspondence_draft_upload',proof:'correspondence_proof_upload',history:'correspondence_history_save'};
export const letterUploadAction=(form:FormData)=>LETTER_UPLOADS[String(form.get('part')||'signed')]||fail(400,'Choose what this file is.');
export async function uploadLetterFile(tx:any,a:any,form:FormData,storage:any,device:string,kept:string[]){
 const action=letterUploadAction(form);
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Official letters are not part of your role.');
 try{
  if(action==='correspondence_draft_upload')return await uploadDraft(tx,a,form,storage,device,kept);
  if(action==='correspondence_proof_upload')return await uploadProof(tx,a,form,storage,kept);
  if(action==='correspondence_history_save')return await saveHistory(tx,a,form,storage,kept);
  return await uploadSigned(tx,a,form,storage,device,kept);
 }catch(e){if(!(e instanceof Refused))throw e;await audit(tx,a,'LETTER_ACCESS_DENIED',e.record,{action});return {letter_refused:e.message};}
}
async function put(storage:any,key:string,bytes:Uint8Array,type:string,kept:string[]){
 const r=await storage.upload(key,bytes,{contentType:type,upsert:false});if(r.error)fail(502,'The file could not be stored. Nothing was saved. Try again.');kept.push(key);
}
async function pdfOf(form:FormData,what:string){
 const file=form.get('file');if(!(file instanceof File)||!file.size)fail(400,`Choose the ${what}.`);
 const name=text((file as File).name,200),bytes=new Uint8Array(await (file as File).arrayBuffer());if(fileType(name,bytes)!=='application/pdf')fail(400,`The ${what} must be a PDF. In Word, use Save as, PDF.`);
 return {name,bytes};
}
// The draft as it was written in Word. The reviewer reads this file, and it is locked from the moment the letter goes for review.
async function uploadDraft(tx:any,a:any,form:FormData,storage:any,device:string,kept:string[]){
 const p:any={letter_id:form.get('letter_id'),revision:form.get('revision')},l=await letter(tx,p.letter_id,true);current(l,p);mayEdit(a,l);
 if(l.status!=='Draft')fail(409,l.issued_at?'This letter has been issued and is locked.':'Return the letter to draft before changing its text. It then needs a new review.');
 const {name,bytes}=await pdfOf(form,'draft PDF'),{pages}=await checkFinalPdf(bytes,pdfLib()),sha256=await hash(bytes),id=crypto.randomUUID(),key=`letters/${l.firm_id}/${l.letter_id}/draft-${id}.pdf`;
 await tx`insert into erp_private.letter_files(file_id,letter_id,kind,object_key,file_name,file_size_bytes,sha256,page_count,checks,device,uploaded_by) values(${id},${l.letter_id},'Draft',${key},${name},${bytes.length},${sha256},${pages},${tx.json({type:'PDF',active_content:'none found',antivirus:'not run'})}::jsonb,${device.slice(0,400)||null},${a.staff_id})`;
 await tx`update erp_private.letters set draft_file_id=${id} where letter_id=${l.letter_id}`;
 await put(storage,key,bytes,'application/pdf',kept);return {ok:true,sha256,pages};
}
// A stamped copy, delivery note, acknowledgement or sent message, kept with the sending it proves. The same file is stored once.
async function uploadProof(tx:any,a:any,form:FormData,storage:any,kept:string[]){
 const l=await letter(tx,form.get('letter_id')),dispatch=uuid(form.get('dispatch_id')),file=form.get('file');if(!(file instanceof File)||!file.size)fail(400,'Choose the proof of delivery.');
 const name=text((file as File).name,200),bytes=new Uint8Array(await (file as File).arrayBuffer()),type=fileType(name,bytes);if(!['application/pdf','image/png','image/jpeg'].includes(type))fail(400,'The proof is a PDF, or a PNG or JPEG picture.');
 if(type==='application/pdf')await checkFinalPdf(bytes,pdfLib(),'proof');
 const sha256=await hash(bytes),same=await tx`select file_id from erp_private.letter_dispatch_files where dispatch_id=${dispatch} and sha256=${sha256}`;if(same.length)return {ok:true,file_id:same[0].file_id,repeated:true};
 const id=crypto.randomUUID(),key=`letters/${l.firm_id}/${l.letter_id}/proof-${id}.${type==='application/pdf'?'pdf':type==='image/png'?'png':'jpg'}`;
 await tx`insert into erp_private.letter_dispatch_files(file_id,dispatch_id,letter_id,object_key,file_name,mime_type,file_size_bytes,sha256,note,uploaded_by) values(${id},${dispatch},${l.letter_id},${key},${name},${type},${bytes.length},${sha256},${optional(form.get('note'),300)},${a.staff_id})`;
 await put(storage,key,bytes,type,kept);return {ok:true,file_id:id};
}
async function saveHistory(tx:any,a:any,form:FormData,storage:any,kept:string[]){
 if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner keeps the list of earlier letters.');
 const g=(k:string)=>form.get(k) as any,rid=uuid(g('request_id')),done=await tx`select history_id from erp_private.letter_history where request_id=${rid}`;if(done.length)return {ok:true,history_id:done[0].history_id};
 const firm=uuid(g('firm_id')),kind=choice(g('recipient_kind'),KINDS),client=forClient(kind)?uuid(g('client_id')):null,when=day(g('letter_date')),reference=optional(g('original_reference'),120);
 if(when>'2026-12-31')fail(400,'Only a letter dated before 1 January 2027 is recorded here. Register a newer letter with New letter.');
 if(client&&!(await tx`select 1 from erp_private.client_firm_links where client_id=${client} and firm_id=${firm} and deleted_at is null`).length)fail(400,'This client is not linked to the issuing firm.');
 const name=kind===KINDS[0]?(await tx`select company_name from erp_private.clients where client_id=${client}`)[0]?.company_name:text(g('recipient_name'),200);if(!name)fail(403,'This client is not available to your account.');
 const subject=text(g('subject'),200),given=g('file'),file=given instanceof File&&given.size?await pdfOf(form,'letter'):null,pages=file?(await checkFinalPdf(file.bytes,pdfLib())).pages:null,sha256=file?await hash(file.bytes):null;
 const same=await tx`select original_reference,letter_date::text,recipient_name from erp_private.letter_history where firm_id=${firm} and removed_at is null and ((${reference}::text is not null and lower(btrim(original_reference))=lower(${reference}::text)) or (letter_date=${when}::date and lower(recipient_name)=lower(${name}) and lower(btrim(subject))=lower(${subject}))) limit 3`;
 if(reference&&same.some((x:any)=>x.letter_date===when&&String(x.original_reference||'').trim().toLowerCase()===reference.toLowerCase()))fail(409,`${reference} of ${when} is already recorded for this firm.`);
 if(same.length&&g('confirm_duplicate')!=='on')fail(409,`A letter like this is already recorded: ${same.map((x:any)=>[x.original_reference||'no reference',x.letter_date,x.recipient_name].join(', ')).join('; ')}. Tick “Record anyway” if this is a different letter.`);
 if(sha256&&(await tx`select 1 from erp_private.letter_history where firm_id=${firm} and sha256=${sha256} and removed_at is null`).length)fail(409,'This PDF is already stored with an earlier letter of this firm.');
 const id=crypto.randomUUID(),key=file?`letters/${firm}/earlier/${id}.pdf`:null;
 await tx`insert into erp_private.letter_history(history_id,request_id,firm_id,original_reference,letter_date,recipient_kind,client_id,recipient_name,subject,signatory_name,confidentiality,disposition,delivery_note,original_kept,object_key,file_name,file_size_bytes,sha256,page_count,recorded_by)
  values(${id},${rid},${firm},${reference},${when},${kind},${client},${name},${subject},${optional(g('signatory_name'),160)},${choice(g('confidentiality')||'Routine',CLASSES)},${choice(g('disposition'),['Sent','Not sent','Withdrawn','Replaced','Not known'])},${optional(g('delivery_note'),500)},${text(g('original_kept'),300)},${key},${file?.name||null},${file?.bytes.length||null},${sha256},${pages},${a.staff_id})`;
 if(file)await put(storage,key!,file.bytes,'application/pdf',kept);return {ok:true,history_id:id};
}
async function uploadSigned(tx:any,a:any,form:FormData,storage:any,device:string,kept:string[]){
 const p:any={letter_id:form.get('letter_id'),revision:form.get('revision')},l=await letter(tx,p.letter_id,true);
 current(l,p);if(l.status!=='Reviewed')fail(409,l.issued_at?'This letter has been issued. Its PDF cannot be replaced; prepare a new version.':'The signed PDF is uploaded after the review.');
 for(const [key,label] of [['check_reference','the reference and letter date'],['check_signature','the signature and signatory'],['check_qr','the QR, by scanning it']])if(form.get(key)!=='on')fail(400,`Confirm that you checked ${label} on the PDF.`);
 const {name,bytes}=await pdfOf(form,'signed PDF');
 const signed=day(form.get('signed_on') as any);if(signed>today()||signed<String(l.letter_date).slice(0,10))fail(400,'The signing date is between the letter date and today.');
 const method=choice(form.get('signing_method')||'Signed on paper',['Signed on paper','Digital certificate']),{pages,signatures,covers_all}=await checkFinalPdf(bytes,pdfLib()),provider=method==='Digital certificate'?text(form.get('signature_provider')||'',160):null;
 if(signatures&&!covers_all)fail(400,'This PDF was changed after it was digitally signed. Upload the file exactly as it was signed.');
 if(method==='Digital certificate'&&!signatures)fail(400,'This PDF holds no digital signature. Upload the file from the signing service, or choose “Signed on paper”.');
 const sha256=await hash(bytes),id=crypto.randomUUID(),key=`letters/${l.firm_id}/${l.letter_id}/${id}.pdf`;
 await tx`insert into erp_private.letter_files(file_id,letter_id,object_key,file_name,file_size_bytes,sha256,page_count,checks,device,uploaded_by) values(${id},${l.letter_id},${key},${name},${bytes.length},${sha256},${pages},
  ${tx.json({type:'PDF',active_content:'none found',antivirus:'not run',reference_checked:true,signature_checked:true,qr_scanned:true,signing:{method,provider,digital_signatures:signatures}})}::jsonb,${device.slice(0,400)||null},${a.staff_id})`;
 await tx`update erp_private.letters set final_file_id=${id},signed_on=${signed} where letter_id=${l.letter_id}`;
 await put(storage,key,bytes,'application/pdf',kept);
 return {ok:true,sha256,pages};
}

// The public page. No sign-in: only the code printed in the QR, and optionally the fingerprint of the reader's PDF, which their own browser calculated.
export async function verifyLetter(db:any,p:any,visitor:string){
 const code=typeof p.code==='string'?p.code.trim().toLowerCase().slice(0,100):'',sha=typeof p.sha256==='string'&&/^[0-9a-f]{64}$/.test(p.sha256)?p.sha256:null;
 const [r]=await db`select erp_private.letter_verify(${code},${sha},${visitor}) answer`;return r.answer;
}
