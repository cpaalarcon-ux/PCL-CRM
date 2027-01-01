import {fail,text,uuid,date,revision,choice} from './validation.mjs';
import {DOC_TYPES,ONE_FILE,suggestIndex} from './document-index-rules.mjs';
// Type, months and version of documents. `visible` reads documents through the register's own rules, so nothing here opens a file that the register would not show.
const ACTIONS=['document_index_suggest','document_index_save','document_index_use'];
const day=(v:any)=>v?String(v instanceof Date?v.toISOString():v).slice(0,10):null;
export async function documentIndexAction(tx:any,a:any,p:any,visible:(id:string)=>Promise<any>):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(['INTERN','ADMIN'].includes(a.category_code))fail(403,'This is for staff who prepare or review client work.');
 const see=async(ids:any)=>{
  if(!Array.isArray(ids)||!ids.length||ids.length>25)fail(400,'Choose 1 to 25 documents.');
  const out=[];for(const id of [...new Set(ids.map((x:any)=>uuid(x)))] as string[]){const d=await visible(id);if(!d)fail(403,'One of these documents is not available to your account.');out.push(d);}return out;
 };
 if(p.action==='document_index_suggest'){
  const docs=await see(p.document_ids),ids=tx.array(docs.map((d:any)=>d.document_id));
  const clients=new Map((await tx`select client_id,company_name,kra_pin,coalesce(year_end_month,12)::int ye from erp_private.clients where client_id=any(${tx.array([...new Set(docs.map((d:any)=>d.client_id))])}::uuid[])`).map((c:any)=>[c.client_id,c]));
  const batches=await tx`select document_id,dataset,min(period_start)::text "from",max(period_end)::text "to" from erp_private.workbook_batches where document_id=any(${ids}::uuid[]) group by 1,2`;
  const have=new Map((await tx`select document_id,doc_type,period_from::text,period_to::text,version_no,revision::text from erp_private.document_index where document_id=any(${ids}::uuid[])`).map((r:any)=>[r.document_id,r]));
  return {types:DOC_TYPES,items:docs.map((d:any)=>{const c:any=clients.get(d.client_id)||{};return {document_id:d.document_id,file_name:d.file_name,client_name:c.company_name||'',client_pin:c.kra_pin||'',saved:have.get(d.document_id)||null,
   suggestion:suggestIndex({file_name:d.file_name,category:d.category,import_purpose:d.import_purpose,batches:batches.filter((b:any)=>b.document_id===d.document_id),pin:c.kra_pin,year_end_month:c.ye})};})};
 }
 if(p.action==='document_index_save'){
  if(!Array.isArray(p.items))fail(400,'Choose the documents.');
  const docs=await see(p.items.map((x:any)=>x?.document_id));if(docs.length!==p.items.length)fail(400,'A document is listed twice.');
  for(const x of p.items){
   const type=choice(x.doc_type,DOC_TYPES),from=x.period_from?date(x.period_from):null,to=x.period_to?date(x.period_to):null,version=Number(x.version_no||1);
   if(!!from!==!!to||from&&to!<from)fail(400,'Give the first and the last day the document covers, or leave both empty.');
   if(!from&&ONE_FILE.includes(type))fail(400,`Give the period of each document of the type ${type}.`);
   if(!Number.isInteger(version)||version<1||version>99)fail(400,'The version is a number from 1 to 99.');
   if(x.revision==null){
    const made=await tx`insert into erp_private.document_index(document_id,client_id,doc_type,period_from,period_to,version_no,confirmed_by) select document_id,client_id,${type},${from}::date,${to}::date,${version},${a.staff_id} from erp_private.documents where document_id=${uuid(x.document_id)} on conflict(document_id) do nothing returning document_id`;
    if(!made.length)fail(409,'Someone else already recorded one of these documents. Open the list again.');
   }else{
    // A changed type or period is a new fact about the document, so an earlier "replaced by" no longer holds.
    const done=await tx`update erp_private.document_index set replaced_by=case when doc_type=${type} and period_from is not distinct from ${from}::date and period_to is not distinct from ${to}::date then replaced_by end,replaced_reason=case when doc_type=${type} and period_from is not distinct from ${from}::date and period_to is not distinct from ${to}::date then replaced_reason end,
      doc_type=${type},period_from=${from}::date,period_to=${to}::date,version_no=${version},confirmed_by=${a.staff_id},confirmed_at=now() where document_id=${uuid(x.document_id)} and revision=${revision(x.revision)}::bigint returning document_id`;
    if(!done.length)fail(409,'Someone else changed one of these documents. Open the list again.');
   }
  }
  return {ok:true,saved:p.items.length};
 }
 // document_index_use: this file is the version that is used. The others of the same client, type and period are marked as replaced by it. They stay in the register.
 if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'A Supervisor, Manager or Partner chooses the version that is used.');
 const [d]=await see([p.document_id]),reason=text(p.reason||'',500,false).trim();if(reason.length<10)fail(400,'Say why this version is the right one, in at least 10 characters.');
 const [me]=await tx`select * from erp_private.document_index where document_id=${d.document_id} for update`;if(!me)fail(409,'Record the type and period of this document first.');
 await tx`update erp_private.document_index set replaced_by=null,replaced_reason=null where document_id=${d.document_id} and replaced_by is not null`;
 const rest=await tx`update erp_private.document_index set replaced_by=${d.document_id},replaced_reason=${reason} where client_id=${me.client_id} and doc_type=${me.doc_type} and period_from is not distinct from ${day(me.period_from)}::date and period_to is not distinct from ${day(me.period_to)}::date and document_id<>${d.document_id} returning document_id`;
 return {ok:true,replaced:rest.length};
}
