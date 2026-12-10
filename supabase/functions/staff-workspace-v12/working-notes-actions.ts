import {fail,uuid} from './validation.mjs';
import {readSections,sameSections,readAccess,reviewState,accessAttention,PORTALS} from './working-notes-rules.mjs';
// Client working notes and KRA portal access status. Optional: nothing here blocks activation, scheduling or filing.
// Rules in 20261224100000_client_working_notes_and_access.sql. Every save adds a row; nothing is edited in place.
const ACTIONS=['working_notes_read','working_notes_save','access_status_save'];
const audit=(tx:any,a:any,action:string,key:string,after:any)=>tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'client_working_notes',${action},${key},${tx.json(after)})`;
const nairobiToday=()=>new Date(Date.now()+3*3600*1000).toISOString().slice(0,10);
async function resolveClient(tx:any,p:any){
 let cid=p.client_id?uuid(p.client_id):null;
 if(p.project_id){const [pr]=await tx`select client_id from erp_private.projects where project_id=${uuid(p.project_id)} and deleted_at is null and erp_private.project_allowed(project_id)`;if(!pr)fail(404,'This project is unavailable to your account.');if(cid&&cid!==pr.client_id)fail(400,'That client does not belong to this project.');cid=pr.client_id;}
 if(!cid)fail(400,'Say which client.');
 const [ok]=await tx`select erp_private.project_staff_allowed(${cid}::uuid) as ok`;
 if(!ok?.ok)fail(403,'You can open this only if you work on a project of this client.');
 return cid as string;
}
async function view(tx:any,cid:string,a:any){
 const today=nairobiToday();
 const versions=await tx`select v.version_no,v.sections,v.change_note,v.recorded_at,erp_private.staff_name(v.recorded_by) recorded_by_name
  from erp_private.client_working_note_versions v where v.client_id=${cid}::uuid order by v.version_no desc limit 20`;
 const rows=await tx`select distinct on (portal) portal,status,held_by,note,checked_on,next_check_on,recorded_at,
   erp_private.staff_name(r.recorded_by) recorded_by_name
  from erp_private.client_portal_access r where r.client_id=${cid}::uuid order by portal,recorded_at desc`;
 const history=await tx`select portal,status,held_by,note,checked_on,recorded_at,erp_private.staff_name(r.recorded_by) recorded_by_name
  from erp_private.client_portal_access r where r.client_id=${cid}::uuid order by recorded_at desc limit 30`;
 const byPortal=new Map(rows.map((r:any)=>[r.portal,r]));
 const access=PORTALS.slice(0,2).concat(rows.map((r:any)=>r.portal).filter((x:string)=>!PORTALS.slice(0,2).includes(x))).map((portal:string)=>{const r=byPortal.get(portal)||null;return {portal,...(r||{}),recorded:!!r,attention:accessAttention(r,today)};});
 return {client_id:cid,current:versions[0]||null,history:versions.slice(1),review:reviewState(versions[0]?.recorded_at,today),access,access_history:history,today};
}
export async function workingNotesAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 const cid=await resolveClient(tx,p);
 if(p.action==='working_notes_read')return view(tx,cid,a);
 if(p.action==='working_notes_save'){
  const r=readSections(p.sections);if(r.error)fail(400,r.error);
  const note=String(p.change_note??'').trim()||null;if(note&&note.length>300)fail(400,'Keep the note to 300 characters.');
  await tx`select pg_advisory_xact_lock(hashtext(${'working_notes:'+cid}))`;
  const [last]=await tx`select version_no,sections from erp_private.client_working_note_versions where client_id=${cid}::uuid order by version_no desc limit 1`;
  if(last&&sameSections(last.sections,r.sections))return {...(await view(tx,cid,a)),message:'Nothing changed, so no new version was saved.'};
  const n=(last?.version_no||0)+1;
  await tx`insert into erp_private.client_working_note_versions(client_id,version_no,sections,change_note,recorded_by) values(${cid}::uuid,${n},${tx.json(r.sections)},${note},${a.staff_id})`;
  await audit(tx,a,'CLIENT_WORKING_NOTES_SAVED',cid,{version_no:n});
  return {...(await view(tx,cid,a)),message:`Saved as version ${n}.`};
 }
 const r=readAccess(p);if(r.error)fail(400,r.error);
 const x=r.record;
 await tx`insert into erp_private.client_portal_access(client_id,portal,status,held_by,note,checked_on,next_check_on,recorded_by) values(${cid}::uuid,${x.portal},${x.status},${x.held_by},${x.note},${x.checked_on},${x.next_check_on},${a.staff_id})`;
 await audit(tx,a,'CLIENT_PORTAL_ACCESS_STATUS_SAVED',cid,{portal:x.portal,status:x.status});
 return {...(await view(tx,cid,a)),message:`${x.portal}: ${x.status}.`};
}
