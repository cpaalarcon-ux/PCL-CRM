export class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
/** @type {(status: number, message: string) => never} */
export const fail=(status,message)=>{throw new HttpError(status,message);};
// Spaces around pasted values (for example a KRA PIN copied from a sheet) are not part of the value: the length limit applies after trimming. The raw cap only stops oversized input.
export const text=(v,max=160,required=true)=>{if(typeof v!=="string" || v.length>max*2+64)fail(400,"Check the required text fields.");const t=v.trim();if(t.length>max || (required&&!t))fail(400,"Check the required text fields.");return t;};
export const uuid=v=>{if(typeof v!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v))fail(400,"Invalid record reference.");return v;};
export const choice=(v,options)=>{if(!options.includes(v))fail(400,"Choose a valid option.");return v;};
export const date=v=>{if(!v)return null;const d=new Date(v+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)fail(400,"Enter a valid date.");return v;};
export const password=v=>{if(typeof v!=="string"||v.length<14||v.length>128||!/[a-z]/.test(v)||!/[A-Z]/.test(v)||!/[0-9]/.test(v))fail(400,"Use 14–128 characters with uppercase, lowercase and a number.");return v;};
export const login=v=>{v=text(v,80).toLowerCase();if(!/^[a-z0-9][a-z0-9._-]{2,79}$/.test(v))fail(400,"Use a valid staff login ID.");return v;};
export const revision=v=>{const s=String(v);if(!/^[1-9][0-9]{0,17}$/.test(s))fail(400,'Refresh this record before saving.');return s;};
export const categories=['PARTNER','MANAGER','SUPERVISOR','ASSISTANT','INTERN','ADMIN'];
export const sectors=['Agribusiness','Financial Services','Energy','Healthcare','NGO','Public Sector','SME/Startup','Legal','Education'];
export const branches=['Nairobi','Bungoma','Kisii','Other'];
export const statuses=['Pending','In Progress','Waiting on client','Paused','In Review','Blocked','Completed','Cancelled'];
export function staffInput(p,actor,old=null){
 const category=choice(p.category_code,categories), employment=choice(p.employment_type,['Permanent','Contract','Internship','Consultant']);
 if(actor.category_code==='MANAGER' && (['PARTNER','MANAGER'].includes(category)||old&&['PARTNER','MANAGER'].includes(old.category_code)))fail(403,'Only the Engagement Partner can manage Partner or Manager accounts.');
 if(actor.category_code==='ADMIN' && (!['SUPERVISOR','ASSISTANT','INTERN'].includes(category)||old&&!['SUPERVISOR','ASSISTANT','INTERN'].includes(old.category_code)))fail(403,'A System Administrator manages Supervisor, Assistant and Intern logins only.');
 if(actor.category_code!=='PARTNER' && (category==='ADMIN'||old&&old.category_code==='ADMIN'))fail(403,'Only the Engagement Partner can manage System Administrator accounts.');
 const start=date(p.contract_start_date),end=date(p.contract_end_date);
 if((employment==='Contract'||employment==='Internship'||category==='INTERN')&&!end)fail(400,'A contract end date is required.');
 if(start&&end&&start>end)fail(400,'The contract end date must follow its start date.');
 return {full_name:text(p.full_name),category_code:category,employment_type:employment,branch_location:p.branch_location?choice(p.branch_location,branches):null,contract_start_date:start,contract_end_date:end,billing_status:choice(p.billing_status||'Billable',['Billable','Partially billable','Non-billable'])};
}
export function fileType(name,bytes){
 if(bytes.length<5||bytes.length>10*1024*1024)fail(400,'Upload a file between 5 bytes and 10 MB.');
 const ext=name.toLowerCase().split('.').pop();
 if(ext==='pdf'&&new TextDecoder().decode(bytes.slice(0,5))==='%PDF-')return 'application/pdf';
 if(ext==='csv'){let csv;try{csv=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{fail(400,'CSV must be UTF-8 text.');}if(csv.includes('\0')||!csv.includes(',')||/^\s*</.test(csv))fail(400,'Use a comma-separated UTF-8 CSV.');return 'text/csv';}
 if(ext==='zip'&&bytes[0]===0x50&&bytes[1]===0x4b&&bytes[2]===3&&bytes[3]===4)return 'application/zip';
 if(ext==='docx'&&bytes[0]===0x50&&bytes[1]===0x4b&&bytes[2]===3&&bytes[3]===4)return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 if(ext==='xlsx'&&bytes[0]===0x50&&bytes[1]===0x4b&&bytes[2]===3&&bytes[3]===4)return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
 if(ext==='png'&&[137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x))return 'image/png';
 if(['jpg','jpeg'].includes(ext)&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 fail(400,'Use a supported PDF, CSV, XLSX, ZIP, DOCX, PNG or JPEG matching its file extension.');
}
export const DEFAULT_ORIGINS=['https://backend-staging-foundation.pcl-crm.pages.dev','https://pcl-crm.pages.dev','https://pcl.phamalarcon.com'];
// configured: null uses the built-in list (staging); an array is the only list allowed (empty = no browser origin is allowed).
export function allowedOrigin(origin,configured=null){return (configured??DEFAULT_ORIGINS).includes(origin);}
// Only shared staging accepts the fixed, commit-pinned candidate preview. Other projects keep their explicit list.
export const STAGING_CANDIDATE_ORIGIN='https://uat-staging-candidate.pcl-crm.pages.dev';
export function workspaceOrigins(configured,isSharedStaging){
 return isSharedStaging?[...new Set([...(configured.length?configured:DEFAULT_ORIGINS),STAGING_CANDIDATE_ORIGIN])]:configured;
}
export function documentObjectKey(clientId,firmId,documentId,mime,prefix=null){
 const extensions={'application/pdf':'pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx','image/png':'png','image/jpeg':'jpg','text/csv':'csv','application/zip':'zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx'};
 const extension=extensions[choice(mime,Object.keys(extensions))];
 // Build 2862: a file filed in an evidence or client folder is stored under that folder's path. The prefix is checked, never trusted.
 if(prefix!==null){if(!/^Clients(\/[A-Za-z0-9_-]{1,120}){2,6}\/$/.test(String(prefix)))fail(400,'The folder path is not valid.');return `${prefix}${uuid(documentId)}.${extension}`;}
 return `clients/${uuid(clientId)}/firms/${uuid(firmId)}/${uuid(documentId)}.${extension}`;
}
export function assertDocumentLinks(selection,project,task){
 if(selection.task_id&&!selection.project_id)fail(400,'Choose a project before choosing a task.');
 if(selection.project_id){
  if(!project)fail(403,'This project is not available to your account. Refresh the workspace.');
  if(project.project_id!==selection.project_id||project.client_id!==selection.client_id||project.handling_firm_id!==selection.firm_id)
   fail(400,'The project must belong to the selected client and handling firm. Choose the client and firm again.');
  if(project.status==='Archived')fail(400,'This project is archived. Choose an open project.');
 }
 if(selection.task_id){
  if(!task)fail(403,'This task is not available to your account. Refresh the workspace.');
  if(task.task_id!==selection.task_id||task.project_id!==selection.project_id)
   fail(400,'The task must belong to the selected project. Choose the task again.');
 }
}
