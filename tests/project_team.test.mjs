import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const root=path.resolve(import.meta.dirname,'..');
const id=()=>crypto.randomUUID(),db=new PGlite(),actors={},F=id(),C=id(),P=id();
const tx=async(parts,...v)=>{const sql=parts.reduce((s,p,i)=>s+p+(i<v.length?'$'+(i+1):''),'');return (await db.query(sql,v)).rows;};
async function as(role,fn){const a=actors[role];await db.exec('begin');try{await db.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:a.auth_user_id,session_id:a.session})]);await db.exec('set local role erp_api');const r=await fn(a);await db.exec('commit');return r;}catch(e){await db.exec('rollback');throw e;}}
tx.json=x=>JSON.stringify(x);
const j=v=>JSON.parse(JSON.stringify(v),(k,x)=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT00:00:00\.000Z$/.test(x)?x.slice(0,10):x);
test('Project team: one of each role, add and remove rules, chat for the assigned team',async t=>{
 t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;`);
 for(const f of fs.readdirSync(root+'/supabase/migrations').sort()){const q=fs.readFileSync(root+'/supabase/migrations/'+f,'utf8').replace('CREATE EXTENSION IF NOT EXISTS pg_cron;','').replace(/SELECT cron.schedule[^\n]+/g,'');await db.exec(q);}
 await tx`insert into erp_private.firms(firm_id,firm_code,legal_name) values(${F},'AUDB','Fictional audit assembly firm')`;
 for(const role of ['PARTNER','PARTNER2','MANAGER','MANAGER2','SUPERVISOR','ASSISTANT','INTERN']){const a=actors[role]={staff_id:id(),auth_user_id:id(),session:id(),category_code:role.replace(/\d/,'')};await tx`insert into auth.users(id) values(${a.auth_user_id})`;await tx`insert into auth.sessions(id,user_id) values(${a.session},${a.auth_user_id})`;await tx`insert into erp_private.staff_members(staff_id,auth_user_id,staff_identifier,login_id,full_name,category_code,employment_type,contract_end_date,access_status,sessions_invalid_before) values(${a.staff_id},${a.auth_user_id},${role},${role.toLowerCase()},${'Fictional '+role},${a.category_code},'Permanent','2027-12-31','Active',now()-interval '1 day')`;await tx`insert into erp_private.pilot_sessions(session_id,staff_id,expires_at) values(${a.session},${a.staff_id},now()+interval '1 hour')`;await tx`insert into erp_private.staff_firm_access(staff_id,firm_id,scope) values(${a.staff_id},${F},'Assigned')`;}
 const M=actors.MANAGER.staff_id,M2=actors.MANAGER2.staff_id,PT=actors.PARTNER.staff_id;
 const q=(role,sqlText,v=[])=>as(role,()=>db.query(sqlText,v).then(r=>r.rows));
 const mk=async(name,pin,owner=M)=>{const c=id();await tx`insert into erp_private.clients(client_id,company_name,kra_pin,primary_sector,branch_location,client_category,legal_structure,legal_subtype,legal_entity_type,owner_staff_id) values(${c},${name},${pin},'Energy','Nairobi','Corporate','Limited Company','Private Limited Company','Limited company',${owner})`;await tx`insert into erp_private.client_firm_links(client_id,firm_id) values(${c},${F})`;return c;};
 const A=actors.ASSISTANT.staff_id,S=actors.SUPERVISOR.staff_id,I=actors.INTERN.staff_id;
 const Z=await mk('UAT Fictional Team Client Ltd','A400000053Z');
 await tx`insert into erp_private.projects(project_id,client_id,handling_firm_id,project_name,service_code,owner_staff_id) values(${P},${Z},${F},'Fictional team project','TAX-COMP',${M})`;
 const add=(sid)=>tx`insert into erp_private.project_assignments(project_id,staff_id,handling_firm_id,role_on_job) select ${P}::uuid,${sid}::uuid,${F}::uuid,category_code from erp_private.staff_members where staff_id=${sid} on conflict(project_id,staff_id) do update set deleted_at=null`;
 const gaps=()=>tx`select erp_private.project_team_gaps(${P}) g`.then(r=>r[0].g);
 assert.deepEqual(await gaps(),['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'],'an empty team lacks all four');
 await add(M);assert.deepEqual(await gaps(),['PARTNER','SUPERVISOR','ASSISTANT']);
 await add(S);await add(A);assert.deepEqual(await gaps(),['PARTNER']);
 await add(PT);assert.deepEqual(await gaps(),[],'one of each is enough');
 await add(actors.MANAGER2.staff_id);assert.deepEqual(await gaps(),[],'the number is open: a second Manager is fine');
 // the chat exists and belongs to the assigned team
 const ch=await tx`select channel_id,created_by from erp_private.discussion_channels where kind='Project' and project_id=${P}`;assert.equal(ch.length,1,'the project chat is made when the team forms');
 const canChat=role=>q(role,'select erp_private.discussion_allowed($1) ok',[ch[0].channel_id]).then(r=>r[0].ok);
 assert.deepEqual([await canChat('MANAGER'),await canChat('SUPERVISOR'),await canChat('ASSISTANT'),await canChat('PARTNER')],[true,true,true,true]);
 assert.equal(await canChat('PARTNER2'),false,'a Partner who is not on the team is not in the chat');
 assert.equal(await canChat('INTERN'),false);
 const notes=await tx`select recipient_id from erp_private.notifications where event_key like 'projteam:%' order by recipient_id`;assert.ok(notes.length>=4,'each person added is told');
 // viewing the team
 const view=await q('SUPERVISOR','select * from erp_private.project_team_view($1)',[P]);assert.deepEqual(view.map(x=>x.category_code),['PARTNER','MANAGER','MANAGER','SUPERVISOR','ASSISTANT']);
 assert.equal((await q('PARTNER2','select * from erp_private.project_team_view($1)',[P])).length,5,'a Partner can see every project in the firm');
 assert.equal((await q('INTERN','select * from erp_private.project_team_view($1)',[P])).length,0);
 // removing people
 const rem=(role,sid)=>q(role,'select erp_private.project_team_remove($1,$2)',[P,sid]);
 await assert.rejects(()=>rem('ASSISTANT',S),/cannot change this project team/);
 await assert.rejects(()=>rem('PARTNER',M),/project owner cannot be removed/);
 await db.exec(`set session_replication_role=replica`);await tx`update erp_private.projects set status='Active' where project_id=${P}`;await db.exec(`set session_replication_role=origin`);
 await assert.rejects(()=>rem('PARTNER',PT),/at least one partner/i);
 await assert.rejects(()=>rem('PARTNER',S),/at least one supervisor/i);
 await rem('PARTNER',actors.MANAGER2.staff_id);assert.deepEqual(await gaps(),[],'a second person of a role can leave');
 assert.equal(await canChat('MANAGER2'),false,'someone removed leaves the chat');
 await assert.rejects(()=>rem('PARTNER',actors.MANAGER2.staff_id),/not on the project team/);
 // open tasks block removal; the person can leave once the task is done
 await db.exec(`set session_replication_role=replica`);await db.exec(`insert into erp_private.tasks(project_id,assigned_to,task_name,status) values('${P}','${actors.MANAGER2.staff_id}','Fictional task','Pending')`);await db.exec(`set session_replication_role=origin`);
 await add(actors.MANAGER2.staff_id);
 await assert.rejects(()=>rem('PARTNER',actors.MANAGER2.staff_id),/open task/);
 await db.exec(`set session_replication_role=replica`);await db.exec(`update erp_private.tasks set status='Completed' where project_id='${P}'`);await db.exec(`set session_replication_role=origin`);
 await rem('PARTNER',actors.MANAGER2.staff_id);
 assert.equal((await tx`select count(*)::int n from erp_private.project_assignments where project_id=${P} and staff_id=${actors.MANAGER2.staff_id}`)[0].n,1,'the assignment record stays');
});
