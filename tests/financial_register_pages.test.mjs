import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFinanceInvoicePage} from '../supabase/functions/staff-workspace-v12/finance-invoice-page.ts';

test('invoice pages merge historical records, apply RLS before counting, and keep full balances on every page',async()=>{
 const db=new PGlite();
 const firm='11111111-1111-4111-8111-111111111111',foreign='22222222-2222-4222-8222-222222222222';
 try{
  await db.exec(`
   create schema erp_private;
   create table erp_private.clients(client_id uuid primary key,company_name text);
   create table erp_private.firms(firm_id uuid primary key,firm_code text,legal_name text);
   create table erp_private.invoices(invoice_id uuid primary key,invoice_date date,invoice_number text,due_date date,total_amount numeric,client_id uuid,firm_id uuid,project_id uuid,status text,review_stage text,deleted_at date);
   create table erp_private.payments(invoice_id uuid,amount numeric,payment_date date,firm_id uuid,client_id uuid,project_id uuid);
   create table erp_private.invoice_etims(invoice_id uuid,etims_invoice_no text);
   create table erp_private.invoice_credit_notes(status text,firm_id uuid,deleted_at date,client_id uuid,project_id uuid);
   create table erp_private.prior_billing_documents(doc_id uuid,doc_date date,reference text,due_date date,total_amount numeric,client_id uuid,firm_id uuid,kind text);
   create table erp_private.prior_billing_receipts(amount numeric,payment_date date,firm_id uuid,client_id uuid);
   create function erp_private.prior_billing_outstanding(uuid) returns numeric language sql immutable as $$ select 80::numeric $$;
   create function erp_private.prior_billing_total(uuid) returns numeric language sql stable as $$ select total_amount from erp_private.prior_billing_documents where doc_id=$1 $$;
   create function erp_private.invoice_credited(uuid) returns numeric language sql immutable as $$ select 5::numeric $$;
   insert into erp_private.firms values ('${firm}','FIC','Fictional Firm'),('${foreign}','OTHER','Other Firm');
   insert into erp_private.clients values ('${firm}','Fictional Client');
   insert into erp_private.invoices
    select md5('invoice'||n)::uuid,current_date,'INV%_'||n,current_date-1,100,'${firm}','${firm}','${firm}','Posted','Draft',null
    from generate_series(1,30) n;
   insert into erp_private.invoices values (md5('foreign')::uuid,current_date,'INV%_Foreign',current_date-1,900,'${firm}','${foreign}','${foreign}','Posted','Draft',null);
   insert into erp_private.payments values (md5('invoice1')::uuid,10,current_date,'${firm}','${firm}','${firm}');
   insert into erp_private.invoice_credit_notes values ('Submitted','${firm}',null,'${firm}','${firm}');
   insert into erp_private.prior_billing_documents values (md5('history')::uuid,current_date,'INV%_History',current_date-1,100,'${firm}','${firm}','Invoice');
   insert into erp_private.prior_billing_receipts values (20,current_date,'${firm}','${firm}');
   alter table erp_private.invoices add column net_amount numeric;
   alter table erp_private.invoices add column recurring_fee_schedule_id uuid,add column lines jsonb not null default '[]';
   create table erp_private.client_withholdings(prior_doc_id uuid,amount numeric,status text);
   create table erp_private.prior_billing_adjustments(doc_id uuid,owed_change numeric,kind text);
   create function erp_private.invoice_withheld(uuid) returns numeric language sql immutable as $$ select 0::numeric $$;
   alter table erp_private.prior_billing_documents add column net_amount numeric;
   update erp_private.invoices set net_amount=80;
   update erp_private.prior_billing_documents set net_amount=80;
   create function erp_private.firm_allowed(uuid) returns boolean language sql immutable as $$ select $1='${firm}'::uuid $$;
   create role test_finance_reader;
   grant usage on schema erp_private to test_finance_reader;
   grant select on all tables in schema erp_private to test_finance_reader;
   alter table erp_private.invoices enable row level security;
   create policy firm_scope on erp_private.invoices for select to test_finance_reader using(firm_id='${firm}');
   set role test_finance_reader;
  `);
  const sql=async(parts,...args)=>(await db.query(parts.reduce((query,part,i)=>query+part+(i<args.length?`$${i+1}`:''),''),args)).rows;
  const options={query:'INV%_',firm:null,prior:true,receipts:true,credits:true};
  const first=await readFinanceInvoicePage(sql,{...options,page:0});
  const next=await readFinanceInvoicePage(sql,{...options,page:1});
  assert.equal(first.total,31);
  assert.equal(first.rows.length,25);
  assert.equal(first.has_more,true);
  assert.equal(next.rows.length,6);
  assert.equal(next.has_more,false);
  assert.equal(new Set([...first.rows,...next.rows].map(row=>row.id)).size,31);
  assert.ok([...first.rows,...next.rows].some(row=>row.historical));
  assert.deepEqual(next.summary,first.summary);
  assert.deepEqual(first.summary,{postedGross:3100,billedNetYtd:2480,outstanding:2920,openCount:31,overdue:2920,overdueCount:31,drafts:0,awaitingCheck:1,received:30});
  const summaryOnly=await readFinanceInvoicePage(sql,{...options,page:0,summaryOnly:true});
  assert.equal(summaryOnly.rows.length,0);
  assert.deepEqual(summaryOnly.summary,first.summary,'Home and register must use the same balances');
  await db.exec('reset role; update erp_private.prior_billing_documents set net_amount=null; set role test_finance_reader;');
  const incomplete=await readFinanceInvoicePage(sql,{...options,page:0,summaryOnly:true});
  assert.equal(incomplete.summary.billedNetYtd,null,'missing historical net amount must not be guessed');
  assert.equal(incomplete.summary.outstanding,first.summary.outstanding);
  const limited=await readFinanceInvoicePage(sql,{...options,page:0,firm,query:'Foreign',prior:false,receipts:false,credits:false});
  assert.equal(limited.total,0);
  assert.equal(limited.summary.openCount,30);
  assert.equal(limited.summary.received,0);
  assert.equal(limited.summary.awaitingCheck,0);
  const project=await readFinanceInvoicePage(sql,{...options,project:firm,page:0});
  assert.equal(project.total,30,'prior-system invoices have no project association');
  assert.equal(project.summary.received,10);
 }finally{await db.close();}
});
