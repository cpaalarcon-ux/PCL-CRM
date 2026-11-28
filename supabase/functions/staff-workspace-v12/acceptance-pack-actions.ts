import {fail,text,uuid,choice} from './validation.mjs';
// Client acceptance pack. The rules live in the database functions (erp_private.acceptance_*); this file validates input and passes it on.
// Acceptance is separate from service readiness: nothing here activates an engagement or releases a statement.
const ACTIONS=['client_setup_acceptance_read','client_setup_acceptance_queue','client_setup_acceptance_submit','client_setup_acceptance_decide'];
export const DECISIONS=['Approved','Returned','Not applicable','Declined'];
export async function acceptancePackAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(String(p.action||'')))return undefined;
 if(a.category_code==='INTERN')fail(403,'Interns do not take part in client acceptance.');
 if(p.action==='client_setup_acceptance_queue'){const r=(await tx`select erp_private.acceptance_pack_queue() r`)[0].r;return {ok:true,...(r||{})};}
 if(p.action==='client_setup_acceptance_read'){
  const r=(await tx`select erp_private.acceptance_pack_state(${uuid(p.client_id)}::uuid) r`)[0].r;if(!r)fail(403,'This client is not available to your account.');return {ok:true,...r};
 }
 if(p.action==='client_setup_acceptance_submit'){
  return (await tx`select erp_private.acceptance_pack_submit(${uuid(p.client_id)}::uuid,${text(p.note||'',1000,false)}) r`)[0].r;
 }
 const decision=choice(p.decision,DECISIONS);
 return (await tx`select erp_private.acceptance_pack_decide(${uuid(p.pack_id)}::uuid,${decision},${text(p.note||'',2000,false)}) r`)[0].r;
}
