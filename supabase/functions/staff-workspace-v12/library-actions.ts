// Documents, Shared library (30 Dec 2026): firm policies, guidance and restricted publications, read as pictures of their pages.
// The database decides on every request who may see a version. Readers never receive the PDF: downloading or printing needs a Partner's permission.
import {workList} from './work-list-rules.mjs';
import {fail,text,uuid,choice,date,revision,fileType} from './validation.mjs';
import {checkFinalPdf} from './pdf-safety.mjs';
import {cleanPage,markedPage} from './page-image.mjs';

export const LIBRARY_CATEGORIES=['Firm policies and procedures','Technical and professional guidance','Restricted internal publications'];
export const LIBRARY_CLASSES=['General','Internal','Confidential'];
const MAX_PAGES=300,GONE='This publication is not available to your account.';
const one=(rows:any[],message=GONE)=>{if(!rows.length)fail(403,message);return rows[0];};
const sha=async(b:Uint8Array)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b as BufferSource))].map(x=>x.toString(16).padStart(2,'0')).join('');
const stamp=()=>new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()).replace(',','')+' EAT';
const on=(v:any)=>v===true||v==='on'||v==='true';
const leader=(a:any)=>{if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner prepares and publishes library documents.');};
const partner=(a:any)=>{if(a.category_code!=='PARTNER')fail(403,'A Partner decides this.');};
const reader=(a:any)=>{if(a.category_code==='ADMIN')fail(403,'The shared library is not part of your role.');};
const HIDE=['object_key','request_id'];
const clean=(r:any)=>Object.fromEntries(Object.entries(r).filter(([k])=>!HIDE.includes(k)));
async function version(tx:any,id:any){return one(await tx`select v.*,v.effective_on::text effective_on,v.review_on::text review_on,i.firm_id,i.owner_id,i.state,i.legal_hold from erp_private.library_versions v join erp_private.library_items i on i.item_id=v.item_id where v.version_id=${uuid(id)}`,GONE);}
const same=(v:any,p:any)=>{if(String(v.revision)!==revision(p.revision))fail(409,'This version changed. Refresh before you continue.');};
function audience(v:any){
 if(!Array.isArray(v)||!v.length||v.length>200)fail(400,'Choose who may read this.');
 const seen=new Set<string>(),out:any[]=[];
 for(const x of v){const kind=choice(x?.kind,['All staff','Firm','Role','Team','Person']),value=kind==='All staff'?null:kind==='Role'?choice(x.value,['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN']):uuid(x.value),key=kind+'|'+value;if(!seen.has(key)){seen.add(key);out.push(value?{kind,value}:{kind});}}
 return out.some(x=>x.kind==='All staff')?[{kind:'All staff'}]:out;
}
const event=(tx:any,a:any,v:string,action:string,page:number|null=null,detail:string|null=null)=>tx`insert into erp_private.library_events(item_id,version_id,staff_id,action,page_no,detail) values(null,${v},${a.staff_id},${action},${page},${detail})`;

export async function libraryAction(tx:any,a:any,p:any){
 if(typeof p.action!=='string'||!p.action.startsWith('library_'))return undefined;
 reader(a);const lead=['PARTNER','MANAGER'].includes(a.category_code);
 if(p.action==='library_list'){
  const look=workList('library',p,'read',25),size=look.size,page=!look.out&&Number.isInteger(p.page)&&p.page>=0&&p.page<4000?p.page:0,query=text(p.query||'',150,false),category=p.category?choice(p.category,LIBRARY_CATEGORIES):'',view=choice(p.view||'read',lead?['read','work','archived']:['read']),firm=p.firm_id?uuid(p.firm_id):null;
  const [r]=await tx`with today as(select (now() at time zone 'Africa/Nairobi')::date d),
    current as(select distinct on(v.item_id) v.* from erp_private.library_versions v,today where ${view}<>'work' and (v.status='Published' or v.status='Superseded' and exists(select 1 from erp_private.library_versions n where n.item_id=v.item_id and n.status='Published' and n.effective_on>today.d and n.published_at=v.closed_at) or ${view}='archived')
      order by v.item_id,(v.status='Published' and v.effective_on>today.d),v.published_at desc nulls last,v.created_at desc),
    open as(select v.* from erp_private.library_versions v where ${view}='work' and v.status in('Draft','In review')),
    rows as materialized(select x.item_id,x.version_id,x.title,x.description,x.category,x.classification,x.version_label,x.effective_on::text,x.review_on::text,x.status,x.page_count,x.published_at,x.return_note,x.uploaded_by=${a.staff_id} mine,i.firm_id,i.state,i.legal_hold,
       erp_private.staff_label(i.owner_id) owner,erp_private.staff_label(x.uploaded_by) uploader,x.effective_on>today.d upcoming,x.review_on<today.d review_overdue
      from (select * from current union all select * from open) x join erp_private.library_items i on i.item_id=x.item_id,today
      where i.state=${view==='archived'?'Archived':'Active'} and (${firm}::uuid is null or i.firm_id=${firm}::uuid) and (${category}='' or x.category=${category}) and (${query}='' or position(lower(${query}) in lower(concat_ws(' ',x.title,x.description,x.version_label)))>0))
   select (select count(*)::int from rows) total,coalesce((select jsonb_agg(to_jsonb(z)-'at' order by z.at) from(select rows.*,row_number() over(order by case when ${look.sort}::text='category' then category end,case when ${look.sort}::text='newest' then effective_on end desc nulls last,case when ${look.sort}::text='review' then review_on end nulls last,lower(title),version_id) at from rows order by at limit ${size} offset ${page*size}) z),'[]'::jsonb) rows`;
  if(look.out){
   const {workListFile}=await import('./work-list-export.ts'),firms=new Map((await tx`select firm_id,firm_code from erp_private.firms`).map((x:any)=>[x.firm_id,x.firm_code]));
   return {file:await workListFile(tx,a,'library',r.rows.map((x:any)=>({...x,firm_code:firms.get(x.firm_id)||''})),['List: '+view,category?'Category: '+category:'',query?'Search: '+query:''])};
  }
  const waiting=lead?(await tx`select count(*)::int n from erp_private.library_versions v join erp_private.library_items i on i.item_id=v.item_id where i.state='Active' and v.status='In review' and v.uploaded_by<>${a.staff_id}`)[0].n:0;
  return {...r,waiting,view,sort:look.sort,page,page_size:size,query,category,has_more:(page+1)*size<r.total};
 }
 if(p.action==='library_options'){
  leader(a);
  const [firms,people]=await Promise.all([tx`select firm_id,firm_code,legal_name from erp_private.firms f where deleted_at is null and erp_private.firm_allowed(firm_id) order by firm_code`,
   tx`select staff_id,full_name,category_code,exists(select 1 from erp_private.staff_members r where r.manager_id=s.staff_id and r.access_status='Active' and r.deleted_at is null) has_team from erp_private.staff_members s where access_status='Active' and deleted_at is null and category_code<>'ADMIN' order by lower(full_name),staff_id`]);
  return {firms,people,categories:LIBRARY_CATEGORIES,classifications:LIBRARY_CLASSES,max_pages:MAX_PAGES};
 }
 if(p.action==='library_recipients'){leader(a);const rows=await tx`select * from erp_private.library_recipients(${uuid(p.firm_id)},${tx.json(audience(p.audience))})`;return {total:rows.length,rows};}
 if(p.action==='library_open'){
  const item=one(await tx`select i.*,erp_private.staff_label(i.owner_id) owner from erp_private.library_items i where item_id=${uuid(p.item_id)}`,GONE);
  const versions=(await tx`select v.*,v.effective_on::text effective_on,v.review_on::text review_on,erp_private.staff_label(v.uploaded_by) uploader,erp_private.staff_label(v.approved_by) approver,erp_private.staff_label(v.closed_by) closer,
    (select count(*)::int from erp_private.library_pages g where g.version_id=v.version_id and g.source_sha256=v.sha256) pages_ready from erp_private.library_versions v where item_id=${item.item_id} order by created_at desc`).map(clean);
  const [may]=await tx`select erp_private.library_granted(${a.staff_id},${item.item_id},'Download') download,erp_private.library_granted(${a.staff_id},${item.item_id},'Print') print`;
  const grants=a.category_code==='PARTNER'?await tx`select g.*,g.expires_on::text expires_on,erp_private.staff_label(g.staff_id) person,erp_private.staff_label(g.granted_by) granted_by_name from erp_private.library_grants g where item_id=${item.item_id} order by g.ended_at nulls first,g.granted_at desc limit 200`:[];
  const today=(await tx`select (now() at time zone 'Africa/Nairobi')::date::text d`)[0].d,live=versions.find((v:any)=>v.status==='Published'),before=live&&live.effective_on>today?versions.find((v:any)=>v.status==='Superseded'&&String(v.closed_at)===String(live.published_at)):null;
  return {item,versions,current_version_id:(before||live)?.version_id||null,may,grants,manages:lead&&(a.category_code==='PARTNER'||item.owner_id===a.staff_id||item.created_by===a.staff_id)};
 }
 if(p.action==='library_history'){
  leader(a);const id=uuid(p.item_id),size=50,page=Number.isInteger(p.page)&&p.page>=0&&p.page<4000?p.page:0;one(await tx`select 1 from erp_private.library_items i where item_id=${id} and (${a.category_code}='PARTNER' or owner_id=${a.staff_id})`,'The access record is open to Partners and the owner.');
  const rows=await tx`select e.event_id,e.action,e.page_no,e.detail,e.created_at,v.version_label,erp_private.staff_label(e.staff_id) person from erp_private.library_events e join erp_private.library_versions v on v.version_id=e.version_id where e.item_id=${id} and (${on(p.pages)} or e.action<>'Page') order by e.created_at desc,e.event_id desc limit ${size+1} offset ${page*size}`;
  return {rows:rows.slice(0,size).map((r:any)=>({...r,event_id:String(r.event_id)})),page,has_more:rows.length>size};
 }
 if(p.action==='library_save'){
  leader(a);
  const v={title:text(p.title,200),description:text(p.description||'',1000,false)||null,category:choice(p.category,LIBRARY_CATEGORIES),classification:choice(p.classification,LIBRARY_CLASSES),label:text(p.version_label,40),change:text(p.change_note||'',1000,false)||null,
   from:date(p.effective_on)||fail(400,'Give the date it takes effect.'),review:date(p.review_on)||fail(400,'Give the review date.'),audience:audience(p.audience)};
  if(v.title.length<3)fail(400,'Give a title.');if(String(v.review)<=String(v.from))fail(400,'The review date must be after the date it takes effect.');
  if(v.category==='Restricted internal publications'&&v.classification!=='Confidential')fail(400,'A restricted publication is Confidential.');
  if(v.classification==='Confidential'&&v.audience[0].kind==='All staff')fail(400,'A confidential publication cannot go to all staff. Choose a firm, role, team or named people.');
  if(!on(p.no_personal_records))fail(400,'Confirm that this is not a client or personal staff record.');
  if(p.version_id){
   const old=await version(tx,p.version_id);same(old,p);if(old.status!=='Draft'||old.uploaded_by!==a.staff_id)fail(409,'Only your own draft can be changed. Prepare a new version.');
   const r=one(await tx`update erp_private.library_versions set title=${v.title},description=${v.description},category=${v.category},classification=${v.classification},version_label=${v.label},change_note=${v.change},effective_on=${v.from},review_on=${v.review},audience=${tx.json(v.audience)} where version_id=${old.version_id} returning version_id,item_id,revision`);
   if(p.owner_id&&uuid(p.owner_id)!==old.owner_id)one(await tx`update erp_private.library_items set owner_id=${uuid(p.owner_id)} where item_id=${old.item_id} returning item_id`,'The owner or a Partner changes the owner.');
   return {...r,revision:String(r.revision)};
  }
  const rid=uuid(p.request_id),done=(await tx`select version_id,item_id,revision from erp_private.library_versions where request_id=${rid} and uploaded_by=${a.staff_id}`)[0];if(done)return {...done,revision:String(done.revision),duplicate:true};
  const item=p.item_id?one(await tx`select item_id from erp_private.library_items where item_id=${uuid(p.item_id)} and state='Active' and (${a.category_code}='PARTNER' or ${a.staff_id} in(owner_id,created_by))`,'The owner or a Partner prepares a new version of this publication.')
   :one(await tx`insert into erp_private.library_items(firm_id,owner_id,created_by) values(${uuid(p.firm_id)},${uuid(p.owner_id)},${a.staff_id}) returning item_id`);
  if((await tx`select 1 from erp_private.library_versions where item_id=${item.item_id} and status in('Draft','In review')`).length)fail(409,'A new version is already being prepared.');
  if((await tx`select 1 from erp_private.library_versions where item_id=${item.item_id} and status<>'Cancelled' and lower(btrim(version_label))=lower(${v.label})`).length)fail(409,'This publication already has a version with that name.');
  const r=one(await tx`insert into erp_private.library_versions(request_id,item_id,title,description,category,classification,version_label,change_note,effective_on,review_on,audience,uploaded_by)
   values(${rid},${item.item_id},${v.title},${v.description},${v.category},${v.classification},${v.label},${v.change},${v.from},${v.review},${tx.json(v.audience)},${a.staff_id}) returning version_id,item_id,revision`);
  return {...r,revision:String(r.revision)};
 }
 if(['library_submit','library_return','library_publish','library_cancel','library_withdraw'].includes(p.action)){
  leader(a);const v=await version(tx,p.version_id);same(v,p);let r:any;
  if(p.action==='library_submit'){
   if(v.status!=='Draft'||v.uploaded_by!==a.staff_id)fail(409,'Only your own draft can be sent for review.');
   r=await tx`update erp_private.library_versions set status='In review',submitted_at=now(),return_note=null where version_id=${v.version_id} returning *`;
  }else if(p.action==='library_return'){
   if(v.status!=='In review')fail(409,'This version is not waiting for review.');const note=text(p.note,1000);if(note.length<3)fail(400,'Say what needs to change.');
   r=await tx`update erp_private.library_versions set status='Draft',return_note=${note} where version_id=${v.version_id} returning *`;
  }else if(p.action==='library_publish'){
   if(v.status!=='In review')fail(409,'This version is not waiting for review.');
   if(v.classification==='Confidential'&&a.category_code!=='PARTNER')fail(403,'A Partner publishes a confidential document.');
   const own=v.uploaded_by===a.staff_id,reason=own?text(p.self_reason||'',1000,false):'';
   if(own&&a.category_code!=='PARTNER')fail(403,'Another Manager or a Partner publishes what you uploaded.');if(own&&reason.length<10)fail(400,'Give a reason of at least 10 characters for publishing your own upload.');
   // The approver sees who will be able to read this; if that changed since, the list is shown again.
   const readers=(await tx`select count(*)::int n from erp_private.library_recipients(${v.firm_id},${tx.json(v.audience)})`)[0].n;
   if(!readers)fail(400,'Nobody would be able to read this. Return it and choose the readers.');if(Number(p.readers)!==readers)fail(409,'The list of readers changed. Check it again before publishing.');
   r=await tx`update erp_private.library_versions set status='Published',approved_by=${a.staff_id},published_at=now(),self_approved_reason=${own?reason:null} where version_id=${v.version_id} returning *`;
  }else{
   const gone=p.action==='library_withdraw',reason=text(p.reason,1000);if(reason.length<5)fail(400,'Give the reason.');
   if(gone?!['Published','Superseded'].includes(v.status):!['Draft','In review'].includes(v.status))fail(409,'This version has moved on. Refresh and look again.');
   if(gone?a.category_code!=='PARTNER'&&v.owner_id!==a.staff_id:a.category_code!=='PARTNER'&&v.uploaded_by!==a.staff_id)fail(403,gone?'The owner or a Partner withdraws a publication.':'The person who prepared this or a Partner cancels it.');
   r=await tx`update erp_private.library_versions set status=${gone?'Withdrawn':'Cancelled'},closed_by=${a.staff_id},closed_at=now(),closed_reason=${reason} where version_id=${v.version_id} returning *`;
  }
  const n=one(r,GONE);return {ok:true,version_id:n.version_id,item_id:n.item_id,status:n.status};
 }
 if(p.action==='library_readers'){
  partner(a);const v=await version(tx,p.version_id);same(v,p);if(v.status!=='Published')fail(409,'Only a published version has readers to change.');
  one(await tx`update erp_private.library_versions set audience=${tx.json(audience(p.audience))} where version_id=${v.version_id} returning 1`,GONE);return {ok:true,item_id:v.item_id};
 }
 if(p.action==='library_archive'||p.action==='library_hold'||p.action==='library_owner'){
  leader(a);const i=one(await tx`select * from erp_private.library_items where item_id=${uuid(p.item_id)} for update`,GONE);if(String(i.revision)!==revision(p.revision))fail(409,'This publication changed. Refresh before you continue.');
  if(p.action==='library_owner'){one(await tx`update erp_private.library_items set owner_id=${uuid(p.owner_id)} where item_id=${i.item_id} returning 1`,'The owner or a Partner changes the owner.');return {ok:true};}
  const reason=text(p.reason,500);if(reason.length<5)fail(400,'Give the reason.');
  if(p.action==='library_hold'){partner(a);await tx`update erp_private.library_items set legal_hold=${on(p.hold)},legal_hold_reason=${reason} where item_id=${i.item_id}`;}
  else{if(i.legal_hold)fail(409,'This publication is under a legal hold. A Partner lifts the hold first.');one(await tx`update erp_private.library_items set state=${on(p.restore)?'Active':'Archived'},state_reason=${reason} where item_id=${i.item_id} returning 1`,'The owner or a Partner archives a publication.');}
  return {ok:true};
 }
 if(p.action==='library_grant'){
  partner(a);const item=uuid(p.item_id),person=uuid(p.staff_id),what=choice(p.permission,['Download','Print']),reason=text(p.reason,500),until=date(p.expires_on);if(reason.length<5)fail(400,'Give the reason.');
  if(until&&until<(await tx`select (now() at time zone 'Africa/Nairobi')::date::text d`)[0].d)fail(400,'The last day has already passed.');
  if(!(await tx`select erp_private.library_item_open(${person},${item}) ok`)[0].ok)fail(400,'This person may not read the publication, so they cannot be given this permission.');
  await tx`update erp_private.library_grants set ended_by=${a.staff_id},ended_at=now() where item_id=${item} and staff_id=${person} and permission=${what} and ended_at is null`;
  await tx`insert into erp_private.library_grants(item_id,staff_id,permission,reason,expires_on,granted_by) values(${item},${person},${what},${reason},${until},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='library_grant_end'){partner(a);one(await tx`update erp_private.library_grants set ended_by=${a.staff_id},ended_at=now() where grant_id=${uuid(p.grant_id)} and ended_at is null returning 1`,'This permission has already ended.');return {ok:true};}
 return undefined;
}

// One page, the PDF, or a page for printing. A refusal is returned, not thrown, so that its record is saved first.
export async function libraryFile(tx:any,a:any,p:any,storage:any){
 reader(a);const id=uuid(p.version_id),what=p.action==='library_download'?'Download':p.action==='library_print'?'Print':'';
 const refuse=async(message:string,detail:string)=>{
  // Unknown references are not recorded: there is no publication to record them against.
  try{await tx.savepoint?.((s:any)=>event(s,a,id,'Refused',null,detail))??await event(tx,a,id,'Refused',null,detail);}catch(e:any){if(e?.code!=='42501')throw e;}
  return {library_refused:message};
 };
 const v=(await tx`select v.*,erp_private.library_granted(${a.staff_id},v.item_id,${what||'Print'}) granted from erp_private.library_versions v where version_id=${id}`)[0];
 if(!v||!v.object_key)return refuse(GONE,'No access');
 if(what&&!v.granted)return refuse(what==='Download'?'You can read this here. Downloading needs a Partner’s permission.':'You can read this here. Printing needs a Partner’s permission.',what+' without permission');
 if(what==='Download'){
  const got=await storage.download(v.object_key);if(got.error||!got.data)fail(404,'The file is unavailable.');
  await event(tx,a,id,'Downloaded');return {blob:got.data,name:v.file_name,mime:'application/octet-stream',download:true};
 }
 const no=Number(p.page_no);if(!Number.isInteger(no)||no<1||no>v.page_count)fail(400,'That page does not exist.');
 const g=one(await tx`select object_key from erp_private.library_pages where version_id=${id} and page_no=${no} and source_sha256=${v.sha256}`,'This page is unavailable.');
 const got=await storage.download(g.object_key);if(got.error||!got.data)fail(404,'This page is unavailable.');
 const me=one(await tx`select upper(login_id) number from erp_private.staff_members where staff_id=${a.staff_id}`).number;
 if(no===1)await event(tx,a,id,what?'Printed':'Opened');if(!what)await event(tx,a,id,'Page',no);
 return {blob:markedPage(new Uint8Array(await got.data.arrayBuffer()),`${me} ${stamp()}`),name:'page',mime:'image/png'};
}

// The PDF of a draft, then one picture for each of its pages. `kept` and `old` tell the caller which stored files to remove if this fails or succeeds.
export async function libraryUpload(tx:any,a:any,form:any,storage:any,lib:any,kept:string[],old:string[]){
 reader(a);leader(a);const v=await version(tx,String(form.get('version_id')||'')),f=form.get('file');
 if(v.status!=='Draft'||v.uploaded_by!==a.staff_id)fail(409,'Files are added to your own draft.');if(!(f instanceof File))fail(400,'Choose a PDF.');
 const bytes=new Uint8Array(await f.arrayBuffer()),put=async(key:string,b:Uint8Array,mime:string)=>{const r=await storage.upload(key,b,{contentType:mime,upsert:false});if(r.error)fail(502,'The file could not be stored. Try again.');kept.push(key);};
 if(form.get('part')==='page'){
  const no=Number(form.get('page_no'));if(!v.sha256||String(form.get('sha256')||'')!==v.sha256)fail(409,'The PDF of this draft changed. Choose the PDF again.');
  if(!Number.isInteger(no)||no<1||no>v.page_count)fail(400,'That page does not exist.');if(bytes.length>8*1024*1024)fail(400,'A page picture is too large.');
  const was=(await tx`select object_key from erp_private.library_pages where version_id=${v.version_id} and page_no=${no}`)[0],c=cleanPage(bytes),key=`library/${v.version_id}/${crypto.randomUUID()}.png`;await put(key,c.bytes,'image/png');
  await tx`insert into erp_private.library_pages(version_id,page_no,object_key,source_sha256,width,height) values(${v.version_id},${no},${key},${v.sha256},${c.width},${c.height}) on conflict(version_id,page_no) do update set object_key=excluded.object_key,source_sha256=excluded.source_sha256,width=excluded.width,height=excluded.height`;
  if(was)old.push(was.object_key);return {ok:true,page_no:no};
 }
 const name=text(f.name.replace(/[\x00-\x1f\\/]/g,' '),200);if(!/\.pdf$/i.test(name))fail(400,'Choose a PDF.');
 if(fileType(name,bytes)!=='application/pdf')fail(400,'Choose a PDF.');
 const {pages}=await checkFinalPdf(bytes,lib,'document');if(pages>MAX_PAGES)fail(400,`A library document has at most ${MAX_PAGES} pages. Split it into parts.`);
 const digest=await sha(bytes);
 if(digest!==v.sha256){const key=`library/${v.version_id}/${crypto.randomUUID()}.pdf`;await put(key,bytes,'application/pdf');if(v.object_key)old.push(v.object_key);
  one(await tx`update erp_private.library_versions set object_key=${key},file_name=${name},sha256=${digest},file_size_bytes=${bytes.length},page_count=${pages} where version_id=${v.version_id} returning 1`);}
 const r=one(await tx`select revision,sha256,page_count,(select count(*)::int from erp_private.library_pages g where g.version_id=v.version_id and g.source_sha256=v.sha256) pages_ready from erp_private.library_versions v where version_id=${v.version_id}`);
 return {...r,revision:String(r.revision)};
}
