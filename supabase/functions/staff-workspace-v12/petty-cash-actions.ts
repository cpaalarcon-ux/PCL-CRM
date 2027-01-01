import {fail,text,uuid,choice} from './validation.mjs';
import {day,round} from './suite-rules.mjs';
import {workList} from './work-list-rules.mjs';
// Petty cash floats, firm and client costs, and top-ups. See migration 20261219220000_petty_cash.sql for the rules.
// Register only: nothing here posts a journal. The database functions repeat every rule below.
const ACTIONS=['petty_cash_overview','petty_cash_costs','petty_cash_float_open','petty_cash_float_close','firm_expense_add','firm_expense_decide','firm_expense_reverse','petty_cash_topup_request','petty_cash_topup_decide','petty_cash_count_add','invoice_unbilled_costs',
 'petty_cash_plan_add','petty_cash_plan_change','petty_cash_plan_pay','petty_cash_plan_skip','petty_cash_budget_change','petty_cash_budget_state','petty_cash_budget_decide',
 'petty_cash_box_open','petty_cash_box_pay','petty_cash_box_decide','petty_cash_box_reverse','petty_cash_box_count','petty_cash_box_receive','petty_cash_box_review','petty_cash_box_lock','petty_cash_box_close','petty_cash_box_settle','petty_cash_box_settle_reverse'];
// What the person who holds a float may do without the Finance & Billing area. Opening, closing, approving and reversing are not in the list.
// The database functions check again that the float is theirs.
export const CUSTODIAN_ACTIONS=['petty_cash_overview','petty_cash_costs','firm_expense_add','petty_cash_topup_request','petty_cash_count_add','petty_cash_plan_add','petty_cash_plan_change','petty_cash_plan_pay','petty_cash_plan_skip','petty_cash_budget_change','petty_cash_budget_state','petty_cash_box_pay','petty_cash_box_count','petty_cash_box_receive'];
export async function custodianMayUse(tx:any,a:any,action:string,deniedAreas:string[]){
 if(!CUSTODIAN_ACTIONS.includes(action)||deniedAreas.includes('billing_wip'))return false;
 return (await tx`select erp_private.petty_cash_holder() ok`)[0].ok===true;
}
export const EXPENSE_CATEGORIES=['Transport','Government fees and searches','Stamp duty','Stationery and printing','Courier and postage','Communication','Meals and refreshments','Other'];
export const PAYMENT_METHODS=['Petty cash','Bank transfer','Cheque','Client paid directly'];
const nairobi=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
const money=(v:any,what:string)=>{const n=round(Number(v));if(!Number.isFinite(n)||!(n>0))fail(400,`Enter the ${what} as an amount above zero.`);if(n>10000000)fail(400,`The ${what} is too large.`);return n;};
const optUuid=(v:any)=>v===undefined||v===null||v===''?null:uuid(v);

// Expected payments and recurring budgets: planning only, see 20270311100000_petty_cash_forecast.sql.
export const FREQUENCIES=['Monthly','Quarterly','Annually'];
const STEP:any={Monthly:1,Quarterly:3,Annually:12},iso=(d:Date)=>d.toISOString().slice(0,10);
export const addDays=(from:string,n:number)=>iso(new Date(Date.parse(from+'T00:00:00Z')+n*86400000));
// The nth payment, counted from the first date; a day the month does not have becomes its last day (as the database does).
export function payment(first:string,frequency:string,n:number){const [y,m,d]=first.split('-').map(Number),at=m-1+STEP[frequency]*n;return iso(new Date(Date.UTC(y,at,Math.min(d,new Date(Date.UTC(y,at+1,0)).getUTCDate()))));}
export function paymentsBetween(b:any,from:string,to:string){const out:string[]=[];for(let n=0;;n++){const on=payment(b.first_due,b.frequency,n);if(on>to||(b.ends_on&&on>b.ends_on))return out;if(on>=from)out.push(on);}}
// Cash the float has for the next 7 days: its balance, less costs waiting for approval, less the items still in the list (overdue ones included).
export function weekPosition(f:any){
 const balance=Number(f.balance),float=Number(f.float_amount),waiting=Number(f.waiting),planned=Number(f.planned),left=round(balance-waiting-planned),shortfall=Math.max(0,-left);
 return {left,shortfall,over_float:Math.max(0,round(waiting+planned-float)),state:shortfall>0?'Short':left<float*0.2&&planned+waiting>0?'Near':'Covered'};
}

// The shared cash box of an office: see migration 20270423100000_shared_petty_cash_box.sql.
const amountFrom=(v:any,what:string)=>{const n=round(Number(v));if(v===''||v===null||v===undefined||!Number.isFinite(n)||n<0||n>10000000)fail(400,`Enter the ${what}.`);return n;};
async function boxAction(tx:any,p:any){
 if(p.action==='petty_cash_box_open'){
  const shares=(Array.isArray(p.shares)?p.shares:[]).slice(0,20).map((x:any)=>({firm_id:uuid(x.firm_id),amount:amountFrom(x.amount,'share of each firm')}));if(!shares.length)fail(400,'Enter the share of each firm.');
  return {box_id:(await tx`select erp_private.petty_cash_box_open(${uuid(p.request_id)}::uuid,${text(p.office,80)},${uuid(p.custodian_id)}::uuid,${uuid(p.deputy_id)}::uuid,${money(p.counted_amount,'cash counted')}::numeric,${tx.json(shares)}::jsonb,${text(p.funding_reference,120)}) id`)[0].id};
 }
 if(p.action==='petty_cash_box_pay'){
  const when=day(p.expense_date);if(when>nairobi())fail(400,'The date cannot be in the future.');
  const client=optUuid(p.client_id),billable=p.billable===true||p.billable==='on';if(billable&&!client)fail(400,'Choose the client to recharge.');
  const parts=(Array.isArray(p.parts)?p.parts:[]).slice(0,10).map((x:any)=>({fund_firm_id:uuid(x.fund_firm_id),benefit_firm_id:uuid(x.benefit_firm_id),amount:money(x.amount,'amount')}));if(!parts.length)fail(400,'Choose the firm that pays and the firm that benefits.');
  const total=money(p.total,'total on the receipt'),sum=round(parts.reduce((n:number,x:any)=>n+x.amount,0));if(sum!==total)fail(400,`The firms' amounts add up to ${sum.toFixed(2)} and the receipt is ${total.toFixed(2)}. They must be equal.`);
  return {voucher_id:(await tx`select erp_private.petty_cash_box_pay(${uuid(p.request_id)}::uuid,${uuid(p.box_id)}::uuid,${when}::date,${choice(p.category,EXPENSE_CATEGORIES)},${text(p.description,300)},${text(p.payee,80)},${text(p.voucher,60)},${tx.json(parts)}::jsonb,${text(p.split_basis||'',200,false)||null},${client}::uuid,${optUuid(p.project_id)}::uuid,${billable}) id`)[0].id};
 }
 if(p.action==='petty_cash_box_decide')return {status:(await tx`select erp_private.petty_cash_voucher_decide(${uuid(p.voucher_id)}::uuid,${choice(p.decision,['Approve','Reject'])},${text(p.note||'',1000,false)||null},${text(p.override_reason||'',500,false)||null}) s`)[0].s};
 if(p.action==='petty_cash_box_reverse'){await tx`select erp_private.petty_cash_voucher_reverse(${uuid(p.voucher_id)}::uuid,${text(p.reason,500)})`;return {ok:true};}
 if(p.action==='petty_cash_box_count')return {count_id:(await tx`select erp_private.petty_cash_box_count(${uuid(p.request_id)}::uuid,${uuid(p.box_id)}::uuid,${amountFrom(p.counted_amount,'amount counted')}::numeric,${text(p.note||'',500,false)||null},${optUuid(p.hand_to)}::uuid) id`)[0].id};
 if(p.action==='petty_cash_box_receive')return {status:(await tx`select erp_private.petty_cash_box_receive(${uuid(p.count_id)}::uuid,${p.cancel===true?null:amountFrom(p.counted_amount,'amount counted')}::numeric) s`)[0].s};
 if(p.action==='petty_cash_box_review'){await tx`select erp_private.petty_cash_box_review(${uuid(p.count_id)}::uuid,${text(p.note,500)})`;return {ok:true};}
 if(p.action==='petty_cash_box_lock'){await tx`select erp_private.petty_cash_box_lock(${uuid(p.box_id)}::uuid,${day(p.through)}::date)`;return {ok:true};}
 if(p.action==='petty_cash_box_close'){await tx`select erp_private.petty_cash_box_close(${uuid(p.box_id)}::uuid,${text(p.note,500)})`;return {ok:true};}
 if(p.action==='petty_cash_box_settle')return {settlement_id:(await tx`select erp_private.petty_cash_settle(${uuid(p.request_id)}::uuid,${uuid(p.debtor_firm_id)}::uuid,${uuid(p.creditor_firm_id)}::uuid,${money(p.amount,'amount paid')}::numeric,${day(p.settled_on)}::date,${text(p.reference,120)}) id`)[0].id};
 await tx`select erp_private.petty_cash_settle_reverse(${uuid(p.settlement_id)}::uuid,${text(p.reason,500)})`;return {ok:true};
}

// Every cost, page by page. Anyone who is not a Manager or Partner sees only the costs of the floats they hold.
async function costList(tx:any,a:any,p:any){
 const q=workList('costs',p,'all',25),query=text(p.query||'',120,false).trim().toLowerCase(),firm=optUuid(p.firm_id),category=p.category?choice(p.category,EXPENSE_CATEGORIES):null,from=p.from?day(p.from):null,to=p.to?day(p.to):null;
 if(from&&to&&from>to)fail(400,'The first date must be before the last date.');
 const [r]=await tx`with matched as materialized(
   select e.expense_id,e.expense_date,e.category,e.description,e.amount,e.payment_method,e.payment_reference,e.payee,e.billable,e.status,e.prepared_by,e.topup_id,e.voucher_id,e.prepared_at,c.company_name client_name,f.firm_code,l.name float_name,
    coalesce(e.reverse_reason,e.decision_note) note,e.decided_by,e.billed_invoice_id is not null billed,
    (e.billable and e.status='Approved' and e.payment_method<>'Client paid directly' and e.billed_invoice_id is null) recharge_due
   from erp_private.firm_expenses e join erp_private.firms f on f.firm_id=e.firm_id left join erp_private.clients c on c.client_id=e.client_id left join erp_private.petty_cash_floats l on l.float_id=e.float_id
   where (erp_private.is_leader() or l.custodian_id=${a.staff_id}::uuid) and (${firm}::uuid is null or e.firm_id=${firm}::uuid) and (${category}::text is null or e.category=${category}::text)
    and (${from}::date is null or e.expense_date>=${from}::date) and (${to}::date is null or e.expense_date<=${to}::date)
    and (${query}::text='' or strpos(lower(concat_ws(' ',e.category,e.description,e.payee,e.payment_reference,c.company_name,f.firm_code,l.name)),${query}::text)>0)),
  shown as(select * from matched where case ${q.view}::text when 'waiting' then status='Submitted' when 'approved' then status='Approved' when 'rejected' then status='Rejected' when 'reversed' then status='Reversed' when 'recharge' then recharge_due else true end),
  page as(select *,row_number() over(order by case when ${q.sort}::text='client' then lower(coalesce(client_name,'~')) end,case when ${q.sort}::text='amount' then amount end desc,case when ${q.sort}::text='oldest' then expense_date end,expense_date desc,prepared_at desc,expense_id) at from shown order by at limit ${q.size} offset ${q.offset})
  select (select count(*)::int from shown) total,(select coalesce(sum(amount),0) from shown) amount,
   (select jsonb_build_object('all',count(*),'waiting',count(*) filter(where status='Submitted'),'approved',count(*) filter(where status='Approved'),'rejected',count(*) filter(where status='Rejected'),'reversed',count(*) filter(where status='Reversed'),'recharge',count(*) filter(where recharge_due)) from matched) views,
   coalesce((select jsonb_agg(to_jsonb(x)||jsonb_build_object('prepared',erp_private.staff_label(x.prepared_by),'decided',erp_private.staff_label(x.decided_by)) order by x.at) from page x),'[]'::jsonb) rows`;
 if(q.out){const {workListFile}=await import('./work-list-export.ts');return {file:await workListFile(tx,a,'costs',r.rows.map((x:any)=>({...x,amount:Number(x.amount),client_name:x.client_name||'Firm',recharge:!x.billable?'':x.billed?'Invoiced':x.recharge_due?'To recharge':'Recharge'})),['View: '+q.view,category?'Cost: '+category:'',from?'From '+from:'',to?'To '+to:'',query?'Search: '+p.query:''])};}
 return {...r,amount:Number(r.amount),view:q.view,sort:q.sort,offset:q.offset,page_size:q.size};
}

export async function pettyCashAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(p.action.startsWith('petty_cash_box_'))return boxAction(tx,p);
 if(p.action==='invoice_unbilled_costs'){
  const cid=uuid(p.client_id);
  return {costs:await tx`select e.expense_id,e.expense_date,e.category,e.description,e.amount from erp_private.firm_expenses e where e.client_id=${cid} and e.billable and e.status='Approved' and e.payment_method<>'Client paid directly' and e.billed_invoice_id is null order by e.expense_date,e.prepared_at`};
 }
 if(p.action==='petty_cash_costs')return costList(tx,a,p);
 if(p.action==='petty_cash_overview'){
  const now=nairobi();
  const leader=(await tx`select erp_private.is_leader() ok`)[0].ok===true,partner=a.category_code==='PARTNER';
  const allFloats=await tx`select f.float_id,f.box_id,f.firm_id,fm.firm_code,f.name,f.float_amount,f.status,f.custodian_id,s.full_name custodian_name,f.funding_reference,f.opened_at,
    erp_private.petty_cash_balance(f.float_id) balance,erp_private.petty_cash_unreplenished(f.float_id) unreplenished,
    (select coalesce(sum(e.amount),0) from erp_private.firm_expenses e where e.float_id=f.float_id and e.status='Submitted') waiting,
    (select coalesce(sum(p.amount),0) from erp_private.petty_cash_plans p where p.float_id=f.float_id and p.status='Planned' and p.due_date<=${addDays(now,7)}::date) planned,
    (select t.topup_id from erp_private.petty_cash_topups t where t.float_id=f.float_id and t.status='Requested') open_topup_id,
    (select c.counted_on||'|'||c.counted_amount||'|'||c.variance from erp_private.petty_cash_counts c where c.float_id=f.float_id order by c.counted_at desc limit 1) last_count
    from erp_private.petty_cash_floats f join erp_private.firms fm using(firm_id) left join erp_private.staff_members s on s.staff_id=f.custodian_id order by fm.firm_code,f.status,f.name`;
  // Anyone who is not a Manager or Partner sees the floats they hold, and only what belongs to those floats.
  const floats=leader?allFloats:allFloats.filter((f:any)=>f.custodian_id===a.staff_id),held=new Set(floats.map((f:any)=>f.float_id)),mine=(rows:any[])=>leader?rows:rows.filter(r=>held.has(r.float_id));
  const expenses=mine(await tx`select e.expense_id,e.firm_id,e.client_id,c.company_name client_name,e.expense_date,e.category,e.description,e.amount,e.payment_method,e.float_id,e.payment_reference,e.billable,e.status,e.prepared_by,p.full_name prepared_by_name,e.decided_by,d.full_name decided_by_name,e.decision_note,e.topup_id,e.reverse_reason,e.voucher_id,e.benefit_firm_id,e.payee,e.split_basis,pf.firm_code,bf.firm_code benefit_firm_code
    from erp_private.firm_expenses e join erp_private.firms pf on pf.firm_id=e.firm_id left join erp_private.firms bf on bf.firm_id=e.benefit_firm_id left join erp_private.clients c using(client_id) left join erp_private.staff_members p on p.staff_id=e.prepared_by left join erp_private.staff_members d on d.staff_id=e.decided_by where ${leader} or e.float_id in(select f.float_id from erp_private.petty_cash_floats f where f.custodian_id=${a.staff_id}::uuid) order by (e.status='Submitted') desc,e.expense_date desc,e.prepared_at desc limit 300`);
  const topups=mine(await tx`select t.topup_id,t.float_id,t.amount,t.status,t.requested_by,r.full_name requested_by_name,t.requested_at,d.full_name decided_by_name,t.decided_at,t.funding_reference,t.decision_note from erp_private.petty_cash_topups t left join erp_private.staff_members r on r.staff_id=t.requested_by left join erp_private.staff_members d on d.staff_id=t.decided_by order by t.requested_at desc limit 100`);
  // Counted over every cost, not only the latest ones, and without those already on an invoice.
  const [unbilled]=await tx`select count(*)::int n,coalesce(sum(e.amount),0) total from erp_private.firm_expenses e where e.billable and e.status='Approved' and e.payment_method<>'Client paid directly' and e.billed_invoice_id is null and (${leader} or e.float_id in(select f.float_id from erp_private.petty_cash_floats f where f.custodian_id=${a.staff_id}::uuid))`;
  // Open items, then the latest ones dealt with. A cost that was reversed later shows as such.
  const plans=mine(await tx`select p.plan_id,p.float_id,p.client_id,c.company_name client_name,p.category,p.description,p.payee,p.amount,p.due_date::text due_date,p.series_id,p.version,p.change_reason,p.status,p.skip_reason,e.status expense_status,e.amount expense_amount,
    b.frequency,s.full_name created_by_name,h.full_name handled_by_name,p.handled_at
    from erp_private.petty_cash_plans p left join erp_private.clients c using(client_id) left join erp_private.firm_expenses e on e.expense_id=p.expense_id left join erp_private.petty_cash_budgets b on b.budget_id=p.series_id
    left join erp_private.staff_members s on s.staff_id=p.created_by left join erp_private.staff_members h on h.staff_id=p.handled_by
    where p.status<>'Replaced' order by (p.status='Planned') desc,case when p.status='Planned' then p.due_date end,p.handled_at desc nulls last limit 300`);
  const budgets=mine(await tx`select b.budget_id,b.series_id,b.version,b.float_id,b.client_id,c.company_name client_name,b.category,b.description,b.payee,b.amount,b.frequency,b.first_due::text first_due,b.ends_on::text ends_on,b.status,b.change_reason,b.prepared_by,p.full_name prepared_by_name,d.full_name decided_by_name,b.decision_note,b.state_reason,
    old.amount old_amount,old.frequency old_frequency,
    (select array_agg(x.occurrence_date::text) from erp_private.petty_cash_plans x where x.series_id=b.series_id and x.status in('Requested','Skipped')) done,
    (select coalesce(sum(e.amount),0) from erp_private.petty_cash_plans x join erp_private.firm_expenses e on e.expense_id=x.expense_id where x.series_id=b.series_id and e.status='Approved' and e.expense_date>=date_trunc('month',${now}::date)) paid_this_month
    from erp_private.petty_cash_budgets b left join erp_private.clients c using(client_id) left join erp_private.staff_members p on p.staff_id=b.prepared_by left join erp_private.staff_members d on d.staff_id=b.decided_by left join erp_private.petty_cash_budgets old on old.budget_id=b.supersedes_id
    where b.status<>'Replaced' order by array_position(array['Waiting','Active','Paused','Rejected','Ended'],b.status),b.category,b.description limit 300`);
  const months=Array.from({length:12},(_,n)=>payment(now.slice(0,8)+'01','Monthly',n).slice(0,7));
  for(const f of floats)Object.assign(f,weekPosition(f));
  for(const b of budgets){
   const done=new Set(b.done||[]);delete b.done;
   b.next_due=['Active','Paused','Waiting'].includes(b.status)?paymentsBetween(b,now,addDays(now,1100)).find(on=>!done.has(on))||null:null;
   // The budget for each of the next 12 months, this month in full.
   if(b.status==='Active'){const dates=paymentsBetween(b,months[0]+'-01',months[11]+'-31');b.months=months.map(m=>round(dates.filter(on=>on.startsWith(m)).length*Number(b.amount)));}
  }
  const counts=mine(await tx`select c.count_id,c.float_id,c.counted_on::text counted_on,c.counted_amount,c.book_balance,c.variance,c.note,s.full_name counted_by_name from erp_private.petty_cash_counts c left join erp_private.staff_members s on s.staff_id=c.counted_by order by c.counted_at desc limit 100`);
  const boxes=(await tx`select erp_private.petty_cash_box_list() b`)[0].b;
  const between=leader?await tx`select x.*,d.firm_code debtor_code,k.firm_code creditor_code from erp_private.petty_cash_between_firms() x join erp_private.firms d on d.firm_id=x.debtor_firm_id join erp_private.firms k on k.firm_id=x.creditor_firm_id order by 6,7`:[];
  const settlements=leader?await tx`select x.settlement_id,x.debtor_firm_id,x.creditor_firm_id,x.amount,x.settled_on::text settled_on,x.reference,x.reversed_at,x.reverse_reason,erp_private.staff_label(x.recorded_by) recorded_by_name from erp_private.petty_cash_settlement_list() x`:[];
  return {boxes,between,settlements,today:now,week_end:addDays(now,7),months,plans,budgets,counts,frequencies:FREQUENCIES,me:a.staff_id,can_manage:leader,can_decide:partner,floats,expenses,topups,categories:EXPENSE_CATEGORIES,methods:leader?PAYMENT_METHODS:['Petty cash'],
   firms:leader?await tx`select firm_id,firm_code from erp_private.firms where erp_private.firm_allowed(firm_id) order by firm_code`:[],
   people:leader?await tx`select staff_id,erp_private.staff_label(staff_id) label from erp_private.staff_members where access_status='Active' and deleted_at is null order by 2`:[],
   staff:leader?await tx`select staff_id,full_name from erp_private.staff_members where access_status='Active' order by full_name`:[],
   unbilled_total:round(Number(unbilled.total)),unbilled_count:unbilled.n};
 }
 if(p.action==='petty_cash_float_open')return {float_id:(await tx`select erp_private.petty_cash_open_float(${uuid(p.firm_id)}::uuid,${uuid(p.custodian_id)}::uuid,${text(p.name,80)},${money(p.float_amount,'float amount')}::numeric,${text(p.funding_reference,120)}) id`)[0].id};
 if(p.action==='petty_cash_float_close'){await tx`select erp_private.petty_cash_close_float(${uuid(p.float_id)}::uuid,${text(p.note,500)})`;return {ok:true};}
 if(p.action==='firm_expense_add'){
  const method=choice(p.payment_method,PAYMENT_METHODS),when=day(p.expense_date);if(when>nairobi())fail(400,'The date cannot be in the future.');
  const client=optUuid(p.client_id),billable=p.billable===true||p.billable==='true'||p.billable==='on';
  if(billable&&method==='Client paid directly')fail(400,'A cost the client paid directly is not recharged to the client.');if(billable&&!client)fail(400,'Choose the client to recharge.');
  const flt=method==='Petty cash'?uuid(p.float_id):null,firm=uuid(p.firm_id);
  if(flt&&(await tx`select exists(select 1 from erp_private.petty_cash_floats where float_id=${flt}::uuid and box_id is not null) ok`)[0].ok)fail(409,'This cash is in the shared cash box. Use Record a payout, which asks who was paid and which firm benefits.');
  const id=(await tx`select erp_private.firm_expense_add(${uuid(p.request_id)}::uuid,${firm}::uuid,${client}::uuid,${optUuid(p.project_id)}::uuid,${when}::date,${choice(p.category,EXPENSE_CATEGORIES)},${text(p.description,300)},${money(p.amount,'amount')}::numeric,${method},${flt}::uuid,${text(p.payment_reference||'',60,false)||null},${billable}) id`)[0].id;
  return {expense_id:id};
 }
 if(p.action==='firm_expense_decide')return {status:(await tx`select erp_private.firm_expense_decide(${uuid(p.expense_id)}::uuid,${choice(p.decision,['Approve','Reject'])},${text(p.note||'',1000,false)||null},${text(p.override_reason||'',500,false)||null}) s`)[0].s};
 if(p.action==='firm_expense_reverse'){await tx`select erp_private.firm_expense_reverse(${uuid(p.expense_id)}::uuid,${text(p.reason,500)})`;return {ok:true};}
 if(p.action==='petty_cash_topup_request')return {topup_id:(await tx`select erp_private.petty_cash_topup_request(${uuid(p.request_id)}::uuid,${uuid(p.float_id)}::uuid) id`)[0].id};
 if(p.action==='petty_cash_topup_decide')return {status:(await tx`select erp_private.petty_cash_topup_decide(${uuid(p.topup_id)}::uuid,${choice(p.decision,['Approve','Reject'])},${text(p.funding_reference||'',120,false)||null},${text(p.note||'',1000,false)||null},${text(p.override_reason||'',500,false)||null}) s`)[0].s};
 if(p.action==='petty_cash_plan_add'){
  const frequency=p.frequency?choice(p.frequency,FREQUENCIES):null;
  return (await tx`select erp_private.petty_cash_plan_add(${uuid(p.request_id)}::uuid,${uuid(p.float_id)}::uuid,${optUuid(p.client_id)}::uuid,${choice(p.category,EXPENSE_CATEGORIES)},${text(p.description,200)},${text(p.payee||'',80,false)||null},${money(p.amount,'amount')}::numeric,${day(p.due_date)}::date,${frequency},${frequency&&p.ends_on?day(p.ends_on):null}::date) r`)[0].r;
 }
 if(p.action==='petty_cash_plan_change')return {plan_id:(await tx`select erp_private.petty_cash_plan_change(${uuid(p.request_id)}::uuid,${uuid(p.plan_id)}::uuid,${choice(p.category,EXPENSE_CATEGORIES)},${text(p.description,200)},${text(p.payee||'',80,false)||null},${money(p.amount,'amount')}::numeric,${day(p.due_date)}::date,${text(p.reason,500)}) id`)[0].id};
 if(p.action==='petty_cash_plan_pay')return {expense_id:(await tx`select erp_private.petty_cash_plan_pay(${uuid(p.request_id)}::uuid,${uuid(p.plan_id)}::uuid,${money(p.amount,'amount')}::numeric,${day(p.expense_date)}::date,${p.billable===true},${text(p.payment_reference||'',60,false)||null}) id`)[0].id};
 if(p.action==='petty_cash_plan_skip'){await tx`select erp_private.petty_cash_plan_skip(${uuid(p.plan_id)}::uuid,${text(p.reason,500)})`;return {ok:true};}
 if(p.action==='petty_cash_budget_change')return {budget_id:(await tx`select erp_private.petty_cash_budget_change(${uuid(p.request_id)}::uuid,${uuid(p.budget_id)}::uuid,${choice(p.category,EXPENSE_CATEGORIES)},${text(p.description,200)},${text(p.payee||'',80,false)||null},${money(p.amount,'amount')}::numeric,${choice(p.frequency,FREQUENCIES)},${day(p.next_due)}::date,${p.ends_on?day(p.ends_on):null}::date,${text(p.reason,500)}) id`)[0].id};
 if(p.action==='petty_cash_budget_state')return {status:(await tx`select erp_private.petty_cash_budget_state(${uuid(p.budget_id)}::uuid,${choice(p.step,['Pause','Resume','End','Withdraw'])},${text(p.reason,500)}) s`)[0].s};
 if(p.action==='petty_cash_budget_decide')return {status:(await tx`select erp_private.petty_cash_budget_decide(${uuid(p.budget_id)}::uuid,${choice(p.decision,['Approve','Reject'])},${text(p.note||'',1000,false)||null},${text(p.override_reason||'',500,false)||null}) s`)[0].s};
 const counted=Number(p.counted_amount);if(!Number.isFinite(counted)||counted<0)fail(400,'Enter the amount counted.');
 return {count_id:(await tx`select erp_private.petty_cash_count_add(${uuid(p.float_id)}::uuid,${round(counted)}::numeric,${text(p.note||'',500,false)||null}) id`)[0].id};
}
