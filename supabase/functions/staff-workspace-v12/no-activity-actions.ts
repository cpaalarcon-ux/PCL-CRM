import {fail,uuid,text,choice,date} from './validation.mjs';
import {SOURCES,periodLines} from './no-activity-rules.mjs';
// Periods in which clients had no transactions, for many clients at once. Every rule on who may approve and which period may be recorded is in the database
// (20270305110000_no_activity_periods.sql). Nothing is filed: a nil return keeps its own steps.
const ACTIONS=['no_activity_read','no_activity_check','no_activity_prepare','no_activity_withdraw','no_activity_decide','no_activity_end'];
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const today=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
// One engagement per client: the one that carries its monthly work, otherwise its tax engagement.
const engagements=(tx:any)=>tx`select distinct on(p.client_id) p.project_id,p.client_id,c.company_name client_name,c.year_end_month::int year_end_month from erp_private.projects p join erp_private.clients c using(client_id)
  where p.status='Active' and p.deleted_at is null and c.deleted_at is null and erp_private.project_allowed(p.project_id) and (p.tax_master or p.service_code in('TAX-COMP','ACC-BOOK') or exists(select 1 from erp_private.project_work_periods w where w.project_id=p.project_id))
  order by p.client_id,exists(select 1 from erp_private.project_work_periods w where w.project_id=p.project_id) desc,(p.service_code='TAX-COMP') desc,p.created_at,p.project_id`;
const byName=(rows:any[])=>rows.sort((x,y)=>String(x.client_name).localeCompare(String(y.client_name)));

export async function noActivityAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Accounting staff record periods with no transactions.');
 if(p.action==='no_activity_read'){
  const batches=await tx`select b.*,erp_private.staff_name(b.prepared_by) prepared_by_name,erp_private.staff_name(b.decided_by) decided_by_name,b.status='Waiting' and b.prepared_by=${a.staff_id}::uuid and erp_private.no_activity_alone(b.batch_id) alone from erp_private.no_activity_batches b order by b.status='Waiting' desc,b.prepared_at desc limit 60`;
  const lines=batches.length?await tx`select l.line_id,l.batch_id,l.source_key,l.grain,l.starts_on,l.ends_on,l.state,l.left_out_reason,l.ended_reason,c.company_name client_name,d.status declaration_status from erp_private.no_activity_lines l join erp_private.clients c using(client_id) left join erp_private.source_declarations d using(declaration_id)
   where l.batch_id=any(${tx.array(batches.map((b:any)=>b.batch_id))}::uuid[]) order by c.company_name,l.starts_on,l.source_key`:[];
  const lead=['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code);
  return {clients:byName(await engagements(tx)),sources:SOURCES,today:today(),me:{staff_id:a.staff_id,category_code:a.category_code},
   batches:batches.map((b:any)=>({...b,confirmed_on:day(b.confirmed_on),can_decide:b.status==='Waiting'&&lead&&(b.prepared_by!==a.staff_id||b.alone),can_withdraw:b.status==='Waiting'&&b.prepared_by===a.staff_id,can_end:lead,
    lines:lines.filter((l:any)=>l.batch_id===b.batch_id).map((l:any)=>({...l,starts_on:day(l.starts_on),ends_on:day(l.ends_on),state:l.state==='Recorded'&&l.declaration_status==='Ended'?'Ended':l.state}))}))};
 }
 if(p.action==='no_activity_end'){await tx`select erp_private.no_activity_end(${uuid(p.line_id)}::uuid,${text(p.reason||'',1000,false)})`;return {ok:true};}
 if(p.action==='no_activity_withdraw'||p.action==='no_activity_decide'){
  const decision=p.action==='no_activity_withdraw'?'Withdrawn':choice(p.decision,['Approved','Returned']),id=uuid(p.batch_id);
  await tx`select erp_private.no_activity_decide(${id}::uuid,${decision},${text(p.note||'',1000,false)})`;
  const [n]=await tx`select count(*) filter(where state='Recorded')::int recorded,count(*) filter(where state='Left out')::int left_out from erp_private.no_activity_lines where batch_id=${id}`;return {ok:true,...n};
 }
 const wanted=new Set((Array.isArray(p.project_ids)?p.project_ids:[]).map(uuid)),clients=byName((await engagements(tx)).filter((c:any)=>wanted.has(c.project_id)));
 if(clients.length<wanted.size)fail(403,'One of the clients is unavailable to your account. Open the page again.');
 const built:any=periodLines(p.period,p.sources,clients,today());if(built.problem)fail(400,built.problem);
 if(p.action==='no_activity_check'){
  const found=await tx`select n,refusal from erp_private.no_activity_check(${tx.json(built.lines)}::jsonb)`,name=new Map(clients.map((c:any)=>[c.project_id,c.client_name]));
  return {lines:built.lines.map((l:any,i:number)=>({...l,client_name:name.get(l.project_id),refusal:found[i].refusal}))};
 }
 const on=date(p.confirmed_on);
 const [r]=await tx`select erp_private.no_activity_prepare(${tx.json(built.lines)}::jsonb,${text(p.reason||'',1000,false)},${text(p.confirmed_by||'',200,false)},${on}::date) id`;
 const [n]=await tx`select count(*) filter(where state='Waiting')::int waiting,count(*) filter(where state='Left out')::int left_out from erp_private.no_activity_lines where batch_id=${r.id}`;return {ok:true,batch_id:r.id,...n};
}
