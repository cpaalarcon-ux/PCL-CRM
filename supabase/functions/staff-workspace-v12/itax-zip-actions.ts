import {uuid} from './validation.mjs';
// The iTax ZIP behind a picked-up workbook: kept for 12 hours at most, deleted earlier when a person confirms it.
export const eatTime=(v:any)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(v));
export async function holdZip(tx:any,documentId:string,zip:{name:string,bytes:Uint8Array,sha:string}){
 return (await tx`select erp_private.itax_zip_hold(${documentId}::uuid,${zip.name},${zip.bytes}::bytea,${zip.sha}) at`)[0].at;
}
export const pickedMessage=(picked:any,at:any)=>`${picked.message} ${at?`The ZIP deletes itself on ${eatTime(at)}, 12 hours after the upload, or earlier when you confirm it.`:'The ZIP is already deleted.'}`;
export async function zipState(tx:any,documentId:string){
 return (await tx`select h.file_name,h.delete_at,h.deleted_at,erp_private.staff_name(h.deleted_by) deleted_by_name from erp_private.itax_zip_holds h where h.document_id=${documentId}`)[0]||null;
}
export async function itaxZipAction(tx:any,p:any):Promise<any>{
 if(p.action!=='itax_zip_delete')return undefined;
 const id=uuid(p.document_id);await tx`select erp_private.itax_zip_delete(${id}::uuid)`;return {ok:true,zip:await zipState(tx,id)};
}
