// iTax check (client file step 5b, decided 11 Dec 2026): staff record what they read on the client's iTax account.
// Any staff member who can see the client may record one. Evidence is the iTax reference OR an attached PDF (never mandatory).
// A check is never changed; a correction is a new check. The ERP never logs in to iTax and never files.
import {fail,text,uuid,choice,date} from './validation.mjs';
import {one} from './suite-actions.ts';
import {ITAX_TAX_HEADS,TCC_STATUSES,parseAmount,itaxCheckState,balanceTotals,STALE_AFTER_DAYS,TCC_ALERT_DAYS} from './itax-check-rules.mjs';

const nairobiToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const money=(v:any)=>v===null||v===undefined?null:Number(v);
const iso=(v:any)=>v?(v instanceof Date?v.toISOString():String(v)).slice(0,10):null;

async function readChecks(tx:any,cid:string,limit=12){
 const rows=await tx`select c.itax_check_id,c.checked_on,c.created_at,c.evidence_reference,c.document_id,d.file_name document_name,c.refund_payable,c.refund_application,
   c.payment_plan,c.legacy_balance,c.tcc_status,c.tcc_serial,c.tcc_issued_on,c.tcc_expires_on,c.note,s.full_name checked_by_name
  from erp_private.itax_checks c left join erp_private.staff_members s on s.staff_id=c.checked_by
  left join erp_private.documents d on d.document_id=c.document_id and d.deleted_at is null
  where c.client_id=${cid} order by c.checked_on desc,c.created_at desc limit ${limit}`;
 const ids=rows.map((r:any)=>r.itax_check_id);
 const balances=ids.length?await tx`select itax_check_id,tax_head,main_balance,penalty_interest,advance_payment from erp_private.itax_check_balances
  where itax_check_id = any(${tx.array(ids)}::uuid[]) order by tax_head`:[];
 return rows.map((r:any)=>({...r,checked_on:iso(r.checked_on),tcc_issued_on:iso(r.tcc_issued_on),tcc_expires_on:iso(r.tcc_expires_on),
  refund_payable:money(r.refund_payable),refund_application:money(r.refund_application),payment_plan:money(r.payment_plan),legacy_balance:money(r.legacy_balance),
  balances:balances.filter((b:any)=>b.itax_check_id===r.itax_check_id).map((b:any)=>({tax_head:b.tax_head,main_balance:Number(b.main_balance),
   penalty_interest:Number(b.penalty_interest),advance_payment:Number(b.advance_payment)}))}));
}

export async function itaxCheckAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action==='itax_checks_read'){
  const cid=uuid(p.client_id);
  one(await tx`select client_id from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
  const checks=await readChecks(tx,cid),latest=checks[0]||null,today=nairobiToday();
  // The firm an attached iTax PDF is filed under: the client's firm link, else the firm handling its work.
  const firm=(await tx`select firm_id from erp_private.client_firm_links where client_id=${cid} and deleted_at is null and erp_private.firm_allowed(firm_id)
   union all select handling_firm_id from erp_private.projects where client_id=${cid} and deleted_at is null and erp_private.firm_allowed(handling_firm_id) limit 1`)[0]?.firm_id||null;
  const earlierTcc=new Set(checks.slice(1).map((c:any)=>c.tcc_serial).filter((s:any)=>s&&s!==latest?.tcc_serial)).size;
  return {client_id:cid,upload_firm_id:firm,today,latest,history:checks.slice(1),state:itaxCheckState(latest,today),totals:balanceTotals(latest?.balances),
   earlier_tcc_count:earlierTcc,tax_heads:ITAX_TAX_HEADS,tcc_statuses:TCC_STATUSES,stale_after_days:STALE_AFTER_DAYS,tcc_alert_days:TCC_ALERT_DAYS};
 }
 if(p.action==='itax_check_save'){
  const cid=uuid(p.client_id),checkedOn=date(p.checked_on);
  if(!checkedOn)fail(400,'Enter the date you read iTax.');
  if(checkedOn>nairobiToday())fail(400,'The check date cannot be in the future.');
  one(await tx`select client_id from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
  const reference=text(String(p.evidence_reference??''),120,false)||null,doc=p.document_id?uuid(p.document_id):null;
  if(!reference&&!doc)fail(400,'Give the iTax reference you read, or attach the iTax PDF. One of the two is enough.');
  if(reference&&reference.length<3)fail(400,'The iTax reference needs at least 3 characters.');
  if(doc)one(await tx`select document_id from erp_private.documents where document_id=${doc} and client_id=${cid} and deleted_at is null`);
  const status=choice(p.tcc_status||'Not checked',TCC_STATUSES);
  const serial=text(String(p.tcc_serial??''),60,false)||null,issued=date(p.tcc_issued_on||''),expires=date(p.tcc_expires_on||'');
  if(['Valid','Expired'].includes(status)&&(!serial||!issued||!expires))fail(400,'Give the TCC serial number, issue date and expiry date as shown on iTax.');
  if(issued&&expires&&expires<=issued)fail(400,'The TCC expiry date must be after its issue date.');
  const other:any={};
  for(const k of ['refund_payable','refund_application','payment_plan','legacy_balance']){
   const v=parseAmount(p[k],{blank:null});if(Number.isNaN(v))fail(400,'Enter amounts in KES with up to two decimals.');other[k]=v;
  }
  const rows=Array.isArray(p.balances)?p.balances:[];
  if(rows.length>ITAX_TAX_HEADS.length)fail(400,'Too many tax heads.');
  const seen=new Set<string>(),balances:any[]=[];
  for(const r of rows){
   const head=choice(r?.tax_head,ITAX_TAX_HEADS);if(seen.has(head))fail(400,`${head} is listed twice.`);seen.add(head);
   const b:any={tax_head:head};
   for(const k of ['main_balance','penalty_interest','advance_payment']){const v=parseAmount(r?.[k]);if(Number.isNaN(v))fail(400,'Enter amounts in KES with up to two decimals.');b[k]=v;}
   balances.push(b);
  }
  const note=text(String(p.note??''),1000,false);
  const id=crypto.randomUUID();
  await tx`insert into erp_private.itax_checks(itax_check_id,client_id,checked_on,checked_by,evidence_reference,document_id,refund_payable,refund_application,payment_plan,legacy_balance,
    tcc_status,tcc_serial,tcc_issued_on,tcc_expires_on,note)
   values(${id},${cid},${checkedOn},${a.staff_id},${reference},${doc},${other.refund_payable},${other.refund_application},${other.payment_plan},${other.legacy_balance},
    ${status},${serial},${issued},${expires},${note})`;
  for(const b of balances)await tx`insert into erp_private.itax_check_balances(itax_check_id,tax_head,main_balance,penalty_interest,advance_payment)
   values(${id},${b.tax_head},${b.main_balance},${b.penalty_interest},${b.advance_payment})`;
  return {ok:true,itax_check_id:id};
 }
 return undefined;
}
