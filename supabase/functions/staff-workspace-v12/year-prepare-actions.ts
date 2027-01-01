import {fail,uuid} from './validation.mjs';
import {attempt} from './bulk-setup-actions.ts';
import {clientYearRolloverAction} from './client-year-rollover-actions.ts';
import {serviceTemplateAction} from './service-template-actions.ts';
import {workspaceAction} from './workspace-actions.ts';
import {canUseAction} from './staff-action-rights.mjs';
import {rightForAction} from './staff-rights-catalog.mjs';
import {areaForStaffAction} from './staff-access-control.mjs';
import {nextYear} from './year-rollover-rules.mjs';
import {nextPeriod} from './engagement-rollover-rules.mjs';
// Prepares the next year of several clients in one go (1 Jan 2027). Each missing item goes through the ordinary single-client action, in its own savepoint: the preview runs
// the same code and rolls it back, so it cannot disagree with what is made afterwards. Only drafts are made; what exists is reused, and nothing is approved, activated or posted.
const ACTIONS=['work_year_prepare_read','work_year_prepare'];
export const MAX_PREPARE=20;
const day=(v:any)=>String(v instanceof Date?v.toISOString():v||'').slice(0,10);
const today=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
type Step={key:string,label:string,state:'there'|'make'|'made'|'blocked'|'none',text:string};
export async function yearPrepareAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner prepares the next year.');
 const now=today(),year=Number(p.year),keep=p.action==='work_year_prepare';
 if(!Number.isInteger(year)||year<2027||year>Number(now.slice(0,4))+1)fail(400,'Choose the year to prepare.');
 if(!Array.isArray(p.client_ids)||!p.client_ids.length||p.client_ids.length>MAX_PREPARE)fail(400,`Choose 1 to ${MAX_PREPARE} clients at a time.`);
 if(keep&&p.confirm!==true)fail(400,'Look at the preview first, then confirm it.');
 const ids=[...new Set(p.client_ids.map((x:any)=>uuid(x)))] as string[];
 const clients=await tx`select client_id,company_name from erp_private.clients where client_id=any(${tx.array(ids)}::uuid[]) and deleted_at is null and archived_at is null and record_status='Existing' and erp_private.client_allowed(client_id) order by company_name,client_id`;
 if(clients.length!==ids.length)fail(403,'One of these clients is not available to your account. Open the page again.');
 // A function switched off for this person stays switched off here.
 const denied=(await tx`select right_code from erp_private.staff_right_restrictions where staff_id=${a.staff_id}`).map((r:any)=>r.right_code);
 const may=(x:any)=>canUseAction(denied,x,areaForStaffAction(x.action))&&!denied.includes(rightForAction(x.action));
 const rows=[];
 for(const c of clients){
  if(keep)await tx`select pg_advisory_xact_lock(hashtextextended(${c.client_id+':year-prepare'},0))`;
  const steps:Step[]=[];
  for(const step of [books,engagements,schedules])for(const s of await step(tx,a,c.client_id,year,keep,may))steps.push(s);
  rows.push({client_id:c.client_id,client_name:c.company_name,steps});
 }
 const count=(s:string)=>rows.reduce((n:number,r:any)=>n+r.steps.filter((x:Step)=>x.state===s).length,0);
 return {ok:true,year,rows,saved:keep,totals:{there:count('there'),make:count('make'),made:count('made'),blocked:count('blocked')}};
}
const OFF='This function is switched off for your account.';
async function run(tx:any,keep:boolean,allowed:boolean,base:{key:string,label:string},text:string,fn:(t:any)=>Promise<any>):Promise<Step>{
 if(!allowed)return {...base,state:'blocked',text:OFF};
 const r=await attempt(tx,keep,fn);
 return r.ok?{...base,state:keep?'made':'make',text}:{...base,state:'blocked',text:r.reason!};
}
// The accounting year: a draft chart and draft mappings. The year itself opens after they are approved and the roll-over is reviewed.
async function books(tx:any,a:any,cid:string,year:number,keep:boolean,may:any):Promise<Step[]>{
 const base={key:'books',label:'Accounting year, chart and mappings'},on=year+'-01-31';
 const periods=await tx`select period_id,starts_on,ends_on,status from erp_private.ledger_periods where client_id=${cid} order by starts_on`,held=periods.find((l:any)=>day(l.starts_on)<=on&&day(l.ends_on)>=on);
 if(held)return [{...base,state:'there',text:`The year ${day(held.starts_on)} to ${day(held.ends_on)} is open.`}];
 const [rolled]=await tx`select status from erp_private.client_year_rollovers where client_id=${cid} and status<>'Withdrawn' and new_starts_on<=${on}::date and new_ends_on>=${on}::date limit 1`;
 if(rolled)return [{...base,state:'there',text:rolled.status==='Reviewed'?'The roll-over is reviewed. Open the year.':'The roll-over is prepared and waits for review.'}];
 const src=periods.filter((l:any)=>day(l.ends_on)<on).at(-1),next=src?nextYear(src):null;
 if(!src)return [{...base,state:'blocked',text:'No earlier accounting year to roll forward. Open the first year from the client file.'}];
 if(!next||next.starts_on>on||next.ends_on<on)return [{...base,state:'blocked',text:`The latest year ends on ${day(src.ends_on)}. Open the years between first.`}];
 const action={action:'client_year_rollover_create',client_id:cid,source_period_id:src.period_id};
 return [await run(tx,keep,may(action),base,`Draft chart and mappings for ${next.starts_on} to ${next.ends_on}.`,t=>clientYearRolloverAction(t,a,action))];
}
// Service set-ups: the released set-up of each service that ends before the year, moved to its next period with the same team and scope.
async function engagements(tx:any,a:any,cid:string,year:number,keep:boolean,may:any):Promise<Step[]>{
 const rows=await tx`select distinct on(e.service_code) e.setup_id,e.service_code,s.service_name,e.period_start,e.period_end,e.status from erp_private.engagement_setups e join erp_private.services s using(service_code) where e.client_id=${cid} order by e.service_code,e.period_end desc`,out:Step[]=[];
 for(const e of rows){
  const base={key:'engagement:'+e.service_code,label:`Service set-up: ${e.service_name}`},from=day(e.period_start),to=day(e.period_end),next=nextPeriod(from,to);
  if(to>=year+'-01-31'){out.push({...base,state:'there',text:`Set up for ${from} to ${to}.`});continue;}
  if(!next||next.start>year+'-12-31'||next.end<year+'-01-31'){out.push({...base,state:'blocked',text:`The last set-up ends on ${to}. Set up this service again from the client file.`});continue;}
  const action={action:'engagement_rollover_apply',from_setup_id:e.setup_id,confirm:true};
  out.push(await run(tx,keep,may(action),base,`Next period ${next.start} to ${next.end}, same team and scope.`,t=>serviceTemplateAction(t,a,action)));
 }
 return out;
}
// Recurring work: the schedule of the client's project continues to the end of the year. Task keys are unique, so a task that exists is never made twice.
async function schedules(tx:any,a:any,cid:string,year:number,keep:boolean,may:any):Promise<Step[]>{
 const until=year+'-12-31',rows=await tx`select p.project_id,p.project_name,p.service_code,p.status,p.revision,p.handling_firm_id,s.project_id is not null scheduled,s.frequency,s.pack,s.starts_on,s.ends_on,s.enabled,s.obligations,s.assigned_to,s.reviewer_id,s.catchup_starts_on,s.catchup_ends_on
   from erp_private.projects p left join erp_private.project_schedules s on s.project_id=p.project_id and s.deleted_at is null where p.client_id=${cid} and p.deleted_at is null and p.status<>'Archived' and (p.tax_master or p.service_code in('TAX-COMP','ACC-BOOK') or s.project_id is not null) and erp_private.project_allowed(p.project_id) order by p.created_at,p.project_id`;
 if(!rows.length)return [{key:'schedule',label:'Recurring work',state:'blocked',text:'No engagement is recorded. Set up the service first.'}];
 const out:Step[]=[];
 for(const r of rows){
  const base={key:'schedule:'+r.project_id,label:`Recurring work: ${r.project_name}`},ends=day(r.ends_on);
  const twin=rows.find((x:any)=>x!==r&&x.service_code===r.service_code&&x.handling_firm_id===r.handling_firm_id&&(!x.scheduled||day(x.ends_on)>=until));
  if(!r.scheduled)out.push({...base,state:'blocked',text:'No schedule yet. Choose how often, the preparer and the reviewer in the project.'});
  else if(ends>=until)out.push({...base,state:'there',text:`Runs until ${ends}${r.enabled?'':', but it is paused'}.`});
  else if(r.frequency==='Once-off')out.push({...base,state:'none',text:'One-time work. Nothing to continue.'});
  else if(!r.enabled)out.push({...base,state:'blocked',text:'The schedule was paused or ended. Resume it in the project if the work continues.'});
  else if(ends<`${year-1}-01-01`)out.push({...base,state:'blocked',text:`The schedule ended on ${ends}. Set new dates in the project.`});
  else if(twin)out.push({...base,state:'blocked',text:`Another project has the same service: ${twin.project_name}. Use that one, or archive it, so that the work is not made twice.`});
  else{
   const action={action:'project_save',project_id:r.project_id,revision:String(r.revision),client_id:cid,firm_id:r.handling_firm_id,service_code:r.service_code,project_name:r.project_name,frequency:r.frequency,pack:r.pack,starts_on:day(r.starts_on),ends_on:until,enabled:true,obligations:r.obligations,assigned_to:r.assigned_to,reviewer_id:r.reviewer_id,
    catchup_enabled:!!r.catchup_starts_on,catchup_starts_on:r.catchup_starts_on?day(r.catchup_starts_on):null,catchup_ends_on:r.catchup_ends_on?day(r.catchup_ends_on):null};
   out.push(await run(tx,keep,may(action),base,`${r.frequency} work continues from ${ends} to ${until}, same preparer and reviewer.${r.status==='Draft'?' Tasks start when the project is activated.':''}`,t=>workspaceAction(t,a,action)));
  }
 }
 return out;
}
