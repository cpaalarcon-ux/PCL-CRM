// Partner self-approval override (15 Dec 2026). Maker-checker stays the rule. When a Partner prepared a client chart of accounts,
// a tax profile or an opening TB and nobody else can review it, the Partner may approve it as themselves with a written reason.
// The override is recorded (who, what, when, why), the record carries the flag, and it is listed for quality review. It is never
// shown as an independent review. The database accepts it only when the override was recorded for that record in the same transaction.
import {fail} from './validation.mjs';
import {SELF_APPROVAL_MIN,SELF_APPROVAL_MAX,SELF_APPROVAL_KINDS,selfApprovalReason} from './self-approval-rules.mjs';
export {SELF_APPROVAL_MIN,SELF_APPROVAL_MAX,SELF_APPROVAL_KINDS,selfApprovalReason};

// The reason sent with an approval, or '' when none was sent (the ordinary independent review then applies).
export function overrideRequested(p:any){return String(p?.self_approval_reason??'').replace(/\s+/g,' ').trim();}

// Records the override for a waiting record and returns its id. Fails when the actor is not a Partner, did not prepare it or gave no proper reason.
export async function recordSelfApproval(tx:any,a:any,table:string,key:string,reason:string):Promise<string>{
 if(a.category_code!=='PARTNER')fail(403,'Only a Partner can approve their own work, with a recorded override. Ask a different Manager or Partner to review it.');
 const problem=selfApprovalReason(reason);if(problem)fail(400,problem);
 return (await tx`select erp_private.record_self_approval_override(${table},${key}::uuid,${reason}) id`)[0].id;
}

// Journals, source summaries and reports (27 Dec 2026): only the Partner of a firm that declared one practitioner. The database checks the same again.
export async function solePractice(tx:any,projectId:string):Promise<boolean>{return (await tx`select erp_private.sole_practice_project(${projectId}::uuid) ok`)[0]?.ok===true;}

// The message a preparer sees when they try to approve their own work without the override.
export function selfApprovalHint(a:any,what:string){
 return a.category_code==='PARTNER'
  ?`You prepared this ${what}. A different Manager or Partner should review it. If nobody else can, use the Partner override: approve it as yourself with a reason of at least ${SELF_APPROVAL_MIN} characters. It is recorded as a self-approval, not an independent review.`
  :`A different Manager or Partner must review this ${what}.`;
}

// Quality-review list: every Partner self-approval, newest first, with the record and the reason.
export async function selfApprovalList(tx:any,p:any){
 const kind=SELF_APPROVAL_KINDS[String(p?.record_kind||'') as keyof typeof SELF_APPROVAL_KINDS]?String(p.record_kind):null;
 const client=/^[0-9a-f-]{36}$/i.test(String(p?.client_id||''))?String(p.client_id):null;
 const rows=await tx`select o.override_id,o.record_kind,o.table_name,o.record_key,o.client_id,c.company_name,o.record_label,o.partner_staff_id,erp_private.staff_name(o.partner_staff_id) partner_name,o.reason,o.created_at
  from erp_private.self_approval_overrides o join erp_private.clients c on c.client_id=o.client_id
  where (${kind}::text is null or o.record_kind=${kind}) and (${client}::uuid is null or o.client_id=${client}::uuid)
  order by o.created_at desc limit 500`;
 return {overrides:rows.map((r:any)=>({...r,kind_label:SELF_APPROVAL_KINDS[r.record_kind as keyof typeof SELF_APPROVAL_KINDS]})),
  note:'Each row is a Partner who approved work they prepared themselves, with the reason given. These are self-approvals, not independent reviews: include them in the quality review sample.'};
}
