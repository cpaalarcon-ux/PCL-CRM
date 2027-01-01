import {fail,text,uuid,choice} from './validation.mjs';
import {grid} from './catch-up-actions.ts';
import {BLOCKS} from './month-matrix-rules.mjs';
import {ANNUAL_KINDS,completionRow} from './year-control-rules.mjs';
import {pinFormatOk} from './work-ready-rules.mjs';
import {closeTarget} from './year-close-rules.mjs';
import {closingAccountHint} from './ledger-rules.mjs';
import {ppeRegisterFor} from './ppe-actions.ts';
import {yearGates,openingDifference,CLAIMABLE,MIN_REASON} from './year-gate-rules.mjs';
import {notifyOutcome,notifyReviewers} from './review-queue.ts';
import {workbook} from './workbook-file.ts';
// Closing one financial year of a client. The six gates are worked out from the records each time; the database keeps the closing balances, checks that a different
// Manager or Partner approves, and locks the year. Nothing here posts a journal, files a return or changes a balance.
const ACTIONS=['ledger_year_gates_read','ledger_year_gates_submit','ledger_year_gates_review','ledger_year_gates_withdraw','ledger_year_reopen','ledger_opening_adjust'];
const day=(v:any)=>String(v instanceof Date?v.toISOString():v||'').slice(0,10);
const before=(d:string)=>new Date(Date.parse(d+'T00:00:00Z')-86400000).toISOString().slice(0,10),after=(d:string)=>new Date(Date.parse(d+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const today=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
const isLeader=(a:any)=>['PARTNER','MANAGER'].includes(a.category_code),canAsk=(a:any)=>isLeader(a)||a.category_code==='SUPERVISOR';
const closures=async(tx:any,period:string)=>await tx`select y.closure_id,y.version,y.status,y.gates,y.needs_partner,y.balances,y.note,y.prepared_by,y.prepared_at,y.reviewed_by,y.reviewed_at,y.review_note,y.reopened_at,y.reopen_reason,
  erp_private.reviewer_label(y.prepared_by) prepared_name,erp_private.reviewer_label(y.reviewed_by) reviewed_name,erp_private.reviewer_label(y.reopened_by) reopened_name from erp_private.ledger_year_closures y where y.period_id=${period} order by y.version desc`;
// The reasons a person gave for checks that do not apply. Anything else in the request is ignored.
function reasonsOf(p:any){
 const out:any={};if(p.reasons==null)return out;if(typeof p.reasons!=='object'||Array.isArray(p.reasons))fail(400,'Write a reason for each check that does not apply.');
 for(const k of CLAIMABLE){const v=text(p.reasons[k]??'',1000,false).trim();if(!v)continue;if(v.length<MIN_REASON)fail(400,`Say why this does not apply, and what shows it, in at least ${MIN_REASON} characters.`);out[k]=v;}
 return out;
}
// Reads the records once and returns a function, so that the same records can be judged with and without the reasons a person gives.
async function facts(tx:any,l:any,report:()=>Promise<any>){
 const cid=l.client_id,start=day(l.starts_on),end=day(l.ends_on),now=today(),ids=tx.array([cid]);
 const [c]=await tx`select kra_pin,legal_entity_type,entity_evidence,year_end_month,year_end_day,opening_balance_status from erp_private.clients where client_id=${cid}`;
 const [x]=await tx`select (select count(*)::int from erp_private.client_activities a where a.client_id=${cid} and a.effective_from<=${end}::date and coalesce(a.effective_to,'infinity'::date)>=${start}::date) activities,
  erp_private.client_letter_covers(${cid}::uuid,${end}::date) letter,
  (select array_agg(distinct o) from erp_private.client_tax_profiles v cross join lateral unnest(v.obligations) o where v.client_id=${cid} and v.status='Verified' and v.deleted_at is null and v.effective_from<=${end}::date and v.effective_to>=${start}::date) obligations,
  exists(select 1 from erp_private.client_tax_profiles v where v.client_id=${cid} and v.status='Verified' and v.deleted_at is null and v.effective_from<=${end}::date and v.effective_to>=${start}::date) profile,
  erp_private.client_holds_no_stock(${cid}::uuid,${end}::date) no_stock,
  (select r.status from erp_private.ledger_report_reviews r where r.period_id=${l.period_id} and r.report_kind='Year end' and r.as_of=${end}::date order by r.created_at desc limit 1) report`;
 // A year that does not follow the calendar takes its months from two calendar years.
 const years=[...new Set([start.slice(0,4),end.slice(0,4)])],inside=(m:string)=>m>=start.slice(0,7)&&m<=end.slice(0,7);let row:any=null,months:string[]=[],open=0;
 for(const y of years){
  const g=await grid(tx,y,y+'-01-01',y+'-12-31',now,[cid]),r=g.clients[0];months=months.concat(g.months.filter(inside));
  if(r)row={...(row||r),has_year:true,months:[...(row?.months||[]),...r.months.filter((m:any)=>inside(m.month))]};
  for(const i of await tx`select to_char(month,'YYYY-MM') m,open_items from erp_private.month_matrix(${Number(y)}::int,true) where client_id=${cid} and open_items<>'{}'::jsonb`)if(inside(i.m))open+=BLOCKS.reduce((s:number,k:string)=>s+Number(i.open_items[k]||0),0);
 }
 const journals=await tx`select kind,status from erp_private.ledger_journals where period_id=${l.period_id}`,of=(k:string)=>journals.find((j:any)=>j.kind===k);
 const cases=await tx`select distinct on(c.kind,c.starts_on,c.ends_on) c.kind,to_char(c.starts_on,'YYYY-MM') "month",c.ends_on::text,c.status from erp_private.tax_cases c join erp_private.projects p using(project_id) where p.client_id=${cid} and p.deleted_at is null and c.deleted_at is null
   and (c.kind in('VAT','PAYE') and c.starts_on between ${start}::date and ${end}::date or c.kind=any(${tx.array(ANNUAL_KINDS)}::text[]) and c.ends_on=${end}::date) order by c.kind,c.starts_on,c.ends_on,c.amendment_no desc`;
 const stock=await tx`select s.status from erp_private.stock_controls s join erp_private.projects p using(project_id) where p.client_id=${cid} and s.ends_on=${end}::date`;
 const cellsOf=(grid:any)=>completionRow({grid,months,opening:of('Opening')?.status||null,confirmed_none:c.opening_balance_status==='No opening balances',obligations:x.profile?x.obligations||[]:null,open_items:open,
  returns:cases.filter((k:any)=>!ANNUAL_KINDS.includes(k.kind)),holds_stock:!x.no_stock,stock:stock.map((s:any)=>s.status),annual:cases.find((k:any)=>ANNUAL_KINDS.includes(k.kind))?.status||null}).cells,recorded=cellsOf(row);
 // A month without journals is complete when it had nothing to record. A source that does not apply to this client counts as nothing here.
 const cellsWith=(reasons:any)=>{const off=['sales','purchases','payroll','bank'].filter(k=>recorded[k].kind==='na'||recorded[k].kind==='none'&&reasons[k]);
  return !row||!off.length?recorded:{...recorded,journals:cellsOf({...row,months:row.months.map((m:any)=>({...m,...Object.fromEntries(off.filter(k=>m[k].state==='Missing').map(k=>[k,{...m[k],state:'Nothing'}]))}))}).journals};};
 const r=await report(),ppe=(await ppeRegisterFor(tx,l,r.tb||[])).readiness;
 return (reasons:any)=>yearGates({identity:{pin:pinFormatOk(c.kra_pin),entity:!!c.legal_entity_type,evidence:String(c.entity_evidence||'').trim().length>=10,year_end:!!c.year_end_month&&!!c.year_end_day},activities:x.activities,tax_profile:x.profile,letter:x.letter,cells:cellsWith(reasons),issues:r.issues||[],ppe,report:x.report||null,
  ended:end<now,unposted:journals.filter((j:any)=>j.status!=='Posted').length,close_needed:!!closeTarget(l.entity_type),close_posted:of('Year close')?.status==='Posted',balanced:!(r.issues||[]).some((i:string)=>i.startsWith('The trial balance')),reasons});
}
// The approved closing of the year before this one, and how this year's posted or drafted opening compares with it.
async function carried(tx:any,l:any){
 const src=(await tx`select l.period_id,l.starts_on,l.ends_on,l.status,l.entity_type,y.closure_id,y.version,y.balances from erp_private.ledger_periods l left join erp_private.ledger_year_closures y on y.period_id=l.period_id and y.status='Approved' where l.client_id=${l.client_id} and l.ends_on=${before(day(l.starts_on))}::date`)[0];
 if(!src)return null;
 const journals=await tx`select journal_id,status,kind,source_snapshot->>'closure_id' closure_id from erp_private.ledger_journals where period_id=${l.period_id} and (kind='Opening' or kind='Adjustment' and source_snapshot->>'kind'='Opening adjustment')`,opening=journals.find((j:any)=>j.kind==='Opening')||null;
 const base={period_id:src.period_id,starts_on:day(src.starts_on),ends_on:day(src.ends_on),closed:!!src.closure_id,version:src.version||null,closure_id:src.closure_id||null,opening:opening?.status||null,waiting:journals.some((j:any)=>j.kind==='Adjustment'&&j.status!=='Posted')};
 if(!src.closure_id)return {...base,state:'Not closed',rows:[]};
 if(!opening)return {...base,state:'Not carried',rows:[]};
 const lines=await tx`select account_code,debit,credit from erp_private.ledger_lines where journal_id=any(${tx.array(journals.map((j:any)=>j.journal_id))}::uuid[]) and account_code is not null`,rows=openingDifference(src.balances,closingAccountHint(src.entity_type).code,lines);
 return {...base,state:rows.length?'Differs':'Agrees',rows};
}
export async function yearClosureAction(tx:any,a:any,l:any,p:any,ctx:{report:()=>Promise<any>,newJournal:any}):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Closing a financial year is for staff who prepare or review the accounts.');
 const end=day(l.ends_on);
 if(p.action==='ledger_year_gates_read'){
  const history=await closures(tx,l.period_id),live=history.find((c:any)=>['Submitted','Approved'].includes(c.status))||null;
  const judge:any=live?.status==='Approved'?null:await facts(tx,l,ctx.report),could=!!judge&&!live&&judge(Object.fromEntries(CLAIMABLE.map(k=>[k,'Assumed here only to see what a reason could close.']))).met;
  const g=live?.status==='Approved'?{gates:live.gates,open:0,met:true,needs_partner:live.needs_partner}:judge(live?claimed(live.gates):{});
  const next=(await tx`select * from erp_private.ledger_periods where client_id=${l.client_id} and starts_on=${after(end)}::date`)[0]||null,following=next?await carried(tx,next):null;
  const view=history.map(({balances,gates,...c}:any)=>({...c,mine:c.prepared_by===a.staff_id}));
  const out={period_id:l.period_id,starts_on:day(l.starts_on),ends_on:end,status:l.status,...g,closures:view,previous:await carried(tx,l),next:next?{period_id:next.period_id,project_id:next.project_id,starts_on:day(next.starts_on),ends_on:day(next.ends_on),opening:following}:null,
   can:{ask:canAsk(a)&&l.status==='Open'&&!live&&could,decide:isLeader(a)&&live?.status==='Submitted'&&live.prepared_by!==a.staff_id&&(!live.needs_partner||a.category_code==='PARTNER'),withdraw:live?.status==='Submitted'&&live.prepared_by===a.staff_id,reopen:a.category_code==='PARTNER'&&live?.status==='Approved'}};
  if(p.export!==true)return out;
  const [who]=await tx`select company_name from erp_private.clients where client_id=${l.client_id}`,names=new Map((await tx`select code,name from erp_private.account_catalog`).map((r:any)=>[r.code,r.name]));
  const bytes=await workbook([['Gates',['Gate','Check','State','Detail'],g.gates.flatMap((x:any)=>x.checks.map((c:any)=>[`${x.no}. ${x.label}`,c.label,({done:'Done',na:'Not needed',approve:'To approve',work:'To finish',none:'Nothing recorded'} as any)[c.kind],c.detail||'']))],
   ['Closing balances',['Account','Name','Debit','Credit'],live?Object.entries(live.balances).sort().map(([k,v]:any)=>[k,names.get(k)||'',v>0?v/100:0,v<0?-v/100:0]):[]],
   ['Approvals',['Version','Status','Asked by','Asked on','Note','Decided by','Decided on','Decision note','Reopened by','Reason'],history.map((c:any)=>[c.version,c.status,c.prepared_name||'',day(c.prepared_at),c.note,c.reviewed_name||'',day(c.reviewed_at),c.review_note||'',c.reopened_name||'',c.reopen_reason||''])]]);
  let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {base64:btoa(binary),filename:`Year closing - ${String(who.company_name).replace(/[^A-Za-z0-9 &-]/g,'')} - ${end}.xlsx`};
 }
 if(p.action==='ledger_year_gates_submit'){
  if(!canAsk(a))fail(403,'A Supervisor, Manager or Partner asks for a year to be closed.');
  const note=text(p.note||'',2000,false).trim();if(note.length<10)fail(400,'Say what you checked, in at least 10 characters.');
  const reasons=reasonsOf(p),g=(await facts(tx,l,ctx.report))(reasons);
  if(!g.met)fail(409,`${g.open} closing check${g.open===1?' is':'s are'} still open. Open the page again to see ${g.open===1?'it':'them'}.`);
  const [{id}]=await tx`select erp_private.ledger_year_close_submit(${l.period_id}::uuid,${tx.json(g.gates)}::jsonb,${note}) id`;
  await notifyReviewers(tx,l.client_id,'year closing to '+end,'review:year-close:'+id);
  return {ok:true,closure_id:id,status:'Submitted'};
 }
 if(p.action==='ledger_year_gates_withdraw'){await tx`select erp_private.ledger_year_close_withdraw(${uuid(p.closure_id)}::uuid)`;return {ok:true,status:'Withdrawn'};}
 if(p.action==='ledger_year_gates_review'){
  const status=choice(p.status,['Approved','Returned']),note=text(p.note||'',2000,false).trim(),c=(await closures(tx,l.period_id)).find((x:any)=>x.closure_id===uuid(p.closure_id));
  if(!c)fail(404,'This request is not available. Open the page again.');
  if(status==='Approved'){const g=(await facts(tx,l,ctx.report))(claimed(c.gates));if(!g.met)fail(409,'A closing check opened again after this was requested. Return it, so that it is finished first.');}
  await tx`select erp_private.ledger_year_close_review(${c.closure_id}::uuid,${status},${note})`;
  await notifyOutcome(tx,c.prepared_by,l.client_id,'year closing to '+end,status,note,'outcome:year-close:'+c.closure_id);
  return {ok:true,status};
 }
 if(p.action==='ledger_year_reopen'){await tx`select erp_private.ledger_year_reopen(${l.period_id}::uuid,${text(p.reason||'',2000,false).trim()})`;return {ok:true,status:'Open'};}
 // ledger_opening_adjust: this year's posted opening no longer agrees with the approved closing before it. A draft journal for the difference goes through the usual review.
 if(!isLeader(a))fail(403,'A Manager or Partner prepares an opening balance adjustment.');
 if(l.status!=='Open')fail(409,'This financial year is closed.');
 const c:any=await carried(tx,l);
 if(!c?.closed)fail(409,'Close the year before this one first.');
 if(c.opening!=='Posted')fail(409,'The opening balances are not posted yet. Carry them forward again instead of adjusting them.');
 if(c.waiting)fail(409,'An opening balance adjustment is already waiting in the entry register.');
 if(!c.rows.length)fail(409,'The opening balances already agree with the approved closing.');
 const reference=`OPEN-${day(l.starts_on).slice(0,4)}-ADJ-${c.version}`;
 const made=await ctx.newJournal(tx,a,l,'Adjustment',{journal_date:day(l.starts_on),reference,description:`Opening balances brought into agreement with the approved closing of the year to ${c.ends_on} (version ${c.version})`,evidence:`Approved closing version ${c.version} of the year to ${c.ends_on}`},
  c.rows.map((r:any)=>({account_code:r.account_code,source_name:'',debit:r.debit,credit:r.credit,description:'Change in the closing balance after the year was reopened',source_status:'Confirmed',source_reference:'Closing version '+c.version})),{kind:'Opening adjustment',closure_id:c.closure_id,source_period_id:c.period_id});
 return {ok:true,journal_id:made.journal_id,lines:c.rows.length};
}
const claimed=(gates:any)=>Object.fromEntries((gates||[]).flatMap((g:any)=>g.checks.filter((c:any)=>c.claimed).map((c:any)=>[c.key,c.reason])));
