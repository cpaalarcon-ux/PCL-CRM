import {choice,fail,text,uuid} from './validation.mjs';
import {amount,day,round} from './suite-rules.mjs';
import {workList} from './work-list-rules.mjs';
import {billing,firmDueDays,leader,one,today} from './suite-actions.ts';
import {clientBalances,invoiceFacts,reportFilters} from './billing-reports.ts';
// Following up what clients owe, reminders a person sends from their own email or WhatsApp, and the billing settings of each firm.
const ACTIONS=['billing_collections','billing_follow_ups','billing_follow_up_add','billing_reminder_prepare','billing_settings','billing_account_add','billing_account_state'];
const QUIET_DAYS=7;
const pack=(v:any,max:number)=>text(v??'',max,false).trim()||null;
export async function billingFollowUpAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(p.action==='billing_collections')return collections(tx,a,p);
 if(p.action==='billing_follow_ups')return history(tx,uuid(p.client_id),uuid(p.firm_id));
 if(p.action==='billing_reminder_prepare')return prepare(tx,a,uuid(p.client_id),uuid(p.firm_id));
 if(p.action==='billing_follow_up_add')return add(tx,a,p);
 return settings(tx,a,p);
}
const since=(from:string|null,to:string)=>from?Math.round((Date.parse(to)-Date.parse(from))/86400000):null;
async function collections(tx:any,a:any,p:any){
 const q=workList('collections',p,'overdue',25),f=await reportFilters(tx,{firm_id:p.firm_id,client_id:p.client_id,query:p.query}),mine=p.collector_id?uuid(p.collector_id):null,page=q.out?0:p.page??0;
 if(!Number.isInteger(page)||page<0||page>10000)fail(400,'Invalid page.');
 const state=new Map((await tx`select b.*,b.last_contact_on::text last_contact_on,b.last_reminder_on::text last_reminder_on,b.promise_date::text promise_date,b.next_action_on::text next_action_on,s.full_name collector_name from erp_private.billing_collections b left join lateral (select erp_private.staff_name(b.collector_id) full_name) s on true`).map((x:any)=>[x.client_id+x.firm_id,x]));
 const rows=(await clientBalances(tx,f)).filter(r=>r.open>0&&(!mine||(state.get(r.client_id+r.firm_id) as any)?.collector_id===mine)).map(r=>{
  const c:any=state.get(r.client_id+r.firm_id)||{},owes=r.net_due>0&&r.overdue>0,quiet=c.last_reminder_on&&since(c.last_reminder_on,f.on)!<QUIET_DAYS,waiting=c.promise_date&&c.promise_date>=f.on;
  return {...r,collector_id:c.collector_id||null,collector_name:c.collector_name||null,last_contact_on:c.last_contact_on||null,last_reminder_on:c.last_reminder_on||null,last_response:c.last_response||null,disputed:c.disputed===true,promise_amount:c.promise_amount||null,promise_date:c.promise_date||null,
   next_action:c.next_action||null,next_action_on:c.next_action_on||null,promise_missed:!!(c.promise_date&&c.promise_date<f.on&&owes),reminder_ready:owes&&!quiet&&!waiting&&c.disputed!==true};
 });
 const tests:Record<string,(r:any)=>boolean>={overdue:r=>r.overdue>0,reminder_ready:r=>r.reminder_ready,promise_missed:r=>r.promise_missed,disputed:r=>r.disputed,action_due:r=>!!r.next_action_on&&r.next_action_on<=f.on,no_collector:r=>r.overdue>0&&!r.collector_id,all:()=>true};
 const counts:any=Object.fromEntries(Object.entries(tests).map(([k,test])=>[k,rows.filter(test).length])),far='9999';
 const order:Record<string,(x:any,y:any)=>number>={overdue:()=>0,oldest:(x,y)=>(y.oldest_days||0)-(x.oldest_days||0),action:(x,y)=>(x.next_action_on||far)<(y.next_action_on||far)?-1:(x.next_action_on||far)>(y.next_action_on||far)?1:0,client:(x,y)=>x.company_name.localeCompare(y.company_name)};
 const kept=rows.filter(tests[q.view]).sort((x,y)=>order[q.sort](x,y)||y.overdue-x.overdue||x.company_name.localeCompare(y.company_name));
 if(q.out){const {workListFile}=await import('./work-list-export.ts');return {file:await workListFile(tx,a,'collections',kept.map(r=>({...r,promise_amount:r.promise_amount==null?null:Number(r.promise_amount),state:[r.disputed?'Disputed':'',r.promise_missed?'Promise not kept':''].filter(Boolean).join(', ')})),['View: '+q.view.replaceAll('_',' '),p.query?'Search: '+p.query:''])};}
 return {rows:kept.slice(page*q.size,(page+1)*q.size),total:kept.length,page,page_size:q.size,view:q.view,sort:q.sort,has_more:(page+1)*q.size<kept.length,overdue_total:round(kept.reduce((s,r)=>s+r.overdue,0)),counts,as_at:f.on};
}
async function history(tx:any,client:string,firm:string){
 await billing(tx,{project_id:null,client_id:client,firm_id:firm});
 const [state]=await tx`select b.*,b.last_contact_on::text last_contact_on,b.last_reminder_on::text last_reminder_on,b.promise_date::text promise_date,b.next_action_on::text next_action_on,s.full_name collector_name from erp_private.billing_collections b left join lateral (select erp_private.staff_name(b.collector_id) full_name) s on true where b.client_id=${client} and b.firm_id=${firm}`;
 return {state:state||null,entries:await tx`select x.follow_up_id,x.kind,x.on_date::text on_date,x.channel,x.contact_name,x.response,x.dispute,x.promise_amount,x.promise_date::text promise_date,x.next_action,x.next_action_on::text next_action_on,x.message,x.balance,x.created_at,s.full_name created_by_name,k.full_name collector_name
  from erp_private.billing_follow_ups x left join lateral (select erp_private.staff_name(x.created_by) full_name) s on true left join lateral (select erp_private.staff_name(x.collector_id) full_name) k on true where x.client_id=${client} and x.firm_id=${firm} order by x.created_at desc limit 200`};
}
async function owed(tx:any,client:string,firm:string){
 const f=await reportFilters(tx,{client_id:client,firm_id:firm});
 return {open:(await invoiceFacts(tx,f)).filter(r=>r.balance>0).sort((x,y)=>x.due_date.localeCompare(y.due_date)),position:(await clientBalances(tx,f))[0]};
}
// The wording and the figures are made on the server from the same balances as every other screen. Nothing is sent from here.
async function prepare(tx:any,a:any,client:string,firm:string){
 await billing(tx,{project_id:null,client_id:client,firm_id:firm},true);
 const {open,position}=await owed(tx,client,firm),late=open.filter(r=>r.days_overdue>0);
 if(!late.length||position.net_due<=0)fail(400,'Nothing is overdue on this account. A reminder is not needed.');
 const c=one(await tx`select company_name from erp_private.clients where client_id=${client}`),f=one(await tx`select legal_name,payment_instructions,bank_details from erp_private.firms where firm_id=${firm}`),{state}=await history(tx,client,firm);
 const people=await tx`select contact_id,full_name,email_address,phone_number,role_in_decision from erp_private.client_contacts where client_id=${client} and deleted_at is null and (email_address is not null or phone_number is not null) order by role_in_decision<>'Billing Contact',full_name`;
 const money=(n:number)=>'KES '+Number(n).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}),date=(v:string)=>new Date(v+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}),shown=late.slice(0,20);
 const pay=String(f.payment_instructions||f.bank_details||'').trim();
 const body=[`Our records show that ${late.length===1?'this invoice is':'these invoices are'} past the due date:`,'',...shown.map(r=>`${r.reference}, due ${date(r.due_date)}: ${money(r.balance)}`),...(late.length>shown.length?[`and ${late.length-shown.length} more`]:[]),'',`Total overdue: ${money(position.overdue)}`,...(position.unused_credit>0?[`Credit we hold for you: ${money(position.unused_credit)}`,`Net amount due: ${money(position.net_due)}`]:[]),...(pay?['','Payment details:',pay]:[]),'','If you have already paid, please send us the payment reference. If anything on an invoice is not right, please tell us.'].join('\n');
 return {client_id:client,firm_id:firm,company_name:c.company_name,firm_name:f.legal_name,contacts:people,subject:`Overdue ${late.length===1?'invoice':'invoices'}: ${money(position.net_due<position.overdue?position.net_due:position.overdue)} due to ${f.legal_name}`,body,position,invoices:late.map(r=>({kind:r.kind,id:r.id,reference:r.reference,due_date:r.due_date,balance:r.balance,days_overdue:r.days_overdue})),
  disputed:state?.disputed===true,last_reminder_on:state?.last_reminder_on||null,promise_date:state?.promise_date||null};
}
async function add(tx:any,a:any,p:any){
 const request=uuid(p.request_id),client=uuid(p.client_id),firm=uuid(p.firm_id),kind=choice(p.kind,['Contact','Reminder','Assignment']);await billing(tx,{project_id:null,client_id:client,firm_id:firm},true);
 const [done]=await tx`select follow_up_id from erp_private.billing_follow_ups where request_id=${request}`;if(done)return done;
 const when=p.on_date?day(p.on_date):today();if(when>today())fail(400,'The contact date cannot be in the future.');
 const promise=String(p.promise_amount??'').trim()?amount(p.promise_amount):null,by=p.promise_date?day(p.promise_date):null;
 if((promise===null)!==(by===null))fail(400,'Give both the promised amount and the promised date.');if(promise!==null&&promise<=0)fail(400,'Enter the promised amount.');if(by&&by<when)fail(400,'The promised date must be on or after the contact date.');
 const response=pack(p.response,2000);if(kind==='Contact'&&(response||'').length<3)fail(400,'Write what the client said.');
 let collector=p.collector_id?uuid(p.collector_id):null;if(kind==='Assignment'){leader(a);if(!collector)fail(400,'Choose who follows up this client.');}
 const {open,position}=await owed(tx,client,firm),late=open.filter(r=>r.days_overdue>0);
 if(kind==='Reminder'){if(!late.length||position.net_due<=0)fail(400,'This client has settled what was overdue. The reminder was not recorded.');if(!pack(p.message,5000))fail(400,'The reminder has no wording.');}
 return one(await tx`insert into erp_private.billing_follow_ups(request_id,client_id,firm_id,kind,on_date,channel,contact_name,response,dispute,promise_amount,promise_date,next_action,next_action_on,collector_id,message,balance,invoices,created_by)
  values(${request},${client},${firm},${kind},${when},${kind==='Assignment'?null:choice(p.channel,kind==='Reminder'?['Email','WhatsApp']:['Phone','Email','WhatsApp','Meeting','Letter','Other'])},${pack(p.contact_name,200)},${response},${p.dispute?choice(p.dispute,['Open','Resolved']):null},${promise},${by},${pack(p.next_action,500)},${p.next_action_on?day(p.next_action_on):null},${collector},${kind==='Reminder'?pack(p.message,5000):null},${position?.net_due??0},
   ${tx.json(late.slice(0,200).map(r=>({reference:r.reference,balance:r.balance,days_overdue:r.days_overdue})))},${a.staff_id}) returning follow_up_id`);
}
async function settings(tx:any,a:any,p:any){
 if(p.action==='billing_account_add'){
  if(a.category_code!=='PARTNER')fail(403,'Only a Partner changes billing settings.');const label=text(p.label,100).trim();if(label.length<3)fail(400,'Name the account, for example "KCB current account" or "M-Pesa Paybill".');
  if((await tx`select 1 from erp_private.firm_receiving_accounts where firm_id=${uuid(p.firm_id)} and lower(btrim(label))=${label.toLowerCase()}`).length)fail(400,'This account is already on the list.');
  return one(await tx`insert into erp_private.firm_receiving_accounts(firm_id,label,created_by) values(${uuid(p.firm_id)},${label},${a.staff_id}) returning account_id`);
 }
 if(p.action==='billing_account_state'){if(a.category_code!=='PARTNER')fail(403,'Only a Partner changes billing settings.');return one(await tx`update erp_private.firm_receiving_accounts set is_active=${p.is_active===true||p.is_active==='true'} where account_id=${uuid(p.account_id)} returning account_id,is_active`);}
 const firms=await tx`select firm_id,firm_code,legal_name,invoice_prefix,invoice_numbering,payment_terms,payment_instructions,allow_invoice_reset_to_draft,manager_discount_limit_pct from erp_private.firms where deleted_at is null and is_active and erp_private.firm_allowed(firm_id) order by firm_code`,out=[];
 for(const f of firms)out.push({...f,due_days:await firmDueDays(tx,f.firm_id)});
 return {can_change:a.category_code==='PARTNER',firms:out,accounts:await tx`select account_id,firm_id,label,is_active from erp_private.firm_receiving_accounts order by is_active desc,label`};
}
