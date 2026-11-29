import {fail,text,uuid} from './validation.mjs';
import {one,leader} from './suite-actions.ts';
import {cleanFlag,readPins,cleanYearEnd} from './setup-flags-rules.mjs';
// Data flags and Manager year-end confirmation (29 Nov 2026). A flag puts a pending item on a Manager's list and blocks nothing by itself.
// A year end is confirmed against a named source with a reference; each confirmation is kept and the latest one stands.
const ACTIONS=['flag_add','flag_add_many','flag_list','flag_resolve','year_end_confirm','year_end_list'];
const MAX_PINS=300;
const audit=(tx:any,a:any,table:string,action:string,key:string,after:any)=>tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,${table},${action},${key},${tx.json(after)})`;
export async function setupFlagsAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 leader(a);
 if(p.action==='flag_add'){
  const f=cleanFlag(p);if(!f.ok)fail(400,f.error);
  const cid=p.client_id?uuid(p.client_id):null;
  if(!cid&&f.value.flag_type!=='PENDING_COMPLIANCE_CONFIRMATION')fail(400,'Choose the client this item is about.');
  if(cid)one(await tx`select client_id from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
  const assignee=p.assigned_to?uuid(p.assigned_to):null;if(assignee)one(await tx`select staff_id from erp_private.staff_members where staff_id=${assignee} and access_status='Active'`);
  const open=await tx`select flag_id from erp_private.client_data_flags where status='OPEN' and client_id is not distinct from ${cid} and flag_type=${f.value.flag_type} and md5(description)=md5(${f.value.description})`;
  if(open.length)return {flag_id:open[0].flag_id,already_open:true};
  const r=one(await tx`insert into erp_private.client_data_flags(client_id,flag_type,description,assigned_to,created_by) values(${cid},${f.value.flag_type},${f.value.description},${assignee},${a.staff_id}) returning flag_id`);
  await audit(tx,a,'client_data_flags','DATA_FLAG_ADDED',r.flag_id,{client_id:cid,flag_type:f.value.flag_type});
  return {flag_id:r.flag_id};
 }
 if(p.action==='flag_add_many'){
  const f=cleanFlag(p);if(!f.ok)fail(400,f.error);if(f.value.flag_type==='PENDING_COMPLIANCE_CONFIRMATION')fail(400,'A compliance question is added on its own, not against a list of clients.');
  const {pins,bad}=readPins(p.pins);if(!pins.length&&!bad.length)fail(400,'Paste the KRA PINs, one per line.');if(pins.length>MAX_PINS)fail(400,`Add at most ${MAX_PINS} clients at a time.`);
  const found=await tx`select client_id,kra_pin from erp_private.clients where deleted_at is null and kra_pin=any(${tx.array(pins)}) and erp_private.client_allowed(client_id)`;
  const byPin=new Map(found.map((r:any)=>[r.kra_pin,r.client_id]));
  const missing=pins.filter(x=>!byPin.has(x));let added=0,already=0;
  for(const [pin,cid] of byPin){
   const open=await tx`select flag_id from erp_private.client_data_flags where status='OPEN' and client_id=${cid} and flag_type=${f.value.flag_type} and md5(description)=md5(${f.value.description})`;
   if(open.length){already++;continue;}
   const r=one(await tx`insert into erp_private.client_data_flags(client_id,flag_type,description,created_by) values(${cid},${f.value.flag_type},${f.value.description},${a.staff_id}) returning flag_id`);
   await audit(tx,a,'client_data_flags','DATA_FLAG_ADDED',r.flag_id,{client_id:cid,flag_type:f.value.flag_type,pin});added++;
  }
  return {added,already_open:already,not_found:missing,not_pins:bad};
 }
 if(p.action==='flag_list'){
  const status=p.status==='RESOLVED'?'RESOLVED':'OPEN',type=p.flag_type?cleanFlag({flag_type:p.flag_type,description:'xxx'}):null;
  if(type&&!type.ok)fail(400,type.error);
  const rows=await tx`select f.flag_id,f.client_id,c.company_name,c.kra_pin,f.flag_type,f.description,f.status,f.assigned_to,s.full_name assignee_name,f.created_at,f.resolved_at,f.resolution_note from erp_private.client_data_flags f left join erp_private.clients c on c.client_id=f.client_id left join erp_private.active_staff_names() s on s.staff_id=f.assigned_to where f.status=${status} and (${type?type.value.flag_type:null}::text is null or f.flag_type=${type?type.value.flag_type:null}) order by f.flag_type,c.company_name nulls first limit 500`;
  const counts=await tx`select flag_type,count(*)::int n from erp_private.client_data_flags where status='OPEN' group by 1 order by 1`;
  return {flags:rows,open_by_type:counts};
 }
 if(p.action==='flag_resolve'){
  const id=uuid(p.flag_id),note=text(p.resolution_note||'',1000,false).trim();if(note.length<5)fail(400,'Say how it was resolved (at least 5 characters).');
  const row=one(await tx`select flag_id,status from erp_private.client_data_flags where flag_id=${id}`);
  if(row.status!=='OPEN')fail(409,'This item is already resolved.');
  const done=await tx`update erp_private.client_data_flags set status='RESOLVED',resolved_by=${a.staff_id},resolved_at=now(),resolution_note=${note} where flag_id=${id} and status='OPEN' returning flag_id`;
  if(!done.length)fail(409,'This item is already resolved.');
  await audit(tx,a,'client_data_flags','DATA_FLAG_RESOLVED',id,{});
  return {flag_id:id,status:'RESOLVED'};
 }
 const cid=uuid(p.client_id);one(await tx`select client_id from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
 if(p.action==='year_end_confirm'){
  const y=cleanYearEnd(p,a);if(!y.ok)fail(400,y.error);
  const r=one(await tx`insert into erp_private.client_year_end_confirmations(client_id,year_end_month,source,source_reference,confirmed_by) values(${cid},${y.value.year_end_month},${y.value.source},${y.value.source_reference},${a.staff_id}) returning confirmation_id`);
  await audit(tx,a,'client_year_end_confirmations','YEAR_END_CONFIRMED',r.confirmation_id,{client_id:cid,month:y.value.year_end_month,source:y.value.source});
  return {confirmation_id:r.confirmation_id,year_end_month:y.value.year_end_month,source:y.value.source};
 }
 const rows=await tx`select k.confirmation_id,k.year_end_month,k.source,k.source_reference,k.confirmed_at,s.full_name confirmed_by_name from erp_private.client_year_end_confirmations k left join erp_private.active_staff_names() s on s.staff_id=k.confirmed_by where k.client_id=${cid} order by k.confirmed_at desc`;
 return {current:rows[0]||null,history:rows};
}
