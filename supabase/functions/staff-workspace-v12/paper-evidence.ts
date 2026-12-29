import {fail,uuid} from './validation.mjs';
// Paper evidence kept in a physical file: the reference comes from the physical file register, and the person who names it confirms that they saw the paper.
// A second person reviews the line or the payroll that relies on it, through the ordinary review.
export async function paperFiles(tx:any,clientId:string){
 return await tx`select file_id,file_ref,description,location from erp_private.physical_files where client_id=${clientId}::uuid and status<>'Returned to client' order by created_at desc limit 200`;
}
export async function paperFile(tx:any,a:any,p:any,clientId:string):Promise<any>{
 if(!p.paper_file_id)return null;
 const f=(await tx`select file_id,file_ref,location,status from erp_private.physical_files where file_id=${uuid(p.paper_file_id)} and client_id=${clientId}::uuid`)[0];
 if(!f)fail(400,'That paper file is not in this client\u2019s physical file register.');
 if(f.status==='Returned to client')fail(400,`${f.file_ref} was returned to the client. Attach a scan, or record the paper file again when it comes back.`);
 if(p.paper_seen!==true&&p.paper_seen!=='on')fail(400,'Tick the box to confirm that you saw the paper and that it agrees.');
 return {file_id:f.file_id,file_ref:f.file_ref,location:f.location,seen_by:a.staff_id};
}
