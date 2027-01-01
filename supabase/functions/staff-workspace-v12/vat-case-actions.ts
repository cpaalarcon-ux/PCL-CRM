import {workList} from './work-list-rules.mjs';
import {fail,text,uuid,choice,date} from './validation.mjs';
import {workbook} from './workbook-file.ts';
import {caseState,clientOf,reconcile,settledFor} from './vat-recon-actions.ts';
import {CLOSED,EVIDENCE,OPEN,amendmentComparison,canAmend,caseKey,proposalFor,treatmentsFor} from './vat-case-rules.mjs';
// Post-filing VAT reconciliation, part 2: the cases, their approvals, the reserved claims and the register of amended returns. Every decision takes the client's lock, works the
// differences out again from the records on file, and stops when they changed. The figures always come from there, never from the browser. Writes go only through the functions of
// 20270221100000_vat_reconciliation_cases.sql, which check who may act. Nothing here files a return or posts a journal.
const ACTIONS=['vat_case_sync','vat_case_queue','vat_case_read','vat_case_save','vat_case_decide','vat_case_approve','vat_evidence_add','vat_amendment_prepare','vat_amendment_save','vat_amendment_decide','vat_amendment_approve','vat_recon_pack'];

const MOVED='The figures changed since this was opened, so nothing was decided. Look at the case again.';
const one=(r:any[],what='This is unavailable to your account.')=>r[0]||fail(403,what);
const enter=(tx:any,client:string,checker=false)=>tx`select (erp_private.vat_recon_enter(${client}::uuid,${checker})).staff_id`;
const yearOf=(month:string)=>Number(month.slice(0,4));
async function sync(tx:any,client:any,year:number){
 await enter(tx,client.client_id);
 const x=await reconcile(tx,client,year),before=await caseState(tx,client.client_id,x);
 if(!before.behind)return {x,state:before,done:{opened:0,reopened:0,closed:0}};
 const [r]=await tx`select erp_private.vat_cases_sync(${client.client_id}::uuid,${tx.json(before.rows)}::jsonb,${tx.json(settledFor(x,before.cases))}::jsonb) done`;
 return {x,state:await caseState(tx,client.client_id,x),done:r.done};
}
const caseOf=async(tx:any,id:any)=>one(await tx`select c.*,to_char(c.period_month,'YYYY-MM') as month from erp_private.vat_recon_cases c where c.case_id=${uuid(id)}`);
// The case with the difference as it stands now. changed: the update moved the case on, so the person has to look again.
async function live(tx:any,id:any){
 const c=await caseOf(tx,id),client=await clientOf(tx,c.client_id),{x,state}=await sync(tx,client,yearOf(c.finding.month)),now=await caseOf(tx,id);
 return {c:now,client,x,changed:now.status!==c.status||now.facts!==c.facts,f:state.open.find((f:any)=>caseKey(f)===c.case_key)||null};
}
async function amendmentOf(tx:any,id:any){
 const m=one(await tx`select *,to_char(period_month,'YYYY-MM') as month from erp_private.vat_amendments where amendment_id=${uuid(id)}`),client=await clientOf(tx,m.client_id),
  cases=await tx`select case_id,case_key,finding,facts from erp_private.vat_recon_cases where amendment_id=${m.amendment_id}`;
 const years=[...new Set([yearOf(m.month),...cases.map((c:any)=>yearOf(c.finding.month))])] as number[],findings:any[]=[];let effective:any=null;
 for(const y of years){const {x,state}=await sync(tx,client,y);findings.push(...state.open);if(y===yearOf(m.month))effective=x.effective;}
 const now=(await tx`select status from erp_private.vat_amendments where amendment_id=${m.amendment_id}`)[0].status;
 return {m,client,cases,findings,effective,changed:now!==m.status};
}
const base64=(bytes:Uint8Array)=>{let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s);};

export async function vatCaseAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(['INTERN','ADMIN'].includes(a.category_code))fail(403,'VAT reconciliation is handled by staff with client access.');
 const note=text(p.note||'',2000,false);
 if(p.action==='vat_case_queue'){
  // One read gives the count of every view; each keeps the meaning it had.
  const names={mine:'Mine',all:'All open',to_check:'To check',agent:'For the tax agent',evidence:'Waiting for evidence',approved:'Approved, not filed'} as Record<string,string>,
   // A page opened before an update still sends the name of the view instead of its code.
   q=workList('vat_cases',{...p,view:Object.keys(names).find(k=>names[k]===p.view)||p.view},'mine',50),view=names[q.view],page=q.out?0:Math.max(0,Math.min(1000,Number.isInteger(p.page)?p.page:0)),size=q.size,
   groups=({'Mine':[...OPEN],'To check':['Ready for approval'],'For the tax agent':['Waiting for tax agent'],'Waiting for evidence':['Awaiting evidence'],'Approved, not filed':['Approved','Submitted'],'All open':[...OPEN,'Ready for approval','Waiting for tax agent','Approved','Submitted']} as any),statuses=groups[view];
  const rows=await tx`select c.case_id,c.client_id,cl.company_name,to_char(c.period_month,'YYYY-MM') as month,c.finding->>'month' finding_month,c.rule,c.title,c.severity,c.status,c.amount::float8,c.treatment,c.checkpoint_on::text,c.limit_on::text,c.finding->>'invoice' invoice,c.finding->>'party' party,erp_private.staff_name(c.owner_staff_id) owner_name,count(*) over()::int total
   from erp_private.vat_recon_cases c join erp_private.clients cl using(client_id) where c.status=any(${tx.array(statuses)}::text[]) and c.amendment_id is null and (${view!=='Mine'} or c.owner_staff_id=${a.staff_id}) and cl.deleted_at is null
   order by case when ${q.sort}='amount' then c.amount end desc nulls last,case when ${q.sort}='client' then lower(cl.company_name) end,c.checkpoint_on nulls last,(c.severity='High') desc,cl.company_name,c.case_key limit ${size} offset ${page*size}`;
  if(q.out){const {workListFile}=await import('./work-list-export.ts');return {file:await workListFile(tx,a,'vat_cases',rows.map((r:any)=>({...r,finding_month:r.finding_month||r.month})),['View: '+view])};}
  const held=await tx`select c.status,count(*)::int n,count(*) filter(where c.owner_staff_id=${a.staff_id})::int mine from erp_private.vat_recon_cases c join erp_private.clients cl using(client_id) where c.amendment_id is null and cl.deleted_at is null group by 1`,
   counts=Object.fromEntries(Object.entries(names).map(([k,name])=>[k,held.filter((h:any)=>groups[name].includes(h.status)).reduce((n:number,h:any)=>n+(k==='mine'?h.mine:h.n),0)]));
  const amendments=await tx`select m.amendment_id,m.client_id,cl.company_name,to_char(m.period_month,'YYYY-MM') as month,m.status,m.extra_vat::float8,erp_private.staff_name(m.prepared_by) prepared_by_name from erp_private.vat_amendments m join erp_private.clients cl using(client_id)
   where cl.deleted_at is null and m.status=any(${tx.array(view==='To check'?['Ready for approval']:view==='For the tax agent'?['Waiting for tax agent']:view==='Approved, not filed'?['Approved','Submitted','Accepted']:view==='All open'?['Ready for approval','Waiting for tax agent','Approved','Submitted','Accepted']:['-'])}::text[]) order by m.prepared_at limit 100`;
  return {ok:true,view:q.view,sort:q.sort,counts,page,page_size:size,total:rows[0]?.total||0,rows:rows.map(({total:_t,...r}:any)=>r),amendments};
 }
 if(p.action==='vat_case_sync'){
  const client=await clientOf(tx,p.client_id),year=Number(p.year);if(!Number.isInteger(year)||year<2020||year>2100)fail(400,'Choose the year.');
  return {ok:true,...(await sync(tx,client,year)).done};
 }
 if(p.action==='vat_case_read'){
  const c=await caseOf(tx,p.case_id),id=c.case_id,client=await clientOf(tx,c.client_id);
  const events=await tx`select e.event,e.status,e.note,e.happened_at,coalesce(erp_private.staff_name(e.actor_id),'Nexus') who from erp_private.vat_recon_events e where e.case_id=${id} order by e.event_id desc limit 200`;
  const evidence=await tx`select e.kind,e.reference,e.added_at,erp_private.staff_name(e.added_by) who,d.file_name from erp_private.vat_recon_evidence e left join erp_private.documents d on d.document_id=e.document_id where e.case_id=${id} order by e.added_at`;
  const [reservation]=await tx`select amount::float8,to_char(target_month,'YYYY-MM') target_month,status from erp_private.vat_claim_reservations where case_id=${id} order by reserved_at desc limit 1`;
  const [agent]=await tx`select erp_private.tax_rules_approver_for('VAT') ok`,names=await tx`select erp_private.staff_name(${c.owner_staff_id}::uuid) owner_name,erp_private.staff_name(${c.proposed_by}::uuid) proposed_by_name,erp_private.staff_name(${c.checked_by}::uuid) checked_by_name,erp_private.staff_name(${c.agent_by}::uuid) agent_by_name`;
  const open=OPEN.includes(c.status),reviewer=a.category_code!=='ASSISTANT',mine=c.proposed_by===a.staff_id;
  return {ok:true,client,case:{case_id:id,month:c.month,rule:c.rule,title:c.title,outcome:c.outcome,severity:c.severity,status:c.status,finding:c.finding,treatment:c.treatment,reason:c.reason,needs_agent:c.needs_agent,claim_amount:c.claim_amount==null?null:Number(c.claim_amount),waiting_for:c.waiting_for,amendment_id:c.amendment_id,owner_staff_id:c.owner_staff_id,...names[0]},
   events,evidence,reservation:reservation||null,treatments:open?treatmentsFor(c.finding):[],can_amend:open&&canAmend(c.finding),kinds:EVIDENCE,
   people:CLOSED.includes(c.status)?[]:await tx`select staff_id,full_name from erp_private.vat_case_people(${c.client_id}::uuid)`,documents:CLOSED.includes(c.status)?[]:await tx`select document_id,file_name,category from erp_private.kra_client_documents(${c.client_id}::uuid)`,
   can:{work:open,assign:!CLOSED.includes(c.status),withdraw:!c.amendment_id&&['Ready for approval','Waiting for tax agent'].includes(c.status)&&(mine||reviewer),check:!c.amendment_id&&c.status==='Ready for approval'&&reviewer,agent:!c.amendment_id&&c.status==='Waiting for tax agent'&&agent.ok,release:!c.amendment_id&&c.status==='Approved'&&reviewer},mine};
 }
 if(p.action==='vat_evidence_add'){
  const target=choice(p.target,['case','amendment','return']);
  const [r]=await tx`select erp_private.vat_evidence_add(${target},${uuid(p.id)}::uuid,${choice(p.kind,EVIDENCE)},${p.document_id?uuid(p.document_id):null}::uuid,${text(p.reference||'',1000,false)}) id`;
  return {ok:true,evidence_id:r.id};
 }
 if(p.action==='vat_case_save'){
  const step=choice(p.step,['assign','start','wait','propose','withdraw']);let data:any={note};
  if(step==='assign')data.owner_staff_id=uuid(p.owner_staff_id);
  if(step==='propose'){
   const {c,f,changed}=await live(tx,p.case_id);if(changed)return {ok:true,changed:true,message:MOVED};
   const treatment=text(p.treatment,60),proposal=f?proposalFor(f,treatment):treatment==='No action'?{treatment,needs_agent:false,amount:null,target_month:null,section:null,allocation_net:null,allocation_vat:null}:null;
   if(!proposal)fail(409,'This treatment does not fit the case as it stands now.');
   data={...data,...proposal,rule:c.rule};
  }
  const [r]=await tx`select erp_private.vat_case_step(${uuid(p.case_id)}::uuid,${step},${tx.json(data)}::jsonb) s`;return {ok:true,status:r.s};
 }
 if(p.action==='vat_case_decide'||p.action==='vat_case_approve'){
  const agent=p.action==='vat_case_approve',decision=choice(p.decision,agent?['Approve','Return']:['Approve','Return','Release']);
  if(decision==='Release'){const [r]=await tx`select erp_private.vat_case_step(${uuid(p.case_id)}::uuid,'release',${tx.json({note})}::jsonb) s`;return {ok:true,status:r.s};}
  let cap:any=null;
  if(decision==='Approve'){
   // Eligibility, the time limit, earlier claims and other reservations are all checked again at this moment.
   const {c,f,changed}=await live(tx,p.case_id);if(changed)return {ok:true,changed:true,message:MOVED};
   const again=f?proposalFor(f,c.treatment):c.treatment==='No action'?{amount:null}:null;
   if(!again)fail(409,'This treatment no longer fits the case. Return it with a reason.');
   if(c.treatment==='Claim'&&Math.abs(Number(again.amount)-Number(c.claim_amount))>0.005)fail(409,'The amount that can be claimed changed. Return it with a reason.');
   cap=f?.lump||null;
  }
  const [r]=await tx`select erp_private.vat_case_decide(${uuid(p.case_id)}::uuid,${agent},${decision==='Approve'},${note},${cap?tx.json(cap):null}::jsonb) s`;return {ok:true,status:r.s};
 }
 if(p.action==='vat_amendment_prepare'){
  const client=await clientOf(tx,p.client_id),month=String(p.month||'');if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))fail(400,'Choose the month.');
  const ids:string[]=[...new Set<string>((Array.isArray(p.case_ids)?p.case_ids:[]).slice(0,500).map((v:any)=>uuid(v)))];if(!ids.length)fail(400,'Tick the invoices that go on the amended return.');
  const picked=await tx`select case_id,case_key,finding from erp_private.vat_recon_cases where client_id=${client.client_id} and case_id=any(${tx.array(ids)}::uuid[])`;if(picked.length!==ids.length)fail(403,'One of these cases is unavailable to your account.');
  const found=new Map<string,any>();let effective:any=null;
  for(const y of [...new Set([yearOf(month),...picked.map((c:any)=>yearOf(c.finding.month))])] as number[]){const {x,state}=await sync(tx,client,y);for(const f of state.open)found.set(caseKey(f),f);if(y===yearOf(month))effective=x.effective;}
  if(!effective?.get(month)?.confirmed)fail(409,'Record the return as filed, and have it confirmed, before an amended return is prepared.');
  const findings=picked.map((c:any)=>found.get(c.case_key)).filter((f:any)=>f&&canAmend(f)&&(f.amend_month||f.month)===month);
  if(findings.length!==ids.length)return {ok:true,changed:true,message:'One of these invoices no longer belongs on this amended return. Look at the list again.'};
  const comparison:any=amendmentComparison({month,effective,findings});
  if(p.preview===true)return {ok:true,preview:true,comparison};
  const [r]=await tx`select erp_private.vat_amendment_prepare(${client.client_id}::uuid,${uuid(p.project_id)}::uuid,${month+'-01'}::date,${tx.array(ids)}::uuid[],${text(p.reason,2000)},${tx.json(comparison)}::jsonb,${comparison.extra_vat}::numeric) id`;return {ok:true,amendment_id:r.id};
 }
 if(['vat_amendment_save','vat_amendment_decide','vat_amendment_approve'].includes(p.action)){
  const step=choice(p.step,p.action==='vat_amendment_save'?['submit','outcome','payment']:p.action==='vat_amendment_decide'?['check','return','cancel','close']:['agent','return']);
  if(['check','agent','submit','close'].includes(step)){
   const {m,cases,findings,effective,changed}=await amendmentOf(tx,p.amendment_id);if(changed)return {ok:true,changed:true,message:'The figures behind this amended return changed, so it was sent back. Prepare it again.'};
   const listed=new Map(findings.map((f:any)=>[caseKey(f),f]));
   if(step==='close'){const left=cases.filter((c:any)=>listed.has(c.case_key));if(left.length)fail(409,`The return on record still leaves ${left.length} of these ${left.length===1?'invoices':'invoices'} open (${left.slice(0,3).map((c:any)=>c.finding.invoice).join(', ')}). Check the amended return that was recorded.`);}
   else{
    // The comparison that was prepared must still be the one the records give, including a return filed since for a later month.
    const again:any=amendmentComparison({month:m.month,effective,findings:cases.map((c:any)=>listed.get(c.case_key)).filter(Boolean)});
    if(!again||again.invoices.length!==cases.length||again.extra_vat!==Number(m.extra_vat)||JSON.stringify(again.later.map((l:any)=>[l.month,l.extra_payable]))!==JSON.stringify(m.comparison.later.map((l:any)=>[l.month,l.extra_payable])))fail(409,'The comparison is out of date, for example because a later return was filed. Send it back and prepare it again.');}
  }
  const data:any={note,reference:text(p.reference||'',100,false),client_authorization:text(p.client_authorization||'',1000,false),...(p.on?{on:date(p.on)}:{}),...(p.outcome?{outcome:choice(p.outcome,['Accepted','Rejected'])}:{}),...(step==='payment'?{payment_status:choice(p.payment_status,['Not due','Unpaid','Paid'])}:{})};
  const [r]=await tx`select erp_private.vat_amendment_step(${uuid(p.amendment_id)}::uuid,${step},${tx.json(data)}::jsonb) s`;return {ok:true,status:r.s};
 }
 // The Excel pack: what is open, what is approved to claim and checked again now, the amended returns, and who approved what on which evidence.
 const client=await clientOf(tx,p.client_id),year=Number(p.year),month=p.month?String(p.month):null;if(!Number.isInteger(year)||year<2020||year>2100||month&&!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))fail(400,'Choose the period.');
 const x=await reconcile(tx,client,year),state=await caseState(tx,client.client_id,x),within=(m:string)=>month?m===month:m.startsWith(String(year)),stamp=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'}).format(new Date()),when=(v:any)=>v?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'}).format(new Date(v)):'';
 const evidence=await tx`select e.case_id,e.amendment_id,e.return_id,e.kind,e.reference,e.added_at,erp_private.staff_name(e.added_by) who,d.file_name,d.sha256 from erp_private.vat_recon_evidence e left join erp_private.documents d on d.document_id=e.document_id where e.client_id=${client.client_id} order by e.added_at`;
 const list=[...state.open,...state.closed].filter((f:any)=>within(f.month)),proof=(id:string)=>evidence.filter((e:any)=>e.case_id===id).map((e:any)=>[e.kind,e.file_name,e.reference].filter(Boolean).join(': ')).join('; ');
 const reservations=await tx`select r.case_id,r.invoice_key,r.amount::float8,to_char(r.target_month,'YYYY-MM') target_month,r.status,to_char(r.filed_month,'YYYY-MM') filed_month,r.reserved_at,erp_private.staff_name(c.proposed_by) proposed_by,erp_private.staff_name(c.checked_by) checked_by,erp_private.staff_name(c.agent_by) agent_by,c.finding,c.case_key,c.status case_status from erp_private.vat_claim_reservations r join erp_private.vat_recon_cases c using(case_id) where r.client_id=${client.client_id} and r.status<>'Released' order by r.target_month,r.invoice_key`;
 const scoped=reservations.filter((r:any)=>within(r.target_month)||within(r.finding.month)),others=new Map<string,any>();
 for(const y of [...new Set(scoped.filter((r:any)=>r.status==='Active').map((r:any)=>yearOf(r.finding.month)))] as number[]){const s=y===year?state:await caseState(tx,client.client_id,await reconcile(tx,client,y));for(const f of s.open)others.set(caseKey(f),f);}
 // Checked again at the moment of the download: a claim that no longer passes says so instead of going on the return.
 const check=(r:any)=>{if(r.status==='Filed')return `Filed in ${r.filed_month}`;const f=others.get(r.case_key);if(!f)return 'STOP: no longer open. Open the case.';if(f.limit&&f.limit<x.today)return 'STOP: the ordinary legal limit has passed.';if(!['Claim','Refer to the Tax Lead'].includes(f.outcome))return `STOP: ${f.outcome}. Open the case.`;return `Passed again on ${stamp}`;};
 const amendments=await tx`select amendment_id,to_char(period_month,'YYYY-MM') as month,status,reason,comparison,extra_vat::float8,erp_private.staff_name(prepared_by) prepared_by,prepared_at,erp_private.staff_name(checked_by) checked_by,checked_at,erp_private.staff_name(agent_by) agent_by,agent_at,client_authorization,submitted_on::text,submission_reference,outcome_on::text,outcome_note,assessment_reference,payment_status,payment_reference from erp_private.vat_amendments where client_id=${client.client_id} order by period_month,prepared_at`;
 const mine=amendments.filter((m:any)=>within(m.month)),ids=[...new Set([...list.map((f:any)=>f.case?.case_id).filter(Boolean),...scoped.map((r:any)=>r.case_id)])] as string[],aids=mine.map((m:any)=>m.amendment_id);
 const events=await tx`select e.case_id,e.amendment_id,e.event,e.status,e.note,e.happened_at,coalesce(erp_private.staff_name(e.actor_id),'Nexus') who from erp_private.vat_recon_events e where e.client_id=${client.client_id} and (e.case_id=any(${tx.array(ids)}::uuid[]) or e.amendment_id=any(${tx.array(aids)}::uuid[])) order by e.event_id limit 20000`;
 const invoice=new Map<string,string>([...list.filter((f:any)=>f.case).map((f:any)=>[f.case.case_id,f.invoice||f.party]),...scoped.map((r:any)=>[r.case_id,r.finding.invoice])] as any);
 const what=(e:any)=>[e.case_id?invoice.get(e.case_id)||'Invoice of another period':e.amendment_id?`Amended return ${amendments.find((m:any)=>m.amendment_id===e.amendment_id)?.month||''}`:'Filed return'];
 const figures=(c:any)=>[c.output_vat,c.input_vat,c.brought_forward,c.withheld,c.payable,c.carried_forward];
 const sheets=[
  ['About',['Item','Value'],[['Client',client.company_name],['KRA PIN',client.kra_pin],['Period',month||String(year)],['Made on',stamp+' (Nairobi)'],['Made by',a.full_name||''],['Read this first','Amounts marked proposed or reserved are not filed. Only the filed returns are filed. Nexus does not file returns.'],['Claim time limit rule',x.rule?'Approved':'Not approved yet: no input VAT is ready to claim']]],
  ['Differences',['Month','Rule','Finding','Invoice','Invoice date','PIN','Name','VAT category','Net KES','VAT KES','Filed net KES','Filed VAT KES','First seen at KRA','Extra output VAT KES (proposed)','Ready to claim KES (proposed)','Reserved KES (not filed)','On hold or at risk KES','To reverse KES (proposed)','KRA six months','Ordinary legal limit','Outcome','What to do','Certainty','Case status','Treatment','Owner','Evidence'],
   list.map((f:any)=>[f.month,f.rule,f.title,f.invoice,f.date,f.pin,f.party,f.category,f.net,f.vat,f.filed_net,f.filed_vat,f.first_seen,f.output_vat,f.available,f.reserved||0,f.at_risk,f.reversal,f.checkpoint,f.limit,f.outcome,f.action,f.inferred?'Inferred':'From a confirmed return or record',f.case?.status||'No case yet',f.case?.treatment,f.case?.owner,f.case?proof(f.case.case_id):''])],
  ['Claims',['Claim in return','Invoice','Invoice date','PIN','Name','VAT category','VAT on invoice KES','Claim KES','Reserved or filed','Check at download','KRA six months','Ordinary legal limit','Proposed by','Checked by','Tax agent'],
   scoped.map((r:any)=>[r.target_month,r.finding.invoice,r.finding.date,r.finding.pin,r.finding.party,r.finding.category,r.finding.vat,r.amount,r.status==='Filed'?'Filed':'Reserved, not filed',check(r),r.finding.checkpoint,r.finding.limit,r.proposed_by,r.checked_by,r.agent_by])],
  ['Amended returns',['Month','Status','Line','Output VAT KES','Input VAT KES','Credit brought forward KES','VAT withheld KES','VAT to pay KES','Credit carried forward KES','Note'],mine.flatMap((m:any)=>{const c=m.comparison;return [
   [m.month,m.status,`As filed (${c.return_label})`,...figures(c.before),m.reason],[m.month,m.status,'Proposed',...figures(c.after),[`Extra VAT ${c.extra_vat}`,...c.notes].join(' ')],
   ...c.later.flatMap((l:any)=>l.known?[[m.month,m.status,`${l.month} as filed`,...figures(l.before),''],[m.month,m.status,`${l.month} after the change`,...figures(l.after),'']]:[[m.month,m.status,`${l.month}: check by hand`,'','','','','','','']])];})],
  ['Amended return steps',['Month','Status','Prepared by','Prepared','Checked by','Checked','Tax agent','Approved','Client agreement','Submitted','KRA reference','KRA answer on','Assessment','Payment','Payment reference'],mine.map((m:any)=>[m.month,m.status,m.prepared_by,when(m.prepared_at),m.checked_by,when(m.checked_at),m.agent_by,when(m.agent_at),m.client_authorization,m.submitted_on,m.submission_reference,m.outcome_on,m.assessment_reference,m.payment_status,m.payment_reference])],
  ['Amended return invoices',['Month','Rule','Invoice','Date','PIN','Name','VAT category','Net KES','VAT KES','Filed VAT KES','Input VAT to reverse KES'],mine.flatMap((m:any)=>m.comparison.invoices.map((i:any)=>[m.month,i.rule,i.invoice,i.date,i.pin,i.party,i.category,i.net,i.vat,i.filed_vat,i.reversal]))],
  ['Case history',['When (Nairobi)','About','Step','Status after','By','Note'],events.map((e:any)=>[when(e.happened_at),...what(e),e.event,e.status,e.who,e.note])],
  ['Evidence',['About','Kind','File','File fingerprint (SHA-256)','Reference','Added by','Added (Nairobi)'],evidence.filter((e:any)=>e.return_id||ids.includes(e.case_id)||aids.includes(e.amendment_id)).map((e:any)=>[...what(e),e.kind,e.file_name,e.sha256,e.reference,e.who,when(e.added_at)])]];
 const bytes=await workbook(sheets);
 await tx`select erp_private.vat_recon_exported(${client.client_id}::uuid,${tx.json({year,month,format:'xlsx',lines:list.length,claims:scoped.length,amendments:mine.length})}::jsonb)`;
 return {ok:true,file_name:`${String(client.company_name).replace(/[^A-Za-z0-9]+/g,'_').slice(0,50)}_VAT_reconciliation_${month||year}.xlsx`,mime_type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:base64(bytes),stopped:scoped.filter((r:any)=>r.status==='Active'&&check(r).startsWith('STOP')).length};
}
