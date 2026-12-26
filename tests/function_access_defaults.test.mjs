// Migration 20270112100000: SECURITY DEFINER functions in erp_private are callable by erp_api and by roles named in a grant, not by everyone.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const next=fs.readFileSync(new URL('../supabase/migrations/20270112100000_function_access_defaults.sql',import.meta.url),'utf8');

test('default access is narrowed to erp_api, named grants stay, and guards still run',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role erp_api;create schema erp_private;grant usage on schema erp_private to erp_api,authenticated;
 create table erp_private.items(id int primary key,seen int default 0);grant select,insert,update on erp_private.items to erp_api;
 create function erp_private.by_default(x int) returns int language sql security definer set search_path=pg_catalog as 'select x';
 create function erp_private.server_only() returns int language sql security definer set search_path=pg_catalog as 'select 1';
 revoke all on function erp_private.server_only() from public;
 create function erp_private.live_channel() returns int language sql security definer set search_path=pg_catalog as 'select 1';
 revoke all on function erp_private.live_channel() from public;grant execute on function erp_private.live_channel() to authenticated;
 create function erp_private.as_caller() returns int language sql as 'select 1';
 create function erp_private.stamp() returns trigger language plpgsql security definer set search_path=pg_catalog as $f$begin new.seen:=1;return new;end$f$;
 create trigger stamp before insert on erp_private.items for each row execute function erp_private.stamp();
 create function erp_private.change_proposals_guard() returns trigger language plpgsql as $f$begin return new;end$f$;`);
 await db.exec(next);await db.exec(next);
 const can=async(role,fn)=>(await db.query('select has_function_privilege($1,$2,$3) ok',[role,'erp_private.'+fn,'execute'])).rows[0].ok;
 for(const fn of ['by_default(int)','stamp()']){
  assert.equal(await can('erp_api',fn),true,fn);assert.equal(await can('anon',fn),false,fn);assert.equal(await can('authenticated',fn),false,fn);
 }
 assert.equal(await can('erp_api','server_only()'),false,'a server-only function is not opened');
 assert.equal(await can('authenticated','live_channel()'),true,'a named grant is kept');
 assert.equal(await can('erp_api','as_caller()'),true,'functions that run as the caller are unchanged');
 await db.exec('set role erp_api;insert into erp_private.items(id) values(1);');
 assert.equal((await db.query('select seen from erp_private.items')).rows[0].seen,1,'triggers still run for the ERP role');
 await db.exec('reset role');
 const {rows:[g]}=await db.query("select proconfig::text c from pg_proc where proname='change_proposals_guard'");
 assert.match(g.c,/search_path=pg_catalog/);
});
