import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import test from 'node:test';

const {PGlite}=createRequire(import.meta.url)('@electric-sql/pglite');
const migration=name=>readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');

test('the KYC database guard allows an omitted subcategory and keeps the independent verification checks',async()=>{
 const db=new PGlite();
 const partner='00000000-0000-4000-8000-000000000001',editor='00000000-0000-4000-8000-000000000002';
 try{
  await db.exec(`
   create schema erp_private;
   create function erp_private.actor(out staff_id uuid,out category_code text)
   language sql as $$ select current_setting('test.staff')::uuid,current_setting('test.role') $$;
   create table erp_private.clients(client_id int primary key,missing_fields text[],legal_structure text,legal_subtype text);
   create table erp_private.client_compliance(client_id int primary key,verified_by uuid,verified_at timestamptz,
    last_edited_by uuid,conflict_checked boolean,sanctions_date date,sanctions_result text,review_due date);
   select set_config('test.staff','${partner}',false),set_config('test.role','PARTNER',false);
   insert into erp_private.clients values (1,'{}','Limited Company',null),(2,'{}',null,null),(3,'{}','Limited Company',null);
   insert into erp_private.client_compliance
   select client_id,null,null,'${editor}',true,current_date,'Clear',case when client_id<>3 then current_date+365 end
   from erp_private.clients;
  `);
  const original=migration('20261109258000_db_enforce_server_rules.sql');
  await db.exec(original.slice(original.indexOf('CREATE FUNCTION erp_private.kyc_verify_guard'),original.indexOf('-- 2. Tax profile:')));
  const verify=(id,staff=partner)=>db.query('update erp_private.client_compliance set verified_by=$1,verified_at=now() where client_id=$2 returning verified_by',[staff,id]);
  await assert.rejects(verify(1),/Complete the client fields/);
  await db.exec(migration('20261219200000_optional_subcategory_kyc_guard.sql'));
  await assert.rejects(verify(1,editor),/verifier must be the signed-in/);
  await assert.rejects(verify(2),/Complete the client fields/);
  await assert.rejects(verify(3),/Complete the client fields/);
  await db.query("select set_config('test.staff',$1,false),set_config('test.role','MANAGER',false)",[editor]);
  await assert.rejects(verify(1,editor),/different Manager or Partner must/);
  await db.query("select set_config('test.staff',$1,false),set_config('test.role','ASSISTANT',false)",[partner]);
  await assert.rejects(verify(1),/Only a Manager or Partner/);
  await db.exec("select set_config('test.role','PARTNER',false)");
  assert.equal((await verify(1)).rows[0].verified_by,partner);
 }finally{await db.close();}
});
