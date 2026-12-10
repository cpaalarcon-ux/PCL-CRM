import {fail,text,uuid} from './validation.mjs';
// Comment threads on a record (journals first). Comments are insert-only. Who can read or write is decided by the database:
// the reader must be allowed to open the project the record belongs to.
const KINDS=['journal'];
const ACTIONS=['record_comment_list','record_comment_add'];
export async function recordCommentAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 const kind=String(p.record_kind||'journal');if(!KINDS.includes(kind))fail(400,'Comments are not available on this kind of record yet.');
 const id=uuid(p.record_id);
 const rec=(await tx`select j.journal_id,j.kind,j.reference,pr.project_id from erp_private.ledger_journals j join erp_private.ledger_periods pr on pr.period_id=j.period_id where j.journal_id=${id}::uuid`)[0];
 if(!rec)fail(403,'You do not have access to this record.');
 if(p.action==='record_comment_list'){
  const comments=await tx`select c.comment_id,c.author_id,s.full_name author_name,c.body,c.created_at from erp_private.record_comments c left join erp_private.staff_members s on s.staff_id=c.author_id where c.record_kind=${kind} and c.record_id=${id}::uuid order by c.created_at,c.comment_id limit 200`;
  return {record_kind:kind,record_id:id,comments:comments.map((c:any)=>({...c,created_at:new Date(c.created_at).toISOString(),mine:c.author_id===a.staff_id}))};
 }
 if(a.category_code==='INTERN')fail(403,'Interns can read comments but cannot add them.');
 const body=text(p.body,2000),rid=uuid(p.request_id);
 const old=(await tx`select comment_id from erp_private.record_comments where author_id=${a.staff_id} and request_id=${rid}::uuid`)[0];
 if(old)return {comment_id:old.comment_id,duplicate:true};
 const c=(await tx`insert into erp_private.record_comments(record_kind,record_id,project_id,author_id,request_id,body) values(${kind},${id}::uuid,${rec.project_id}::uuid,${a.staff_id},${rid}::uuid,${body}) returning comment_id`)[0];
 await tx`select erp_private.record_comment_notify(${c.comment_id}::uuid)`;
 return {comment_id:c.comment_id};
}
