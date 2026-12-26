import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {serverKeys} from '../supabase/functions/staff-workspace-v12/server-keys.mjs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const from=o=>serverKeys(name=>o[name]);

test('the server uses its own named key when there is one, and the built-in key until then',()=>{
 const built={SUPABASE_SERVICE_ROLE_KEY:'built-in',SUPABASE_ANON_KEY:'built-in-public'};
 assert.deepEqual(from(built),{secret:'built-in',publicKey:'built-in-public'});
 assert.equal(from({...built,SUPABASE_SECRET_KEYS:'{"default":"shared"}'}).secret,'built-in','a shared key does not replace the built-in key');
 const own={...built,SUPABASE_SECRET_KEYS:'{"default":"shared","nexus_server":"own"}',SUPABASE_PUBLISHABLE_KEYS:'{"default":"open"}'};
 assert.deepEqual(from(own),{secret:'own',publicKey:'open'});
 assert.deepEqual(from({SUPABASE_SECRET_KEYS:'{"default":"shared"}',SUPABASE_PUBLISHABLE_KEYS:'{"default":"open"}'}),{secret:'shared',publicKey:'open'});
 assert.equal(from({...built,SUPABASE_SECRET_KEYS:'not json'}).secret,'built-in');
 const index=read('supabase/functions/staff-workspace-v12/index.ts');
 assert.match(index,/const \{secret,publicKey\}=serverKeys\(/);assert.doesNotMatch(index,/SUPABASE_SERVICE_ROLE_KEY/);
});

test('retiring Change Desk removes only its own objects, and does nothing where they never existed',async t=>{
 const sql=read('supabase/migrations/20270112110000_retire_change_desk.sql');
 const empty=new PGlite();t.after(()=>empty.close());await empty.exec(sql);await empty.exec(sql);
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role authenticated;create type public.app_role as enum('erp_approver','erp_editor');
 create table public.user_roles(id int,user_id uuid,role public.app_role);create table public.erp_editable_tables(table_name text primary key);
 create table public.erp_editable_columns(table_name text references public.erp_editable_tables);create table public.erp_role_invites(role public.app_role);
 create table public.erp_change_requests(id uuid primary key);create table public.erp_change_audit(request_id uuid references public.erp_change_requests);
 create function public.has_role(u uuid,r public.app_role) returns boolean language sql security definer as 'select exists(select 1 from public.user_roles where user_id=u and role=r)';
 create function public.is_erp_staff(u uuid) returns boolean language sql security definer as 'select exists(select 1 from public.user_roles where user_id=u)';
 create policy p on public.erp_change_requests for select to authenticated using(public.is_erp_staff(null));
 create function public.update_updated_at_column() returns trigger language plpgsql as $f$begin return new;end$f$;
 create trigger u before update on public.erp_change_requests for each row execute function public.update_updated_at_column();
 create function public.erp_claim_roles(a uuid) returns text[] language sql as $f$select '{}'::text[]$f$;
 create table public.keep_me(id int);create function public.keep_fn() returns int language sql as 'select 1';`);
 await db.exec(sql);
 const {rows}=await db.query("select relname n from pg_class where relnamespace='public'::regnamespace and relkind='r' union all select proname from pg_proc where pronamespace='public'::regnamespace union all select typname from pg_type where typnamespace='public'::regnamespace and typtype='e' order by 1");
 assert.deepEqual(rows.map(r=>r.n),['keep_fn','keep_me']);
});

test('a password refused as leaked gets a clear message instead of a general failure',()=>{
 const index=read('supabase/functions/staff-workspace-v12/index.ts');
 const source=index.match(/function setupFailed\(error:any\):never\{([\s\S]*?)\n\}/)?.[1];assert.ok(source);
 const run=error=>new Function('fail','error',source)((status,message)=>{throw Object.assign(new Error(message),{status});},error);
 assert.throws(()=>run({code:'weak_password'}),error=>error.status===400&&/data leak/.test(error.message));
 assert.throws(()=>run({code:'unexpected_failure'}),/Account setup failed/);assert.throws(()=>run(null),/Account setup failed/);
 assert.equal(index.match(/setupFailed\(result\.error\)/g).length,2);
});
