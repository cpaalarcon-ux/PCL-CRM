// Made-up staff on a database built from every migration, for the tests of attendance, weekly time and payroll inputs.
import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
export const id=()=>crypto.randomUUID(),root=path.resolve(import.meta.dirname,'..');
// roles: names such as ASSISTANT2; the category is the name without its number. bosses: {ASSISTANT:'SUPERVISOR'}; everyone else answers to MANAGER.
export async function people(roles,{bosses={}}={}){
 const db=new PGlite(),F=id(),actors={};
 const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
 tx.json=v=>JSON.stringify(v);tx.array=v=>v;
 const boot=fs.readFileSync(path.join(root,'tests/client_lifecycle.test.mjs'),'utf8').split('\n').find(l=>l.includes('create role anon'));await eval('(async()=>{'+boot+'})()');
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort())try{await db.exec(fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,''));}catch(e){throw Error(f+': '+e.message);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'PTQA','Fictional people firm')`;
 const session=async a=>{a.session=id();await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,issued_at,expires_at) values(${a.session},${a.staff_id},clock_timestamp(),now()+interval '9 hours')`;};
 for(const role of roles){const a=actors[role]={staff_id:id(),auth_user_id:id(),category_code:role.replace(/\d+$/,''),full_name:'Fictional '+role},boss=actors[bosses[role]||'MANAGER'];
  await tx`insert into auth.users(id) values(${a.auth_user_id})`;
  await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before,manager_id) values(${a.staff_id},${a.auth_user_id},${'PT'+role},${'pt-'+role.toLowerCase()},${a.full_name},${a.category_code},'Permanent','2030-12-31','Active',now()-interval '1 day',${['PARTNER','MANAGER'].includes(a.category_code)?null:boss.staff_id})`;
  await session(a);await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},${['PARTNER','MANAGER'].includes(a.category_code)?'Firm':'Assigned'})`;}
 async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
 // Writes that arrange the past skip the rules; everything the tests check goes through them.
 const quietly=async fn=>{await db.exec('set session_replication_role=replica');try{return await fn();}finally{await db.exec('set session_replication_role=origin');}};
 const noticeInForce=()=>quietly(()=>tx`insert into erp_private.attendance_notices(request_id,body,retention_months,starts_on,published_by) values(${id()},${'Fictional staff notice. '.repeat(20)},36,'2026-01-01',${actors.PARTNER.staff_id})`);
 // Moves everything recorded today for one person into the past, so that the next step happens later.
 const later=(role,minutes)=>quietly(async()=>{const s=actors[role].staff_id,m=minutes;
  await tx`update erp_private.attendance_segments g set started_at=g.started_at-make_interval(mins=>${m}::int),ended_at=g.ended_at-make_interval(mins=>${m}::int) from erp_private.attendance t where t.attendance_id=g.attendance_id and t.staff_id=${s}`;
  await tx`update erp_private.attendance set clock_in=clock_in-make_interval(mins=>${m}::int),clock_out=clock_out-make_interval(mins=>${m}::int),away_since=away_since-make_interval(mins=>${m}::int) where staff_id=${s}`;
  await tx`update erp_private.staff_presence set last_seen_at=last_seen_at-make_interval(mins=>${m}::int),last_activity_at=last_activity_at-make_interval(mins=>${m}::int),break_started_at=break_started_at-make_interval(mins=>${m}::int) where staff_id=${s}`;
  await tx`update erp_private.pilot_sessions set issued_at=issued_at-make_interval(mins=>${m}::int) where staff_id=${s}`;
  await tx`update erp_private.task_timers set started_at=started_at-make_interval(mins=>${m}::int),paused_at=paused_at-make_interval(mins=>${m}::int) where staff_id=${s}`;});
 // A client, a project and a task given to each person named.
 const work=async names=>{const C=id(),P=id(),tasks={};await quietly(async()=>{
  await tx`insert into erp_private.clients(client_id,company_name,owner_staff_id) values(${C},'Fictional Traders',${actors.MANAGER.staff_id})`;
  await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,service_code,project_name,owner_staff_id,status) select ${P}::uuid,${C}::uuid,${F}::uuid,service_code,'Fictional bookkeeping',${actors.MANAGER.staff_id}::uuid,'Active' from erp_private.services order by service_code limit 1`;
  for(const n of names){tasks[n]=id();await tx`insert into erp_private.project_assignments(project_id,handling_firm_id,staff_id,role_on_job) values(${P},${F},${actors[n].staff_id},${actors[n].category_code})`;await tx`insert into erp_private.tasks(task_id,project_id,task_name,assigned_to,status) values(${tasks[n]},${P},${'Fictional task of '+n},${actors[n].staff_id},'In Progress')`;}
 });return {client:C,project:P,tasks};};
 return {db,tx,F,actors,as,session,quietly,noticeInForce,later,work};
}
