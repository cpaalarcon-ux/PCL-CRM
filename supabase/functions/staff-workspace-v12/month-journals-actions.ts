import {fail,uuid,text} from './validation.mjs';
import {digest} from './improvement-actions.ts';
import {ledgerAction} from './ledger-actions.ts';
import {bankRegister} from './bank-accounts.ts';
import {stockRollsRead} from './stock-journal.ts';
import {loadCrosswalk,revenueAccount} from './sales-crosswalk.ts';
import {costJournal,assetCalculation,periodAssetCharge} from './ledger-rules.mjs';
import {MAX_ROWS,monthDays,bankPlans,bankJournalLines,chunkRows,groupReasons,tieOut,monthChanges,CHANGE_MIN,CHANGE_PERCENT} from './month-journal-rules.mjs';
import {monthPlans,planJournal,refreshPlan} from './month-adjust-actions.ts';
import {termsOf} from './month-adjust-rules.mjs';
import {journalCan,stageOfJournal,CAPS,MIN_NOTE} from './work-queue-rules.mjs';
// The journals of one month in one place. month_journals_read shows what Nexus can draft from the mapped and checked records and what is still missing,
// and it is the reviewer's pack: every journal of the month with its tie-out, and what changed since last month. Approving stays in work_queue_decide;
// month_journals_draft saves those drafts; month_journals_submit sends drafts for review. Sales, purchases, payroll, stock and depreciation go through the existing
// ledger actions, one savepoint each, so their rules are the same as before. Only the bank journals and the adjustments (month-adjust-actions.ts) are built here. Nothing is ever posted by these actions.
const ACTIONS=['month_journals_read','month_journals_draft','month_journals_submit'];
const COST=['Purchases','Expenditure','Non-eTIMS'];
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const leader=(a:any)=>['PARTNER','MANAGER'].includes(a.category_code);
// Must stay the same as sourceShape in ledger-actions.ts: submitting a draft checks its sources against this shape. A bank line never has VAT attribution.
const shape=(r:any)=>({row_id:r.row_id,revision:r.revision,dataset:r.dataset,normalized:r.normalized,account_code:r.account_code,route:r.route,review_details:r.review_details,decision:r.decision,source_revision:r.source_revision,deductible_percentage:r.deductible_percentage,income_treatment:r.income_treatment,reviewed_by:r.reviewed_by,vat_rate_key:r.vat_rate_key,...(r.input_attribution?{input_attribution:r.input_attribution,apportionment_ratio:r.apportionment_ratio==null?null:String(r.apportionment_ratio),...(r.apportionment_fraction!=null?{apportionment_fraction:r.apportionment_fraction}:{})}:{})});
async function attempt(tx:any,fn:(t:any)=>Promise<any>):Promise<{ok:boolean,out?:any,reason?:string}>{
 let out:any;
 try{await tx.savepoint(async(t:any)=>{out=await fn(t);});return {ok:true,out};}
 catch(e:any){if(!e?.status)console.error('Month journal failed',{code:e?.code||'INTERNAL',type:e?.name||'Error'});return {ok:false,reason:e?.status?String(e.message):'This journal could not be saved. Prepare it on its own from the client ledger.'};}
}
export async function monthJournalsAction(tx:any,a:any,p:any,storage:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Accounting staff prepare the month’s journals.');
 const month=/^\d{4}-(0[1-9]|1[0-2])$/.test(String(p.month||''))?String(p.month):fail(400,'Choose the month.');
 const project=(await tx`select j.project_id,j.client_id,j.project_name,c.company_name from erp_private.projects j join erp_private.clients c on c.client_id=j.client_id where j.project_id=${uuid(p.project_id)} and j.deleted_at is null and erp_private.project_allowed(j.project_id)`)[0];
 if(!project)fail(403,'This engagement is unavailable to your account.');
 if(p.action==='month_journals_read')return (await plan(tx,a,project,month,{})).view;
 // One person at a time per client ledger, the same lock the ledger actions take.
 await tx`select pg_advisory_xact_lock(hashtextextended(${project.project_id+':client-ledger'},0))`;
 return p.action==='month_journals_draft'?await draft(tx,a,p,project,month,storage):await submit(tx,a,p,project,month,storage);
}

// Source lines of the month. A purchase or sale recorded late belongs to the month it was recorded in, so it is not left behind in a month that is already closed.
async function sourceRows(tx:any,pid:string,datasets:string[],from:string,to:string){
 return await tx`select x.* from (select r.row_id,r.revision,r.dataset,r.normalized,r.account_code,r.route,r.review_details,r.narration,r.source_row,r.client_id,v.source_revision,v.decision,v.deductible_percentage,v.input_attribution,case when v.input_attribution='Mixed' then erp_private.vat_apportionment_ratio(r.project_id,b.period_start) end apportionment_ratio,case when v.input_attribution='Mixed' then erp_private.vat_apportionment_fraction(r.project_id,b.period_start) end apportionment_fraction,v.income_treatment,v.reviewed_by,v.vat_rate_key,b.period_start,b.bank_account_id,
   exists(select 1 from erp_private.ledger_sources s where s.source_kind='Workbook row' and s.source_key=r.row_id::text) claimed,
   erp_private.line_valuation_state(r.client_id,r.route,r.account_code,r.review_details,coalesce(nullif(r.normalized->>'date',''),b.period_start::text)::date) valuation,
   coalesce(nullif(r.normalized->>'date',''),b.period_start::text) at
  from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v using(row_id)
  where r.project_id=${pid} and b.archived_at is null and not r.is_split_parent and r.dataset=any(${tx.array(datasets)}::text[]) and b.period_start<=${to}::date) x
  where (case when x.dataset='Bank' then x.at else greatest(x.at,x.period_start::text) end) between ${from} and ${to} order by x.row_id limit 20001`;
}
const why=(e:any)=>{if(!e?.status)throw e;return String(e.message);};
// Purchases and sales lines that can be posted now, and the reasons the others cannot.
function split(rows:any[],l:any,test:(r:any)=>void){
 const ready:string[]=[],reasons:string[]=[];
 for(const r of rows){
  if(r.claimed)continue;
  if(day(r.at)<day(l.starts_on)||day(r.at)>day(l.ends_on)){reasons.push('Dated outside this financial year. Record it in the year it belongs to, or prepare an adjustment.');continue;}
  try{test(r);ready.push(r.row_id);}catch(e){reasons.push(why(e));}
 }
 return {ready,left:groupReasons(reasons),waiting:reasons.length};
}

async function plan(tx:any,a:any,project:any,month:string,confirm:Record<string,string>){
 const pid=project.project_id,cid=project.client_id,{start,end,from,to}=monthDays(month),base={project_id:pid,client_name:project.company_name,month};
 const l=(await tx`select * from erp_private.ledger_periods where project_id=${pid} and starts_on<=${start}::date and ends_on>=${end}::date order by starts_on desc limit 1`)[0];
 if(!l||l.status!=='Open')return {l:null,view:{ok:true,...base,open:false,why:l?'This financial year is closed, so no journal can be added.':'This client has no financial year in the ledger for this month. A Manager opens the year in the client ledger first.',groups:[],journals:[]}};
 const journals=await tx`select j.journal_id,j.kind,j.reference,j.status,j.revision,j.generated,j.source_snapshot,j.prepared_by,j.last_prepared_by,j.review_note,j.reversal_of,erp_private.is_junior_preparer(j.prepared_by) or erp_private.is_junior_preparer(j.last_prepared_by) junior,j.checked_by,
   (select coalesce(sum(x.debit),0)::float8 from erp_private.ledger_lines x where x.journal_id=j.journal_id) total,
   exists(select 1 from erp_private.ledger_journals r where r.reversal_of=j.journal_id and r.status='Posted') reversed
  from erp_private.ledger_journals j where j.period_id=${l.period_id} and j.kind not in ('Opening','Year close') and j.journal_date between ${start}::date and ${end}::date order by j.created_at`;
 const live=journals.filter((j:any)=>j.kind!=='Reversal'&&!j.reversed);
 const cost=await sourceRows(tx,pid,COST,start,end),salesRows=await sourceRows(tx,pid,['Sales'],start,end),bank=await sourceRows(tx,pid,['Bank'],from,to);
 if([cost,salesRows,bank].some((x:any[])=>x.length>20000))fail(400,'This month has more than 20,000 lines of one kind. Prepare its journals from the client ledger.');
 const groups:any[]=[],add=(g:any)=>groups.push({n:0,problems:[],notes:[],left:[],...g});
 // Sales: the monthly eTIMS summary when there is one, otherwise the confirmed invoice lines. Never both.
 const cross=await loadCrosswalk(tx),imports=await tx`select import_id,kind,status,source_type,coverage_mode,starts_on,ends_on,exists(select 1 from erp_private.ledger_sources s where s.source_kind='Period import' and (s.source_key=i.import_id::text or s.source_key like i.import_id::text||':%')) claimed
  from erp_private.period_imports i where project_id=${pid} and kind in ('Sales','Payroll') and status in ('Draft','Submitted','Returned','Confirmed') and starts_on<=${end}::date and ends_on>=${start}::date order by starts_on,created_at`;
 const summaries=imports.filter((i:any)=>i.kind==='Sales'&&i.source_type==='ETIMS'),otherSales=live.filter((j:any)=>j.kind==='Sales'&&j.source_snapshot?.kind!==(summaries.length?'Period import':'Workbook'));
 {
  const doubled=otherSales.length?[`Sales are already entered this month in ${otherSales.map((j:any)=>j.reference).join(', ')}. Entering them again would count them twice.`]:[];
  if(summaries.length){
   const open=summaries.filter((i:any)=>!i.claimed),full=open.filter((i:any)=>!['WEEKLY','MONTH_TO_DATE'].includes(i.coverage_mode)),ready=full.filter((i:any)=>['Submitted','Confirmed'].includes(i.status));
   const problems=[...doubled];
   if(open.length&&!ready.length&&!summaries.some((i:any)=>i.claimed))problems.push(full.length?'Submit the monthly sales summary first.':'Only weekly or month-to-date sales are recorded. Submit the sales summary for the whole month.');
   const wide=ready.filter((i:any)=>day(i.starts_on)<start||day(i.ends_on)>end);
   add({key:'sales',label:'Sales, from the eTIMS summary',n:ready.length,ids:ready.map((i:any)=>i.import_id),source:'import',problems,notes:[...(wide.length?['This summary covers more than one month. One journal is drafted for each month in it.']:[]),...(ready.some((i:any)=>i.status==='Submitted')?['The summary is confirmed when its journal is approved.']:[]),...(salesRows.length?['Single invoice lines are also recorded. The summary is used, so they are not entered again.']:[])]});
  }else if(salesRows.length){
   const s=split(salesRows,l,r=>{if(r.source_revision!==r.revision||r.decision!=='Confirmed')fail(400,'Sales invoice not confirmed by a reviewer yet.');if(!revenueAccount(cross,{rate_key:r.vat_rate_key},day(r.at)))fail(400,'Sales category or VAT treatment not confirmed.');});
   add({key:'sales',label:'Sales, from the invoice lines',n:s.ready.length,ids:s.ready,source:'rows',problems:s.ready.length?doubled:[],left:s.left,waiting:s.waiting});
  }
 }
 // Purchases, expenses and assets bought, for the lines whose mapping, VAT and income tax treatment are confirmed.
 if(cost.length){const s=split(cost,l,r=>{if(r.valuation)fail(400,r.valuation==='Valuation pending'?'Valuation pending: a Manager sets the client’s stock method first.':'The account does not fit the client’s stock method. Map the line again.');costJournal(r);});add({key:'purchases',label:'Purchases and expenses',n:s.ready.length,ids:s.ready,left:s.left,waiting:s.waiting});}
 {
  const pay=imports.filter((i:any)=>i.kind==='Payroll'&&day(i.ends_on)>=start&&day(i.ends_on)<=end);
  if(pay.length){const ready=pay.filter((i:any)=>!i.claimed&&['Submitted','Confirmed'].includes(i.status)),other=live.filter((j:any)=>j.kind==='Payroll'&&j.source_snapshot?.kind!=='Period import');
   add({key:'payroll',label:'Payroll',n:ready.length,ids:ready.map((i:any)=>i.import_id),problems:[...(ready.length&&other.length?[`Payroll is already entered this month in ${other.map((j:any)=>j.reference).join(', ')}.`]:[]),...(pay.some((i:any)=>['Draft','Returned'].includes(i.status))?['Submit the payroll summary first.']:[])]});}
 }
 {
  const rolls=(await stockRollsRead(tx,l)).rolls.filter((r:any)=>r.ends_on>=start&&r.ends_on<=end);
  if(rolls.length){const ready=rolls.filter((r:any)=>r.can_propose);add({key:'stock',label:'Closing stock',n:ready.length,ids:ready.map((r:any)=>r.control_id),notes:rolls.filter((r:any)=>!r.can_propose&&!r.journal_id&&r.note).map((r:any)=>`${r.stock_class}: ${r.note}`)});}
 }
 {
  const assets=await tx`select x.*,exists(select 1 from erp_private.ledger_asset_charges g where g.asset_id=x.asset_id and g.starts_on<=${end}::date and g.ends_on>=${start}::date) covered from erp_private.ledger_assets x where x.period_id=${l.period_id} and x.first_use_date<=${end}::date order by x.asset_name,x.asset_id`;
  if(assets.length){const ready:string[]=[],reasons:string[]=[];
   for(const x of assets){if(x.covered)continue;
    if(!['Submitted','Approved'].includes(x.status)){reasons.push('Asset classification not submitted yet.');continue;}
    const r=periodAssetCharge(assetCalculation(x,x.rate_snapshot,l.starts_on,l.ends_on),x,l.starts_on,l.ends_on,start,end);
    if(r.issues.length||r.book_period==null)reasons.push(r.issues[0]||'Asset calculation is not complete.');else if(Number(r.book_period)>0)ready.push(x.asset_id);}
   add({key:'depreciation',label:'Depreciation',n:ready.length,ids:ready,left:groupReasons(reasons),waiting:reasons.length});}
 }
 // Bank: one journal per bank account.
 const banks=(await bankRegister(tx,cid)).filter((b:any)=>b.gl_code);
 const entered=await tx`select distinct x.account_code,j.reference from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) where j.period_id=${l.period_id} and j.journal_date between ${start}::date and ${end}::date and j.kind not in ('Opening','Year close') and x.debit+x.credit>0 and x.account_code=any(${tx.array(banks.map((b:any)=>String(b.gl_code)))}::text[])
   and coalesce(j.source_snapshot->>'journal','')<>'Bank' and not (coalesce(j.source_snapshot->>'kind','')='KRA payments' and not exists(select 1 from erp_private.kra_payment_records k where k.journal_id=j.journal_id and not exists(select 1 from erp_private.kra_payment_records m where m.line_id=k.line_id and m.kind='Bank line' and m.withdrawn_at is null))) and not exists(select 1 from erp_private.ledger_journals r where r.reversal_of=j.journal_id and r.status='Posted') and not exists(select 1 from erp_private.ledger_journals o where o.journal_id=j.reversal_of and j.status='Posted') order by j.reference`;
 // A KRA payment entered from the client's KRA ledger and the bank line that pays it are one payment. Lines that look like one wait until staff say so; a journal whose payments are all matched is no longer another entry.
 const kra=bank.length?await tx`select distinct s.bank_row_id,s.paid_on::text paid_on,s.amount::float8 amount,j.reference from erp_private.kra_payment_suspects(${cid}::uuid,${tx.array(bank.map((r:any)=>r.row_id))}::uuid[]) s join erp_private.ledger_journals j on j.journal_id=s.journal_id`:[];
 const plans=bankPlans({kra,rows:bank,banks,month,entered,salesAccounts:cross.map((x:any)=>x.revenue_account),purchaseAccounts:cost.map((r:any)=>r.account_code).filter(Boolean),confirmed:Object.keys(confirm)});
 for(const b of plans)add({...b,label:'Bank: '+b.label,n:b.state==='Ready'?b.rows.length:0,lines:b.lines,ids:b.rows,rows:undefined});
 // Adjustments: one journal for each plan, and the reversal of last month's.
 const adjust=await monthPlans(tx,project,month);
 if(adjust.entries.length){
  const ready=adjust.entries.filter((e:any)=>e.state==='Ready'),wait=adjust.entries.filter((e:any)=>e.state==='Waiting');
  add({key:'adjustments',label:'Adjustments and reversals',n:ready.length,ids:ready,left:wait.length?[{n:wait.length,reason:'The entry of last month is not posted yet, so it cannot be reversed.'}]:[],waiting:wait.length,state:ready.length?'Ready':wait.length?'Blocked':'Drafted'});
 }
 for(const g of groups)if(!g.state)g.state=g.n&&!g.problems.length?'Ready':g.problems.length||g.waiting?'Blocked':live.some((j:any)=>j.kind===({sales:'Sales',purchases:'Purchases',payroll:'Payroll',stock:'Stock',depreciation:'Depreciation'} as any)[g.key])?'Drafted':'Nothing to draft';
 // A draft whose mapping or review changed after it was made is refreshed, not made again.
 const wb=live.filter((j:any)=>['Draft','Returned'].includes(j.status)&&j.source_snapshot?.kind==='Workbook'),stale=new Set<string>();
 for(const j of wb)if(await digest((await rowsById(tx,pid,j.source_snapshot.rows.map((r:any)=>r.row_id))).map(shape))!==j.source_snapshot.digest)stale.add(j.journal_id);
 for(const j of live.filter((x:any)=>['Draft','Returned'].includes(x.status)&&x.source_snapshot?.kind==='Adjustment plan'&&x.source_snapshot.part==='entry')){const now=adjust.plans.find((x:any)=>x.plan_id===j.source_snapshot.plan_id);if(now&&termsOf(now,month)!==j.source_snapshot.terms)stale.add(j.journal_id);}
 const mine=(j:any)=>j.prepared_by===a.staff_id||leader(a),pack=await reviewPack(tx,pid,start,end,journals),risks=await tx`select risk_key as key,kind,detail,reason,given_by from erp_private.month_risk_list(${pid}::uuid,${start}::date)`;
 return {l,groups,plans,banks,bank,journals,stale,adjust,view:{ok:true,...base,open:true,period_id:l.period_id,groups:groups.map(({ids:_ids,source:_source,...g})=>g),
  journals:journals.map((j:any)=>({journal_id:j.journal_id,kind:j.source_snapshot?.journal==='Bank'?'Bank':j.kind,reference:j.reference,status:j.status,checked:!!j.checked_by,junior:!!j.junior,revision:String(j.revision),total:j.total,reversed:j.reversed,stage:stageOfJournal(j,a.staff_id),can:stale.has(j.journal_id)?journalCan(a.category_code,a.staff_id,j).filter((d:string)=>d==='return'):journalCan(a.category_code,a.staff_id,j),tie:pack.ties.get(j.journal_id)||null,stale:stale.has(j.journal_id),can_submit:['Draft','Returned'].includes(j.status)&&mine(j)})),
  changes:pack.changes,change_rule:{min:CHANGE_MIN,percent:CHANGE_PERCENT},caps:CAPS,min_note:MIN_NOTE,risks,can_answer:leader(a)}};
}
// What the reviewer compares: each journal against its records, and the month's income and expenses against the month before. Drafts are included, because this is read before posting.
async function reviewPack(tx:any,pid:string,start:string,end:string,journals:any[]){
 const ids=tx.array(journals.map((j:any)=>j.journal_id)),imports=[...new Set(journals.filter((j:any)=>j.kind==='Sales'&&j.source_snapshot?.kind==='Period import').map((j:any)=>j.source_snapshot.import_id))];
 const sums=await tx`select x.journal_id,x.account_code,sum(x.debit-x.credit)::float8 net from erp_private.ledger_lines x where x.journal_id=any(${ids}::uuid[]) and x.account_code is not null group by x.journal_id,x.account_code`;
 const charges=await tx`select journal_id,sum(book_charge)::float8 charge from erp_private.ledger_asset_charges where journal_id=any(${ids}::uuid[]) group by journal_id`;
 const summaries=await tx`select import_id,starts_on,payload from erp_private.period_imports where import_id=any(${tx.array(imports)}::uuid[])`;
 const by=await tx`select x.account_code,c.name,coalesce(sum(x.debit-x.credit) filter(where j.journal_date>=${start}::date),0)::float8 now,coalesce(sum(x.debit-x.credit) filter(where j.journal_date<${start}::date),0)::float8 before
  from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) join erp_private.account_catalog c on c.code=x.account_code
  where j.project_id=${pid} and j.kind not in ('Opening','Year close') and j.journal_date>=(${start}::date-interval '1 month')::date and j.journal_date<=${end}::date and x.account_code>='40000' group by x.account_code,c.name`;
 const ties=new Map<string,any>(),col=(k:string)=>Object.fromEntries(by.map((r:any)=>[r.account_code,r[k]]));
 for(const j of journals){
  const net=Object.fromEntries(sums.filter((x:any)=>x.journal_id===j.journal_id).map((x:any)=>[x.account_code,x.net])),i=summaries.find((x:any)=>x.import_id===j.source_snapshot?.import_id),month=j.source_snapshot?.month;
  const summaryGross=j.kind==='Sales'&&i?(i.payload?.groups||[]).filter((g:any)=>(g.month||day(i.starts_on).slice(0,7))===month).reduce((n:number,g:any)=>n+Number(g.net||0)+Number(g.vat||0),0):null;
  ties.set(j.journal_id,j.kind==='Reversal'?null:tieOut({kind:j.kind,snapshot:j.source_snapshot||{},net,total:j.total,summaryGross,charge:charges.find((c:any)=>c.journal_id===j.journal_id)?.charge??null}));
 }
 return {ties,changes:monthChanges(col('now'),col('before'),col('name')).slice(0,20)};
}
async function rowsById(tx:any,pid:string,ids:string[]){
 return await tx`select r.*,v.source_revision,v.decision,v.deductible_percentage,v.input_attribution,case when v.input_attribution='Mixed' then erp_private.vat_apportionment_ratio(r.project_id,b.period_start) end apportionment_ratio,case when v.input_attribution='Mixed' then erp_private.vat_apportionment_fraction(r.project_id,b.period_start) end apportionment_fraction,v.income_treatment,v.reviewed_by,v.vat_rate_key,b.period_start,b.bank_account_id from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v using(row_id)
  where r.project_id=${pid} and b.archived_at is null and r.row_id=any(${tx.array(ids)}::uuid[]) and not r.is_split_parent order by r.row_id`;
}

async function draft(tx:any,a:any,p:any,project:any,month:string,storage:any){
 const confirm:Record<string,string>={};
 for(const c of Array.isArray(p.confirm_banks)?p.confirm_banks.slice(0,20):[]){const reason=text(c?.reason||'',500,false).trim();if(reason.length<10)fail(400,'Say why the other bank entries are not the same payments, in at least 10 characters.');confirm[uuid(c.bank_account_id)]=reason;}
 const s:any=await plan(tx,a,project,month,confirm);if(!s.l)fail(400,s.view.why);
 const only=Array.isArray(p.keys)?new Set(p.keys.map(String)):null,todo=s.groups.filter((g:any)=>g.state==='Ready'&&(!only||only.has(g.key)));
 const {end,start}=monthDays(month),base={project_id:project.project_id,period_id:s.l.period_id},made:any[]=[],skipped:any[]=[];
 const taken=new Set((await tx`select reference from erp_private.ledger_journals where period_id=${s.l.period_id}`).map((r:any)=>r.reference));
 const next=(ref:string)=>{let r=ref;for(let n=2;taken.has(r);n++)r=ref+'-'+n;taken.add(r);return r;};
 const run=async(g:any,fn:(t:any)=>Promise<any>)=>{const r=await attempt(tx,fn);if(!r.ok)skipped.push({key:g.key,label:g.label,reason:r.reason});return r.ok?r.out:null;};
 const keep=(g:any,out:any)=>{for(const id of out?.journal_ids||(out?[out.journal_id]:[]))made.push({key:g.key,label:g.label,journal_id:id});};
 const ledger=(t:any,q:any)=>ledgerAction(t,a,{...base,...q},storage);
 for(const g of todo){
  if(g.key==='sales'&&g.source==='import'||g.key==='payroll')for(const id of g.ids)keep(g,await run(g,t=>ledger(t,{action:'ledger_period_import_create',import_id:id})));
  else if(g.key==='sales'||g.key==='purchases'){
   const sales=g.key==='sales',code=sales?'SALES':'PUR';
   for(let i=0;i<g.ids.length;i+=MAX_ROWS){const ids=g.ids.slice(i,i+MAX_ROWS);
    keep(g,await run(g,t=>ledger(t,{action:'ledger_generate_sources',kind:sales?'Sales':'Purchases',row_ids:ids,reference:next(`${code}-${month}`),journal_date:end,description:`${sales?'Sales':'Purchases and expenses'} ${month}: ${ids.length} lines, drafted by Nexus from the reviewed records`,evidence:`${ids.length} reviewed ${sales?'sales':'purchase'} lines recorded for ${month}`})));}
  }
  else if(g.key==='stock')for(const id of g.ids)keep(g,await run(g,t=>ledger(t,{action:'ledger_stock_propose',control_id:id})));
  else if(g.key==='depreciation')for(const id of g.ids)keep(g,await run(g,t=>ledger(t,{action:'ledger_depreciation_create',asset_id:id,starts_on:start,ends_on:end,reference:next(`DEP-${month}-${String(id).slice(0,4).toUpperCase()}`),description:`Depreciation ${month}`,evidence:`Fixed asset register, asset ${id}`})));
  else if(g.key==='adjustments')for(const e of g.ids)keep(g,await run({...g,label:`${g.label}: ${e.plan.title}`},t=>planJournal(t,a,s.l,project,month,e,next(`${e.part==='reversal'?'REV':'ADJ'}-${month}-${e.plan.plan_id.slice(0,4).toUpperCase()}`))));
  else for(const ids of chunkRows(g.ids,s.bank,g.bank_account_id))keep(g,await run(g,t=>bankJournal(t,a,s,project,month,g,ids,next(`BANK-${month}-${g.gl_code}`),confirm[g.bank_account_id])));
 }
 // Drafts made earlier whose records changed since.
 let refreshed=0;
 for(const j of s.journals.filter((x:any)=>s.stale.has(x.journal_id)&&(x.prepared_by===a.staff_id||leader(a)))){
  const g={key:'refresh',label:j.reference};
  if(await run(g,t=>j.source_snapshot.kind==='Adjustment plan'?refreshPlan(t,a,s,project,month,j):j.source_snapshot.journal==='Bank'?refreshBank(t,a,s,project,j):ledger(t,{action:'ledger_journal_refresh',journal_id:j.journal_id,revision:String(j.revision)})))refreshed++;
 }
 return {made:made.length,refreshed,skipped,...(await plan(tx,a,project,month,{})).view};
}

export async function oneActivity(tx:any,clientId:string,date:string){
 const acts=await tx`select activity_id from erp_private.client_activities where client_id=${clientId} and effective_from<=${date}::date and (effective_to is null or effective_to>=${date}::date)`;
 return acts.length===1?acts[0].activity_id:null;
}
async function bankLines(tx:any,s:any,project:any,date:string,rows:any[],bank:any){
 const glOf=new Map(s.banks.map((b:any)=>[b.bank_account_id,String(b.gl_code)])),lines=bankJournalLines(rows,bank,glOf);
 // Income and expense lines carry the client's business activity; when only one covers the date it is used, as in every other journal.
 const one=await oneActivity(tx,project.client_id,date);
 return lines.map((x:any,i:number)=>({...x,line_no:i+1,activity_id:x.account_code>='40000'?x.activity_id||one:null}));
}
export const writeLines=(tx:any,id:string,pid:string,lines:any[])=>tx`insert into erp_private.ledger_lines(journal_id,project_id,line_no,account_code,description,debit,credit,source_status,source_reference,activity_id)
 select ${id}::uuid,${pid}::uuid,x.line_no,x.account_code,x.description,x.debit,x.credit,x.source_status,x.source_reference,x.activity_id from jsonb_to_recordset(${tx.json(lines)}::jsonb) x(line_no integer,account_code text,description text,debit numeric,credit numeric,source_status text,source_reference text,activity_id uuid)
 on conflict(journal_id,line_no) do update set account_code=excluded.account_code,description=excluded.description,debit=excluded.debit,credit=excluded.credit,source_status=excluded.source_status,source_reference=excluded.source_reference,activity_id=excluded.activity_id`;
const snapshotOf=async(rows:any[],bank:any,month:string,confirmed?:string)=>({kind:'Workbook',journal:'Bank',bank_account_id:bank.bank_account_id,gl_code:String(bank.gl_code),month,...(confirmed?{other_entries_confirmed:confirmed}:{}),rows:rows.map(shape),digest:await digest(rows.map(shape))});
async function bankJournal(tx:any,a:any,s:any,project:any,month:string,g:any,ids:string[],reference:string,confirmed?:string){
 const bank=s.banks.find((b:any)=>b.bank_account_id===g.bank_account_id),rows=await rowsById(tx,project.project_id,ids),{end}=monthDays(month),label=g.label.replace(/^Bank: /,'');
 if(rows.length!==ids.length)fail(409,'A statement changed while the journal was prepared. Try again.');
 const n=rows.filter((r:any)=>r.bank_account_id===bank.bank_account_id).length;
 const j=(await tx`insert into erp_private.ledger_journals(period_id,project_id,kind,journal_date,reference,description,evidence,source_snapshot,generated,prepared_by,last_prepared_by)
  values(${s.l.period_id},${project.project_id},'Adjustment',${end}::date,${reference},${`Bank receipts and payments ${month}, ${label}: ${n} statement lines, drafted by Nexus from the mapped statement`.slice(0,2000)},${`Bank statement of ${label} for ${month}, ${n} mapped lines${confirmed?'. Other entries on this bank checked: '+confirmed:''}`.slice(0,5000)},${tx.json(await snapshotOf(rows,bank,month,confirmed))}::jsonb,true,${a.staff_id},${a.staff_id}) returning journal_id`)[0];
 await writeLines(tx,j.journal_id,project.project_id,await bankLines(tx,s,project,end,rows,bank));
 await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id,source_revision) select 'Workbook row',r.row_id::text,${j.journal_id}::uuid,r.project_id,r.revision from erp_private.workbook_rows r where r.row_id=any(${tx.array(ids)}::uuid[])`;
 return {journal_id:j.journal_id};
}
async function refreshBank(tx:any,a:any,s:any,project:any,j:any){
 const bank=s.banks.find((b:any)=>b.bank_account_id===j.source_snapshot.bank_account_id),rows=await rowsById(tx,project.project_id,j.source_snapshot.rows.map((r:any)=>r.row_id));
 if(!bank||rows.length!==j.source_snapshot.rows.length)fail(409,'A statement in this journal was archived. Import it again and prepare the bank journal from the client ledger.');
 // The same rules as a new draft, on this journal's own lines.
 const again=bankPlans({rows:rows.map((r:any)=>({...r,claimed:false})),banks:s.banks,month:j.source_snapshot.month}).find((x:any)=>x.bank_account_id===bank.bank_account_id);
 if(!again||again.state!=='Ready')fail(400,again?.problems.join(' ')||'The lines of this journal can no longer be entered.');
 const lines=await bankLines(tx,s,project,monthDays(j.source_snapshot.month).end,rows,bank);
 await writeLines(tx,j.journal_id,project.project_id,lines);
 await tx`update erp_private.ledger_lines set debit=0,credit=0,activity_id=null,description='Unused draft line retained in audit history' where journal_id=${j.journal_id} and line_no>${lines.length}`;
 await tx`update erp_private.ledger_journals set source_snapshot=${tx.json(await snapshotOf(rows,bank,j.source_snapshot.month,j.source_snapshot.other_entries_confirmed))}::jsonb,last_prepared_by=${a.staff_id},status='Draft' where journal_id=${j.journal_id}`;
 return {journal_id:j.journal_id};
}

// Sends the chosen drafts for review. Each goes through the ordinary submit, so its balance, accounts and sources are checked again; one that fails is named and the others go.
async function submit(tx:any,a:any,p:any,project:any,month:string,storage:any){
 const list=(Array.isArray(p.journals)?p.journals:[]).map((j:any)=>({journal_id:uuid(j?.journal_id),revision:String(j?.revision||'')}));
 if(!list.length||list.length>100)fail(400,'Choose between 1 and 100 drafts to submit.');
 const s:any=await plan(tx,a,project,month,{});if(!s.l)fail(400,s.view.why);
 let sent=0;const skipped:any[]=[];
 for(const x of list){
  const j=s.journals.find((k:any)=>k.journal_id===x.journal_id);if(!j)fail(403,'This journal does not belong to this month.');
  if(s.stale.has(j.journal_id)&&j.source_snapshot?.kind==='Adjustment plan'){skipped.push({key:'submit',label:j.reference,reason:'The adjustment changed after this was drafted. Press Draft the journals first.'});continue;}
  const r=await attempt(tx,t=>ledgerAction(t,a,{action:'ledger_journal_submit',project_id:project.project_id,period_id:s.l.period_id,...x},storage));
  if(r.ok)sent++;else skipped.push({key:'submit',label:j.reference,reason:r.reason});
 }
 return {sent,skipped,...(await plan(tx,a,project,month,{})).view};
}
