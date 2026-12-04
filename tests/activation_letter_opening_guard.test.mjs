import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import test from 'node:test';

const {PGlite}=createRequire(import.meta.url)('@electric-sql/pglite');
const sql=readFileSync(new URL('../supabase/migrations/20261219210000_activate_with_confirmed_letters_and_guard_opening_tb_posting.sql',import.meta.url),'utf8');

test('activation accepts a current confirmed physical letter and only posting checks the financial year opening',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create schema erp_private;
   create table erp_private.clients(client_id int primary key,opening_balance_status text);
   create table erp_private.services(service_code text primary key,needs_opening_tb boolean);
   create table erp_private.projects(project_id int primary key,client_id int,handling_firm_id int,service_code text,status text);
   create table erp_private.client_compliance(client_id int,verified_by int,review_due date,is_pep boolean,risk_rating text,edd_approved_by int,entity_type text);
   create table erp_private.engagement_controls(project_id int,signed_letter_id int,letter_verified_by int,letter_expires_on date);
   create table erp_private.beneficial_owners(client_id int,deleted_at timestamptz);
   create table erp_private.client_kyc_change_versions(client_id int,status text);
   create table erp_private.client_letter_records(client_id int,confirmed_by int,superseded_at timestamptz,expires_on date);
   create table erp_private.ledger_journals(journal_id int,project_id int,period_id int,kind text,status text);
   create function erp_private.aml_gate_enforced() returns boolean language sql as $$ select false $$;
   create function erp_private.aml_cleared(int) returns boolean language sql as $$ select false $$;
   create function erp_private.old_guard() returns trigger language plpgsql as $$ begin return new; end $$;
   create trigger zz_opening_gate before update of status on erp_private.projects for each row execute function erp_private.old_guard();
   insert into erp_private.clients values(1,'Pending'),(2,'No opening balances');
   insert into erp_private.services values('TAX-COMP',true);
   insert into erp_private.projects values(1,1,1,'TAX-COMP','Draft'),(2,2,1,'TAX-COMP','Draft');
   insert into erp_private.client_compliance values(1,12,current_date+30,false,'Low',null,'Sole proprietor');
   insert into erp_private.client_letter_records values(1,null,null,null),(1,12,null,current_date-5),(1,12,now(),null);
  `);
  await db.exec(sql);
  await db.exec('create trigger projects_guard before update on erp_private.projects for each row execute function erp_private.project_guard()');
  const activate=()=>db.exec("update erp_private.projects set status='Active' where project_id=1");
  await assert.rejects(activate(),/verified signed engagement letter/);
  await db.exec('insert into erp_private.client_letter_records values(1,12,null,null)');
  await activate();
  await db.exec(`insert into erp_private.ledger_journals values
   (1,1,2025,'Opening','Posted'),(2,1,2026,'Sales','Draft');`);
  const post=()=>db.exec("update erp_private.ledger_journals set status='Posted' where journal_id=2");
  await assert.rejects(post(),/Opening Trial Balance for this financial year/);
  await db.exec("insert into erp_private.ledger_journals values(3,1,2026,'Opening','Posted')");
  await post();
  await db.exec("insert into erp_private.ledger_journals values(4,2,2026,'Sales','Posted')");
 }finally{await db.close();}
});
