// Official letters: the register, the review step, the stored signed PDF, issue, withdrawal, sending records, the third-party directory
// and the public check. The rules themselves are enforced by the database (20270307100000_official_letters.sql); this file asks for them
// in order, stores the file and gives clear messages.
import {letterPdf} from './letter-pdf.mjs';
import {certificatePdf,certificateRecord} from './letter-certificate.mjs';
import {checkFinalPdf} from './pdf-safety.mjs';
import {fail,text,uuid,choice,date,revision,fileType} from './validation.mjs';
import {day} from './suite-rules.mjs';
import {pdfLib} from './suite-actions.ts';

const KINDS=['Client','Third party for a client','Third party for the firm'];
const CATEGORIES=['Government or regulator','Bank','Legal practitioner','Supplier or customer','Professional adviser','Other'];
const CLASSES=['Routine','Sensitive','Legal'];
const CHANNELS=['Email','WhatsApp','Client portal','Hand delivery','Courier','Regulatory portal'];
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
async function recipient(tx:any,p:any,kind:string,firm:string,client:string|null){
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

async function list(tx:any,a:any,p:any){
 const size=25,page=Number.isInteger(p.page)&&p.page>=0&&p.page<4000?p.page:0,query=text(p.query||'',150,false),firm=p.firm_id?uuid(p.firm_id):null,view=choice(p.view||'all',['all','drafts','review','signature','sent','waiting','overdue','failed','closed']);
 // One read of what this person may see; the counts and the page come from the same rows.
 const [r]=await tx`with seen as materialized(
   select l.*,c.company_name,(select jsonb_build_object('channel',d.channel,'status',d.status,'sent_on',d.sent_on) from erp_private.letter_dispatches d where d.letter_id=l.letter_id order by d.created_at desc limit 1) last_dispatch
   from erp_private.letters l left join erp_private.clients c on c.client_id=l.client_id where (${firm}::uuid is null or l.firm_id=${firm}::uuid)
  ),marked as(select s.*,case when s.status in('Draft') then 'drafts' when s.status='In review' then 'review' when s.status='Reviewed' then 'signature' when s.status in('Superseded','Revoked','Cancelled') then 'closed' end queue,
   s.status='Issued' and s.response_on is null and s.followup_date is not null waiting,s.status='Issued' and s.response_on is null and s.followup_date<${today()}::date overdue,
   s.status='Issued' and s.last_dispatch->>'status' in('Failed','Unknown') failed,date_trunc('month',(s.last_dispatch->>'sent_on')::date)=date_trunc('month',${today()}::date) and s.last_dispatch->>'status'<>'Failed' sent_month from seen s),
  filtered as(select * from marked m where (${view}='all' or m.queue=${view} or (${view}='sent' and m.sent_month) or (${view}='waiting' and m.waiting) or (${view}='overdue' and m.overdue) or (${view}='failed' and m.failed))
   and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',m.reference,m.subject,m.recipient_name,m.company_name,m.external_reference)))>0))
  select (select count(*)::int from filtered) total,
   (select jsonb_build_object('drafts',count(*) filter(where queue='drafts'),'review',count(*) filter(where queue='review'),'signature',count(*) filter(where queue='signature'),'sent',count(*) filter(where sent_month),'failed',count(*) filter(where failed),'waiting',count(*) filter(where waiting),'overdue',count(*) filter(where overdue)) from marked) counts,
   coalesce((select jsonb_agg(jsonb_build_object('letter_id',x.letter_id,'reference',x.reference,'version',x.version,'firm_id',x.firm_id,'recipient_kind',x.recipient_kind,'recipient_name',x.recipient_name,'company_name',x.company_name,'subject',x.subject,'confidentiality',x.confidentiality,'letter_date',x.letter_date,'status',x.status,
    'self_reviewed',x.review_waived_reason is not null,'legal_hold',x.legal_hold,'followup_date',x.followup_date,'response_on',x.response_on,'overdue',x.overdue,'last_dispatch',x.last_dispatch) order by x.letter_date desc,x.created_at desc,x.letter_id)
    from (select * from filtered order by letter_date desc,created_at desc,letter_id limit ${size} offset ${page*size}) x),'[]'::jsonb) rows`;
 return {...r,page,page_size:size,view,query,firm_id:firm,has_more:(page+1)*size<r.total};
}

async function open(tx:any,a:any,p:any,site:string){
 const l=await letter(tx,p.letter_id),[files,dispatches,people,reviewers,versions,may,checks]=[
  (await tx`select to_jsonb(f)-'object_key'-'device' x from erp_private.letter_files f where f.letter_id=${l.letter_id} order by f.uploaded_at desc`).map((r:any)=>r.x),
  (await tx`select to_jsonb(d) x from erp_private.letter_dispatches d where d.letter_id=${l.letter_id} order by d.created_at desc`).map((r:any)=>r.x),
  await tx`select * from erp_private.letter_people(${l.letter_id})`,
  OPEN.includes(l.status)?await tx`select * from erp_private.letter_reviewers(${l.letter_id})`:[],
  (await tx`select jsonb_build_object('letter_id',letter_id,'version',version,'status',status,'issued_at',issued_at) x from erp_private.letters where reference=${l.reference} order by version desc`).map((r:any)=>r.x),
  (await tx`select erp_private.letter_may_issue(${l.firm_id}::uuid,${l.confidentiality}) issue,${tx.json(CHANNELS)}::jsonb channels`)[0],
  (await tx`select count(*)::int total,count(*) filter(where result='Integrity mismatch')::int mismatches,max(checked_at) last_at from erp_private.letter_checks where letter_id=${l.letter_id}`)[0]];
 const send:string[]=[];if(l.status==='Issued')for(const ch of CHANNELS)if((await tx`select erp_private.letter_may_send(${l.firm_id}::uuid,${ch}) ok`)[0].ok)send.push(ch);
 const contact=l.directory_id?(await tx`select next_check_on::text,status from erp_private.letter_directory where directory_id=${l.directory_id}`)[0]||null:null;
 const wa=l.recipient_phone&&/^[1-9][0-9]{7,14}$/.test(digits(l.recipient_phone))?(await tx`select erp_private.whatsapp_opt_in_state(${digits(l.recipient_phone)},${l.firm_id}::uuid) s`)[0].s:null;
 const me=a.staff_id,mine=[l.prepared_by,l.signatory_id].includes(me),lead=['PARTNER','MANAGER'].includes(a.category_code);
 const {verify_code:_,certificate,...shown}=l;
 return {letter:{...shown,certificate_ready:!!certificate,verify_url:verifyUrl(site,l)},files,dispatches,people,reviewers,versions,checks,contact,whatsapp:wa,
  can:{edit:OPEN.includes(l.status)&&(lead||l.prepared_by===me),review:l.status==='In review'&&reviewers.some((r:any)=>r.staff_id===me),waive:a.category_code==='PARTNER'&&mine&&['Draft','In review'].includes(l.status),
   upload:l.status==='Reviewed',issue:l.status==='Reviewed'&&!!l.final_file_id&&may.issue&&(l.prepared_by!==me||a.category_code==='PARTNER'),
   withdraw:['Issued','Superseded'].includes(l.status)&&(a.category_code==='PARTNER'||a.category_code==='MANAGER'&&l.confidentiality==='Routine'&&l.issued_by===me),
   replace:['Issued','Revoked'].includes(l.status)&&!l.superseded_by&&!versions.some((v:any)=>OPEN.includes(v.status)),hold:!!l.issued_at&&a.category_code==='PARTNER',send}};
}

async function save(tx:any,a:any,p:any){
 const firm=uuid(p.firm_id),kind=choice(p.recipient_kind,KINDS),client=kind===KINDS[2]?null:uuid(p.client_id),project=client&&p.project_id?uuid(p.project_id):null,when=day(p.letter_date);
 if(when>today())fail(400,'Use today or a past date for the letter.');
 if(client&&!(await tx`select 1 from erp_private.client_firm_links where client_id=${client} and firm_id=${firm} and deleted_at is null`).length)fail(400,'This client is not linked to the issuing firm.');
 if(project&&!(await tx`select 1 from erp_private.projects where project_id=${project} and client_id=${client} and handling_firm_id=${firm} and deleted_at is null`).length)fail(400,'The project must belong to the client and the issuing firm.');
 const v:any={...await recipient(tx,p,kind,firm,client),external_reference:optional(p.external_reference,120),previous_reference:optional(p.previous_reference,120),subject:text(p.subject,200),purpose:text(p.purpose,1000),body:text(p.body||'',8000,false)||null,
  confidentiality:choice(p.confidentiality||'Routine',CLASSES),letter_date:when,followup_date:date(p.followup_date),signatory_id:uuid(p.signatory_id)};
 if(v.followup_date&&v.followup_date<when)fail(400,'The follow-up date comes after the letter date.');
 // "Should Nexus retain this contact for future correspondence?" The default is no.
 if(kind!=='Client'&&!v.directory_id&&p.keep_contact==='save'){
  if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'Ask a Supervisor, Manager or Partner to save this contact. You can use it for this letter only.');
  v.directory_id=(await saveContact(tx,a,{confirm_duplicate:p.confirm_duplicate},contactValues({category:v.recipient_category,organisation:v.recipient_name,contact_name:v.recipient_person,designation:v.recipient_designation,postal_address:v.recipient_address,email:v.recipient_email,phone:v.recipient_phone,
   source:p.recipient_check_note,verified_on:p.recipient_checked_on,reuse_purpose:p.reuse_purpose,lawful_basis:p.lawful_basis,notice_given:p.notice_given,notice_on:p.notice_on,next_check_on:p.next_check_on}),firm,client)).directory_id;
 }
 if(p.letter_id){
  const l=await letter(tx,p.letter_id,true);current(l,p);mayEdit(a,l);
  if(l.issued_at)fail(409,'This letter has been issued and is locked. Prepare a new version for any change.');
  if(l.status!=='Draft')fail(409,'Return the letter to draft before changing it. It then needs a new review.');
  if(l.firm_id!==firm||l.recipient_kind!==kind||l.client_id!==client||l.project_id!==project)fail(400,'The firm, client and kind of recipient do not change. Cancel this letter and prepare another.');
  await tx`update erp_private.letters set contact_id=${v.contact_id},directory_id=${v.directory_id},recipient_category=${v.recipient_category},recipient_name=${v.recipient_name},recipient_person=${v.recipient_person},recipient_designation=${v.recipient_designation},recipient_address=${v.recipient_address},recipient_email=${v.recipient_email},recipient_phone=${v.recipient_phone},recipient_checked_on=${v.recipient_checked_on},recipient_check_note=${v.recipient_check_note},
   external_reference=${v.external_reference},previous_reference=${v.previous_reference},subject=${v.subject},purpose=${v.purpose},body=${v.body},confidentiality=${v.confidentiality},letter_date=${v.letter_date},followup_date=${v.followup_date},signatory_id=${v.signatory_id} where letter_id=${l.letter_id}`;
  return {letter_id:l.letter_id,reference:l.reference};
 }
 const rid=uuid(p.request_id),done=await tx`select letter_id,reference from erp_private.letters where request_id=${rid}`;if(done.length)return done[0];
 let reference,version=1,replaces=null;
 if(p.replaces_id){
  const old=await letter(tx,p.replaces_id,true);reference=old.reference;replaces=old.letter_id;
  if(when.slice(0,4)!==String(old.letter_date).slice(0,4))fail(400,'A new version keeps the reference, so its date must be in the same year. For another year, prepare a new letter and give this reference as the previous one.');
  version=Number((await tx`select max(version) v from erp_private.letters where reference=${reference}`)[0].v)+1;
 }else reference=await letterNumber(tx,firm,when);
 return (await tx`insert into erp_private.letters(request_id,reference,version,replaces_id,firm_id,recipient_kind,client_id,project_id,contact_id,directory_id,recipient_category,recipient_name,recipient_person,recipient_designation,recipient_address,recipient_email,recipient_phone,recipient_checked_on,recipient_check_note,external_reference,previous_reference,subject,purpose,body,confidentiality,letter_date,followup_date,signatory_id,prepared_by)
  values(${rid},${reference},${version},${replaces},${firm},${kind},${client},${project},${v.contact_id},${v.directory_id},${v.recipient_category},${v.recipient_name},${v.recipient_person},${v.recipient_designation},${v.recipient_address},${v.recipient_email},${v.recipient_phone},${v.recipient_checked_on},${v.recipient_check_note},${v.external_reference},${v.previous_reference},${v.subject},${v.purpose},${v.body},${v.confidentiality},${v.letter_date},${v.followup_date},${v.signatory_id},${a.staff_id}) returning letter_id,reference`)[0];
}

async function draftPdf(tx:any,a:any,l:any,site:string){
 if(!OPEN.includes(l.status))fail(400,'This letter is no longer being prepared. Open the issued file instead.');
 if(!String(l.body||'').trim())fail(400,'This letter has no text in Nexus. Download the QR and place it on the Word letterhead, or type the letter text first.');
 if(!site)fail(500,'The public web address is not set up, so the QR cannot be made.');
 const [firm]=await tx`select legal_name,physical_address,phone,email,kra_pin from erp_private.firms where firm_id=${l.firm_id}`,signer=(await tx`select * from erp_private.letter_people(${l.letter_id})`).find((x:any)=>x.staff_id===l.signatory_id);
 if(!firm||!signer)fail(400,'The letter needs its firm and signatory records.');
 const lib=pdfLib();if(!lib)fail(500,'Letter PDF generation is not available.');
 const bytes=await letterPdf({reference:l.reference,version:l.version,subject:l.subject,purpose:l.purpose,details:l.body,firm,addressed_to:l.recipient_name,address:l.recipient_address,their_reference:l.external_reference,attention:[l.recipient_person,l.recipient_designation].filter(Boolean).join(', '),
  letter_date_text:new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(String(l.letter_date).slice(0,10)+'T00:00:00Z')),signatory_name:signer.full_name,signatory_role:roleLabels[signer.category_code]||'',issued_at:l.updated_at,
  verify:site.replace(/^https:\/\//,'')+'/verify',draft:l.status!=='Reviewed',qr_text:verifyUrl(site,l)},lib);
 await audit(tx,a,l.status==='Reviewed'?'LETTER_PRINTED_FOR_SIGNATURE':'LETTER_DRAFT_PRINTED',l.letter_id);
 return {file_name:pdfName(l,l.status==='Reviewed'?'_for_signature':'_draft'),mime_type:'application/pdf',base64:base64(bytes)};
}

async function stored(tx:any,l:any,storage:any){
 const [f]=await tx`select to_jsonb(f) f from erp_private.letter_files f where f.file_id=${l.final_file_id}`;if(!f)fail(404,'No signed PDF is stored for this letter.');
 const got=await storage.download(f.f.object_key);if(got.error||!got.data)fail(502,'The stored PDF could not be read. Try again; if it fails again, tell the Partner.');
 const bytes=new Uint8Array(await got.data.arrayBuffer()),sha256=await hash(bytes);
 return {file:f.f,bytes,sha256,intact:sha256===f.f.sha256&&(!l.issued_sha256||sha256===l.issued_sha256)};
}

async function issue(tx:any,a:any,p:any,storage:any,release:string){
 const l=await letter(tx,p.letter_id,true);current(l,p);
 if(l.issued_at)fail(409,'This letter is already issued.');
 if(l.status!=='Reviewed')fail(400,'The letter must be reviewed before it is issued.');
 if(!l.final_file_id)fail(400,'Upload the final signed PDF before issuing the letter.');
 if(p.confirm!==true&&p.confirm!=='on')fail(400,'Confirm that you have opened the signed PDF and checked it.');
 const kept=await stored(tx,l,storage);if(!kept.intact)fail(409,'The stored PDF is not the file that was uploaded. Do not issue it. Upload the signed PDF again and tell the Partner.');
 const [{t}]=await tx`select date_trunc('second',now()) t`,at=iso(t),people=(await tx`select * from erp_private.letter_people(${l.letter_id})`).map((x:any)=>({...x,role:roleLabels[x.category_code]||''}));
 if(!people.some((x:any)=>x.staff_id===a.staff_id))people.push({staff_id:a.staff_id,full_name:a.full_name,role:roleLabels[a.category_code]||''});
 const [firm]=await tx`select legal_name,physical_address,phone,email,kra_pin from erp_private.firms where firm_id=${l.firm_id}`,[client]=l.client_id?await tx`select company_name from erp_private.clients where client_id=${l.client_id}`:[null];
 const signer=people.find((x:any)=>x.staff_id===l.signatory_id),issuedOn=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date(at));
 // What was true on the day of issue, so that a later change of name, address or role cannot alter the record.
 const details={firm_name:firm.legal_name,firm_address:firm.physical_address,firm_email:firm.email,firm_phone:firm.phone,client_name:client?.company_name||null,signatory_name:signer?.full_name,signatory_role:signer?.role};
 const certificate=certificateRecord({letter:{...l,issued_by:a.staff_id},file:kept.file,people,firm,issued_at:at,release});
 await tx`update erp_private.letters set status='Issued',issued_at=${at}::timestamptz,issued_by=${a.staff_id},issued_sha256=${kept.sha256},issued_details=${tx.json(details)}::jsonb,certificate=${tx.json(certificate)}::jsonb,retention_until=${plusYears(issuedOn,7)} where letter_id=${l.letter_id}`;
 if(l.replaces_id)await tx`update erp_private.letters set status=case when status='Issued' then 'Superseded' else status end,superseded_by=${l.letter_id} where letter_id=${l.replaces_id}`;
 await audit(tx,a,'LETTER_ISSUED',l.letter_id,{reference:l.reference,version:l.version,sha256:kept.sha256});await notify(tx,l,l.prepared_by,'issued');
 return {ok:true,letter_id:l.letter_id,sha256:kept.sha256};
}

async function dispatch(tx:any,a:any,p:any){
 const l=await letter(tx,p.letter_id),rid=uuid(p.request_id),done=await tx`select dispatch_id from erp_private.letter_dispatches where request_id=${rid}`;if(done.length)return {ok:true,dispatch_id:done[0].dispatch_id};
 const channel=choice(p.channel,CHANNELS),destination=text(p.destination,300),reason=optional(p.override_reason,500),problems:string[]=[];
 const differs=channel==='Email'?destination.toLowerCase()!==String(l.recipient_email||'').toLowerCase():channel==='WhatsApp'?digits(destination)!==digits(l.recipient_phone):false;
 if(differs)problems.push(`this is not the ${channel==='Email'?'email address':'number'} on the letter’s recipient record`);
 if(l.recipient_kind!=='Client'&&!l.recipient_checked_on)problems.push('nobody has recorded checking the recipient’s details');
 if(l.directory_id&&(await tx`select 1 from erp_private.letter_directory where directory_id=${l.directory_id} and (status<>'Active' or next_check_on<${today()}::date)`).length)problems.push('the saved contact is archived or overdue for an accuracy check');
 if((await tx`select 1 from erp_private.letter_dispatches where letter_id=${l.letter_id} and channel=${channel} and lower(destination)=lower(${destination}) and status<>'Failed'`).length)problems.push('it was already sent to this address by this channel');
 if(problems.length&&(!reason||reason.length<10))fail(409,`Check before sending: ${problems.join('; ')}. Correct it, or write why it is right to send (at least 10 characters).`);
 const [d]=await tx`insert into erp_private.letter_dispatches(request_id,letter_id,channel,destination,sent_on,status,evidence,override_reason,sent_by) values(${rid},${l.letter_id},${channel},${destination},${day(p.sent_on)},'Sent',${optional(p.evidence,500)},${problems.length?reason:null},${a.staff_id}) returning dispatch_id`;
 return {ok:true,dispatch_id:d.dispatch_id};
}

export async function lettersAction(tx:any,a:any,p:any,{storage,site,release=''}:{storage:any,site:string,release?:string}){
 if(typeof p.action!=='string'||!p.action.startsWith('correspondence_'))return undefined;
 try{return await run(tx,a,p,storage,site,release);}
 catch(e){if(!(e instanceof Refused))throw e;await audit(tx,a,'LETTER_ACCESS_DENIED',e.record,{action:p.action});return {letter_refused:e.message};}
}
async function run(tx:any,a:any,p:any,storage:any,site:string,release:string):Promise<any>{
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Official letters are not part of your role.');
 switch(p.action){
 case 'correspondence_list':return await list(tx,a,p);
 case 'correspondence_open':return await open(tx,a,p,site);
 case 'correspondence_save':return await save(tx,a,p);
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
  const l=await letter(tx,p.letter_id);if(!l.final_file_id)fail(400,'No signed PDF has been uploaded for this letter.');
  const kept=await stored(tx,l,storage);
  if(!kept.intact){await audit(tx,a,'LETTER_FILE_MISMATCH',l.letter_id,{sha256:kept.sha256});return {integrity_failed:true,error:'The stored file no longer matches the issued letter. Do not send it. Tell the Partner.'};}
  await audit(tx,a,'LETTER_DOWNLOADED',l.letter_id,{sha256:kept.sha256});return {file_name:pdfName(l,l.issued_at?'':'_signed_not_issued'),mime_type:'application/pdf',base64:base64(kept.bytes),sha256:kept.sha256};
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
 case 'correspondence_dispatch':return await dispatch(tx,a,p);
 case 'correspondence_dispatch_status':{
  const l=await letter(tx,p.letter_id),status=choice(p.status,['Sent','Delivered','Read','Acknowledged','Failed','Unknown']),evidence=optional(p.evidence,500);
  if(['Delivered','Read','Acknowledged'].includes(status)&&!evidence)fail(400,'Say what shows this: a delivery note, a stamped copy, a read receipt or a reply. Sending alone is not evidence of delivery.');
  const rows=await tx`update erp_private.letter_dispatches set status=${status},evidence=${evidence} where dispatch_id=${uuid(p.dispatch_id)} and letter_id=${l.letter_id} and revision=${revision(p.revision)} returning dispatch_id`;if(!rows.length)fail(409,'This entry changed. Refresh before saving.');return {ok:true};
 }
 case 'correspondence_contacts':{
  const firm=uuid(p.firm_id),rows=(await tx`select to_jsonb(d)||jsonb_build_object('client_id',case when d.client_id is null or erp_private.client_allowed(d.client_id) then d.client_id end,'overdue',d.next_check_on<${today()}::date,
    'whatsapp',case when regexp_replace(coalesce(d.phone,''),'[^0-9]','','g') ~ '^[1-9][0-9]{7,14}$' then erp_private.whatsapp_opt_in_state(regexp_replace(d.phone,'[^0-9]','','g'),d.firm_id) end) x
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
  const number=digits(p.phone),kind=choice(p.kind,['Opt-in','Opt-out']),on=day(p.given_on);if(!/^[1-9][0-9]{7,14}$/.test(number))fail(400,'Give the WhatsApp number with its country code, for example 254712345678.');if(on>today())fail(400,'The date cannot be in the future.');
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

// The signed PDF. It is kept in private storage under its own key; the letter then points to it. Nothing overwrites a stored file.
export async function uploadLetterPdf(tx:any,a:any,form:FormData,storage:any,device:string,kept:string[]){
 const p:any={letter_id:form.get('letter_id'),revision:form.get('revision')},file=form.get('file');
 if(!(file instanceof File))fail(400,'Choose the signed PDF.');
 let l:any;try{l=await letter(tx,p.letter_id,true);}catch(e){if(!(e instanceof Refused))throw e;await audit(tx,a,'LETTER_ACCESS_DENIED',e.record,{action:'correspondence_upload'});return {letter_refused:e.message};}
 current(l,p);if(l.status!=='Reviewed')fail(409,l.issued_at?'This letter has been issued. Its PDF cannot be replaced; prepare a new version.':'The signed PDF is uploaded after the review.');
 for(const [key,label] of [['check_reference','the reference and letter date'],['check_signature','the signature and signatory'],['check_qr','the QR, by scanning it']])if(form.get(key)!=='on')fail(400,`Confirm that you checked ${label} on the PDF.`);
 const name=text((file as File).name,200),bytes=new Uint8Array(await (file as File).arrayBuffer());if(fileType(name,bytes)!=='application/pdf')fail(400,'The signed letter must be a PDF.');
 const signed=day(form.get('signed_on') as any);if(signed>today()||signed<String(l.letter_date).slice(0,10))fail(400,'The signing date is between the letter date and today.');
 const {pages}=await checkFinalPdf(bytes,pdfLib()),sha256=await hash(bytes),id=crypto.randomUUID(),key=`letters/${l.firm_id}/${l.letter_id}/${id}.pdf`;
 await tx`insert into erp_private.letter_files(file_id,letter_id,object_key,file_name,file_size_bytes,sha256,page_count,checks,device,uploaded_by) values(${id},${l.letter_id},${key},${name},${bytes.length},${sha256},${pages},
  ${tx.json({type:'PDF',active_content:'none found',antivirus:'not run',reference_checked:true,signature_checked:true,qr_scanned:true})}::jsonb,${device.slice(0,400)||null},${a.staff_id})`;
 await tx`update erp_private.letters set final_file_id=${id},signed_on=${signed} where letter_id=${l.letter_id}`;
 const put=await storage.upload(key,bytes,{contentType:'application/pdf',upsert:false});if(put.error)fail(502,'The file could not be stored. Nothing was saved. Try again.');kept.push(key);
 return {ok:true,sha256,pages};
}

// The public page. No sign-in: only the code printed in the QR, and optionally the fingerprint of the reader's PDF, which their own browser calculated.
export async function verifyLetter(db:any,p:any,visitor:string){
 const code=typeof p.code==='string'?p.code.trim().toLowerCase().slice(0,100):'',sha=typeof p.sha256==='string'&&/^[0-9a-f]{64}$/.test(p.sha256)?p.sha256:null;
 const [r]=await db`select erp_private.letter_verify(${code},${sha},${visitor}) answer`;return r.answer;
}
