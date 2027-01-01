import {TRANSFER_SOURCE,transferReference,vatTransferLines,PENALTY_SOURCE,PENALTY_HEADS,penaltyReference,penaltyJournalLines} from './tax-tb-rules.mjs';
import {routingConfirmed} from './routing-map-rules.mjs';
import {payrollTotals,buildPayrollJournal,payrollChanges,payrollExceptions} from './payroll-journal-rules.mjs';
import ExcelJS from 'exceljs';
import {requireRightChart} from './legal-structure-actions.ts';
import {purchaseCheck} from './purchase-check-rules.mjs';
import {pendingPurchases} from './purchase-pending.ts';
import {creditDateConflicts,currentCreditCheck,priorPeriodCredit} from './purchase-credit-rules.mjs';
import {chartCatalogue,approvedChart,chartMessage,requireChartAccount} from './client-chart.ts';
import {suggestAccount,normaliseName} from './opening-tb-suggest.mjs';
import {openingStructure,SECTIONS} from './opening-structure.mjs';
import {fail,uuid,text,choice,date,revision} from './validation.mjs';
import {proposeOpening,openingVariance} from './opening-from-prior-rules.mjs';
import {digest} from './improvement-actions.ts';
import {declarationAction} from './declaration-actions.ts';
import {annualGate,annualBanner} from './annual-gate-rules.mjs';
import {holdsNoStock} from './no-stock-rules.mjs';
import {sourceChecks,monthsBetween,totalsTie,signOffCheck,reportGate,draftBanner,pnlValue,NOT_AVAILABLE,STOCK_MISSING} from './report-gate-rules.mjs';
import {chosenReviewer,mustBeAskedReviewer,reviewCandidates,notifyReviewers,notifyOutcome} from './review-queue.ts';
import {overrideRequested,recordSelfApproval,selfApprovalHint,solePractice} from './self-approval.ts';
import {readWorkbookSheet} from './workbook-reader.mjs';
import {checkWorkbookZip} from './workspace-rules.mjs';
import {loadCrosswalk,revenueAccount} from './sales-crosswalk.ts';
import {sourceAmount,amountProblem,isControlRow,mappingConflict} from './tb-source-rules.mjs';
import {cashAmount,day,normaliseLines,journalIssues,journalExceptions,journalCheckSummary,costJournal,trialBalance,profitReport,sourceApplicationSchedule,assetCalculation,rateCoveredTo,periodAssetCharge,staffReviewer,reportPeriodLine,assetClassAllowed,payrollJournal,profitByActivity,isoWeek,DATA_CUTOFF} from './ledger-rules.mjs';
import {debtorsRead,receiptAction} from './debtors.ts';
import {payablesReport,supplierAction} from './payables.ts';
import {bankRegister,bankAccountAction} from './bank-accounts.ts';
import {bankLineAction} from './bank-lines.ts';
import {yearTbAction} from './year-tb-actions.ts';
import {yearCloseAction} from './year-close-actions.ts';
import {yearClosureAction} from './year-closure-actions.ts';
import {statementVersionAction,isFsverAction} from './statement-version-actions.ts';
import {statementMapAction,reportingRead,reportingSave,packReadinessFrom,statementsFrom,comparativesRead,comparativesSave,comparativesReview} from './annual-pack.ts';
import {partnerSharesAction} from './partner-shares-actions.ts';
import {notesAction} from './notes-actions.ts';
import {auditLockAction} from './audit-lock-actions.ts';
import {wordingAction} from './wording-actions.ts';
import {pagesAction} from './client-pages-actions.ts';
import {schedulesAction} from './support-schedules-actions.ts';
import {partnerEquityAction} from './partner-equity-actions.ts';
import {packAssembleAction,packAssembleModel} from './annual-pack-export-actions.ts';
import {reportNotesAction,snapshotNotesFor,registerPack} from './report-notes-actions.ts';
import {printable,packKindForReport} from './report-notes-rules.mjs';
import {pdfLib} from './suite-actions.ts';
import {clientTaxReportAction} from './client-tax-report-actions.ts';
import {ppeAction} from './ppe-actions.ts';
import {stockRollsRead,stockJournalPlan} from './stock-journal.ts';
import {money} from './accounting-rules.mjs';
import {openingTbMappingMatches} from './opening-tb-mapping.mjs';
import {bankCloseChecks} from './bank-close.mjs';
import {confirmPeriodImport} from './period-import-actions.ts';
import {isPreparationParticipant,openingImportDecision} from './workflow-gate-rules.mjs';
import {openingTbBlocks,OPENING_TB_MESSAGE} from './opening-tb-gate-rules.mjs';
import {scheduledYear} from './project-register-rules.mjs';
const nairobiDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(new Date());
// Partner decision 30 Nov 2026: a ledger-based service cannot post movements until the client's opening TB is posted.
async function requireOpeningTb(tx:any,clientId:string,projectId:string,periodId:string,kind:string){
 const r=(await tx`select s.needs_opening_tb,c.opening_balance_status,exists(select 1 from erp_private.ledger_journals j where j.period_id=${periodId} and j.kind='Opening' and j.status='Posted') posted from erp_private.projects p join erp_private.clients c on c.client_id=p.client_id left join erp_private.services s on s.service_code=p.service_code where p.project_id=${projectId} and c.client_id=${clientId}`)[0];
 if(r&&openingTbBlocks({needsOpeningTb:r.needs_opening_tb===true,clientStatus:r.opening_balance_status,openingPosted:r.posted===true,kind}))fail(400,OPENING_TB_MESSAGE);
}

const one=(r:any[])=>{if(!r.length)fail(403,'This working paper is not available to your account.');return r[0];};
const leader=(a:any)=>{if(!staffReviewer(a))fail(403,'A Manager or Partner must approve client accounting.');};
const rev=(r:any,p:any)=>{if(String(r.revision)!==revision(p.revision))fail(409,'This working paper changed. Refresh before continuing.');};
const edit=(r:any,a:any)=>{if(!['Draft','Returned'].includes(r.status)||r.prepared_by!==a.staff_id&&!staffReviewer(a))fail(403,'Only the preparer or a Manager may edit an open draft.');};
const amount=(v:any,label:string,nullable=false)=>{if(nullable&&(v===''||v==null))return null;try{return cashAmount(v)/100;}catch{fail(400,'Enter a valid '+label+'.');}};
const num=(v:any,min:number,max:number)=>{if(v===''||v==null||!Number.isFinite(Number(v))||Number(v)<min||Number(v)>max)fail(400,'Enter a number between '+min+' and '+max+'.');return Number(v);};
const sourceShape=(r:any)=>({row_id:r.row_id,revision:r.revision,dataset:r.dataset,normalized:r.normalized,account_code:r.account_code,route:r.route,review_details:r.review_details,decision:r.decision,source_revision:r.source_revision,deductible_percentage:r.deductible_percentage,income_treatment:r.income_treatment,reviewed_by:r.reviewed_by,vat_rate_key:r.vat_rate_key,...(r.input_attribution?{input_attribution:r.input_attribution,apportionment_ratio:r.apportionment_ratio==null?null:String(r.apportionment_ratio),...(r.apportionment_fraction!=null?{apportionment_fraction:r.apportionment_fraction}:{})}:{})});
async function catalogue(tx:any){return await tx`select * from erp_private.account_catalog order by code`;}
// A client account mapping is usable while Pending review (Draft). It is reviewed once, at Gate B,
// when a different Manager or Partner approves and posts the journal that uses it.
async function clientAccountAllowed(tx:any,clientId:string,code:string,at:string){
 return (await tx`select mapping_id from erp_private.client_account_mappings where client_id=${clientId} and erp_account_code=${code} and status in ('Active','Draft') and effective_from<=${at} and (effective_to is null or effective_to>=${at}) limit 1`).length>0;
}
// Opening balances need an approved client account setup that covers the opening date. When the only setup for an account starts later
// (for example it was added today), the system fixes the date itself: a Draft setup you created is moved back to the opening date; any other
// setup gets a Draft dated correction for the gap. Both are reviewed and activated when a different Manager or Partner posts the opening journal.
async function openingAccountApproved(tx:any,a:any,clientId:string,code:string,at:string):Promise<{ok:boolean;reason?:string;from?:string;fixed?:string}>{
 if(await clientAccountAllowed(tx,clientId,code,at))return {ok:true};
 const later=(await tx`select mapping_id,source_account_code,source_account_name,effective_from,status,created_by from erp_private.client_account_mappings where client_id=${clientId} and erp_account_code=${code} and status in ('Active','Draft') and effective_from>${at} order by effective_from limit 1`)[0];
 if(!later)return {ok:false,reason:'none'};
 const from=day(later.effective_from),key=String(later.source_account_code||'').trim()||('name:'+String(later.source_account_name||'').trim().toLowerCase());
 const clash=await tx`select mapping_id from erp_private.client_account_mappings where client_id=${clientId} and mapping_id<>${later.mapping_id} and coalesce(nullif(btrim(source_account_code),''),'name:'||lower(btrim(source_account_name)))=${key} and status in ('Draft','Active') and effective_from<${from} and coalesce(effective_to,'infinity'::date)>=${at} limit 1`;
 if(clash.length)return {ok:false,reason:'overlap',from};
 await requireChartAccount(tx,clientId,code,at);
 if(later.status==='Draft'&&later.created_by===a.staff_id){
  await tx`update erp_private.client_account_mappings set effective_from=${at} where mapping_id=${later.mapping_id} and status='Draft'`;
  return {ok:true,fixed:'moved'};
 }
 await tx`insert into erp_private.client_account_mappings(client_id,source_account_code,source_account_name,erp_account_code,effective_from,effective_to,status,created_by) values(${clientId},${later.source_account_code||null},${later.source_account_name},${code},${at},(${from}::date-1),'Draft',${a.staff_id})`;
 return {ok:true,fixed:'correction'};
}
function openingAccountMessage(code:string,at:string,r:{reason?:string;from?:string}){
 if(r.reason==='overlap')return `ERP account ${code} is not approved for this client’s opening balance date (${at}): it is set up from ${r.from}, and another setup for the same source already covers part of that gap. Ask a Manager to end the overlapping setup under Clients → Client accounts.`;
 return `ERP account ${code} is not approved for this client’s opening balance date (${at}): it has no client account setup covering that date. Under Clients → Client accounts add it with "Effective from" on or before ${at}, or choose it again in the opening import so it is set up from that date.`;
}
async function activateJournalMappings(tx:any,a:any,clientId:string,j:any,l:any,journalLines:any[],selfOverride:string|null=null){
 const codes=[...new Set(journalLines.map((x:any)=>x.account_code).filter(Boolean).map(String))];
 const ids=[...new Set(((j.source_snapshot||{}).source_rows||[]).map((x:any)=>x.client_mapping_id).filter(Boolean))];
 const from=day(l.starts_on),to=j.kind==='Opening'?from:day(l.ends_on);
 if(!codes.length&&!ids.length)return [];
 const pending=await tx`select mapping_id,created_by,source_account_name,erp_account_code from erp_private.client_account_mappings where client_id=${clientId} and status='Draft'
  and (mapping_id=any(${tx.array(ids)}::uuid[]) or (erp_account_code=any(${tx.array(codes)}::text[]) and effective_from<=${to} and (effective_to is null or effective_to>=${from}))) order by mapping_id for update`;
 const own=pending.filter((m:any)=>m.created_by===a.staff_id);
 // Under a Partner self-approval override of an opening TB, the Partner's own Draft mappings are activated with the same flag.
 if(own.length&&!selfOverride)fail(403,`You set up the client account mapping for ${own.map((m:any)=>m.source_account_name+' → '+m.erp_account_code).join(', ')}. A different Manager or Partner must approve and post this journal.`);
 for(const m of pending)await tx`update erp_private.client_account_mappings set status='Active',approved_by=${a.staff_id},approved_at=now(),self_approval_override_id=${m.created_by===a.staff_id?selfOverride:null} where mapping_id=${m.mapping_id}`;
 return pending.map((m:any)=>m.mapping_id);
}
// Gate B: one reviewer action approves and posts the journal and, in the same transaction, confirms the
// submitted source it was built from (a sales/payroll period import, or a fixed asset's classification and
// class rate for a depreciation journal). No separate review is needed for items posted through a journal.
async function confirmJournalSources(tx:any,a:any,project:any,j:any,l:any,note:any,selfReason=''){
 if(j.source_snapshot?.kind==='Period import'){
  const source=one(await tx`select * from erp_private.period_imports where import_id=${j.source_snapshot.import_id} and project_id=${j.project_id} for update`);
  if(source.status==='Submitted'){if(source.prepared_by===a.staff_id&&!selfReason)fail(403,'You prepared the source summary for this journal. A different Manager or Partner must approve and post it.');await confirmPeriodImport(tx,a,project,source,note,{selfReason});}
 }
 if(j.kind==='Depreciation'){
  if((await tx`select x.asset_id from erp_private.ledger_assets x join erp_private.ledger_asset_charges c using(asset_id) where c.journal_id=${j.journal_id} and x.status not in ('Submitted','Approved')`).length)fail(409,'The asset for this depreciation was returned or reopened. Return this journal and recreate it after the asset is resubmitted.');
  const assets=await tx`select x.* from erp_private.ledger_assets x join erp_private.ledger_asset_charges c using(asset_id) where c.journal_id=${j.journal_id} and x.status='Submitted' for update of x`;
  for(const asset of assets){
   if([asset.prepared_by,asset.last_prepared_by].includes(a.staff_id))fail(403,'You prepared the asset classification for this depreciation. A different Manager or Partner must approve and post it.');
   const result=assetCalculation(asset,asset.rate_snapshot,l.starts_on,l.ends_on);if(result.issues.length)fail(400,result.issues.join(' '));
   if(String(note||'').trim().length<10)fail(400,'Record a review note of at least 10 characters covering the asset classification and class rate.');
   await tx`update erp_private.ledger_assets set status='Approved',reviewed_by=${a.staff_id},review_note=${text(note,5000)} where asset_id=${asset.asset_id}`;
  }
 }
}
async function period(tx:any,id:string,pid:string){return one(await tx`select * from erp_private.ledger_periods where period_id=${id} and project_id=${pid} for update`);}
async function lines(tx:any,id:string){return await tx`select * from erp_private.ledger_lines where journal_id=${id} order by line_no`;}
// Row-level exceptions and the pass/fail summary for a journal. The entry can only be sent for review when there are none.
function journalChecks(items:any[],chartAccounts:any[],j:any,l:any){
 const exceptions=journalExceptions(items,chartAccounts,{kind:j.kind,entityType:l.entity_type,sourceSnapshot:j.source_snapshot});
 return {exceptions,exception_summary:journalCheckSummary(items,exceptions),corrections:Array.isArray(j.source_snapshot?.corrections)?j.source_snapshot.corrections:[]};
}
// Income and expense lines carry the business activity they belong to. When exactly one activity
// covers the journal date, untagged income and expense lines take it automatically.
async function activityDefaults(tx:any,j:any,items:any[]){
 const acts=await tx`select a.activity_id from erp_private.client_activities a join erp_private.ledger_periods l on l.client_id=a.client_id where l.period_id=${j.period_id} and a.effective_from<=${j.journal_date} and (a.effective_to is null or a.effective_to>=${j.journal_date})`;
 const only=acts.length===1?acts[0].activity_id:null;
 return items.map((r:any)=>{const pl=r.account_code&&String(r.account_code)>='40000';return {...r,activity_id:pl?(r.activity_id||only||null):null};});
}
async function writeLines(tx:any,j:any,items:any[]){
 items=await activityDefaults(tx,j,items);
 for(let i=0;i<items.length;i+=200){const values=items.slice(i,i+200).map((r:any,k:number)=>({...r,line_no:i+k+1}));
  await tx`insert into erp_private.ledger_lines(journal_id,project_id,line_no,account_code,legacy_code,source_name,description,debit,credit,source_status,source_reference,activity_id)
  select ${j.journal_id}::uuid,${j.project_id}::uuid,x.line_no,x.account_code,coalesce(x.legacy_code,''),coalesce(x.source_name,''),coalesce(x.description,''),x.debit,x.credit,coalesce(x.source_status,'Unverified'),coalesce(x.source_reference,''),x.activity_id
  from jsonb_to_recordset(${tx.json(values)}::jsonb) x(line_no integer,account_code text,legacy_code text,source_name text,description text,debit numeric,credit numeric,source_status text,source_reference text,activity_id uuid)
  on conflict(journal_id,line_no) do update set account_code=excluded.account_code,legacy_code=excluded.legacy_code,source_name=excluded.source_name,description=excluded.description,debit=excluded.debit,credit=excluded.credit,source_status=excluded.source_status,source_reference=excluded.source_reference,activity_id=excluded.activity_id`;
 }
 await tx`update erp_private.ledger_lines set debit=0,credit=0,activity_id=null,description='Unused draft line retained in audit history' where journal_id=${j.journal_id} and line_no>${items.length}`;
}
// A draft journal from a submitted or confirmed payroll summary, at account level, using this client's approved payroll mappings only.
// The summary stays the review screen: the journal says which summary, month and employee count it came from. Nothing is posted here.
async function payrollDraft(tx:any,a:any,l:any,project:any,imp:any,create:boolean){
 const pid=project.project_id;
 if(!['Submitted','Confirmed'].includes(imp.status))fail(400,'Submit the payroll summary first. A draft journal is prepared from a submitted or confirmed summary.');
 const start=day(imp.starts_on),end=day(imp.ends_on);if(start<day(l.starts_on)||end>day(l.ends_on))fail(400,'This payroll month is outside the financial year of this ledger.');
 const calculated=imp.payload?.calculated||[];if(!calculated.length)fail(400,'The payroll summary has no calculated employees.');
 const totals=payrollTotals(calculated),maps=await tx`select routing_id,version,module,routing_code,item_code,erp_account_code,side,effective_from,effective_to,status from erp_private.client_routing_map where client_id=${project.client_id} and module='Payroll' and status='Active'`;
 const built=buildPayrollJournal(totals,maps,end);
 const prior=(await tx`select payload from erp_private.period_imports where project_id=${pid} and kind='Payroll' and status in ('Submitted','Confirmed') and ends_on<${start} order by ends_on desc limit 1`)[0];
 const changes=payrollChanges(prior?.payload?.employees,imp.payload?.employees||[]),exceptions=payrollExceptions(imp.payload);
 const review={import_id:imp.import_id,month:start.slice(0,7),employees:totals.employees,totals:{gross:totals.gross/100,deductions:totals.deductions/100,net:totals.net/100,employer_cost:(totals.employer_nssf+totals.employer_ahl+totals.nita)/100},changes,exceptions,problems:built.problems,unmapped:built.unmapped,journal:{debit:built.debit,credit:built.credit,balanced:built.balanced,lines:built.lines}};
 if(!create)return review;
 if(built.unmapped.length)fail(400,'These payroll codes have no approved mapping for '+start.slice(0,7)+', so the entry stays unprepared: '+built.unmapped.map((x:any)=>x.code).join(', ')+'. A Manager proposes each account and a Partner approves it in Settings, Client routing map.');
 if(built.problems.length)fail(400,built.problems.join(' '));
 if(!built.balanced)fail(400,'The payroll journal does not balance, so it was not prepared.');
 const used=await tx`select journal_id from erp_private.ledger_sources where source_kind='Period import' and source_key=${imp.import_id}`;
 if(used.length)return {journal_id:used[0].journal_id,reused:true,review};
 const ref='PAY-'+start.slice(0,7),items=built.lines.map((x:any)=>({...x,source_status:'Confirmed',source_reference:`Payroll summary ${start.slice(0,7)} · ${totals.employees} employees`}));
 const result=await newJournal(tx,a,l,'Payroll',{journal_date:end,reference:ref+'-'+String(imp.import_id).slice(0,8),description:`Payroll ${start.slice(0,7)}: ${totals.employees} employees, prepared from approved mappings`,evidence:`Payroll summary ${imp.import_id}, revision ${imp.revision}`},items,{kind:'Period import',import_id:imp.import_id,import_revision:String(imp.revision),source_hash:imp.source_hash,month:start,employees:totals.employees,totals:review.totals,mappings:built.used,changes,exceptions_count:exceptions.length},true);
 await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id,source_revision) values('Period import',${imp.import_id},${result.journal_id},${pid},${imp.revision})`;
 return {...result,review};
}
async function newJournal(tx:any,a:any,l:any,kind:string,p:any,items:any[],snapshot:any={},generated=false){
 const id=crypto.randomUUID(),reference=text(p.reference||('GL-'+id.slice(0,8).toUpperCase()),100),at=date(p.journal_date||l.ends_on);
 if(at<day(l.starts_on)||at>day(l.ends_on))fail(400,'Use a journal date within this financial year.');
 if(kind==='Opening'&&at!==day(l.starts_on))fail(400,'Date opening balances on the first day of this financial year.');
 const j=one(await tx`insert into erp_private.ledger_journals(journal_id,period_id,project_id,kind,journal_date,reference,description,evidence,source_snapshot,generated,prepared_by,last_prepared_by,reversal_of)
 values(${id},${l.period_id},${l.project_id},${kind},${at},${reference},${text(p.description||'',2000,false)},${text(p.evidence||'',5000,false)},${tx.json(snapshot)},${generated},${a.staff_id},${a.staff_id},${p.reversal_of||null}) returning *`);
 await writeLines(tx,j,items);return {journal_id:id};
}
async function reviewedRows(tx:any,pid:string,ids:string[]){
 if(!Array.isArray(ids)||!ids.length||ids.length>2000||new Set(ids).size!==ids.length)fail(400,'Select 1–2,000 distinct source rows.');
 const parsed=ids.map(uuid);const r=await tx`select r.*,v.source_revision,v.decision,v.deductible_percentage,v.input_attribution,case when v.input_attribution='Mixed' then erp_private.vat_apportionment_ratio(r.project_id,b.period_start) end apportionment_ratio,case when v.input_attribution='Mixed' then erp_private.vat_apportionment_fraction(r.project_id,b.period_start) end apportionment_fraction,v.income_treatment,v.reviewed_by,v.vat_rate_key,v.credit_checked_by,v.credit_checked_revision,b.period_start,b.period_end from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v using(row_id) where r.project_id=${pid} and b.archived_at is null and r.row_id=any(${tx.array(parsed)}::uuid[]) and not r.is_split_parent order by r.row_id`;
 if(r.length!==parsed.length)fail(403,'All source rows must belong to this authorised project.');return r;
}
async function sourceCheck(tx:any,j:any){
 if(j.source_snapshot?.kind==='Period import'){const source=one(await tx`select * from erp_private.period_imports where import_id=${j.source_snapshot.import_id} and project_id=${j.project_id}`);if(!['Submitted','Confirmed'].includes(source.status)||source.source_hash!==j.source_snapshot.source_hash)fail(409,'The source summary changed or was superseded.');return;}
 if(j.source_snapshot?.kind==='Excel'&&j.kind==='Opening'){
  const source=await tx`select document_id from erp_private.documents where document_id=${uuid(j.source_snapshot.document_id)} and deleted_at is null and archived_at is null`;
  if(!source.length)fail(409,'The opening TB source was archived. Re-upload the approved source and prepare a new draft.');return;
 }
 if(j.source_snapshot?.kind!=='Workbook')return;
 const archived=await tx`select b.batch_id from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.row_id=any(${tx.array(j.source_snapshot.rows.map((x:any)=>x.row_id))}::uuid[]) and b.archived_at is not null`;
 if(archived.length)fail(409,'A source in this draft was archived. Return the draft to its preparer and create a corrected posting from active sources.');
 const r=await reviewedRows(tx,j.project_id,j.source_snapshot.rows.map((x:any)=>x.row_id));
 if(j.kind==='Purchases')await checkPurchaseCredits(tx,r.filter((x:any)=>priorPeriodCredit(x.dataset,x.normalized,x.period_start)));
 const clientId=(await tx`select client_id from erp_private.projects where project_id=${j.project_id}`)[0]?.client_id;
 const accounts=await tx`select code,route,category_code,status,is_legacy from erp_private.account_catalog`,routingMaps=await tx`select routing_id,routing_code,item_code,erp_account_code,effective_from,effective_to,status from erp_private.client_purchase_routing(${clientId}::uuid)`;
 for(const row of r.filter((x:any)=>['Purchases','Expenditure','Non-eTIMS'].includes(x.dataset)&&x.account_code)){
  const hint=row.normalized?.mapping_suggestion,confirmation=row.review_details?.mapping_confirmation,account=accounts.find((x:any)=>x.code===row.account_code),confirmed=['Uploaded routing and TB codes','Auto-mapped — chart verified'].includes(confirmation?.method)&&hint&&String(confirmation.tb_item_code)===String(row.account_code)&&String(hint.account_code)===String(row.account_code)&&String(confirmation.routing_code)===String(hint.category_code)&&String(account?.category_code)===String(hint.category_code)&&Number(account?.route)===Number(hint.route)&&account?.status==='Active'&&!account?.is_legacy;
  if(!confirmed&&!routingConfirmed(confirmation,row.account_code,row.normalized.date||row.period_start,routingMaps)&&!await clientAccountAllowed(tx,clientId,row.account_code,day(row.normalized.date||row.period_start)))fail(409,`ERP account ${row.account_code} is no longer approved for this client and source date, and its uploaded code confirmation is not valid. Review the client account setup and refresh the draft.`);
 }
 if(await digest(r.map(sourceShape))!==j.source_snapshot.digest)fail(409,'A source or its review changed. Refresh the generated draft before resubmitting.');
}
function salesLines(r:any,cross:any[]){
 if(r.dataset!=='Sales'||r.source_revision!==r.revision||r.decision!=='Confirmed')fail(400,'Sales sources need current independent confirmation.');
 const code=revenueAccount(cross,{rate_key:r.vat_rate_key},String(r.normalized.date||day(r.period_start)));
 if(!code)fail(400,'Confirm the sales category and applicable dated VAT treatment before posting.');
 const net=cashAmount(r.normalized.amount),vat=cashAmount(r.normalized.vat||0),signed=(account_code:string,n:number)=>({account_code,debit:Math.max(n,0)/100,credit:Math.max(-n,0)/100,source_status:'Confirmed',source_reference:r.row_id,description:r.normalized.invoice});
 return [signed('10060',net+vat),{...signed(code,-net),activity_id:r.review_details?.activity_id||null},...(vat?[signed('21020',-vat)]:[])];
}
async function checkPurchaseCredits(tx:any,rows:any[]){
 for(const r of rows.filter((x:any)=>x.dataset!=='Sales'&&Number(x.normalized.amount)<0)){
  if(priorPeriodCredit(r.dataset,r.normalized,r.period_start)&&(!currentCreditCheck(r,r.revision)||r.credit_checked_by===r.reviewed_by||String(r.source_revision)!==String(r.revision)))fail(400,'Prior-period credit needs a current Supervisor check and independent approval.');
  if(!r.normalized.original_invoice)fail(400,'Credit '+r.normalized.invoice+' needs its original invoice reference.');
  const party=r.normalized.party_pin||r.normalized.party||'',original=await tx`select w.normalized from erp_private.workbook_rows w join erp_private.workbook_batches b using(batch_id) where w.client_id=${r.client_id} and b.archived_at is null and w.dataset in ('Purchases','Expenditure','Non-eTIMS') and not w.is_split_parent and upper(w.normalized->>'invoice')=${String(r.normalized.original_invoice).toUpperCase()} and coalesce(nullif(w.normalized->>'party_pin',''),w.normalized->>'party','')=${party}`;
  if(!original.length)fail(400,'Credit '+r.normalized.invoice+' is unmatched. Import the supported original purchase before posting.');
  if(r.dataset==='Purchases'&&creditDateConflicts([{source_row:r.source_row,row:r.normalized}],original.map((x:any)=>x.normalized)).length)fail(400,'The credit note’s original invoice date disagrees with the matching purchase. Correct the source before posting.');
  const credits=await tx`select w.normalized from erp_private.workbook_rows w join erp_private.workbook_batches b using(batch_id) where w.client_id=${r.client_id} and b.archived_at is null and w.dataset in ('Purchases','Expenditure','Non-eTIMS') and not w.is_split_parent and upper(w.normalized->>'original_invoice')=${String(r.normalized.original_invoice).toUpperCase()} and coalesce(nullif(w.normalized->>'party_pin',''),w.normalized->>'party','')=${party}`;
  for(const field of ['amount','vat'])if(-credits.reduce((n:number,x:any)=>n+Math.min(Number(x.normalized[field]||0),0),0)>original.reduce((n:number,x:any)=>n+Math.max(Number(x.normalized[field]||0),0),0)+.01)fail(400,'Cumulative credits exceed the original purchase '+r.normalized.original_invoice+'.');
 }
}
async function generateSource(tx:any,a:any,l:any,p:any){
 const rows=await reviewedRows(tx,l.project_id,p.row_ids),kind=p.kind==='Sales'?'Sales':'Purchases';
 if(rows.some((r:any)=>day(r.normalized.date||r.period_start)<day(l.starts_on)||day(r.normalized.date||r.period_end)>day(l.ends_on)))fail(400,'The sources must fall inside this financial year.');
 if(rows.some((r:any)=>kind==='Sales'?r.dataset!=='Sales':!['Purchases','Expenditure','Non-eTIMS'].includes(r.dataset)))fail(400,'Select the matching source type.');
 const claimed=await tx`select * from erp_private.ledger_sources where source_kind='Workbook row' and source_key=any(${tx.array(rows.map((r:any)=>r.row_id))}::text[])`;
 if(claimed.length){const ids=[...new Set(claimed.map((x:any)=>x.journal_id))];if(claimed.length===rows.length&&ids.length===1){const existing=one(await tx`select * from erp_private.ledger_journals where journal_id=${ids[0]}`);if(existing.period_id===l.period_id&&existing.source_snapshot.digest===await digest(rows.map(sourceShape)))return {journal_id:existing.journal_id,reused:true};}fail(409,'Some sources already belong to a journal. Select the remaining unposted rows.');}
 await checkPurchaseCredits(tx,rows);
 const cross=kind==='Sales'?await loadCrosswalk(tx):[],items=rows.flatMap((r:any)=>kind==='Sales'?salesLines(r,cross):costJournal(r)),snapshot={kind:'Workbook',rows:rows.map(sourceShape),digest:await digest(rows.map(sourceShape))};
 const result=await newJournal(tx,a,l,kind,p,items,snapshot,true);
 for(const r of rows)await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id,source_revision) values('Workbook row',${r.row_id},${result.journal_id},${l.project_id},${r.revision})`;
 return result;
}
// The client's previous financial year in the ERP (the year ending the day before this one starts).
// Without one, the prior year is represented by the approved opening balances.
async function priorYear(tx:any,l:any){
 const prev=(await tx`select * from erp_private.ledger_periods where client_id=${l.client_id} and ends_on=${day(l.starts_on)}::date-1 order by created_at desc limit 1`)[0];
 if(!prev)return {source:'Opening balances',label:`Approved opening balances at ${day(l.starts_on)}`,period:null,profit:null};
 const posted=await tx`select x.*,j.kind,j.reversal_of from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) where j.period_id=${prev.period_id} and j.status='Posted'`;
 const closing=new Set((await tx`select journal_id from erp_private.ledger_journals where period_id=${prev.period_id} and kind='Year close'`).map((r:any)=>r.journal_id));
 const lines=posted.filter((r:any)=>r.kind!=='Opening'&&r.kind!=='Year close'&&!closing.has(r.reversal_of));
 return {source:'Prior-year ledger',label:`Financial year ${day(prev.starts_on)} to ${day(prev.ends_on)}`,period:{period_id:prev.period_id,starts_on:day(prev.starts_on),ends_on:day(prev.ends_on)},profit:profitReport(lines)};
}
// Report windows inside the financial year: month, quarter (from the year start), year to date, year end.
function reportWindow(l:any,kind:string,asOf:string){
 const ys=day(l.starts_on),ye=day(l.ends_on);if(asOf<ys||asOf>ye)fail(400,'Choose an as-of date inside the financial year.');
 if(kind==='Year end'){if(asOf!==ye)fail(400,'A year-end report is as of the last day of the financial year.');return ys;}
 if(kind==='Year to date')return ys;
 const monthStart=asOf.slice(0,8)+'01';
 if(kind==='Month')return monthStart<ys?ys:monthStart;
 const months=(Number(asOf.slice(0,4))-Number(ys.slice(0,4)))*12+Number(asOf.slice(5,7))-Number(ys.slice(5,7)),q=Math.floor(months/3)*3;
 const d=new Date(ys+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+q);return d.toISOString().slice(0,10);
}
const PNL_LINES:[string,string][]=[['sales','Sales'],['cost_of_sales','Cost of sales'],['gross_profit','Gross profit'],['other_income','Other income'],['payroll','Staff costs'],['operating_expenses','Operating expenses'],['finance','Finance costs'],['depreciation','Depreciation'],['profit_before_tax','Profit before tax'],['income_tax','Income tax'],['profit_after_tax','Profit after tax']];
async function reportWorkbook({client,l,full,snapshot,mark='FINAL',banner='',signedOff=''}:any){
 // Build 2815: a report that has not passed every readiness check is a Draft on every sheet, in the header, and in the file name.
 const book=new ExcelJS.Workbook(),money='#,##0.00;(#,##0.00);-',draft=mark!=='FINAL',shown=(x:any,k:string)=>pnlValue(x,k,full.stock_missing)??NOT_AVAILABLE;
 const head=(sheet:any,title:string,sub:string)=>{
  if(draft){const b=sheet.addRow([banner||'DRAFT — NOT FOR RELEASE']);b.font={name:'Arial',size:10,bold:true,color:{argb:'FFC00000'}};sheet.properties.tabColor={argb:'FFC00000'};sheet.headerFooter.oddHeader='&C&B&K00C00000DRAFT — NOT FOR RELEASE';}
  else if(signedOff){sheet.addRow([signedOff]).font={name:'Arial',size:9,bold:true};}
  sheet.addRow([client.company_name+' · '+title]).font={name:'Arial',size:12,bold:true};sheet.addRow([sub]).font={name:'Arial',size:9,italic:true};sheet.addRow([]);};
 const style=(sheet:any,from:number)=>{from+=(draft||signedOff)?1:0;sheet.eachRow((r:any,n:number)=>{if(n<from)return;r.eachCell((c:any)=>{c.font={name:'Arial',size:9,bold:n===from};if(typeof c.value==='number')c.numFmt=money;});});sheet.columns.forEach((c:any,i:number)=>c.width=i===0?34:18);};
 const cur=book.addWorksheet('Current period');head(cur,`${snapshot.report_kind} ${snapshot.starts_on} to ${snapshot.as_of}`,`${reportPeriodLine(snapshot.starts_on,snapshot.as_of,new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Nairobi'}))} Posted entries only. Data cut-off: periods ending ${DATA_CUTOFF} onwards.`);
 cur.addRow(['Line','This report (KES)','Year to date (KES)']);for(const [k,label] of PNL_LINES)cur.addRow([label,shown(snapshot.profit,k),shown(full.profit,k)]);style(cur,4);
 // Build 2890: the two client notes print on the report ("None" when blank). The internal notes are never read here.
 const nt=book.addWorksheet('Notes');head(nt,'Notes for the client',`${snapshot.report_kind} ${snapshot.starts_on} to ${snapshot.as_of}`);
 const pn=printable(snapshot.notes);nt.addRow(['Client highlights']);nt.addRow([pn.client_highlights]);nt.addRow([]);nt.addRow(['Information required']);nt.addRow([pn.information_required]);
 const nf=(draft||signedOff)?5:4;nt.eachRow((r:any,n:number)=>{if(n<nf)return;r.eachCell((c:any)=>{c.font={name:'Arial',size:10,bold:n===nf||n===nf+3};c.alignment={wrapText:true,vertical:'top'};});});nt.columns.forEach((c:any)=>c.width=110);
 const act=book.addWorksheet('Profit by activity');head(act,'Profit and loss by business activity',`${snapshot.starts_on} to ${snapshot.as_of}. Unallocated = income and expense lines without an activity.`);
 const cols=snapshot.profit_by_activity.activities;act.addRow(['Line',...cols.map((c:any)=>`${c.activity_name} (${c.pack_code})`),'Unallocated','Total']);
 for(const [k,label] of PNL_LINES)act.addRow([label,...cols.map((c:any)=>shown(c,k)),shown(snapshot.profit_by_activity.unallocated,k),shown(snapshot.profit_by_activity.total,k)]);style(act,4);
 const tb=book.addWorksheet('Trial balance');head(tb,`Trial balance as at ${snapshot.as_of}`,'Opening balances plus posted movements.');
 tb.addRow(['Code','Account','Opening','Debits','Credits','Closing debit','Closing credit']);for(const r of full.tb.filter((x:any)=>Number(x.opening)||Number(x.movement_debit)||Number(x.movement_credit)))tb.addRow([r.code,r.name,Number(r.opening),Number(r.movement_debit),Number(r.movement_credit),Number(r.debit),Number(r.credit)]);
 tb.addRow(['','Total','','','',full.tb.reduce((n:number,x:any)=>n+Number(x.debit||0),0),full.tb.reduce((n:number,x:any)=>n+Number(x.credit||0),0)]);style(tb,4);
 const prior=book.addWorksheet('Prior year');head(prior,'Prior year',full.prior_year.label);
 if(full.prior_year.profit){prior.addRow(['Line','Prior year (KES)','Current year to date (KES)']);for(const [k,label] of PNL_LINES)prior.addRow([label,Number(full.prior_year.profit[k]||0),shown(full.profit,k)]);}
 else{prior.addRow(['Code','Account','Opening balance (KES)']);for(const r of full.tb.filter((x:any)=>Number(x.opening)))prior.addRow([r.code,r.name,Number(r.opening)]);}
 style(prior,4);
 const rv=book.addWorksheet('Reviews');head(rv,'Report reviews','Submitted reports with preparer and reviewer notes.');rv.addRow(['Report','From','As of','Status','Preparer note','Reviewed at','Review note']);
 for(const r of full.report_reviews)rv.addRow([r.report_kind,day(r.starts_on),day(r.as_of),r.status,r.prepared_note,r.reviewed_at?String(r.reviewed_at).slice(0,19):'',r.review_note||'']);style(rv,4);
 for(const s of book.worksheets)s.pageSetup={paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0};
 const bytes=new Uint8Array(await book.xlsx.writeBuffer());let str='';for(let i=0;i<bytes.length;i+=16384)str+=String.fromCharCode(...bytes.subarray(i,i+16384));
 const safe=String(client.company_name).replace(/[^A-Za-z0-9]+/g,'_').slice(0,60);
 return {mark:draft?'DRAFT':'FINAL',file_name:`${safe}_${snapshot.report_kind.replace(/ /g,'_')}_${snapshot.as_of}${draft?'_DRAFT':''}.xlsx`,mime_type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:btoa(str)};
}
// Build 2815: the readiness gate for one report. Every check is worked out on the server from posted records; the screen only displays it.
async function reportGateFor(tx:any,l:any,kind:string,asOf:string,pre?:any){
 const {full,snapshot}=pre||await reportSnapshot(tx,l,kind,asOf);
 const imports=await tx`select kind,status,starts_on,ends_on from erp_private.period_imports where project_id=${l.project_id} and kind in('Sales','Payroll') and status in('Draft','Submitted','Returned','Confirmed') and ends_on>=${day(l.starts_on)} and starts_on<=${day(l.ends_on)}`;
 const batches=await tx`select b.dataset,b.period_start,b.period_end,count(r.row_id)::int as rows,count(r.row_id) filter(where r.route is null and r.account_code is null and not erp_private.prior_year_settled(r.row_id))::int as unmapped
  from erp_private.workbook_batches b left join erp_private.workbook_rows r on r.batch_id=b.batch_id where b.project_id=${l.project_id} and b.archived_at is null and b.dataset in('Sales','Purchases','Bank') and b.period_end>=${day(l.starts_on)} and b.period_start<=${day(l.ends_on)} group by b.batch_id,b.dataset,b.period_start,b.period_end`;
 const declarations=await tx`select declaration_id,source_key,obligation_code,period_month,declarant_name,declared_on,reason from erp_private.source_declarations where project_id=${l.project_id} and status='Active' and period_month<=${day(l.ends_on)} and period_month>=${day(l.starts_on).slice(0,7)+'-01'}`;
 const sources=sourceChecks({months:monthsBetween(snapshot.starts_on,asOf),facts:{imports,batches,declarations}});
 const journals=full.journals||[],posted=journals.filter((j:any)=>j.status==='Posted'&&j.kind!=='Opening'),drafts=journals.filter((j:any)=>j.status!=='Posted');
 const yearClosed=journals.some((j:any)=>j.kind==='Year close'&&j.status==='Posted');
 const tie=totalsTie({tb:full.tb,reportedProfit:full.profit?.profit_after_tax,yearClosed});
 const review=(await tx`select review_id,status,prepared_by,reviewed_by,reviewed_at,review_note,snapshot_digest,self_approval_override_id from erp_private.ledger_report_reviews where period_id=${l.period_id} and report_kind=${kind} and as_of=${asOf} order by created_at desc limit 1`)[0]||null;
 const digestOk=review?.status==='Approved'?(await digest(snapshot))===review.snapshot_digest:false;
 // Problems already shown as their own check are not repeated under open exceptions.
 const issues=(full.issues||[]).filter((x:string)=>!/not mapped to an account|await preparation or review|trial balance is not balanced|unconfirmed VAT|are Pending information and excluded/.test(x));
 const closeGaps=(await tx`select erp_private.month_close_gaps(${l.project_id},${snapshot.starts_on}::date,${asOf}::date) g`)[0]?.g||[];
 const gate=reportGate({sources,unmapped:full.unmapped,purchases:full.purchase_check,postedJournals:posted.length,draftJournals:drafts.length,tbTotals:snapshot.trial_balance_totals,reportedTotals:snapshot.profit,tie,issues,signOff:signOffCheck({review,digestOk}),stock:{missing:full.stock_missing},closeGaps,warnings:(full.warnings||[]).filter((w:string)=>w!==STOCK_MISSING).map((w:string)=>({code:'PURCHASE_TEXT',label:'Purchase descriptions',detail:w}))});
 return {gate,review,sources:sources.rows,tie};
}
// Build 2817: the annual statements gate. The year-end report gate plus the checks only an annual pack has.
async function annualGateFor(tx:any,l:any,asOf:string){
 const pre=await reportSnapshot(tx,l,'Year end',asOf),g=await reportGateFor(tx,l,'Year end',asOf,pre),st=await statementsFrom(tx,l,pre.full);
 return {st,review:g.review,sources:g.sources,gate:annualGate({gate:g.gate,pack:st.readiness,statementProblems:st.statements?.problems??null})};
}
async function annualWorkbook({client,st,mark,banner,signedOff,asOf}:any){
 const book=new ExcelJS.Workbook(),draft=mark!=='FINAL',fmt='#,##0;(#,##0);-';
 const sheet=(name:string,title:string)=>{const w=book.addWorksheet(name);
  if(draft){w.addRow([banner||'DRAFT — NOT FOR RELEASE']).font={name:'Arial',size:10,bold:true,color:{argb:'FFC00000'}};w.properties.tabColor={argb:'FFC00000'};w.headerFooter.oddHeader='&C&B&K00C00000DRAFT — NOT FOR RELEASE';}
  else if(signedOff)w.addRow([signedOff]).font={name:'Arial',size:9,bold:true};
  w.addRow([`${client.name} · ${title}`]).font={name:'Arial',size:12,bold:true};w.addRow([`${st.reporting.framework}, ${st.reporting.edition}; as of ${asOf}`]).font={name:'Arial',size:9,italic:true};w.addRow([]);return w;};
 const lines=(w:any,blk:any)=>{w.addRow(['',`Year ended ${st.statements.period.ends_on}`,...(blk.has_prior?['Prior year']:[])]).font={name:'Arial',size:9,bold:true};
  for(const r of blk.rows){const row=w.addRow([r.label,r.kind==='heading'?null:r.current??null,...(blk.has_prior?[r.kind==='heading'?null:r.prior??'Not available']:[])]);row.font={name:'Arial',size:9,bold:['heading','subtotal','total'].includes(r.kind)};row.eachCell((c:any)=>{if(typeof c.value==='number')c.numFmt=fmt;});}
  w.columns.forEach((c:any,i:number)=>{c.width=i?18:56;});};
 const S=st.statements;
 lines(sheet('Profit or loss',S.profit_or_loss.title),S.profit_or_loss);if(S.other_comprehensive_income)lines(sheet('Other comprehensive income',S.other_comprehensive_income.title),S.other_comprehensive_income);lines(sheet('Financial position',S.financial_position.title),S.financial_position);
 if(S.changes_in_equity){const w=sheet('Changes in equity',S.changes_in_equity.title);for(const [label,blk] of [[`Year ended ${S.period.ends_on}`,S.changes_in_equity.current],['Prior year',S.changes_in_equity.prior]] as any[]){if(!blk)continue;w.addRow([label]).font={name:'Arial',size:9,bold:true};w.addRow(['',...blk.columns.map((c:any)=>c.label),'Total']).font={name:'Arial',size:9,bold:true};for(const r of blk.rows){const row=w.addRow([r.label,...blk.columns.map((c:any)=>r.cells[c.code]||0),r.total]);row.font={name:'Arial',size:9};row.eachCell((c:any)=>{if(typeof c.value==='number')c.numFmt=fmt;});}w.addRow([]);}w.columns.forEach((c:any,i:number)=>{c.width=i?18:46;});}
 if(S.cash_flow)lines(sheet('Cash flows',S.cash_flow.title),S.cash_flow);
 if(S.notes&&S.notes.items.length){const w=sheet('Notes',S.notes.title);
  for(const n of S.notes.items){w.addRow([`${n.number}. ${n.title}`]).font={name:'Arial',size:10,bold:true};
   for(const sec of n.sections){w.addRow([sec.label,'Year ended '+S.period.ends_on,...(S.profit_or_loss.has_prior||S.financial_position.has_prior?['Prior year']:[])]).font={name:'Arial',size:9,bold:true};
    for(const ac of sec.accounts)w.addRow([`  ${ac.code} ${ac.name}`,ac.amount]).font={name:'Arial',size:9};
    if(sec.rounding)w.addRow(['  Rounding',sec.rounding]).font={name:'Arial',size:9,italic:true};
    w.addRow(['Total '+sec.label.toLowerCase(),sec.total,sec.prior??'Not available']).font={name:'Arial',size:9,bold:true};}
   w.addRow([]);}
  w.getColumn(2).numFmt=fmt;w.getColumn(3).numFmt=fmt;w.columns.forEach((c:any,i:number)=>{c.width=i?20:60;});}
 if(S.partner_allocation){const A=S.partner_allocation,w=sheet('Profit allocation',A.title);w.addRow(['Partner','Share of profit and loss',`Amount (${A.unit_label})`]).font={name:'Arial',size:9,bold:true};
  for(const r of A.rows)w.addRow([r.partner_name,r.percent,r.amount]).font={name:'Arial',size:9};
  w.addRow(['Profit for the year','100%',A.total]).font={name:'Arial',size:9,bold:true};w.getColumn(3).numFmt=fmt;w.columns.forEach((c:any,i:number)=>{c.width=i?22:56;});}
 if(S.partner_equity&&S.partner_equity.built){const P=S.partner_equity,m=P.matrix,w=sheet('Partners accounts',P.title);w.addRow(['',...m.columns]).font={name:'Arial',size:9,bold:true};
  for(const r of m.rows)w.addRow([r.label,...r.cells]).font={name:'Arial',size:9,bold:!!r.total};
  w.addRow([`Amounts in ${P.unit_label}`]).font={name:'Arial',size:8,italic:true};w.columns.forEach((c:any,i:number)=>{c.width=i?20:56;});for(let i=2;i<=m.columns.length+1;i++)w.getColumn(i).numFmt=fmt;}
 const bytes=new Uint8Array(await book.xlsx.writeBuffer());let str='';for(let i=0;i<bytes.length;i+=16384)str+=String.fromCharCode(...bytes.subarray(i,i+16384));
 const safe=String(client.name||'client').replace(/[^A-Za-z0-9]+/g,'_').slice(0,60);
 return {mark:draft?'DRAFT':'FINAL',file_name:`${safe}_Annual_statements_${asOf}${draft?'_DRAFT':''}.xlsx`,mime_type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:btoa(str)};
}
async function reportSnapshot(tx:any,l:any,kind:string,asOf:string){
 const starts=reportWindow(l,kind,asOf),full=await report(tx,l,asOf);
 const inWindow=await tx`select x.account_code,x.debit,x.credit,x.activity_id,j.kind,j.reversal_of from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) where j.period_id=${l.period_id} and j.status='Posted' and j.journal_date>=${starts} and j.journal_date<=${asOf}`;
 const closing=new Set(full.journals.filter((j:any)=>j.kind==='Year close').map((j:any)=>j.journal_id)),lines=inWindow.filter((r:any)=>r.kind!=='Opening'&&r.kind!=='Year close'&&!closing.has(r.reversal_of));
 const tbTotals={debit:full.tb.reduce((n:number,a:any)=>n+Number(a.debit||0),0),credit:full.tb.reduce((n:number,a:any)=>n+Number(a.credit||0),0)};
 const notes=await snapshotNotesFor(tx,l,kind,asOf);
 return {full,snapshot:{report_kind:kind,starts_on:starts,as_of:asOf,profit:profitReport(lines),profit_by_activity:profitByActivity(lines,full.activities),year_to_date_profit:full.profit,trial_balance_totals:tbTotals,open_issues:full.issues,...(full.stock_missing?{stock_missing:true}:{}),...(notes?{notes}:{})}};
}
async function report(tx:any,l:any,to:string){
 if(to<day(l.starts_on)||to>day(l.ends_on))fail(400,'Choose an as-of date inside the financial year.');
 const posted=await tx`select x.*,j.kind,j.journal_date,j.reference,j.reversal_of from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) where j.period_id=${l.period_id} and j.status='Posted' and j.journal_date<=${to} order by j.journal_date,j.reference,x.line_no`;
 const accounts=await catalogue(tx),journals=await tx`select journal_id,kind,reference,journal_date,status,prepared_by,last_prepared_by,reviewed_by,review_note,revision from erp_private.ledger_journals where period_id=${l.period_id} order by created_at desc limit 500`;
 const opening=posted.filter((r:any)=>r.kind==='Opening'),movements=posted.filter((r:any)=>r.kind!=='Opening'),tb=trialBalance(accounts,opening,movements),closingIds=new Set(journals.filter((j:any)=>j.kind==='Year close').map((j:any)=>j.journal_id));
 const profitLines=posted.filter((r:any)=>r.kind!=='Opening'&&r.kind!=='Year close'&&!closingIds.has(r.reversal_of)),profit=profitReport(profitLines);
 const activities=await tx`select activity_id,activity_name,pack_code,is_primary,effective_from,effective_to from erp_private.client_activities where client_id=${l.client_id} order by is_primary desc,activity_name`;
 const profit_by_activity=profitByActivity(profitLines,activities),week=isoWeek(new Date().toISOString().slice(0,10));
 const current_week={...week,as_of:week.ends_on<day(l.starts_on)?null:week.ends_on>day(l.ends_on)?day(l.ends_on):week.ends_on};
 const prior_year=await priorYear(tx,l),report_reviews=await tx`select review_id,report_kind,starts_on,as_of,prepared_note,status,prepared_by,reviewed_by,reviewed_at,review_note,created_at,revision,self_approval_override_id,requested_reviewer_id,erp_private.reviewer_label(requested_reviewer_id) requested_reviewer_name from erp_private.ledger_report_reviews where period_id=${l.period_id} order by created_at desc limit 100`;
 // A credit note of the year before the opening balances, once its adjustment is approved, is settled: it is never mapped or posted in this year, so no check of the report waits for it (20270306100000).
 const pending=await tx`select r.row_id,r.source_row,r.dataset,r.account_code,r.normalized,r.revision,v.source_revision,v.decision,j.journal_id,j.status as journal_status from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v using(row_id) left join erp_private.ledger_sources s on s.source_kind='Workbook row' and s.source_key=r.row_id::text left join erp_private.ledger_journals j on j.journal_id=s.journal_id
 where r.project_id=${l.project_id} and b.archived_at is null and not r.is_split_parent and r.dataset in ('Sales','Purchases','Expenditure','Non-eTIMS') and coalesce(nullif(r.normalized->>'date',''),b.period_start::text)>=${day(l.starts_on)} and coalesce(nullif(r.normalized->>'date',''),b.period_end::text)<=${to} and (j.status is distinct from 'Posted') and not erp_private.prior_year_settled(r.row_id) order by r.created_at,r.source_row limit 2001`;
 const assets=await tx`select * from erp_private.ledger_assets where period_id=${l.period_id} order by created_at`,charges=await tx`select c.*,j.status as journal_status from erp_private.ledger_asset_charges c join erp_private.ledger_journals j using(journal_id) where c.project_id=${l.project_id} and c.starts_on>=${day(l.starts_on)} and c.ends_on<=${to}`;
 const ppe_sources=await tx`select r.row_id,r.account_code,r.first_use_date,r.narration,r.normalized from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.ledger_assets a on a.source_row_id=r.row_id where r.project_id=${l.project_id} and b.archived_at is null and r.route=3 and not r.is_split_parent and a.asset_id is null and coalesce(nullif(r.normalized->>'date',''),b.period_start::text)>=${day(l.starts_on)} and coalesce(nullif(r.normalized->>'date',''),b.period_end::text)<=${to} limit 2000`;
 const pendingImports=await tx`select i.import_id from erp_private.period_imports i where i.project_id=${l.project_id} and i.starts_on>=${day(l.starts_on)} and i.ends_on<=${to} and i.status not in ('Superseded','Discarded') and not exists(select 1 from erp_private.ledger_sources s join erp_private.ledger_journals j using(journal_id) where s.source_kind='Period import' and (s.source_key=i.import_id::text or s.source_key like i.import_id::text||':%') and j.status='Posted')`;
 const pending_information=await pendingPurchases(tx,l.project_id,day(l.starts_on),to);
 const bankRows=await tx`select r.row_id,r.batch_id,b.bank_account_id,r.source_row,r.account_code,r.normalized from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.project_id=${l.project_id} and b.archived_at is null and not r.is_split_parent and r.dataset='Bank' and coalesce(nullif(r.normalized->>'date',''),b.period_start::text)>=${day(l.starts_on)} and coalesce(nullif(r.normalized->>'date',''),b.period_end::text)<=${to} order by r.source_row limit 20000`;
 const closeExplanations=await tx`select explanation_id,check_code,as_of,difference_cents,explanation,evidence_reference,status,prepared_by,reviewed_by,reviewed_at,review_note,revision from erp_private.bank_close_explanations where period_id=${l.period_id} and status in ('Submitted','Accepted') order by created_at desc`;
 const bank_register=await bankRegister(tx,l.client_id);
 const statements=await tx`select batch_id,bank_account_id,period_start,period_end,statement_opening,statement_closing,balance_status from erp_private.workbook_batches where project_id=${l.project_id} and dataset='Bank' and archived_at is null and period_end>=${day(l.starts_on)} and period_start<=${to}`;
 const bankClose=bankCloseChecks({bankRows,tb,explanations:closeExplanations,bankAccounts:bank_register.filter((b:any)=>b.status==='Active'||b.statements>0),statements});
 const payables=await payablesReport(tx,l,to);
 const unmappedRow=(await tx`select count(*)::int n,coalesce(sum(case when r.normalized->>'amount' ~ '^-?[0-9]+([.][0-9]+)?$' then (r.normalized->>'amount')::numeric else 0 end),0) value from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) where r.project_id=${l.project_id} and b.archived_at is null and not r.is_split_parent and r.dataset in ('Purchases','Expenditure','Non-eTIMS') and (r.route is null or r.category_code is null or r.account_code is null) and not erp_private.prior_year_settled(r.row_id) and coalesce(nullif(r.normalized->>'date',''),b.period_start::text)>=${day(l.starts_on)} and coalesce(nullif(r.normalized->>'date',''),b.period_end::text)<=${to}`)[0],unmapped={count:Number(unmappedRow.n),value:money(Number(unmappedRow.value))};
 const purchaseFacts=(await tx`select count(*) filter(where open_vat)::int unconfirmed,count(*) filter(where open_vat and no_vat)::int no_vat,count(*) filter(where generic)::int generic from (
  select r.normalized->>'vat_category'='Unconfirmed' and not (v.source_revision is not distinct from r.revision and coalesce(v.decision,'') in ('Eligible','Excluded') and coalesce(v.vat_rate_key,'')<>'') open_vat,
   coalesce(r.normalized->>'vat','')='' no_vat,
   regexp_replace(upper(btrim(coalesce(nullif(btrim(r.narration),''),r.normalized->>'description',''))),'\\s+',' ','g') ~ '^(E?TIMS|E?TIMS ?/ ?E?TIMS) (PURCHASES?|SUPPLIERS?)$' generic
  from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id) left join erp_private.tax_row_reviews v on v.row_id=r.row_id
  where r.project_id=${l.project_id} and b.archived_at is null and not r.is_split_parent and r.dataset='Purchases' and coalesce(nullif(r.normalized->>'date',''),b.period_start::text)>=${day(l.starts_on)} and coalesce(nullif(r.normalized->>'date',''),b.period_end::text)<=${to} and not erp_private.prior_year_settled(r.row_id)) x`)[0];
 const purchase_check=purchaseCheck({...purchaseFacts,pending:pending_information.total});
 const issues:string[]=bankClose.blocking.map((x:string)=>'Bank close – '+x);for(const c of payables.checks.filter((x:any)=>x.blocking))issues.push('Supplier ledger – '+c.label+': '+c.detail);if(pending_information.total)issues.push(pending_information.total+' credit note(s) are Pending information and excluded from posted figures. Complete original invoice details before relying on final totals.');if(pendingImports.length)issues.push(pendingImports.length+' sales/payroll summary import(s) still await independent posting.');if(!journals.some((j:any)=>j.kind==='Opening'&&j.status==='Posted'))issues.push('Opening balances are not yet independently posted.');
 if(purchaseFacts.unconfirmed)issues.push(purchase_check.blocking[0]);
 if(unmapped.count)issues.push(unmapped.count+' purchase/expenditure row(s) worth KES '+unmapped.value.toLocaleString('en-KE',{minimumFractionDigits:2})+' are not mapped to an account. Map them before the report is submitted.');
 const drafts=journals.filter((j:any)=>j.status!=='Posted');if(drafts.length)issues.push(drafts.length+' journal(s) await preparation or review.');
 if(pending.length)issues.push((pending.length>2000?'More than 2,000':pending.length)+' imported row(s) are not posted.');
 if(assets.some((x:any)=>x.status!=='Approved'))issues.push('Asset classifications or rate evidence still await approval.');
 if(ppe_sources.length)issues.push(ppe_sources.length+' PPE source(s) still need an asset and shared-rate record.');
 // A client that holds stock needs a posted stock count dated in the month the report ends in (27 Dec 2026). A service client that holds no stock is never asked.
 const stock_missing=!holdsNoStock(activities,to)&&!(await tx`select 1 from erp_private.ledger_journals where period_id=${l.period_id} and kind='Stock' and status='Posted' and journal_date between date_trunc('month',${to}::date)::date and ${to}::date and not exists(select 1 from erp_private.ledger_journals v where v.reversal_of=ledger_journals.journal_id and v.status='Posted') limit 1`).length;
 const warnings:string[]=[];if(stock_missing)warnings.push(STOCK_MISSING);warnings.push(...purchase_check.warnings);
 const balance=money(tb.reduce((sum:any,r:any)=>sum+r.net,0));if(balance!==0)issues.push('The trial balance is not balanced.');
 return {period:l,pending_information,purchase_check,stock_missing,unmapped,as_of:to,accounts,tb,profit,profit_by_activity,activities,current_week,prior_year,report_reviews,reviewers:await reviewCandidates(tx,(await tx`select client_id from erp_private.projects where project_id=${l.project_id}`)[0].client_id),data_cutoff:DATA_CUTOFF,journals,warnings,pending_sources:pending.slice(0,2000),pending_truncated:pending.length>2000,ppe_sources,assets,charges,issues,close_checks:[...bankClose.checks,...payables.checks],payables_summary:{register_in_use:payables.register_in_use,totals:payables.totals,unassigned:payables.unassigned},close_explanations:closeExplanations,bank_register,bank_status:bankClose.banks,ready_to_close:false,disclosure:'Client working papers. Only independently posted entries feed profit. Stock completeness, tax adjustments and annual return readiness require separate review; year closure and KRA filing export are not enabled here.'};
}

export async function annualTaxLedgerControl(tx:any,projectId:string,start:string,end:string){
 const periods=await tx`select * from erp_private.ledger_periods where project_id=${projectId} and starts_on=${start} and ends_on=${end}`;
 if(periods.length!==1)return {source_application:null,profit_before_tax:null,issues:['Set up the client financial-year ledger for this exact annual tax period before preparing the Source & Application schedule.']};
 const l=periods[0],data=await report(tx,l,day(l.ends_on)),schedule=sourceApplicationSchedule(data.tb);
 return {period_id:l.period_id,source_application:schedule,profit_before_tax:data.profit.profit_before_tax,issues:[...data.issues,...schedule.issues],disclosure:data.disclosure};
}

export async function ledgerAction(tx:any,a:any,p:any,storage:any){
 if(!String(p.action).startsWith('ledger_'))return undefined;
 if(a.category_code==='INTERN')fail(403,'Interns can access assigned tasks, not client accounting working papers.');
 if(String(p.action).startsWith('ledger_statement_map_'))return await statementMapAction(tx,a,p);
 if(p.action==='ledger_rate_add'){
  if(a.category_code!=='PARTNER')fail(403,'The Engagement Partner must add a dated shared-rate version.');
  const code=text(p.class_code,30);if(!/^[A-Z][A-Z0-9_]{1,29}$/.test(code))fail(400,'Use an uppercase class code.');
  const from=date(p.effective_from),to=date(p.effective_to);if(to<from)fail(400,'Choose a valid rate window.');
  await tx`select pg_advisory_xact_lock(hashtextextended(${code+':shared-rate'},0))`;
  if((await tx`select rate_id from erp_private.asset_class_rates where class_code=${code} and effective_from<=${to} and effective_to>=${from}`).length)fail(409,'This class already has a rate for these dates. Existing snapshots cannot be overwritten.');
  const exp=one(await tx`select code from erp_private.account_catalog where code=${text(p.expense_account,5)} and code between '67010' and '67070' and status='Active'`),contra=one(await tx`select code from erp_private.account_catalog where code=${text(p.contra_account,5)} and code between '15900' and '15980' and status='Active'`);
  return one(await tx`insert into erp_private.asset_class_rates(class_code,name,first_rate,annual_rate,later_basis_percentage,method,tax_cost_cap,expense_account,contra_account,effective_from,effective_to,source_reference,source_checked_on,scope,created_by) values(${code},${text(p.name,160)},${num(p.first_rate,0,100)},${num(p.annual_rate,0,100)},${num(p.later_basis_percentage,0,100)},'Equal instalments',${amount(p.tax_cost_cap,'statutory cost cap',true)},${exp.code},${contra.code},${from},${to},${text(p.source_reference,4000)},${date(p.source_checked_on)},${text(p.scope,2000)},${a.staff_id}) returning rate_id`);
 }
 const pid=uuid(p.project_id),project=one(await tx`select * from erp_private.projects where project_id=${pid} and deleted_at is null`);
 const rates=await tx`select * from erp_private.asset_class_rates order by class_code,effective_from desc`;
 if(p.action==='ledger_periods')return {project_year:scheduledYear((await tx`select year_end_month,year_end_day from erp_private.clients where client_id=${project.client_id}`)[0],(await tx`select starts_on,ends_on from erp_private.project_schedules where project_id=${pid} and deleted_at is null`)[0],nairobiDay()),periods:await tx`select * from erp_private.ledger_periods where project_id=${pid} order by starts_on desc`,rates,accounts:await chartCatalogue(tx,await catalogue(tx),project.client_id,new Date().toISOString().slice(0,10)),activities:await tx`select activity_id,activity_name,pack_code,is_primary,effective_from,effective_to from erp_private.client_activities where client_id=${project.client_id} order by is_primary desc,activity_name`,client:(await tx`select c.legal_entity_type,c.year_end_month,c.year_end_day,(select max(l.ends_on) from erp_private.ledger_periods l where l.client_id=c.client_id) latest_client_period_end from erp_private.clients c where c.client_id=${project.client_id}`)[0]};
 await tx`select pg_advisory_xact_lock(hashtextextended(${pid+':client-ledger'},0))`;
 if(p.action==='ledger_period_create'){
  leader(a);const c=one(await tx`select * from erp_private.clients where client_id=${project.client_id}`);
  if(!['Limited company','Sole proprietor','Partnership','Non-profit organisation','Foreign branch'].includes(c.legal_entity_type)||String(c.entity_evidence||'').trim().length<10||!c.year_end_month||!c.year_end_day)fail(400,'Confirm the client legal entity, supporting evidence and year-end in the profile first.');
  await requireRightChart(tx,project.client_id,'creating the client year');
  const start=date(p.starts_on),end=date(p.ends_on);if(end&&end<DATA_CUTOFF)fail(400,'The ERP holds data for periods ending 31 December 2025 onwards. Keep earlier periods in the client\u2019s previous records.');if(!start||!end||end<start||end.slice(5)!==String(c.year_end_month).padStart(2,'0')+'-'+String(c.year_end_day).padStart(2,'0'))fail(400,'Use the verified client year-end.');
  return one(await tx`insert into erp_private.ledger_periods(project_id,client_id,handling_firm_id,starts_on,ends_on,entity_type,entity_evidence,created_by) values(${pid},${project.client_id},${project.handling_firm_id},${start},${end},${c.legal_entity_type},${c.entity_evidence},${a.staff_id}) returning period_id`);
 }
 const l=await period(tx,uuid(p.period_id),pid);
 {const dec=await declarationAction(tx,a,p,l);if(dec!==undefined)return dec;}
 if(p.action==='ledger_read')return {sole_practice:await solePractice(tx,l.project_id),...await report(tx,l,p.as_of?date(p.as_of):day(l.ends_on)),rates};
 if(isFsverAction(p.action))return await statementVersionAction(tx,a,p,l,async(asOf:string)=>{const ann=await annualGateFor(tx,l,asOf);return {client:ann.st.client,reporting:ann.st.reporting,statements:ann.st.statements,gate_status:ann.gate.status,ready:ann.gate.ready===true&&ann.st.statements?.complete===true,problems:[...(ann.gate.checks||[]).filter((c:any)=>!c.ok).map((c:any)=>`${c.label}: ${c.detail}`)]};});
 if(p.action==='ledger_reporting_read')return await reportingRead(tx,l);
 if(p.action==='ledger_reporting_save')return await reportingSave(tx,a,l,p);
 {const yt=await yearTbAction(tx,a,l,p);if(yt!==undefined)return yt;}
 {const yc=await yearCloseAction(tx,a,l,p,newJournal);if(yc!==undefined)return yc;}
 {const cl=await yearClosureAction(tx,a,l,p,{report:()=>report(tx,l,day(l.ends_on)),newJournal});if(cl!==undefined)return cl;}
 {const ps=await partnerSharesAction(tx,a,l,p);if(ps!==undefined)return ps;}
 {const na=await notesAction(tx,a,l,p,async(asOf:string)=>await statementsFrom(tx,l,(await reportSnapshot(tx,l,'Year end',asOf)).full),p.as_of?date(p.as_of):day(l.ends_on));if(na!==undefined)return na;}
 {const al=await auditLockAction(tx,a,l,p,async(asOf:string)=>await statementsFrom(tx,l,(await reportSnapshot(tx,l,'Year end',asOf)).full),p.as_of?date(p.as_of):day(l.ends_on));if(al!==undefined)return al;}
 {const pa=await ppeAction(tx,a,l,p,async(asOf:string)=>(await reportSnapshot(tx,l,'Year end',asOf)).full,p.as_of?date(p.as_of):day(l.ends_on));if(pa!==undefined)return pa;}
 {const wa=await wordingAction(tx,a,l,p,async(asOf:string)=>await statementsFrom(tx,l,(await reportSnapshot(tx,l,'Year end',asOf)).full),p.as_of?date(p.as_of):day(l.ends_on));if(wa!==undefined)return wa;}
 {const qa=await partnerEquityAction(tx,a,l,p,async(asOf:string)=>await statementsFrom(tx,l,(await reportSnapshot(tx,l,'Year end',asOf)).full),p.as_of?date(p.as_of):day(l.ends_on));if(qa!==undefined)return qa;}
 {const sa=await schedulesAction(tx,a,l,p,async(asOf:string)=>await statementsFrom(tx,l,(await reportSnapshot(tx,l,'Year end',asOf)).full),p.as_of?date(p.as_of):day(l.ends_on));if(sa!==undefined)return sa;}
 {const pa=await pagesAction(tx,a,l,p,async(asOf:string)=>await statementsFrom(tx,l,(await reportSnapshot(tx,l,'Year end',asOf)).full),p.as_of?date(p.as_of):day(l.ends_on));if(pa!==undefined)return pa;}
 if(p.action==='ledger_comparatives_save')return await comparativesSave(tx,a,l,p);
 if(p.action==='ledger_comparatives_read')return await comparativesRead(tx,a,l,await report(tx,l,day(l.ends_on)));
 if(p.action==='ledger_comparatives_review')return await comparativesReview(tx,a,l,p,await report(tx,l,day(l.ends_on)));
 if(p.action==='ledger_pack_statements'||p.action==='ledger_pack_export'){
  const asOf=p.as_of?date(p.as_of):day(l.ends_on),ann=await annualGateFor(tx,l,asOf);
  if(p.action==='ledger_pack_statements')return {...ann.st,status:ann.gate.status,gate:ann.gate,sources:ann.sources};
  // Build 2817: the annual statements are a Draft on every sheet until the annual gate passes; the server refuses a final release with the open checks named.
  const final=p.final===true;
  if(final&&!ann.gate.ready)fail(400,'The final annual statements are blocked. '+ann.gate.checks.filter((c:any)=>!c.ok).map((c:any)=>`${c.label}: ${c.detail}`).join(' ')+' Download the draft instead.');
  let signedOff='';if(final&&ann.review){const who=(await tx`select erp_private.reviewer_label(${ann.review.reviewed_by}) n`)[0]?.n;signedOff=`FINAL — signed off by ${who||'the reviewer'} on ${String(ann.review.reviewed_at).slice(0,10)}`;}
  return {...await annualWorkbook({client:ann.st.client,st:ann.st,mark:ann.gate.ready&&final?'FINAL':'DRAFT',banner:annualBanner(ann.gate)||(final?'':'DRAFT — every check has passed; request the final release to issue it.'),signedOff,asOf}),gate:ann.gate};
 }
 if(p.action==='ledger_pack_assemble_read'||p.action==='ledger_pack_assemble')return await packAssembleAction(tx,a,l,p,{annualGateFor,storage,pdfLib,ExcelJS});
 {const ct=await clientTaxReportAction(tx,a,l,p,{gateFor:reportGateFor,pdfLib});if(ct!==undefined)return ct;}
 {const rn=await reportNotesAction(tx,a,l,p,{current:async(pack:any)=>pack.pack_kind==='Tax planning status'?fail(409,'The Tax planning status report was replaced by the client tax report. Issued copies stay on record and can be looked up, but not signed or filed.'):pack.pack_kind==='Annual filing pack'?(await packAssembleModel(tx,l,await annualGateFor(tx,l,pack.as_of),storage,pack.as_of)).fingerprint:await digest((await reportSnapshot(tx,l,pack.report_kind,pack.as_of)).snapshot)});if(rn!==undefined)return rn;}
 if(p.action==='ledger_pack_readiness'){
  const asOf=p.as_of?date(p.as_of):day(l.ends_on),ann=await annualGateFor(tx,l,asOf),base=ann.st.readiness,seen=new Set((base.checks||[]).map((c:any)=>c.code));
  // The pack checks keep their own rows; the report-gate checks (sources, journals, totals, sign-off, statements) are added beside them.
  const extra=ann.gate.checks.filter((c:any)=>!c.code.startsWith('A_')&&!seen.has(c.code)).map((c:any)=>({code:c.code,label:c.label,status:c.ok?'Pass':'Blocked',detail:c.detail||''}));
  const extraA=ann.gate.checks.filter((c:any)=>c.code==='A_STATEMENTS').map((c:any)=>({code:c.code,label:c.label,status:c.ok?'Pass':'Blocked',detail:c.detail||''}));
  const checks=[...(base.checks||[]).filter((c:any)=>c.code!=='LEDGER_REVIEW'),...extra.filter((c:any)=>c.code!=='SIGN_OFF'),...extraA,...extra.filter((c:any)=>c.code==='SIGN_OFF')],blocked=checks.filter((c:any)=>c.status==='Blocked');
  return {...base,checks,blocked:blocked.length,ready:ann.gate.ready_for_review,final:ann.gate.ready,status:ann.gate.status,warnings:ann.gate.warnings,summary:blocked.length?`Not final: ${blocked[0].label}. ${blocked[0].detail}`.trim():'All annual checks pass.',sources:ann.sources};
 }
 if(p.action==='ledger_debtors_read')return await debtorsRead(tx,l,p.as_of?date(p.as_of):day(l.ends_on));
 if(p.action==='ledger_payables_read')return await payablesReport(tx,l,p.as_of?date(p.as_of):day(l.ends_on));
 if(p.action==='ledger_supplier_save'||p.action==='ledger_supplier_build')return await supplierAction(tx,a,l,p);
 if(['ledger_bank_save','ledger_bank_suggest','ledger_bank_propose_chart'].includes(p.action))return await bankAccountAction(tx,a,l,p);
 if(['ledger_bank_fixit_read','ledger_bank_lines_map','ledger_bank_apply_rules','ledger_bank_rule_save','ledger_bank_starter_copy','ledger_bank_rule_review','ledger_bank_summary_read','ledger_bank_category_save','ledger_bank_category_retire'].includes(p.action))return await bankLineAction(tx,a,l,p);
 if(p.action==='ledger_receipt_allocate'||p.action==='ledger_receipt_reverse')return await receiptAction(tx,a,l,p);
 if(p.action==='ledger_report_submit'){
  if(a.category_code==='INTERN')fail(403,'A staff preparer must submit financial reports.');
  const kind=choice(p.report_kind,['Month','Quarter','Year to date','Year end']),asOf=date(p.as_of),note=text(p.prepared_note,2000);if(!asOf)fail(400,'Choose the report date.');if(note.length<10)fail(400,'Add a preparer note of at least 10 characters.');
  const {full,snapshot}=await reportSnapshot(tx,l,kind,asOf);
  if(full.unmapped.count)fail(400,`${full.unmapped.count} purchase/expenditure row(s) worth KES ${full.unmapped.value.toLocaleString('en-KE',{minimumFractionDigits:2})} are not mapped. Map them (or ask a Manager to review the automatic mapping) before submitting this report.`);
  if((await tx`select 1 from erp_private.ledger_report_reviews where period_id=${l.period_id} and report_kind=${kind} and as_of=${asOf} and status='Submitted'`).length)fail(409,'This report is already waiting for review.');
  const made=one(await tx`insert into erp_private.ledger_report_reviews(project_id,period_id,report_kind,starts_on,as_of,snapshot,snapshot_digest,prepared_note,prepared_by,requested_reviewer_id) values(${l.project_id},${l.period_id},${kind},${snapshot.starts_on},${asOf},${tx.json(snapshot)},${await digest(snapshot)},${note},${a.staff_id},${await chosenReviewer(tx,a,(await tx`select client_id from erp_private.projects where project_id=${l.project_id}`)[0].client_id,p.requested_reviewer_id)}) returning review_id,status,requested_reviewer_id`);
  await notifyReviewers(tx,l.client_id,`${kind} report as at ${asOf}`,'review:report:'+made.review_id,made.requested_reviewer_id);
  return {review_id:made.review_id,status:made.status};
 }
 if(p.action==='ledger_report_review'){
  leader(a);const r=one(await tx`select * from erp_private.ledger_report_reviews where review_id=${uuid(p.review_id)} and period_id=${l.period_id} for update`);rev(r,p);
  if(r.status!=='Submitted')fail(400,'Only a submitted report can be approved or returned.');const selfReason=overrideRequested(p),own=r.prepared_by===a.staff_id,selfAllowed=own&&await solePractice(tx,l.project_id);
  if(own&&!(selfAllowed&&selfReason&&p.status==='Approved'))fail(403,selfAllowed?selfApprovalHint(a,'report'):'A different Manager or Partner must review this report.');
  if(!own&&selfReason)fail(400,'You did not prepare this report, so approve it through the ordinary review without an override reason.');if(!own)await mustBeAskedReviewer(tx,a,r.requested_reviewer_id);
  const status=choice(p.status,['Approved','Returned']),note=text(p.review_note,2000);if(note.length<10)fail(400,'Enter a review note of at least 10 characters.');
  if(status==='Approved'){const {snapshot}=await reportSnapshot(tx,l,r.report_kind,day(r.as_of));if(await digest(snapshot)!==r.snapshot_digest)fail(409,'The posted figures or the client notes changed after this report was submitted. Return it so the preparer submits the current figures.');}
  const selfOverride:string|null=own?await recordSelfApproval(tx,a,'ledger_report_reviews',r.review_id,selfReason):null;
  await tx`update erp_private.ledger_report_reviews set status=${status},reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${note},self_approval_override_id=${selfOverride} where review_id=${r.review_id}`;await notifyOutcome(tx,r.prepared_by,l.client_id,`${r.report_kind} report`,status,note,'outcome:report:'+r.review_id+':'+status);return {ok:true,status};
 }
 if(p.action==='ledger_report_gate'){
  const asOf=date(p.as_of)||day(l.ends_on),kind=choice(p.report_kind||'Year to date',['Month','Quarter','Year to date','Year end']),g=await reportGateFor(tx,l,kind,asOf);
  return {report_kind:kind,as_of:asOf,gate:g.gate,sources:g.sources,tie:g.tie,review:g.review?{status:g.review.status,reviewed_at:g.review.reviewed_at}:null};
 }
 if(p.action==='ledger_report_export'){
  const asOf=date(p.as_of)||day(l.ends_on),kind=p.report_kind?choice(p.report_kind,['Month','Quarter','Year to date','Year end']):'Year to date',final=p.final===true;
  const pre=await reportSnapshot(tx,l,kind,asOf),{full,snapshot}=pre,client=one(await tx`select company_name,kra_pin,legal_entity_type from erp_private.clients where client_id=${l.client_id}`);
  const g=await reportGateFor(tx,l,kind,asOf,pre);
  // The final export is refused unless every check passes; a draft preview is always available and says so.
  if(final&&!g.gate.ready)fail(400,'The final report is blocked. '+g.gate.checks.filter((c:any)=>!c.ok).map((c:any)=>`${c.label}: ${c.detail}`).join(' ')+' Download the draft preview instead.');
  let signedOff='';if(final&&g.review){const who=(await tx`select erp_private.reviewer_label(${g.review.reviewed_by}) n`)[0]?.n;signedOff=`FINAL — signed off by ${who||'the reviewer'} on ${String(g.review.reviewed_at).slice(0,10)}${g.review.self_approval_override_id?', sole practitioner (prepared and approved by the same Partner)':''}`;}
  const out=await reportWorkbook({client,l,full,snapshot,mark:g.gate.ready&&final?'FINAL':'DRAFT',banner:draftBanner(g.gate)||(final?'':'DRAFT PREVIEW — every check has passed; request the final export to release it.'),signedOff});
  // Build 2890: every file produced is registered by the fingerprint of what it holds (a repeat download of the same content adds nothing).
  const pack_id=await registerPack(tx,a,l,{pack_kind:packKindForReport(kind),report_kind:kind,as_of:asOf,file_format:'xlsx',file_name:out.file_name,status_word:out.mark,fingerprint:await digest(snapshot),is_final:out.mark==='FINAL',review:g.review});
  return {...out,gate:g.gate,pack_id};
 }
 if(p.action==='ledger_account_read'){
  const code=text(p.account_code,5),to=p.as_of?date(p.as_of):day(l.ends_on);if(to<day(l.starts_on)||to>day(l.ends_on))fail(400,'Choose an as-of date inside this financial year.');return {lines:await tx`select x.*,j.reference,j.kind,j.journal_date,j.status,j.reviewed_by from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) where j.period_id=${l.period_id} and x.account_code=${code} and j.status='Posted' and j.journal_date<=${to} order by j.journal_date,j.reference,x.line_no limit 2001`};
 }
 if(p.action==='ledger_journal_read'){
  const j=one(await tx`select * from erp_private.ledger_journals where journal_id=${uuid(p.journal_id)} and period_id=${l.period_id}`),items=await lines(tx,j.journal_id);
  const chartAccounts=await chartCatalogue(tx,await catalogue(tx),l.client_id,day(j.journal_date||l.starts_on));
  const needsCheck=(await tx`select erp_private.is_junior_preparer(${j.prepared_by}) a,erp_private.is_junior_preparer(${j.last_prepared_by}) b`)[0],checker=j.checked_by?(await tx`select erp_private.reviewer_label(${j.checked_by}) n`)[0]?.n:null;
  return {journal:j,check:{needed:!!(needsCheck.a||needsCheck.b),checked_by:j.checked_by,checked_by_name:checker,checked_at:j.checked_at,check_note:j.check_note},lines:items,accounts:chartAccounts,issues:journalIssues(items,chartAccounts,{kind:j.kind,entityType:l.entity_type,sourceSnapshot:j.source_snapshot}),...journalChecks(items,chartAccounts,j,l)};
 }
 if(p.action==='ledger_asset_read'){const asset=one(await tx`select * from erp_private.ledger_assets where asset_id=${uuid(p.asset_id)} and period_id=${l.period_id}`);return {asset,rate:asset.rate_snapshot,calculation:assetCalculation(asset,asset.rate_snapshot,l.starts_on,l.ends_on)};}
 if(l.status!=='Open')fail(400,'This client year is closed. Its posted snapshot remains available.');
 if(p.action==='ledger_close_explanation_save'||p.action==='ledger_close_explanation_review'){
  // The difference is always recomputed on the server; the client never supplies the amount.
  const asOf=p.as_of?date(p.as_of):day(l.ends_on),current=(await report(tx,l,asOf)).close_checks.find((c:any)=>c.code==='STATEMENT_TO_LEDGER');
  if(p.action==='ledger_close_explanation_save'){
   if(!current?.difference_cents)fail(400,'There is no statement-to-ledger difference to explain.');
   const explanation=text(p.explanation,4000),evidence=text(p.evidence_reference,500);
   if(explanation.length<20)fail(400,'Explain the difference in at least 20 characters, for example which items are in transit and when they clear.');
   await tx`update erp_private.bank_close_explanations set status='Withdrawn' where period_id=${l.period_id} and check_code='STATEMENT_TO_LEDGER' and status='Submitted' and prepared_by=${a.staff_id}`;
   return one(await tx`insert into erp_private.bank_close_explanations(project_id,period_id,check_code,as_of,difference_cents,explanation,evidence_reference,prepared_by) values(${pid},${l.period_id},'STATEMENT_TO_LEDGER',${asOf},${current.difference_cents},${explanation},${evidence},${a.staff_id}) returning explanation_id,difference_cents`);
  }
  leader(a);const e=one(await tx`select * from erp_private.bank_close_explanations where explanation_id=${uuid(p.explanation_id)} and period_id=${l.period_id} for update`);rev(e,p);
  if(e.status!=='Submitted'||e.prepared_by===a.staff_id)fail(403,'A different Manager or Partner must review this explanation.');
  const status=choice(p.status,['Accepted','Returned']),note=text(p.review_note,2000);if(note.length<10)fail(400,'Record a review conclusion of at least 10 characters.');
  if(status==='Accepted'&&Number(e.difference_cents)!==Number(current?.difference_cents||0))fail(409,'The difference has changed since this explanation was recorded. Return it and record a new one.');
  await tx`update erp_private.bank_close_explanations set status=${status},reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${note} where explanation_id=${e.explanation_id}`;
  return {ok:true,status};
 }
 if(project.status==='Archived')fail(400,'Archived projects cannot change client working papers.');
 if(p.action==='ledger_stock_read')return await stockRollsRead(tx,l);

 if(p.action==='ledger_opening_propose'){
  // Proposes this year's opening balances from the posted closing position of the year before it. Preview shows the lines and any difference to an opening journal that already exists;
  // save creates a Draft Opening journal (never posted here). A different Manager or Partner reviews and posts it through the usual opening journal steps.
  leader(a);
  // Without a chosen year the client's own year that ends the day before is used, also when it is kept in another project.
  const src=p.source_period_id?one(await tx`select * from erp_private.ledger_periods where period_id=${uuid(p.source_period_id)} and client_id=${l.client_id}`):(await tx`select * from erp_private.ledger_periods where client_id=${l.client_id} and ends_on=${l.starts_on}::date-1`)[0];
  if(!src)fail(404,'This client has no financial year in Nexus that ends the day before this one starts, or it belongs to a project you cannot open.');
  if(day(src.ends_on)>=day(l.starts_on)||new Date(Date.parse(day(src.ends_on))+86400000).toISOString().slice(0,10)!==day(l.starts_on))fail(400,'Choose the financial year that ends the day before this year starts.');
  const posted=await tx`select ln.account_code,ln.debit,ln.credit from erp_private.ledger_lines ln join erp_private.ledger_journals j using(journal_id) where j.period_id=${src.period_id} and j.status='Posted' and ln.account_code is not null`;
  if(!posted.length)fail(400,'The previous year has no posted entries to carry forward.');
  const accounts=await catalogue(tx),prop=proposeOpening({accounts,lines:posted,entityType:l.entity_type});
  if(prop.unknown_accounts.length)fail(400,`These accounts are not in the master catalogue, so the proposal stops: ${prop.unknown_accounts.slice(0,10).join(', ')}.`);
  if(!prop.lines.length)fail(400,'The previous year has no balances to carry forward.');
  if(!prop.balanced)fail(409,'The carried-forward balances do not balance. Review the previous year before proposing.');
  const existingJ=await tx`select journal_id,status,reference from erp_private.ledger_journals where period_id=${l.period_id} and kind='Opening' and status<>'Reversed' order by created_at`;
  const existingLines=existingJ.length?await tx`select ln.account_code,ln.debit,ln.credit from erp_private.ledger_lines ln where ln.journal_id=any(${tx.array(existingJ.map((x:any)=>x.journal_id))}::uuid[]) and ln.account_code is not null`:[];
  const variance=existingJ.length?openingVariance(prop.lines,existingLines):[];
  const base={ok:true,source_period_id:src.period_id,source_ends_on:day(src.ends_on),source_closed:src.status==='Closed',lines:prop.lines,total_debit:prop.total_debit,total_credit:prop.total_credit,profit_moved_to_retained:prop.profit_moved,retained_account:prop.retained_account,existing_opening:existingJ.map((x:any)=>({journal_id:x.journal_id,status:x.status,reference:x.reference})),variance};
  if(p.mode!=='save')return {...base,saved:false};
  if(existingJ.length)fail(409,'An opening journal already exists for this year. Compare it with the proposal (differences are listed) and correct it through the opening journal steps.');
  if(p.confirm_proposal!==true)fail(400,'Confirm that these closing balances are the ones to carry forward.');
  const items=normaliseLines(src.status==='Closed'?prop.lines.map((x:any)=>({...x,source_status:'Confirmed',source_reference:`Approved closing of the year to ${day(src.ends_on)}`})):prop.lines,accounts,{allowUnmapped:true,opening:true,entityType:l.entity_type});
  for(const code of [...new Set(items.filter((x:any)=>x.account_code).map((x:any)=>String(x.account_code)))]){
   let ok:any=await openingAccountApproved(tx,a,project.client_id,code,day(l.starts_on));
   if(!ok.ok&&ok.reason==='none'){
    await requireChartAccount(tx,project.client_id,code,day(l.starts_on));
    const acct=accounts.find((x:any)=>x.code===code);
    if(acct){await tx`insert into erp_private.client_account_mappings(client_id,source_account_code,source_account_name,erp_account_code,effective_from,status,created_by) values(${project.client_id},null,${acct.name},${code},${day(l.starts_on)},'Draft',${a.staff_id})`;ok={ok:true};}
   }
   if(!ok.ok)fail(400,openingAccountMessage(code,day(l.starts_on),ok));
  }
  const year=day(l.starts_on).slice(0,4);
  const made=await newJournal(tx,a,l,'Opening',{reference:'OPEN-'+year+'-CARRIED',journal_date:day(l.starts_on),description:`Opening balances carried forward from the year ended ${day(src.ends_on)}`,evidence:`Closing balances of ledger period ${src.period_id}, ${posted.length} posted lines`},items,{kind:'Prior year closing',source_period_id:src.period_id,source_period_end:day(src.ends_on),posted_lines:posted.length,profit_moved_to_retained:prop.profit_moved,retained_account:prop.retained_account.code});
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'ledger_journals','OPENING_PROPOSED_FROM_PRIOR_YEAR',${made.journal_id},${tx.json({source_period_id:src.period_id,lines:items.length,profit_moved_to_retained:prop.profit_moved})})`;
  return {...base,saved:true,journal_id:made.journal_id};
 }
 if(p.action==='ledger_stock_propose'){
  const plan=await stockJournalPlan(tx,l,p.control_id),items=normaliseLines(plan.lines,await catalogue(tx),{});
  return await newJournal(tx,a,l,'Stock',{reference:plan.reference,journal_date:plan.journal_date,description:plan.description,evidence:plan.evidence},items,plan.snapshot);
 }
 if(p.action==='ledger_journal_save'){
  const accounts=await catalogue(tx),kind=choice(p.kind,['Opening','Payroll','Adjustment','Stock']),items=normaliseLines(p.lines,accounts,{allowUnmapped:true,opening:kind==='Opening',payroll:kind==='Payroll',entityType:l.entity_type});
  // Balances typed in the client T-structure use the ERP account itself as the source. Where the client has no account setup for an ERP account
  // yet, a Draft setup (source = the ERP account name) is created from the opening date, and a different Manager or Partner activates it when
  // they post the opening journal, exactly as for imported accounts. Only chart accounts qualify.
  if(kind==='Opening')for(const code of [...new Set(items.filter((x:any)=>x.account_code).map((x:any)=>String(x.account_code)))]){
   let ok:any=await openingAccountApproved(tx,a,project.client_id,code,day(l.starts_on));
   if(!ok.ok&&ok.reason==='none'&&p.t_structure===true){
    await requireChartAccount(tx,project.client_id,code,day(l.starts_on));
    const acct=accounts.find((x:any)=>x.code===code);
    if(acct){await tx`insert into erp_private.client_account_mappings(client_id,source_account_code,source_account_name,erp_account_code,effective_from,status,created_by) values(${project.client_id},null,${acct.name},${code},${day(l.starts_on)},'Draft',${a.staff_id})`;ok={ok:true};}
   }
   if(!ok.ok)fail(400,openingAccountMessage(code,day(l.starts_on),ok));
  }
  if(p.journal_id){const j=one(await tx`select * from erp_private.ledger_journals where journal_id=${uuid(p.journal_id)} and period_id=${l.period_id} for update`);rev(j,p);edit(j,a);if(j.generated||j.kind!==kind)fail(400,'Generated source entries must be refreshed or reversed, not manually overwritten.');
   await writeLines(tx,j,items);await tx`update erp_private.ledger_journals set journal_date=${date(p.journal_date)},reference=${j.source_snapshot?.update_reference?j.reference:text(p.reference,100)},description=${text(p.description||'',2000,false)},evidence=${text(p.evidence||'',5000,false)},last_prepared_by=${a.staff_id},status='Draft' where journal_id=${j.journal_id}`;return {journal_id:j.journal_id};
  }return await newJournal(tx,a,l,kind,p,items);
 }
 if(p.action==='ledger_period_import_create'){
  await tx`select pg_advisory_xact_lock(hashtextextended(${project.client_id+':period-import'},0))`;
  const source=one(await tx`select * from erp_private.period_imports where import_id=${uuid(p.import_id)} and project_id=${pid}`);
  if((await tx`select amendment_id from erp_private.import_amendments where import_id=${source.import_id} and status in ('Approved','Reversing','Ready','Replacement saved')`).length)fail(409,'This summary is being amended. Finish or cancel the amendment before preparing another entry from it.');
  if(!['Submitted','Confirmed'].includes(source.status)||day(source.starts_on)<day(l.starts_on)||day(source.ends_on)>day(l.ends_on))fail(400,'Choose a submitted or confirmed import within this financial year. The import is reviewed when its journal is approved and posted.');
  const used=await tx`select journal_id,source_key from erp_private.ledger_sources where source_kind='Period import' and (source_key=${source.import_id} or source_key like ${source.import_id+':%'}) order by source_key`;
  if(used.length)return {journal_id:used[0].journal_id,journal_ids:used.map((x:any)=>x.journal_id),reused:true};
  let items:any[]=[];
  if(source.kind==='Sales'){
   if(source.source_type!=='ETIMS')fail(400,'Z / POS reports are used for bank comparison and cannot post to the ledger.');
   if(['WEEKLY','MONTH_TO_DATE'].includes(source.coverage_mode))fail(400,'Weekly and month-to-date sales updates cannot post. Submit a complete month or historical period.');
   if(source.coverage_mode==='LEGACY'){
    const fullMonth=day(source.starts_on).slice(8)==='01'&&day(source.ends_on)===new Date(Date.UTC(Number(day(source.ends_on).slice(0,4)),Number(day(source.ends_on).slice(5,7)),0)).toISOString().slice(0,10);
    const exactYear=(await tx`select period_id from erp_private.ledger_periods where project_id=${pid} and starts_on=${source.starts_on} and ends_on=${source.ends_on} limit 1`).length>0;
    if(!fullMonth&&!exactYear)fail(400,'Legacy sales coverage must be a full month or exact financial year before posting.');
   }
   const grouped=new Map<string,any[]>();for(const g of source.payload.groups){const ym=g.month||day(source.starts_on).slice(0,7);if(!/^\d{4}-\d{2}$/.test(ym))fail(400,'Sales summary rows need a valid month.');grouped.set(ym,[...(grouped.get(ym)||[]),g]);}
   const cross=await loadCrosswalk(tx),signed=(code:string,value:number,description:string,month:string)=>({account_code:code,debit:Math.max(value,0)/100,credit:Math.max(-value,0)/100,source_status:'Confirmed',source_reference:source.import_id+':'+month,description});
   const journalIds:string[]=[];
   for(const [ym,groups] of [...grouped.entries()].sort(([a],[b])=>a.localeCompare(b))){
    const periodMonthEnd=new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7)),0)).toISOString().slice(0,10),journalDate=periodMonthEnd>day(l.ends_on)?day(l.ends_on):periodMonthEnd;
    const codes:any=Object.fromEntries(['16%','8%','0%','Exempt'].map(k=>[k,revenueAccount(cross,{vat_category:k},journalDate)]));
    if(groups.some((g:any)=>(cashAmount(g.net)||cashAmount(g.vat))&&!codes[g.vat_category]))fail(400,'No approved revenue account is set for this sales category and date.');
    const monthItems:any[]=[];
    for(const g of groups){const net=cashAmount(g.net),vat=cashAmount(g.vat);if(net||vat)monthItems.push(signed('10060',net+vat,'Sales summary '+g.vat_category,ym),signed(codes[g.vat_category],-net,'Net sales '+g.vat_category,ym),...(vat?[signed('21020',-vat,'Output VAT '+g.vat_category,ym)]:[]));}
    if(!monthItems.length)continue;
    const key=source.import_id+':'+ym,result=await newJournal(tx,a,l,'Sales',{journal_date:journalDate,reference:'SALES-'+ym+'-'+source.import_id.slice(0,8),evidence:'Confirmed eTIMS import '+source.import_id+'; '+source.review_note,description:'Reviewed eTIMS sales summary '+ym},monthItems,{kind:'Period import',import_id:source.import_id,month:ym,source_hash:source.source_hash},true);
    await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id,source_revision) values('Period import',${key},${result.journal_id},${pid},${source.revision})`;
    journalIds.push(result.journal_id);
   }
   if(!journalIds.length)fail(400,'A zero summary needs no accounting entry.');
   return {journal_id:journalIds[0],journal_ids:journalIds};
  }else{const made=await payrollDraft(tx,a,l,project,source,true);return {journal_id:made.journal_id,reused:made.reused||false,review:made.review};}
  if(!items.length)fail(400,'A zero summary needs no accounting entry.');
  if(source.activity_id)items=items.map((x:any)=>String(x.account_code||'')>='40000'?{...x,activity_id:source.activity_id}:x);
  const result=await newJournal(tx,a,l,source.kind,{journal_date:day(source.ends_on),reference:source.kind.toUpperCase()+'-'+day(source.starts_on)+'-'+source.import_id.slice(0,8),evidence:'Confirmed import '+source.import_id+'; '+source.review_note,description:'Reviewed '+source.kind.toLowerCase()+' category/control totals'},items,{kind:'Period import',import_id:source.import_id,source_hash:source.source_hash},true);
  await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id,source_revision) values('Period import',${source.import_id},${result.journal_id},${pid},${source.revision})`;return result;
 }
 if(p.action==='ledger_withholding_create'){
  // Tax withheld on payments for one month becomes one journal: debit what was owed to the payee, credit withholding income tax payable.
  const month=date(p.month);if(!month)fail(400,'Choose the month.');
  const start=month.slice(0,8)+'01',end=new Date(Date.UTC(Number(start.slice(0,4)),Number(start.slice(5,7)),0)).toISOString().slice(0,10);
  if(start<day(l.starts_on)||end>day(l.ends_on))fail(400,'Choose a month within this financial year.');
  await tx`select pg_advisory_xact_lock(hashtextextended(${project.client_id+':withholding'},0))`;
  const lines=await tx`select * from erp_private.withholding_lines where project_id=${pid} and status='Active' and journal_id is null and tax_withheld>0 and payment_date between ${start} and ${end} order by payment_date,line_id for update`;
  if(!lines.length)fail(400,'There is no withholding for this month that is not already in a journal.');
  const noAccount=lines.filter((x:any)=>!x.counter_account);if(noAccount.length)fail(400,`Choose the account to debit for ${noAccount.length} line${noAccount.length===1?'':'s'} (${noAccount.slice(0,3).map((x:any)=>x.payee_name).join(', ')}).`);
  const debits=new Map<string,number>();let total=0;
  for(const x of lines){const cents=Math.round(Number(x.tax_withheld)*100);total+=cents;debits.set(x.counter_account,(debits.get(x.counter_account)||0)+cents);}
  const ref='WHT-'+start.slice(0,7),items=[...debits.entries()].map(([code,cents])=>({account_code:code,debit:cents/100,credit:0,source_status:'Confirmed',source_reference:ref,description:'Tax withheld from payees'})).concat([{account_code:'21606',debit:0,credit:total/100,source_status:'Confirmed',source_reference:ref,description:`Withholding income tax payable ${start.slice(0,7)}`}]);
  const result=await newJournal(tx,a,l,'Adjustment',{journal_date:end,reference:ref+'-'+lines[0].line_id.slice(0,4),evidence:`Withholding schedule ${start.slice(0,7)}: ${lines.length} line${lines.length===1?'':'s'}`,description:'Tax withheld on payments, from the reviewed withholding schedule'},items,{kind:'Withholding schedule',month:start,line_ids:lines.map((x:any)=>x.line_id)},true);
  await tx`update erp_private.withholding_lines set journal_id=${result.journal_id} where line_id=any(${tx.array(lines.map((x:any)=>x.line_id))}::uuid[])`;
  await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id) values('Withholding schedule',${result.journal_id},${result.journal_id},${pid})`;
  return {...result,lines:lines.length,tax_withheld:total/100};
 }
 if(p.action==='ledger_tax_transfer_create'){
  // Tax & Returns step 4: an approved VAT return drafts one transfer journal (input VAT and VAT withheld into 21020). It is posted
  // through the ordinary journal review by a different Manager or Partner, and only once the return is filed. An amendment reverses
  // the earlier posted transfer in the same journal. The journal is generated: it is refreshed or reversed, never typed over.
  const c=one(await tx`select tc.* from erp_private.tax_cases tc join erp_private.projects pr on pr.project_id=tc.project_id where tc.case_id=${uuid(p.case_id)} and pr.client_id=${project.client_id} and tc.deleted_at is null and erp_private.project_allowed(tc.project_id) for update of tc`);
  if(c.kind!=='VAT')fail(400,'Only a VAT return drafts a transfer journal. Other returns reach the TB through their own source journals.');
  if(!['Locked','Filed'].includes(c.status))fail(400,'Draft the transfer once the return is approved (Locked) or filed.');
  if(day(c.ends_on)<day(l.starts_on)||day(c.ends_on)>day(l.ends_on))fail(400,'Choose the financial year that contains the end of this return period.');
  await tx`select pg_advisory_xact_lock(hashtextextended(${c.case_id+':tax-transfer'},0))`;
  if((await tx`select 1 from erp_private.ledger_sources where source_kind=${TRANSFER_SOURCE} and source_key=${c.case_id}`).length)fail(409,'This return already has a transfer journal. Open it on the ledger.');
  let previous:any[]=[],replaces:string|null=null;
  if(c.amends_case_id){
   const earlier=(await tx`select s.journal_id,j.status from erp_private.ledger_sources s join erp_private.ledger_journals j using(journal_id) where s.source_kind=${TRANSFER_SOURCE} and s.source_key=${c.amends_case_id}`)[0];
   if(earlier&&earlier.status!=='Posted')fail(409,'The transfer for the return being amended is not posted yet. Post or return it first.');
   if(earlier){previous=await tx`select account_code,debit,credit,source_reference from erp_private.ledger_lines where journal_id=${earlier.journal_id}`;replaces=earlier.journal_id;}
  }
  const result=c.review_snapshot?.result||c.result,reference=transferReference(c.kind,day(c.starts_on),c.amendment_no);
  const t=vatTransferLines({result,reference,previous});
  if(t.empty)fail(400,'The return claims no input VAT or withholding credit, so there is nothing to transfer.');
  if(!t.balanced)fail(400,'The transfer does not balance. Refresh the return figures and try again.');
  const made=await newJournal(tx,a,l,'Adjustment',{journal_date:day(c.ends_on),reference,description:`VAT return ${day(c.starts_on)} to ${day(c.ends_on)}${c.amendment_no?` (amendment ${c.amendment_no})`:''}: input VAT and VAT withheld transferred to 21020`,
   evidence:`Tax return ${c.case_id}, status ${c.status}`},t.lines,{kind:TRANSFER_SOURCE,case_id:c.case_id,amendment_no:c.amendment_no,replaces_journal_id:replaces},true);
  await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id,source_revision) values(${TRANSFER_SOURCE},${c.case_id},${made.journal_id},${pid},${c.revision})`;
  return {...made,reference,total:t.total};
 }
 if(p.action==='ledger_tax_penalty_create'){
  // KRA penalty and interest journal (18 Dec 2026): drafted from the charge KRA raised, posted through the ordinary journal review
  // by a different Manager or Partner. It never changes a return or a payment.
  const head=String(p.tax_head||'');if(!PENALTY_HEADS.includes(head))fail(400,'Choose the tax head KRA charged the penalty or interest on.');
  const month=String(p.period_month||'').slice(0,7);if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))fail(400,'Choose the tax period (month) the charge relates to.');
  const jd=date(p.journal_date);if(!jd)fail(400,'Enter the date KRA raised the charge.');
  if(jd<day(l.starts_on)||jd>day(l.ends_on))fail(400,'The charge date must fall within this financial year.');
  const evidence=text(p.evidence||'',1000,false).trim();if(evidence.length<10)fail(400,'Give the KRA source of the charge (iTax ledger, assessment or notice reference), at least 10 characters.');
  const penalty=p.penalty==null||p.penalty===''?0:amount(p.penalty,'penalty'),interest=p.interest==null||p.interest===''?0:amount(p.interest,'interest');
  let notice:any=null;
  if(p.kra_case_id){notice=one(await tx`select case_id,notice_reference from erp_private.kra_cases where case_id=${uuid(p.kra_case_id)} and client_id=${project.client_id}`);}
  await tx`select pg_advisory_xact_lock(hashtextextended(${project.client_id+':tax-penalty'},0))`;
  const open=(await tx`select j.reference from erp_private.ledger_sources s join erp_private.ledger_journals j using(journal_id) where s.source_kind=${PENALTY_SOURCE} and s.project_id=${pid} and j.status not in ('Posted','Reversed') and j.source_snapshot->>'tax_head'=${head} and j.source_snapshot->>'period_month'=${month}`)[0];
  if(open)fail(409,`A penalty journal for ${head} ${month} (${open.reference}) is still waiting for review. Post or return it first.`);
  const n=Number((await tx`select count(*)::int n from erp_private.ledger_sources s join erp_private.ledger_journals j using(journal_id) where s.source_kind=${PENALTY_SOURCE} and s.project_id=${pid} and j.source_snapshot->>'tax_head'=${head} and j.source_snapshot->>'period_month'=${month}`)[0].n)+1;
  const reference=penaltyReference(head,month,n),t=penaltyJournalLines({penalty,interest,reference,head,month});
  if(t.problem)fail(400,t.problem);if(t.empty)fail(400,'Enter the penalty, the interest or both.');if(!t.balanced)fail(400,'The journal does not balance.');
  const made=await newJournal(tx,a,l,'Adjustment',{journal_date:jd,reference,description:`KRA penalty and interest, ${head} ${month}`,evidence:evidence+(notice?`; KRA notice ${notice.notice_reference||notice.case_id}`:'')},t.lines,
   {kind:PENALTY_SOURCE,tax_head:head,period_month:month,penalty,interest,kra_case_id:notice?.case_id||null},true);
  await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id) values(${PENALTY_SOURCE},${project.client_id+':'+reference},${made.journal_id},${pid})`;
  return {...made,reference,total:t.total};
 }
 if(p.action==='ledger_generate_sources')return await generateSource(tx,a,l,p);
 if(p.action==='ledger_payroll_create'){
  const items=payrollJournal(p),snapshot={kind:'Payroll control',inputs:{...p,action:undefined}};
  if(p.journal_id){const j=one(await tx`select * from erp_private.ledger_journals where journal_id=${uuid(p.journal_id)} and period_id=${l.period_id} for update`);rev(j,p);edit(j,a);if(j.kind!=='Payroll'||j.source_snapshot.kind!=='Payroll control')fail(400,'Edit a draft payroll control entry.');await writeLines(tx,j,items);await tx`update erp_private.ledger_journals set reference=${text(p.reference,100)},journal_date=${date(p.journal_date)},evidence=${text(p.evidence,5000)},source_snapshot=${tx.json(snapshot)},last_prepared_by=${a.staff_id},status='Draft' where journal_id=${j.journal_id}`;return {journal_id:j.journal_id};}
  return await newJournal(tx,a,l,'Payroll',p,items,snapshot,true);
 }
 if(p.action==='ledger_payroll_journal_preview'||p.action==='ledger_payroll_journal_create'){
  const imp=one(await tx`select * from erp_private.period_imports where import_id=${uuid(p.import_id)} and project_id=${pid} and kind='Payroll' for update`);
  return await payrollDraft(tx,a,l,project,imp,p.action==='ledger_payroll_journal_create');
 }
 if(p.action==='ledger_journal_metadata'){
  const j=one(await tx`select * from erp_private.ledger_journals where journal_id=${uuid(p.journal_id)} and period_id=${l.period_id} for update`);rev(j,p);edit(j,a);const at=date(p.journal_date);if(j.kind==='Depreciation'&&at!==day(j.journal_date))fail(400,'The depreciation date follows its reserved calculation period.');
  await tx`update erp_private.ledger_journals set reference=${j.source_snapshot?.update_reference?j.reference:text(p.reference,100)},journal_date=${at},description=${text(p.description||'',2000,false)},evidence=${text(p.evidence,5000)},last_prepared_by=${a.staff_id},status='Draft' where journal_id=${j.journal_id}`;return {journal_id:j.journal_id};
 }
 // Fix one flagged line without touching the uploaded workbook. The original source rows stay exactly as uploaded; the change, the reason and the person
 // are recorded on the entry, the entry goes back to Draft, and the whole entry is checked again so nothing is sent for review with an open exception.
 if(p.action==='ledger_journal_line_fix'){
  const j=one(await tx`select * from erp_private.ledger_journals where journal_id=${uuid(p.journal_id)} and period_id=${l.period_id} for update`);rev(j,p);edit(j,a);
  if(j.generated)fail(400,'A generated journal is corrected by refreshing its sources, not by editing a line.');
  if(j.kind==='Reversal')fail(400,'A reversal mirrors its original and cannot be edited line by line.');
  const reason=text(p.reason,1000);if(reason.length<10)fail(400,'Give a reason of at least 10 characters for the correction.');
  const lineNo=Math.trunc(Number(p.line_no));if(!Number.isInteger(lineNo)||lineNo<1)fail(400,'Choose the line to correct.');
  const row=one(await tx`select * from erp_private.ledger_lines where journal_id=${j.journal_id} and line_no=${lineNo} for update`);
  const code=p.account_code==null||String(p.account_code).trim()===''?(row.account_code||''):String(p.account_code).trim();
  const debit=p.debit==null||p.debit===''?Number(row.debit):amount(p.debit,'debit'),credit=p.credit==null||p.credit===''?Number(row.credit):amount(p.credit,'credit');
  if(debit<0||credit<0||(debit&&credit))fail(400,'Enter either a debit or a credit on the line. Not both, and not a negative amount.');
  if(code){
   const acct=(await catalogue(tx)).find((x:any)=>x.code===code);
   if(!acct||acct.status!=='Active'||acct.is_legacy)fail(400,`ERP account ${code} is not an active detailed account.`);
   await requireChartAccount(tx,l.client_id,code,day(j.journal_date||l.starts_on));
  }
  const before={account_code:row.account_code||null,debit:Number(row.debit),credit:Number(row.credit)},after={account_code:code||null,debit,credit};
  if(before.account_code===after.account_code&&before.debit===after.debit&&before.credit===after.credit)fail(400,'Nothing was changed on this line.');
  await tx`update erp_private.ledger_lines set account_code=${code||null},debit=${debit},credit=${credit} where journal_id=${j.journal_id} and line_no=${lineNo}`;
  // A pending client mapping created by this preparer for the same source row follows the corrected account; reviewed mappings are never changed here.
  if(j.kind==='Opening'&&code&&before.account_code!==code){
   const srcRow=Number(String(row.source_reference||'').match(/\|\s*row\s+(\d+)\s*$/i)?.[1]),map=(j.source_snapshot?.source_rows||[]).find((x:any)=>Number(x.source_row)===srcRow)?.client_mapping_id;
   if(map)await tx`update erp_private.client_account_mappings set erp_account_code=${code} where mapping_id=${map} and status='Draft' and created_by=${a.staff_id}`;
  }
  const entry={line_no:lineNo,source_row:Number(String(row.source_reference||'').match(/\|\s*row\s+(\d+)\s*$/i)?.[1])||null,before,after,reason,by:a.staff_id,at:new Date().toISOString()};
  const snapshot={...(j.source_snapshot||{}),corrections:[...(Array.isArray(j.source_snapshot?.corrections)?j.source_snapshot.corrections:[]),entry].slice(-500)};
  await tx`update erp_private.ledger_journals set source_snapshot=${tx.json(snapshot)},last_prepared_by=${a.staff_id},status='Draft' where journal_id=${j.journal_id}`;
  const fresh=one(await tx`select * from erp_private.ledger_journals where journal_id=${j.journal_id}`),chartAccounts=await chartCatalogue(tx,await catalogue(tx),l.client_id,day(fresh.journal_date||l.starts_on));
  return {ok:true,journal_id:j.journal_id,revision:fresh.revision,...journalChecks(await lines(tx,j.journal_id),chartAccounts,fresh,l)};
 }
 if(p.action==='ledger_journal_refresh'){
  const j=one(await tx`select * from erp_private.ledger_journals where journal_id=${uuid(p.journal_id)} and period_id=${l.period_id} for update`);rev(j,p);edit(j,a);
  if(j.source_snapshot.kind!=='Workbook')fail(400,'Only a generated workbook journal can refresh its sources.');
  const cross=j.kind==='Sales'?await loadCrosswalk(tx):[],rows=await reviewedRows(tx,pid,j.source_snapshot.rows.map((r:any)=>r.row_id)),items=rows.flatMap((r:any)=>j.kind==='Sales'?salesLines(r,cross):costJournal(r));
  await writeLines(tx,j,items);await tx`update erp_private.ledger_journals set source_snapshot=${tx.json({kind:'Workbook',rows:rows.map(sourceShape),digest:await digest(rows.map(sourceShape))})},last_prepared_by=${a.staff_id},status='Draft' where journal_id=${j.journal_id}`;return {journal_id:j.journal_id};
 }
 if(p.action==='ledger_journal_check'){
  if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'A Supervisor, Manager or Partner must check this entry.');
  const j=one(await tx`select * from erp_private.ledger_journals where journal_id=${uuid(p.journal_id)} and period_id=${l.period_id} for update`);rev(j,p);
  if(j.status!=='Submitted')fail(400,'Only a submitted entry can be checked.');
  if(isPreparationParticipant(a.staff_id,j.prepared_by,j.last_prepared_by))fail(403,'You prepared or edited this entry. A different Supervisor, Manager or Partner must check it.');
  if(j.checked_by)fail(409,'This entry has already been checked.');
  const outcome=choice(p.outcome,['Checked','Returned']),note=text(p.check_note,5000);if(note.length<10)fail(400,'Enter a check note of at least 10 characters.');
  const what=`${j.kind==='Opening'?'opening balances':j.kind.toLowerCase()+' journal'} ${j.reference}`;
  if(outcome==='Returned'){await tx`update erp_private.ledger_journals set status='Returned',reviewed_by=${a.staff_id},review_note=${note} where journal_id=${j.journal_id}`;await notifyOutcome(tx,j.last_prepared_by||j.prepared_by,l.client_id,what,'Returned',note,'outcome:journal:'+j.journal_id+':'+Date.now());return {ok:true,status:'Returned',journal_id:j.journal_id};}
  await tx`update erp_private.ledger_journals set checked_by=${a.staff_id},checked_at=now(),check_note=${note} where journal_id=${j.journal_id}`;
  await notifyReviewers(tx,l.client_id,`${what} (checked, ready to approve)`,'review:journal-checked:'+j.journal_id+':'+Date.now());
  return {ok:true,status:'Checked',journal_id:j.journal_id};
 }
 if(['ledger_journal_submit','ledger_journal_review'].includes(p.action)){
  const j=one(await tx`select * from erp_private.ledger_journals where journal_id=${uuid(p.journal_id)} and period_id=${l.period_id} for update`);rev(j,p);
  if(p.action==='ledger_journal_submit'){edit(j,a);const currentLines=await lines(tx,j.journal_id),issues=journalIssues(currentLines,await chartCatalogue(tx,await catalogue(tx),l.client_id,day(j.journal_date||l.starts_on)),{kind:j.kind,entityType:l.entity_type,sourceSnapshot:j.source_snapshot});if(j.kind==='Opening')for(const line of currentLines.filter((x:any)=>x.account_code)){const ok=await openingAccountApproved(tx,a,project.client_id,String(line.account_code),day(l.starts_on));if(!ok.ok)issues.push(`Line ${line.line_no}: ${openingAccountMessage(String(line.account_code),day(l.starts_on),ok)}`);}if(issues.length)fail(400,issues.join(' '));await sourceCheck(tx,j);await tx`update erp_private.ledger_journals set status='Submitted',last_prepared_by=${a.staff_id},updated_at=now() where journal_id=${j.journal_id}`;await notifyReviewers(tx,l.client_id,`${j.kind==='Opening'?'opening balances':j.kind.toLowerCase()+' journal'} ${j.reference}`,'review:journal:'+j.journal_id+':'+Date.now());}
  else{leader(a);
   // Partner self-approval override: only to post, only by a Partner who prepared it, with a recorded reason. An opening TB in any firm that is not a declared
   // partnership; any other journal only in a declared sole practice.
   const selfReason=overrideRequested(p),own=isPreparationParticipant(a.staff_id,j.prepared_by,j.last_prepared_by),selfAllowed=own&&(j.kind==='Opening'||await solePractice(tx,l.project_id));
   if(j.status!=='Submitted'||(own&&!(selfReason&&selfAllowed&&p.status==='Posted')))fail(403,own&&j.status==='Submitted'&&selfAllowed&&a.category_code==='PARTNER'?selfApprovalHint(a,j.kind==='Opening'?'opening TB':'journal'):'A different Manager or Partner must review the submitted journal.');
   if(!own&&selfReason)fail(400,'You did not prepare this entry, so approve it through the ordinary review without an override reason.');
   const status=choice(p.status,['Posted','Returned']);let activated:string[]=[];
   if(status==='Posted'&&j.source_snapshot?.kind===TRANSFER_SOURCE){const tc=(await tx`select status from erp_private.tax_cases where case_id=${j.source_snapshot.case_id}`)[0];if(tc?.status!=='Filed')fail(409,'Post the VAT transfer once its return is filed on iTax and the filing is recorded.');}
   const selfOverride:string|null=own?await recordSelfApproval(tx,a,'ledger_journals',j.journal_id,selfReason):null;if(status==='Posted'){const jr=(await tx`select erp_private.is_junior_preparer(${j.prepared_by}) a,erp_private.is_junior_preparer(${j.last_prepared_by}) b`)[0];if(jr.a||jr.b){if(!j.checked_by)fail(409,'This entry was prepared by an Assistant. A Supervisor, Manager or Partner must check it before it can be approved and posted.');if(j.checked_by===a.staff_id)fail(403,'You checked this entry. A different Manager or Partner must approve and post it.');}}if(status==='Posted'){await requireOpeningTb(tx,l.client_id,l.project_id,l.period_id,j.kind);const chart=await approvedChart(tx,l.client_id,day(j.journal_date||l.starts_on)),outside=chart?(await lines(tx,j.journal_id)).filter((x:any)=>x.account_code&&(Number(x.debit)||Number(x.credit))&&!chart.codes.has(x.account_code)):[];if(outside.length)fail(400,`Return this journal: ${[...new Set(outside.map((x:any)=>x.account_code))].map((c:any)=>chartMessage(c)).join(' ')}`);await sourceCheck(tx,j);await confirmJournalSources(tx,a,project,j,l,p.review_note,selfReason);activated=await activateJournalMappings(tx,a,project.client_id,j,l,await lines(tx,j.journal_id),selfOverride);}await tx`update erp_private.ledger_journals set status=${status},reviewed_by=${a.staff_id},review_note=${text(p.review_note,5000)},self_approval_override_id=${selfOverride} where journal_id=${j.journal_id}`;if(!selfOverride)await notifyOutcome(tx,j.last_prepared_by||j.prepared_by,l.client_id,`${j.kind==='Opening'?'opening balances':j.kind.toLowerCase()+' journal'} ${j.reference}`,status,text(p.review_note,5000),'outcome:journal:'+j.journal_id+':'+Date.now());return {ok:true,journal_id:j.journal_id,activated_mapping_count:activated.length};}
  return {ok:true,journal_id:j.journal_id};
 }
 if(p.action==='ledger_reverse'){
  leader(a);const j=one(await tx`select * from erp_private.ledger_journals where journal_id=${uuid(p.journal_id)} and period_id=${l.period_id}`);if(j.status!=='Posted'||j.kind==='Opening'||j.kind==='Reversal')fail(400,'Choose a posted movement journal. Opening corrections use an evidenced adjustment.');
  const original=await lines(tx,j.journal_id);return await newJournal(tx,a,l,'Reversal',{...p,reversal_of:j.journal_id},original.map((r:any)=>({...r,debit:r.credit,credit:r.debit,source_reference:j.reference})),{kind:'Reversal',original_journal_id:j.journal_id},true);
 }
 if(p.action==='ledger_asset_save'){
  const rate=one(rates.filter((r:any)=>r.rate_id===uuid(p.rate_id))),assetAccount=one((await catalogue(tx)).filter((x:any)=>x.code===String(p.asset_account)&&x.route===3&&x.status==='Active'&&!x.is_legacy));
  if(!assetClassAllowed(assetAccount.code,rate.class_code))fail(400,'Select the shared-rate class matching this asset account. Special assets require a supported separate adjustment.');
  const accountRate={...rate,covered_to:rateCoveredTo(rate,rates),expense_account:assetAccount.code==='15008'?'67060':rate.expense_account,contra_account:assetAccount.code==='15008'?'15970':rate.contra_account};
  let cost=amount(p.cost,'capitalised cost'),source=p.source_row_id?one(await reviewedRows(tx,pid,[uuid(p.source_row_id)])):null;
  if(source){costJournal(source);if(source.route!==3||source.account_code!==assetAccount.code)fail(400,'Map this purchase to the same PPE class account first.');const entry=costJournal(source)[0];cost=Number(entry.debit)-Number(entry.credit);if(cost<0)fail(400,'Asset credits and disposals need a controlled adjustment, not a new asset.');}
  const values={asset_name:text(p.asset_name,200),asset_account:assetAccount.code,first_use_date:source?.first_use_date?day(source.first_use_date):date(p.first_use_date),cost,business_percentage:num(p.business_percentage,0,100),noncommercial_vehicle:p.noncommercial_vehicle===true||p.noncommercial_vehicle==='true',opening_book_value:amount(p.opening_book_value,'opening carrying amount',true),opening_tax_value:amount(p.opening_tax_value,'opening tax value',true),complex_case:p.complex_case===true||p.complex_case==='true'};
  if(!values.first_use_date)fail(400,'Confirm the date first brought into use.');const calculation=assetCalculation(values,accountRate,l.starts_on,l.ends_on),evidence=text(p.evidence,5000);
  if(p.asset_id){const r=one(await tx`select * from erp_private.ledger_assets where asset_id=${uuid(p.asset_id)} and period_id=${l.period_id} for update`);rev(r,p);edit(r,a);if(r.source_row_id!==(source?.row_id||null))fail(400,'An asset source cannot be reassigned.');await tx`update erp_private.ledger_assets set asset_name=${values.asset_name},asset_account=${values.asset_account},first_use_date=${values.first_use_date},cost=${cost},business_percentage=${values.business_percentage},noncommercial_vehicle=${values.noncommercial_vehicle},opening_book_value=${values.opening_book_value},opening_tax_value=${values.opening_tax_value},complex_case=${values.complex_case},rate_id=${rate.rate_id},rate_snapshot=${tx.json(accountRate)},evidence=${evidence},last_prepared_by=${a.staff_id},status='Draft' where asset_id=${r.asset_id}`;return {asset_id:r.asset_id,calculation};}
  const result=one(await tx`insert into erp_private.ledger_assets(period_id,project_id,source_row_id,asset_name,asset_account,first_use_date,cost,business_percentage,noncommercial_vehicle,opening_book_value,opening_tax_value,complex_case,rate_id,rate_snapshot,evidence,prepared_by,last_prepared_by) values(${l.period_id},${pid},${source?.row_id||null},${values.asset_name},${values.asset_account},${values.first_use_date},${cost},${values.business_percentage},${values.noncommercial_vehicle},${values.opening_book_value},${values.opening_tax_value},${values.complex_case},${rate.rate_id},${tx.json(accountRate)},${evidence},${a.staff_id},${a.staff_id}) returning asset_id`);return {...result,calculation};
 }
 if(['ledger_asset_submit','ledger_asset_review','ledger_asset_read'].includes(p.action)){
  const asset=one(await tx`select * from erp_private.ledger_assets where asset_id=${uuid(p.asset_id)} and period_id=${l.period_id} for update`),rate=asset.rate_snapshot,result=assetCalculation(asset,rate,l.starts_on,l.ends_on);
  if(p.action==='ledger_asset_read')return {asset,rate,calculation:result};rev(asset,p);
  if(p.action==='ledger_asset_submit'){edit(asset,a);if(result.issues.length)fail(400,result.issues.join(' '));await tx`update erp_private.ledger_assets set status='Submitted',last_prepared_by=${a.staff_id} where asset_id=${asset.asset_id}`;}
  else{leader(a);if(asset.status!=='Submitted'||[asset.prepared_by,asset.last_prepared_by].includes(a.staff_id))fail(403,'A different Manager or Partner must review this asset.');const status=choice(p.status,['Approved','Returned']);if(status==='Approved'&&result.issues.length)fail(400,result.issues.join(' '));await tx`update erp_private.ledger_assets set status=${status},reviewed_by=${a.staff_id},review_note=${text(p.review_note,5000)} where asset_id=${asset.asset_id}`;}
  return {ok:true};
 }
 if(p.action==='ledger_depreciation_create'){
  const asset=one(await tx`select * from erp_private.ledger_assets where asset_id=${uuid(p.asset_id)} and period_id=${l.period_id}`);if(!['Submitted','Approved'].includes(asset.status))fail(400,'Submit the asset classification and class rate first. They are reviewed when the depreciation journal is approved and posted.');const start=date(p.starts_on),end=date(p.ends_on);if(start<day(l.starts_on)||end>day(l.ends_on)||end<start)fail(400,'Choose charge dates within the financial year.');
  const result=periodAssetCharge(assetCalculation(asset,asset.rate_snapshot,l.starts_on,l.ends_on),asset,l.starts_on,l.ends_on,start,end);if(result.issues.length||result.book_period==null||result.tax_period_projection==null)fail(400,result.issues.join(' ')||'Complete the asset calculation.');
  if(!result.book_period)fail(400,'No book depreciation arises for these dates.');
  const posted=await tx`select c.*,j.status from erp_private.ledger_asset_charges c join erp_private.ledger_journals j using(journal_id) where c.asset_id=${asset.asset_id} order by c.starts_on`;
  if(posted.some((x:any)=>day(x.starts_on)<=end&&day(x.ends_on)>=start))fail(409,'A depreciation charge already covers these dates. Open the existing journal.');
  const remaining=money(Number(result.book_annual)-posted.reduce((sum:number,x:any)=>sum+Number(x.book_charge),0)),charge=money(Math.min(result.book_period,remaining));if(charge<=0)fail(400,'The annual book charge has already been allocated.');
  const j=await newJournal(tx,a,l,'Depreciation',{...p,journal_date:end},[{account_code:asset.rate_snapshot.expense_account,debit:charge,credit:0,source_status:'Confirmed',source_reference:asset.asset_id},{account_code:asset.rate_snapshot.contra_account,debit:0,credit:charge,source_status:'Confirmed',source_reference:asset.asset_id}],{kind:'Depreciation',asset,calculation:result},true);
  await tx`insert into erp_private.ledger_asset_charges(asset_id,journal_id,project_id,starts_on,ends_on,snapshot,book_charge,tax_projection) values(${asset.asset_id},${j.journal_id},${pid},${start},${end},${tx.json({asset,rate:asset.rate_snapshot,result})},${charge},${result.tax_period_projection})`;return j;
 }
 // Suggested ERP accounts for the lines of an opening trial balance: what other clients of the firm mapped the same source to, and what the
 // account name means for this client's legal structure. Suggestions are never applied; the preparer still confirms each account.
 if(p.action==='ledger_opening_suggest'){
  const rows=(Array.isArray(p.rows)?p.rows:[]).slice(0,600).map((r:any)=>({key:String(r.key||'').slice(0,300),source_code:String(r.source_code||'').trim().slice(0,100),source_name:String(r.source_name||'').trim().slice(0,200)})).filter((r:any)=>r.key&&(r.source_code||r.source_name));
  if(!rows.length)return {suggestions:{},entity_type:l.entity_type};
  const accounts=await catalogue(tx),chart=await approvedChart(tx,project.client_id,day(l.starts_on));
  const codes=[...new Set(rows.map((r:any)=>r.source_code).filter(Boolean))],names=[...new Set(rows.map((r:any)=>normaliseName(r.source_name)).filter(Boolean))];
  const learned=await tx`select source_code,source_name,erp_account_code,clients from erp_private.firm_mapping_suggestions(${pid}::uuid,${tx.array(codes)}::text[],${tx.array(names)}::text[])`;
  const suggestions:any={};
  for(const r of rows){
   const s=suggestAccount({sourceCode:r.source_code,sourceName:r.source_name,entityType:l.entity_type,accounts,chart:chart?chart.codes:null,learned});
   if(s)suggestions[r.key]={...s,name:accounts.find((x:any)=>x.code===s.code)?.name||''};
  }
  return {suggestions,entity_type:l.entity_type,counted:Object.keys(suggestions).length,of:rows.length};
 }
 // The client's T-structure for the opening trial balance, from the approved chart in force on the opening date. The workbook uses the
 // standard six-column Opening TB layout with the ERP routing and TB item codes already filled, so the upload maps each line by exact pair.
 if(['ledger_opening_structure','ledger_opening_template'].includes(p.action)){
  const chart=await approvedChart(tx,project.client_id,day(l.starts_on));
  if(!chart)fail(409,'Approve the client chart of accounts before opening the T-structure. Open Client setup → Chart of accounts.');
  const t=openingStructure(await catalogue(tx),chart.codes);
  if(p.action==='ledger_opening_structure')return {...t,entity_type:l.entity_type,chart_effective_from:chart.effective_from,opening_date:day(l.starts_on)};
  const client=one(await tx`select company_name from erp_private.clients where client_id=${project.client_id}`);
  const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('Opening TB'),ts=wb.addWorksheet('T-structure'),rf=wb.addWorksheet('Read first');
  const heads=['Source account code','Source account name','ERP routing code','ERP TB item code','Debit (KES)','Credit (KES)'];
  ws.addRow(heads).font={bold:true};ws.columns=[{width:22},{width:44},{width:18},{width:18},{width:18},{width:18}];
  const flat=t.sections.flatMap((s:any)=>s.accounts);
  for(const x of flat){const r=ws.addRow([x.code,x.name,x.routing_code,x.code,null,null]);r.getCell(4).numFmt='@';r.getCell(1).numFmt='@';r.getCell(5).numFmt='#,##0.00';r.getCell(6).numFmt='#,##0.00';}
  ws.views=[{state:'frozen',ySplit:1}];
  const last=Math.max(flat.length+1,2);
  ts.columns=[{width:14},{width:46},{width:16},{width:18},{width:18}];
  ts.addRow([`${client.company_name} · opening T-structure at ${day(l.starts_on)}`]).font={bold:true,size:13};
  ts.addRow(['Read-only summary. Enter amounts on the Opening TB sheet; these totals recalculate.']);ts.addRow([]);
  ts.addRow(['Code','Account','Normal side','Debit (KES)','Credit (KES)']).font={bold:true};
  for(const [i,sec] of t.sections.entries()){
   const lead=SECTIONS[i][0];
   const h=ts.addRow([sec.title.toUpperCase(),null,null,{formula:`SUMIF('Opening TB'!$D$2:$D$${last},"${lead}*",'Opening TB'!$E$2:$E$${last})`},{formula:`SUMIF('Opening TB'!$D$2:$D$${last},"${lead}*",'Opening TB'!$F$2:$F$${last})`}]);h.font={bold:true};
   for(const x of sec.accounts){const n=flat.findIndex((y:any)=>y.code===x.code)+2;ts.addRow([x.code,x.name,x.normal_side,{formula:`'Opening TB'!E${n}`},{formula:`'Opening TB'!F${n}`}]);}
  }
  ts.addRow([]);
  const tot=ts.addRow(['TOTALS',null,null,{formula:`SUM('Opening TB'!$E$2:$E$${last})`},{formula:`SUM('Opening TB'!$F$2:$F$${last})`}]);tot.font={bold:true};
  const dif=ts.addRow(['DIFFERENCE',null,null,{formula:`ROUND(D${tot.number}-E${tot.number},2)`},{formula:`IF(D${tot.number+1}=0,"Balanced","Debits and credits differ")`}]);dif.font={bold:true};
  for(const r of ts.getRows(5,ts.rowCount)||[]){r.getCell(4).numFmt='#,##0.00';r.getCell(5).numFmt=r.getCell(5).numFmt||'#,##0.00';}
  const lines=[['Opening TB · how to use this client-specific template'],[`Client: ${client.company_name}`],[`Opening balance date: ${day(l.starts_on)} · Legal entity type: ${l.entity_type}`],[`Accounts: ${flat.length}, from the approved chart effective ${chart.effective_from}. Only these accounts can be used for this client.`],[''],
   ['Enter the immediately preceding year’s final approved closing balances in the Debit or Credit column of each account that applies. Leave other rows blank.'],
   ['Assets normally carry debit balances; liabilities and equity normally carry credit balances. Contra accounts (such as accumulated depreciation) carry credits.'],
   ['If the client’s own trial balance has several accounts for one ERP account, add one row per source account: keep the ERP TB item code and routing code, and put the client’s code and name in the first two columns.'],
   ['If an account you need is not listed, do not use another one. Ask a Manager or Partner for a chart amendment (a new chart version with a reason).'],
   ['Do not add totals and do not add a balancing amount. Debits must equal credits; the T-structure sheet shows the difference.'],
   ['Upload this workbook as the Opening TB source in the ERP, then confirm it is the final approved prior-year trial balance.']];
  for(const x of lines)rf.addRow(x);rf.getColumn(1).width=140;rf.getRow(1).font={bold:true,size:13};
  const buffer=await wb.xlsx.writeBuffer(),bytes=new Uint8Array(buffer as ArrayBuffer);let bin='';for(let i=0;i<bytes.length;i+=0x8000)bin+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return {name:'Opening_TB_T-structure_'+String(client.company_name).replace(/[^A-Za-z0-9]+/g,'_').slice(0,40)+'.xlsx',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:btoa(bin),accounts:flat.length};
 }
 if(['ledger_import_preview','ledger_import_commit'].includes(p.action)){
  const requestedKind=String(p.kind||''),documentId=uuid(p.document_id);
  const doc=one(await tx`select * from erp_private.documents where document_id=${documentId} and deleted_at is null and archived_at is null
   and (project_id=${pid} or (${requestedKind==='Opening'} and project_id is null and client_id=${project.client_id} and handling_firm_id=${project.handling_firm_id} and category='Import Sources' and import_purpose='Opening TB')) for share`);
  if(doc.mime_type!=='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')fail(400,'Choose an XLSX opening TB or payroll source.');
  const fetched=await storage.download(doc.object_key);if(fetched.error||!fetched.data)fail(404,'Source workbook unavailable.');await tx`insert into erp_private.document_access_events(document_id,actor_auth_id,action) values(${doc.document_id},${a.auth_user_id},'DOWNLOAD')`;const bytes=new Uint8Array(await fetched.data.arrayBuffer());checkWorkbookZip(bytes);const {sheet,sheets}=await readWorkbookSheet(bytes,p.sheet_name?text(p.sheet_name,100):null);
  const header=Math.trunc(Number(p.header_row)||1);if(header<1||header>200||header>sheet.rowCount)fail(400,'Select the header row.');
  const get=(r:number,c:number)=>{const value=sheet.getRow(r).getCell(c).value;return value&&typeof value==='object'&&!(value instanceof Date)&&'result' in value?value.result:value;};
  const headers=Array.from({length:sheet.columnCount},(_,i)=>String(get(header,i+1)||''));
  if(p.action==='ledger_import_preview'){
   // Every worksheet row after the header is reachable, a page at a time, and the rows are counted by what they are so nothing is silently lost.
   const total=Math.max(0,sheet.rowCount-header),offset=Math.max(0,Math.min(total,Math.trunc(Number(p.preview_from)||0))),limit=Math.max(1,Math.min(500,Math.trunc(Number(p.preview_limit)||100))),start=header+offset+1,count=Math.min(limit,total-offset);
   const opening_mappings=requestedKind==='Opening'?await tx`select source_account_code,source_account_name,erp_account_code,effective_from,effective_to from erp_private.client_account_mappings where client_id=${project.client_id} and status='Active' and effective_from<=${day(l.starts_on)}::date-1 and (effective_to is null or effective_to>=${day(l.starts_on)}::date-1) order by effective_from desc,source_account_name`:[];
   let blank=0,controls=0;
   for(let r=header+1;r<=sheet.rowCount&&r<=header+5000;r++){const cells=headers.map((_:any,c:number)=>get(r,c+1)),filled=cells.filter((v:any)=>v!==null&&v!==undefined&&String(v).trim()!=='');if(!filled.length)blank++;else if(isControlRow(...cells.slice(0,3)))controls++;}
   return {sheets,sheet_name:sheet.name,header_row:header,headers,preview_total:total,preview_offset:offset,opening_mappings,opening_draft_supported:requestedKind==='Opening',row_counts:{worksheet_rows:total,blank_rows:blank,total_or_control_rows:controls,candidate_account_rows:total-blank-controls},preview:Array.from({length:count},(_,i)=>{const row=start+i;return {source_row:row,values:headers.map((_:any,c:number)=>get(row,c+1))};})};
  }
  const kind=choice(p.kind,['Opening','Payroll']),map=p.column_map||{},col=(key:string)=>{const n=Number(map[key]);if(!Number.isInteger(n)||n<1||n>sheet.columnCount)return null;return n;},openingConfirmed=p.confirm_opening_source===true||p.confirm_opening_source==='true',sourceEvidence=String(p.evidence||'').trim();
  const verifiedDraft=kind==='Opening'&&p.opening_draft===true;
  if(kind==='Opening')await tx`select pg_advisory_xact_lock(hashtextextended(${project.client_id+':opening-balance'},0))`;
  if(kind==='Opening'&&!verifiedDraft&&!openingConfirmed)fail(400,'Confirm the approved prior-year trial balance before importing opening balances.');
  if(kind==='Opening'&&!verifiedDraft&&sourceEvidence.length<3)fail(400,'Enter the source workbook and approval reference once for this opening-balance upload.');
  if(!col('source_name')||!col('debit')||!col('credit'))fail(400,'Map account name, debit and credit columns.');
  const skipped:any[]=[],converted:any[]=[],accounts=await catalogue(tx),items:any[]=[],sourceRows:any[]=[],sourceControls:any[]=[],chosenGroups=new Map<string,any>(),retargets=new Map<string,string>(),chartChecked=new Set<string>(),accountChoices=p.account_overrides&&typeof p.account_overrides==='object'?p.account_overrides:{},choiceConfirmed=p.mapping_confirmations&&typeof p.mapping_confirmations==='object'?p.mapping_confirmations:{},clientMappings=kind==='Opening'?await tx`select mapping_id,source_account_code,source_account_name,erp_account_code,effective_from,effective_to,status,created_by from erp_private.client_account_mappings where client_id=${project.client_id} and status in ('Active','Draft') and effective_from<=${day(l.starts_on)} and (effective_to is null or effective_to>=${day(l.starts_on)})`:[];
  for(let r=header+1;r<=sheet.rowCount;r++){
   const read=(k:string)=>col(k)?get(r,col(k)!):null,name=String(read('source_name')||'').trim(),legacy=String(read('legacy_code')||'').trim();
   if(!name&&!legacy)continue;
   const readAmount=(key:string,label:string)=>{const raw=read(key),got=sourceAmount(raw);if(!got.ok)fail(400,amountProblem({row:r,column:col(key)||0,label,raw,problem:got.problem||'is not a number'}));return got;};
   if(/^difference in books$/i.test(name)){const d=readAmount('debit','Debit'),c=readAmount('credit','Credit');sourceControls.push({type:'difference_in_books',source_row:r,difference_kes:Number(d.value)-Number(c.value)});skipped.push({source_row:r,source_name:name,reason:'Difference in Books control line (kept as a control, not an account)'});continue;}
   if(isControlRow(name,legacy)){skipped.push({source_row:r,source_name:name||legacy,reason:'Total or subtotal line, excluded so balances are not counted twice'});continue;}
   if(items.length>=2000)fail(400,'Split imports into at most 2,000 nonblank source rows.');
   const gotDebit=readAmount('debit','Debit'),gotCredit=readAmount('credit','Credit'),debit=gotDebit.value,credit=gotCredit.value;if(!Number(debit)&&!Number(credit)){skipped.push({source_row:r,source_name:name||legacy,reason:'Nil balance (no debit or credit)'});continue;}
   const net=Number(debit)-Number(credit),negative=Number(debit)<0||Number(credit)<0,explicitCode=String(read('tb_item_code')||'').trim(),legacyCode=String(read('account_code')||'').trim(),sourceCode=kind==='Opening'?legacy:legacyCode;
   if(kind!=='Opening'&&explicitCode&&legacyCode&&explicitCode!==legacyCode)fail(400,`Source row ${r}: ERP TB item code and master account code do not match.`);
   const sourceMatches=kind==='Opening'?openingTbMappingMatches(clientMappings,sourceCode,name):[],sourceMapping=sourceMatches.length===1?sourceMatches[0]:null;
   if(sourceMatches.length>1)fail(400,`Source row ${r}: more than one approved client account mapping matches this source. Ask a Manager to resolve the duplicate client setup.`);
   const suppliedRouting=String(read('routing_code')||'').trim().toUpperCase();
   const workbookAccount=verifiedDraft&&accounts.find(x=>x.code===explicitCode);
   const validWorkbookPair=workbookAccount&&suppliedRouting&&suppliedRouting===String(workbookAccount.category_code||'').toUpperCase();
   // The preparer's confirmed choice on the import screen (a source account → an ERP account) is applied here. It creates a client account
   // mapping that is Pending review (Draft) and is activated when a different Manager or Partner approves and posts the opening journal (an Assistant's work is checked by a Supervisor first).
   const chosen=choiceConfirmed[String(r)]===true||choiceConfirmed[String(r)]==='true'?String(accountChoices[String(r)]??'').trim():'';
   const picked=kind==='Opening'?(chosen||(!sourceMapping&&validWorkbookPair?explicitCode:'')):'';
   if(picked){
    const chosenAccount=accounts.find(x=>x.code===picked);
    if(!chosenAccount||chosenAccount.status!=='Active'||chosenAccount.is_legacy)fail(400,`Source row ${r}: ERP account ${picked} is not an active detailed account.`);
    if(!chartChecked.has(picked)){await requireChartAccount(tx,project.client_id,picked,day(l.starts_on));chartChecked.add(picked);}
    if(sourceMapping&&sourceMapping.erp_account_code!==picked){
     if(!(sourceMapping.status==='Draft'&&sourceMapping.created_by===a.staff_id))fail(400,`Source row ${r}: ${sourceCode||name} is already mapped to ERP account ${sourceMapping.erp_account_code} by a reviewed client mapping. A Manager must end that mapping before a different account is used.`);
     retargets.set(sourceMapping.mapping_id,picked);
    }
    if(!sourceMapping){
     const group=sourceCode.toLowerCase()+'|'+name.toLowerCase(),seen=chosenGroups.get(group);
     if(seen&&seen.code!==picked)fail(400,`Source rows ${seen.rows[0]} and ${r} are the same source account ${sourceCode||name} but use different ERP accounts. Choose one ERP account for the source account.`);
     if(seen)seen.rows.push(r);else chosenGroups.set(group,{code:picked,rows:[r],sourceCode,name});
    }
   }
   if(sourceMapping&&explicitCode&&(!picked||verifiedDraft)&&sourceMapping.erp_account_code!==explicitCode)fail(400,`Source row ${r}: ERP TB item code ${explicitCode} differs from the approved client mapping ${sourceMapping.erp_account_code}.`);
   const targetCode=kind==='Opening'?picked||sourceMapping?.erp_account_code||'':explicitCode||legacyCode;
   if(kind==='Opening'){const conflict=mappingConflict(name,targetCode);if(conflict)fail(400,`Excel row ${r}: ${conflict}`);}
   const account=accounts.find(x=>x.code===targetCode);
   if(suppliedRouting&&account&&(!picked||verifiedDraft)&&suppliedRouting!==String(account.category_code||'').toUpperCase())fail(400,`Source row ${r}: routing code does not match ERP TB item code ${targetCode}.`);
   if(verifiedDraft&&(!account||account.status!=='Active'||account.is_legacy))fail(400,`Source row ${r}: use a valid routing and TB item code pair or select an active account mapping.`);
   if(verifiedDraft&&!chartChecked.has(targetCode)){await requireChartAccount(tx,project.client_id,targetCode,day(l.starts_on));chartChecked.add(targetCode);}
   const mappingIssue=kind==='Opening'&&!sourceMapping&&!picked?'No approved client account mapping matches this source code/name for the financial-year start. Choose the ERP account for this row and confirm it.':'';
   items.push({account_code:targetCode||null,legacy_code:sourceCode||legacy,source_name:name,debit:Math.max(net,0),credit:Math.max(-net,0),source_status:kind==='Opening'?(!negative&&(openingConfirmed||verifiedDraft)?'Confirmed':'Unverified'):!negative&&read('source_status')==='Confirmed'?'Confirmed':'Unverified',source_reference:kind==='Opening'?`${doc.file_name} | ${sheet.name} | row ${r}`:String(read('source_reference')||doc.file_name),description:'Excel row '+r+(negative?' - sign presentation normalised; confirm original source':'' )});
   if(negative||gotDebit.converted||gotCredit.converted)converted.push({source_row:r,source_name:name,original_debit:read('debit')??'',original_credit:read('credit')??'',as_debit:Math.max(net,0),as_credit:Math.max(-net,0),sign_flipped:negative});
   sourceRows.push({source_row:r,...(String(read('source_category')||'').trim()?{source_category:String(read('source_category')).trim().slice(0,80)}:{}),original_debit:debit,original_credit:credit,original_debit_text:String(read('debit')??''),original_credit_text:String(read('credit')??''),source_name:name,legacy_code:sourceCode||legacy,source_tb_item_code:explicitCode,tb_item_code:targetCode||'',routing_code:suppliedRouting||String(account?.category_code||''),account_code:targetCode||'',client_mapping_id:sourceMapping?.mapping_id||null,mapping_issue:mappingIssue,group_key:picked&&!sourceMapping?sourceCode.toLowerCase()+'|'+name.toLowerCase():undefined});
  }
  const key=await digest({document:doc.sha256,sheet:sheet.name,header,kind,period:l.period_id,...(kind==='Opening'?{upload:doc.document_id}:{})}),existing=(await tx`select journal_id from erp_private.ledger_sources where source_kind=${kind+' workbook'} and source_key=${key}`)[0];if(existing)return {...existing,reused:true,imported_count:0,duplicate_count:items.length};
  // A corrected upload replaces an unposted opening draft in place (its old lines are zeroed and kept in the audit history). Once the draft is
  // submitted or posted it is locked: the reviewer returns it first, or a reviewed adjustment corrects a posted opening.
  const openingDraft=kind==='Opening'?(await tx`select * from erp_private.ledger_journals where period_id=${l.period_id} and kind='Opening' limit 1 for update`)[0]:null;
  const openingDecision=openingImportDecision(openingDraft);
  if(openingDecision.action==='reject')fail(409,openingDecision.message);
  if(openingDecision.action==='replace')edit(openingDraft,a);
  if(kind==='Opening'){
   for(const [id,code] of retargets)await tx`update erp_private.client_account_mappings set erp_account_code=${code} where mapping_id=${id} and status='Draft' and created_by=${a.staff_id}`;
   for(const [group,g] of chosenGroups){
    const clash=await tx`select mapping_id from erp_private.client_account_mappings where client_id=${project.client_id} and coalesce(nullif(btrim(source_account_code),''),'name:'||lower(btrim(source_account_name)))=${g.sourceCode||('name:'+String(g.name||'').trim().toLowerCase())} and status in ('Draft','Active') and effective_from<=${day(l.starts_on)} and (effective_to is null or effective_to>=${day(l.starts_on)}) limit 1`;
    if(clash.length)fail(409,`A saved account setup already covers ${g.sourceCode?'source code '+g.sourceCode:'source account '+g.name}. Ask a Manager to review the existing client account mapping.`);
    const made=one(await tx`insert into erp_private.client_account_mappings(client_id,source_account_code,source_account_name,erp_account_code,effective_from,status,created_by) values(${project.client_id},${g.sourceCode||null},${g.name},${g.code},${day(l.starts_on)},'Draft',${a.staff_id}) returning mapping_id`);
    for(const row of sourceRows)if(row.group_key===group){row.client_mapping_id=made.mapping_id;}
   }
   for(const row of sourceRows)delete row.group_key;
  }
  if(!items.length)fail(400,'No nonzero account rows were found. Check that you selected the prior-year closing columns, not a comparison or total column.');const parsed=normaliseLines(items,accounts,{allowUnmapped:true,opening:kind==='Opening',payroll:kind==='Payroll',entityType:l.entity_type});
  const totals=parsed.reduce((t:any,line:any)=>({debit:t.debit+cashAmount(line.debit),credit:t.credit+cashAmount(line.credit)}),{debit:0,credit:0});
  if(verifiedDraft&&(!totals.debit||totals.debit!==totals.credit))fail(400,'The Opening TB must have equal, nonzero debits and credits to save a draft.');
  const updateReference=kind==='Opening'?`OTB-${day(l.starts_on).slice(0,4)}-${String(one(await tx`select nextval('erp_private.opening_tb_update_seq') serial`).serial).padStart(6,'0')}`:null;
  const evidence=verifiedDraft?[`Opening TB source ${doc.doc_ref||doc.document_id}: ${doc.file_name}`,sourceEvidence].filter(Boolean).join(' | '):p.evidence;
  const snapshot={kind:'Excel',document_id:doc.document_id,document_sha256:doc.sha256,sheet_name:sheet.name,header_row:header,column_map:map,source_rows:sourceRows,source_controls:sourceControls,row_report:{worksheet_rows:Math.max(0,sheet.rowCount-header),imported:items.length,skipped,converted},import_totals:{debit_kes:totals.debit/100,credit_kes:totals.credit/100,difference_kes:(totals.debit-totals.credit)/100},...(kind==='Opening'?{update_reference:updateReference,source_confirmation:{confirmed:true,confirmed_by:a.staff_id,evidence_reference:verifiedDraft?evidence:sourceEvidence,source_closing_date:new Date(new Date(day(l.starts_on)+'T00:00:00Z').getTime()-86400000).toISOString().slice(0,10),currency:'KES',...(verifiedDraft?{basis:'Workbook validated for draft',approval_reference:sourceEvidence||null}:{})}}:{})};
  let j:any;
  if(openingDraft){await writeLines(tx,openingDraft,parsed);await tx`update erp_private.ledger_journals set source_snapshot=${tx.json(snapshot)},evidence=${text(evidence||'',5000,false)},description=${text(p.description||'',2000,false)},last_prepared_by=${a.staff_id},status='Draft' where journal_id=${openingDraft.journal_id}`;j={journal_id:openingDraft.journal_id,replaced:true};}
  else j=await newJournal(tx,a,l,kind,{...p,reference:updateReference||p.reference,evidence},parsed,snapshot);
  if(updateReference)j.update_reference=updateReference;
  await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id) values(${kind+' workbook'},${key},${j.journal_id},${pid})`;return {...j,source_count:items.length,imported_count:items.length,duplicate_count:0,totals:{debit_kes:totals.debit/100,credit_kes:totals.credit/100,difference_kes:(totals.debit-totals.credit)/100},source_controls:sourceControls,row_report:{worksheet_rows:Math.max(0,sheet.rowCount-header),imported:items.length,skipped,converted}};
 }
 fail(404,'Unknown client working-paper action.');
}
