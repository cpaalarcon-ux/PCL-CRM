import {fail,text,uuid,choice} from './validation.mjs';
import {day,round} from './suite-rules.mjs';
// Petty cash floats, firm and client costs, and top-ups. See migration 20261219220000_petty_cash.sql for the rules.
// Register only: nothing here posts a journal. The database functions repeat every rule below.
const ACTIONS=['petty_cash_overview','petty_cash_float_open','petty_cash_float_close','firm_expense_add','firm_expense_decide','firm_expense_reverse','petty_cash_topup_request','petty_cash_topup_decide','petty_cash_count_add','invoice_unbilled_costs'];
export const EXPENSE_CATEGORIES=['Transport','Government fees and searches','Stamp duty','Stationery and printing','Courier and postage','Communication','Meals and refreshments','Other'];
export const PAYMENT_METHODS=['Petty cash','Bank transfer','Cheque','Client paid directly'];
const nairobi=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const money=(v:any,what:string)=>{const n=round(Number(v));if(!Number.isFinite(n)||!(n>0))fail(400,`Enter the ${what} as an amount above zero.`);if(n>10000000)fail(400,`The ${what} is too large.`);return n;};
const optUuid=(v:any)=>v===undefined||v===null||v===''?null:uuid(v);

export async function pettyCashAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(p.action==='invoice_unbilled_costs'){
  const cid=uuid(p.client_id);
  return {costs:await tx`select e.expense_id,e.expense_date,e.category,e.description,e.amount from erp_private.firm_expenses e where e.client_id=${cid} and e.billable and e.status='Approved' and e.payment_method<>'Client paid directly' and e.billed_invoice_id is null order by e.expense_date,e.prepared_at`};
 }
 if(p.action==='petty_cash_overview'){
  const floats=await tx`select f.float_id,f.firm_id,fm.firm_code,f.name,f.float_amount,f.status,f.custodian_id,s.full_name custodian_name,f.funding_reference,f.opened_at,
    erp_private.petty_cash_balance(f.float_id) balance,erp_private.petty_cash_unreplenished(f.float_id) unreplenished,
    (select t.topup_id from erp_private.petty_cash_topups t where t.float_id=f.float_id and t.status='Requested') open_topup_id,
    (select c.counted_on||'|'||c.counted_amount||'|'||c.variance from erp_private.petty_cash_counts c where c.float_id=f.float_id order by c.counted_at desc limit 1) last_count
    from erp_private.petty_cash_floats f join erp_private.firms fm using(firm_id) left join erp_private.staff_members s on s.staff_id=f.custodian_id order by fm.firm_code,f.status,f.name`;
  const expenses=await tx`select e.expense_id,e.firm_id,e.client_id,c.company_name client_name,e.expense_date,e.category,e.description,e.amount,e.payment_method,e.float_id,e.payment_reference,e.billable,e.status,e.prepared_by,p.full_name prepared_by_name,e.decided_by,d.full_name decided_by_name,e.decision_note,e.topup_id,e.reverse_reason
    from erp_private.firm_expenses e left join erp_private.clients c using(client_id) left join erp_private.staff_members p on p.staff_id=e.prepared_by left join erp_private.staff_members d on d.staff_id=e.decided_by order by e.expense_date desc,e.prepared_at desc limit 300`;
  const topups=await tx`select t.topup_id,t.float_id,t.amount,t.status,t.requested_by,r.full_name requested_by_name,t.requested_at,d.full_name decided_by_name,t.decided_at,t.funding_reference,t.decision_note from erp_private.petty_cash_topups t left join erp_private.staff_members r on r.staff_id=t.requested_by left join erp_private.staff_members d on d.staff_id=t.decided_by order by t.requested_at desc limit 100`;
  const leader=(await tx`select erp_private.is_leader() ok`)[0].ok===true,partner=a.category_code==='PARTNER';
  const unbilled=expenses.filter((e:any)=>e.billable&&e.status==='Approved'&&e.payment_method!=='Client paid directly');
  return {me:a.staff_id,can_manage:leader,can_decide:partner,floats,expenses,topups,categories:EXPENSE_CATEGORIES,methods:PAYMENT_METHODS,
   firms:leader?await tx`select firm_id,firm_code from erp_private.firms where erp_private.firm_allowed(firm_id) order by firm_code`:[],
   staff:leader?await tx`select staff_id,full_name from erp_private.staff_members where access_status='Active' order by full_name`:[],
   unbilled_total:round(unbilled.reduce((s:number,e:any)=>s+Number(e.amount),0)),unbilled_count:unbilled.length};
 }
 if(p.action==='petty_cash_float_open')return {float_id:(await tx`select erp_private.petty_cash_open_float(${uuid(p.firm_id)}::uuid,${uuid(p.custodian_id)}::uuid,${text(p.name,80)},${money(p.float_amount,'float amount')}::numeric,${text(p.funding_reference,120)}) id`)[0].id};
 if(p.action==='petty_cash_float_close'){await tx`select erp_private.petty_cash_close_float(${uuid(p.float_id)}::uuid,${text(p.note,500)})`;return {ok:true};}
 if(p.action==='firm_expense_add'){
  const method=choice(p.payment_method,PAYMENT_METHODS),when=day(p.expense_date);if(when>nairobi())fail(400,'The date cannot be in the future.');
  const client=optUuid(p.client_id),billable=p.billable===true||p.billable==='true'||p.billable==='on';
  if(billable&&method==='Client paid directly')fail(400,'A cost the client paid directly is not recharged to the client.');if(billable&&!client)fail(400,'Choose the client to recharge.');
  const flt=method==='Petty cash'?uuid(p.float_id):null,firm=uuid(p.firm_id);
  const id=(await tx`select erp_private.firm_expense_add(${uuid(p.request_id)}::uuid,${firm}::uuid,${client}::uuid,${optUuid(p.project_id)}::uuid,${when}::date,${choice(p.category,EXPENSE_CATEGORIES)},${text(p.description,300)},${money(p.amount,'amount')}::numeric,${method},${flt}::uuid,${text(p.payment_reference||'',60,false)||null},${billable}) id`)[0].id;
  return {expense_id:id};
 }
 if(p.action==='firm_expense_decide')return {status:(await tx`select erp_private.firm_expense_decide(${uuid(p.expense_id)}::uuid,${choice(p.decision,['Approve','Reject'])},${text(p.note||'',1000,false)||null},${text(p.override_reason||'',500,false)||null}) s`)[0].s};
 if(p.action==='firm_expense_reverse'){await tx`select erp_private.firm_expense_reverse(${uuid(p.expense_id)}::uuid,${text(p.reason,500)})`;return {ok:true};}
 if(p.action==='petty_cash_topup_request')return {topup_id:(await tx`select erp_private.petty_cash_topup_request(${uuid(p.request_id)}::uuid,${uuid(p.float_id)}::uuid) id`)[0].id};
 if(p.action==='petty_cash_topup_decide')return {status:(await tx`select erp_private.petty_cash_topup_decide(${uuid(p.topup_id)}::uuid,${choice(p.decision,['Approve','Reject'])},${text(p.funding_reference||'',120,false)||null},${text(p.note||'',1000,false)||null},${text(p.override_reason||'',500,false)||null}) s`)[0].s};
 const counted=Number(p.counted_amount);if(!Number.isFinite(counted)||counted<0)fail(400,'Enter the amount counted.');
 return {count_id:(await tx`select erp_private.petty_cash_count_add(${uuid(p.float_id)}::uuid,${round(counted)}::numeric,${text(p.note||'',500,false)||null}) id`)[0].id};
}
