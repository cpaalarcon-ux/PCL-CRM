// Client chart of accounts (Step 2 of the entity / industry chart design).
// A client's chart = core accounts + the entity layer for its legal type + the industry packs of
// its activities + any extra accounts a Manager adds with a reason. An Assistant, Supervisor, Manager or Partner proposes a
// dated version; work prepared by an Assistant is checked by a Supervisor, Manager or Partner; a different Manager or Partner approves it. Once a version is approved, account
// choices and postings for that client are limited to it from its effective date.
import {fail,uuid,text,choice,date,revision} from './validation.mjs';
import {requireClassified} from './legal-structure-actions.ts';
import {booksPack,stockStepDone,provisionalNote,parseProvisional,cleanReason,PROVISIONAL_MARK,PROVISIONAL_MIN,PROVISIONAL_MAX} from './books-pack-rules.mjs';
import {chosenReviewer,mustBeAskedReviewer,reviewCandidates,notifyReviewers,notifyOutcome} from './review-queue.ts';
import {overrideRequested,recordSelfApproval,selfApprovalHint} from './self-approval.ts';

const one=(r:any[])=>{if(!r.length)fail(403,'Record unavailable to this account.');return r[0];};
// Provisional approval (27 Dec 2026): what a client's set-up still needs, worked out in the database from the saved records. The same list feeds the approval, the
// follow-up list, the finalising step and the check that keeps client reports from being final.
export async function outstandingFor(tx:any,clientId:string,at:string):Promise<{code:string,label:string,detail:string}[]>{const o=(await tx`select erp_private.chart_outstanding(${clientId}::uuid,${at}::date) o`)[0]?.o;return typeof o==='string'?JSON.parse(o):o||[];}
const followUpDefault=()=>new Date(Date.now()+30*86400000).toLocaleDateString('en-CA',{timeZone:'Africa/Nairobi'});
const leader=(a:any)=>{if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Partner or Manager must approve the client chart of accounts.');};
const preparer=(a:any)=>{if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Your account cannot propose a client chart of accounts.');};
const checker=(a:any)=>{if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'A Supervisor, Manager or Partner must check this chart.');};
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);

export function chartLayer(account:any){
 if(account.statutory_tags?.length)return 'Statutory';
 if(account.entity_types?.length)return 'Entity';
 if(account.industry_packs?.length)return 'Industry';
 return 'Core';
}

// Accounts the ERP proposes for an entity type, set of packs and statutory position (pure, used by the server and tests).
// Build 2868: licence-driven accounts. `licences.map` says which licence types an account carries fees for; `licences.held` are the types the client holds now.
// An account with such a link and no industry pack is proposed only to a client that holds one of its licences. An account that also sits in an industry pack is proposed when either applies.
export type LicenceLinks={map:Record<string,string[]>,held:string[]};
export const heldFor=(code:string,l?:LicenceLinks):string[]=>(l?.map?.[code]||[]).filter(t=>l!.held.includes(t));
export function proposeAccounts(accounts:any[],entityType:string,packs:string[],statutory:Record<string,string>={},licences?:LicenceLinks){
 return accounts.filter((x:any)=>{
  if(!(x.status==='Active'&&!x.is_legacy&&x.proposed!==false))return false;
  if(x.entity_types?.length&&!x.entity_types.includes(entityType))return false;
  if(x.statutory_tags?.length&&!x.statutory_tags.some((t:string)=>statutory[t]!=='no'))return false;
  const packOk=!x.industry_packs?.length||x.industry_packs.some((p:string)=>packs.includes(p)),linked=!!licences?.map?.[x.code]?.length,licOk=heldFor(x.code,licences).length>0;
  if(linked&&!x.industry_packs?.length)return licOk;
  return packOk||(linked&&licOk);
 });
}

// Why an account is in a proposed chart: the entity layer, an industry activity, a tax obligation, or the core every client gets.
export function accountWhy(x:any,entityType:string,packs:string[],statutory:Record<string,string>={},licences?:LicenceLinks):string[]{
 const why:string[]=[];
 const held=heldFor(x.code,licences);if(held.length)why.push(`The client holds ${held.join(' / ')} ${held.length>1?'licences':'licence'} on the licence register`);
 if(x.entity_types?.length&&x.entity_types.includes(entityType))why.push(`For ${entityType} clients`);
 const hit=(x.industry_packs||[]).filter((p:string)=>packs.includes(p));
 if(hit.length)why.push(`Needed by the ${hit.join(' / ')} ${hit.length>1?'activities':'activity'}`);
 for(const t of x.statutory_tags||[]){const st=statutory[t];if(st==='no')continue;why.push(st==='yes'?`${t} obligation applies to this client`:`${t} obligation is not confirmed yet, so the account is kept`);}
 if(!why.length)why.push('Core account used by every client');
 return why;
}

// What changed since a chart was approved: accounts the current rules would add, accounts no longer active, accounts the rules no longer
// propose (not counting extras someone added on purpose), a changed legal entity type, and activities that began or ended.
export function chartDrift(o:{approved:{codes:Set<string>,entity_type:string,packs:string[],extras:string[]},proposed:any[],catalog:any[],entityType:string,packs:string[]}){
 const proposedCodes=new Set(o.proposed.map((x:any)=>x.code)),byCode=new Map(o.catalog.map((x:any)=>[x.code,x]));
 const added=o.proposed.filter((x:any)=>!o.approved.codes.has(x.code)).map((x:any)=>({code:x.code,name:x.name,why:x.why||[]}));
 const retired=[...o.approved.codes].filter((c:string)=>{const x:any=byCode.get(c);return !x||x.status!=='Active'||x.is_legacy;}).map((c:string)=>({code:c,name:(byCode.get(c) as any)?.name||'Unknown account',why:['The account is no longer active in the master chart']}));
 const gone=new Set(retired.map((r:any)=>r.code));
 const dropped=[...o.approved.codes].filter((c:string)=>!gone.has(c)&&!proposedCodes.has(c)&&!o.approved.extras.includes(c)).map((c:string)=>({code:c,name:(byCode.get(c) as any)?.name||'Unknown account',why:['The current rules no longer propose it: the legal entity type, an activity or the tax profile has changed']}));
 const entity_changed=o.approved.entity_type&&o.approved.entity_type!==o.entityType?{from:o.approved.entity_type,to:o.entityType}:null;
 const packs_added=o.packs.filter((x:string)=>!o.approved.packs.includes(x)),packs_ended=o.approved.packs.filter((x:string)=>!o.packs.includes(x));
 return {added,retired,dropped,entity_changed,packs_added,packs_ended,total:added.length+retired.length+dropped.length+(entity_changed?1:0)+packs_added.length+packs_ended.length};
}

// 'yes' / 'unconfirmed' / 'no' per statutory tag in use (VAT, PAYE and any tag in erp_private.statutory_tag_obligations), decided in the database because obligation rows are visible to leaders only.
// Only 'no' removes accounts from the proposal; an unconfirmed obligation keeps them.
async function clientStatutory(tx:any,clientId:string,from:string){
 const rows=await tx`select tag,status from erp_private.client_statutory_status(${clientId}::uuid,${from}::date)`;
 return Object.fromEntries(rows.map((r:any)=>[r.tag,r.status])) as Record<string,string>;
}

async function clientPacks(tx:any,clientId:string,from:string){
 const rows=await tx`select distinct pack_code from erp_private.client_activities where client_id=${clientId} and effective_from<=${from} and (effective_to is null or effective_to>=${from}) order by pack_code`;
 return rows.map((r:any)=>r.pack_code);
}

// Accounts this client already uses (mappings, mapped import rows, journal lines) on or after a date.
async function usedAccounts(tx:any,clientId:string,from:string){
 const rows=await tx`
  select erp_account_code code,'Client account mapping' source from erp_private.client_account_mappings
   where client_id=${clientId} and status in ('Draft','Active') and (effective_to is null or effective_to>=${from})
  union
  select r.account_code,'Mapped import row' from erp_private.workbook_rows r join erp_private.workbook_batches b using(batch_id)
   where r.client_id=${clientId} and b.archived_at is null and r.account_code is not null
  union
  select x.account_code,'Journal line' from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) join erp_private.ledger_periods l using(period_id)
   where l.client_id=${clientId} and x.account_code is not null and j.status<>'Returned' and l.ends_on>=${from}`;
 const by=new Map<string,string[]>();
 for(const r of rows){if(!r.code)continue;const list=by.get(r.code)||[];if(!list.includes(r.source))list.push(r.source);by.set(r.code,list);}
 return by;
}

// The approved chart in force for a client on a date, or null when none applies yet.
export async function approvedChart(tx:any,clientId:string,at:string){
 const r=(await tx`select version_id,effective_from,accounts from erp_private.client_chart_versions
  where client_id=${clientId} and status='Approved' and effective_from<=${at} order by effective_from desc,reviewed_at desc limit 1`)[0];
 return r?{version_id:r.version_id,effective_from:day(r.effective_from),codes:new Set<string>(r.accounts)}:null;
}

// All approved versions for a client, resolved by date without further queries (used in bulk mapping).
export async function chartResolver(tx:any,clientId:string){
 const versions=(await tx`select version_id,effective_from,accounts from erp_private.client_chart_versions where client_id=${clientId} and status='Approved' order by effective_from desc,reviewed_at desc`).map((r:any)=>({version_id:r.version_id,from:day(r.effective_from),codes:new Set<string>(r.accounts)}));
 return (at:string)=>versions.find((v:any)=>v.from<=at)||null;
}
export const chartMessage=(code:string)=>`ERP account ${code} is not in this client's approved chart of accounts. Choose a chart account, or request a chart amendment: any preparer proposes a new chart version with the extra account and a reason (Client setup → Chart of accounts), and a different Manager or Partner approves it.`;

// Mark catalogue rows for one client and date. in_client_chart is left undefined when no chart applies.
export async function chartCatalogue(tx:any,accounts:any[],clientId:string|null,at:string){
 const chart=clientId?await approvedChart(tx,clientId,at):null;
 if(!chart)return accounts;
 return accounts.map((x:any)=>({...x,in_client_chart:chart.codes.has(x.code)}));
}

export async function requireChartAccount(tx:any,clientId:string,code:string,at:string){
 const chart=await approvedChart(tx,clientId,at);
 if(chart&&!chart.codes.has(code))fail(400,chartMessage(code));
}

// The Books set-up pack: the client's stock settings, stock categories and VAT categories, with named gaps. Read only; nothing is defaulted.
export async function booksPackFor(tx:any,clientId:string,at:string){
 const activities=await tx`select activity_id,activity_name,pack_code,effective_from,effective_to from erp_private.client_activities where client_id=${clientId} order by effective_from,activity_name`;
 const policies=await tx`select activity_id,inventory_method,count_frequency,valuation_basis,variance_threshold,effective_from from erp_private.stock_policy_versions where client_id=${clientId}`;
 const categories=await tx`select activity_id,inventory_use,stock_class from erp_private.stock_categories where client_id=${clientId} order by stock_class`;
 const c=one(await tx`select vat_categories_sold from erp_private.clients where client_id=${clientId} and deleted_at is null`);
 return booksPack({activities,policies,categories,vatCategories:c.vat_categories_sold,at});
}

// The provisional stock warning recorded when the chart in force on a date was approved with stock settings missing (null when none, or when nothing was missing).
// "resolved" is true when the stock settings are complete now. Read from the approved version's own review note, so every reader sees it.
async function provisionalFor(tx:any,clientId:string,at:string,pack:any){
 const v=(await tx`select version_id,effective_from,review_note,reviewed_at,erp_private.reviewer_label(reviewed_by) reviewed_by_name from erp_private.client_chart_versions where client_id=${clientId} and status='Approved' and effective_from<=${at} order by effective_from desc,reviewed_at desc limit 1`)[0];
 const x=v?parseProvisional(v.review_note):null;
 return x?{...x,version_id:v.version_id,effective_from:day(v.effective_from),by:v.reviewed_by_name||'the approver',at:day(v.reviewed_at),resolved:pack.complete}:null;
}
const withNote=async(tx:any,clientId:string,at:string)=>{const pack=await booksPackFor(tx,clientId,at);return {...pack,provisional_note:await provisionalFor(tx,clientId,at,pack)};};

async function proposal(tx:any,clientId:string,from:string){
 const c=one(await tx`select client_id,company_name,legal_entity_type from erp_private.clients where client_id=${clientId} and deleted_at is null`);
 const packs=await clientPacks(tx,clientId,from);
 const catalog=await tx`select code,name,account_group,category_code,status,is_legacy,proposed,entity_types,industry_packs,statutory_tags from erp_private.account_catalog order by code`;
 const statutory=await clientStatutory(tx,clientId,from);
 const licenceRows=await tx`select type_code,account_code from erp_private.licence_type_accounts`,held=(await tx`select type_code from erp_private.client_licence_types(${clientId}::uuid)`).map((r:any)=>r.type_code);
 const licences:LicenceLinks={map:{},held};for(const r of licenceRows)(licences.map[r.account_code]??=[]).push(r.type_code);
 const proposed=proposeAccounts(catalog,c.legal_entity_type||'',packs,statutory,licences);
 const codes=new Set(proposed.map((x:any)=>x.code)),used=await usedAccounts(tx,clientId,from);
 const exceptions=[...used.entries()].filter(([code])=>!codes.has(code)).map(([code,sources])=>{const x=catalog.find((y:any)=>y.code===code);return {code,name:x?.name||'Unknown account',sources,reason:x?(x.entity_types?.length&&!x.entity_types.includes(c.legal_entity_type)?`For ${x.entity_types.join(', ')} only`:x.statutory_tags?.length&&x.statutory_tags.every((t:string)=>statutory[t]==='no')?`Needs the client's ${x.statutory_tags.join(' / ')} obligation, which is not on its verified tax profile`:x.industry_packs?.length?`Industry pack ${x.industry_packs.join(', ')} not among the client's activities`:x.status!=='Active'?'Account is not active':'Outside the proposal'):'Not in the master chart'};});
 const draftsForPacks=catalog.filter((x:any)=>x.status==='Draft'&&(x.industry_packs?.some((p:string)=>packs.includes(p))||heldFor(x.code,licences).length>0)).map((x:any)=>({code:x.code,name:x.name}));
 return {client:c,packs,statutory,licences:held,accounts:proposed.map((x:any)=>({code:x.code,name:x.name,account_group:x.account_group,layer:chartLayer(x),entity_types:x.entity_types,industry_packs:x.industry_packs,statutory_tags:x.statutory_tags||[],why:accountWhy(x,c.legal_entity_type||'',packs,statutory,licences)})),exceptions,awaiting_partner_approval:draftsForPacks,catalog};
}

export async function clientChartAction(tx:any,a:any,p:any){
 if(!['v3_client_chart_read','v3_books_pack_read','v3_client_chart_propose','v3_client_chart_check','v3_client_chart_review','v3_client_chart_finalise','v3_client_chart_withdraw'].includes(p.action))return undefined;
 if(p.action==='v3_books_pack_read'){
  const cid=uuid(p.client_id);one(await tx`select client_id from erp_private.clients where client_id=${cid} and deleted_at is null`);
  const pack=await withNote(tx,cid,date(p.effective_from)||new Date().toISOString().slice(0,10));
  return {books_pack:pack,stock_step_done:stockStepDone(pack)};
 }
 if(p.action==='v3_client_chart_read'){
  const cid=uuid(p.client_id),versions=await tx`select version_id,effective_from,entity_type,packs,cardinality(accounts) account_count,extra_accounts,status,prepared_by,prepared_at,reviewed_by,reviewed_at,review_note,revision,requested_reviewer_id,erp_private.reviewer_label(requested_reviewer_id) requested_reviewer_name,checked_by,checked_at,check_note,erp_private.reviewer_label(checked_by) checked_by_name,erp_private.is_junior_preparer(prepared_by) needs_check,self_approval_override_id,(select o.reason from erp_private.self_approval_overrides o where o.override_id=self_approval_override_id) self_approval_reason from erp_private.client_chart_versions where client_id=${cid} order by created_at desc limit 20`;
  const firstPeriod=(await tx`select min(starts_on) d from erp_private.ledger_periods where client_id=${cid}`)[0]?.d;
  const from=date(p.effective_from)||day(firstPeriod)||`${new Date().getUTCFullYear()}-01-01`;
  const {catalog,...prop}=await proposal(tx,cid,from);
  const current=versions.find((v:any)=>v.status==='Approved');
  const stale=current?prop.packs.filter((x:string)=>!(current.packs||[]).includes(x)):[];
  const pv=current?(await tx`select x.version_id,x.status,x.reason,x.outstanding,x.follow_up_on,x.approved_at,erp_private.reviewer_label(x.approved_by) approved_by_name from erp_private.client_chart_provisional x where x.version_id=${current.version_id}`)[0]:null;
  const provisional=pv?{...pv,follow_up_on:day(pv.follow_up_on),own:current.prepared_by===a.staff_id,now_outstanding:pv.status==='Open'?await outstandingFor(tx,cid,day(current.effective_from)):[]}:null;
  const provisionalEvents=await tx`select e.event_id,e.version_id,e.event_type,e.note,e.own_work_reason,e.outstanding,e.created_at,erp_private.reviewer_label(e.actor_staff_id) actor_name from erp_private.client_chart_provisional_events e where e.client_id=${cid} order by e.created_at desc limit 50`;
  const currentCodes=current?new Set<string>((await tx`select accounts from erp_private.client_chart_versions where version_id=${current.version_id}`)[0]?.accounts||[]):new Set<string>();
  const drift=current?chartDrift({approved:{codes:currentCodes,entity_type:current.entity_type,packs:current.packs||[],extras:(Array.isArray(current.extra_accounts)?current.extra_accounts:[]).map((x:any)=>x.code)},proposed:prop.accounts,catalog,entityType:prop.client.legal_entity_type||'',packs:prop.packs}):null;
  const staleStatutory=current?prop.accounts.filter((x:any)=>x.statutory_tags?.length&&!currentCodes.has(x.code)).map((x:any)=>({code:x.code,name:x.name,tags:x.statutory_tags})):[];
  return {...prop,books_pack:await withNote(tx,cid,from),reviewers:await reviewCandidates(tx,cid),effective_from:from,versions,draft:versions.find((v:any)=>v.status==='Draft')||null,current:current||null,provisional,provisional_events:provisionalEvents,
   status:current?(stale.length||staleStatutory.length||drift?.total?'Out of date':'Approved'):versions.some((v:any)=>v.status==='Draft')?'Pending review':'Not approved',
   stale_packs:stale,stale_statutory:staleStatutory,drift,extra_choices:catalog.filter((x:any)=>x.status==='Active'&&!x.is_legacy&&!prop.accounts.some((y:any)=>y.code===x.code)).map((x:any)=>({code:x.code,name:x.name}))};
 }
 if(p.action==='v3_client_chart_propose'){
  preparer(a);const cid=uuid(p.client_id),from=date(p.effective_from);if(!from)fail(400,'Choose the date the client chart applies from.');
  await tx`select pg_advisory_xact_lock(hashtextextended(${cid+':client-chart'},0))`;
  if((await tx`select 1 from erp_private.client_chart_versions where client_id=${cid} and status='Draft'`).length)fail(409,'A client chart version is already waiting for review. Review or return it first.');
  await requireClassified(tx,cid,'proposing the chart of accounts');
  const prop=await proposal(tx,cid,from);
  if(!['Limited company','Partnership','Sole proprietor','Non-profit organisation','Foreign branch','Other legal entity'].includes(prop.client.legal_entity_type))fail(400,'Confirm the legal entity type before proposing the client chart.');
  if(prop.client.legal_entity_type==='Co-operative society')fail(409,'The chart of accounts for co-operative societies and SACCOs is not enabled yet. The client can be set up and tracked; the SACCO chart is a separate build.');
  if(!prop.packs.length)fail(400,'Approve at least one business activity before proposing the client chart.');
  const extras:any[]=[],seen=new Set<string>();
  for(const x of Array.isArray(p.extra_accounts)?p.extra_accounts.slice(0,200):[]){
   const code=text(x?.code,5),reason=text(x?.reason,500);if(seen.has(code))continue;seen.add(code);
   const acct=prop.catalog.find((y:any)=>y.code===code);
   if(!acct||acct.status!=='Active'||acct.is_legacy)fail(400,`Extra account ${code} must be an active master-chart account.`);
   if(acct.entity_types?.length&&!acct.entity_types.includes(prop.client.legal_entity_type))fail(400,`Account ${code} is for ${acct.entity_types.join(', ')} only and cannot be added for a ${prop.client.legal_entity_type}.`);
   if(reason.length<10)fail(400,`Give a reason of at least 10 characters for extra account ${code}.`);
   if(!prop.accounts.some((y:any)=>y.code===code))extras.push({code,reason});
  }
  const missing=prop.exceptions.filter((e:any)=>!extras.some((x:any)=>x.code===e.code));
  if(missing.length)fail(400,`These accounts are already used by the client but are outside the proposed chart: ${missing.slice(0,8).map((e:any)=>`${e.code} ${e.name} (${e.reason})`).join('; ')}${missing.length>8?` and ${missing.length-8} more`:''}. Add each as an extra account with a reason, or correct the mapping first.`);
  const codes=[...prop.accounts.map((x:any)=>x.code),...extras.map((x:any)=>x.code)].sort();
  const made=one(await tx`insert into erp_private.client_chart_versions(client_id,effective_from,entity_type,packs,accounts,extra_accounts,prepared_by,note,requested_reviewer_id)
   values(${cid},${from},${prop.client.legal_entity_type},${tx.array?tx.array(prop.packs):prop.packs},${tx.array?tx.array(codes):codes},${tx.json(extras)},${a.staff_id},${text(p.note||'',2000,false)||null},${await chosenReviewer(tx,a,cid,p.requested_reviewer_id)}) returning version_id,status,requested_reviewer_id`);
  await notifyReviewers(tx,cid,`client chart of accounts effective ${from}`,'review:chart:'+made.version_id,made.requested_reviewer_id);
  return {version_id:made.version_id,status:made.status};
 }
 if(p.action==='v3_client_chart_check'){
  checker(a);const v=one(await tx`select * from erp_private.client_chart_versions where version_id=${uuid(p.version_id)} for update`);
  if(String(v.revision)!==revision(p.revision))fail(409,'This chart version changed. Refresh before checking.');
  if(v.status!=='Draft')fail(400,'Only a chart version waiting for review can be checked.');
  if(v.prepared_by===a.staff_id)fail(403,'A different Supervisor, Manager or Partner must check this client chart.');
  if(v.checked_by)fail(409,'This chart version has already been checked.');
  const outcome=choice(p.outcome,['Checked','Returned']),note=text(p.check_note,2000);if(note.length<10)fail(400,'Enter a check note of at least 10 characters.');
  if(outcome==='Returned'){
   await tx`update erp_private.client_chart_versions set status='Returned',reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${note} where version_id=${v.version_id}`;
   await notifyOutcome(tx,v.prepared_by,v.client_id,'client chart of accounts','Returned',note,'outcome:chart:'+v.version_id+':Returned');
   return {ok:true,status:'Returned'};
  }
  await tx`update erp_private.client_chart_versions set checked_by=${a.staff_id},checked_at=now(),check_note=${note} where version_id=${v.version_id}`;
  await notifyReviewers(tx,v.client_id,`client chart of accounts effective ${day(v.effective_from)} (checked, ready to approve)`,'review:chart-checked:'+v.version_id,v.requested_reviewer_id);
  return {ok:true,status:'Checked'};
 }
 if(p.action==='v3_client_chart_finalise'||p.action==='v3_client_chart_withdraw'){
  leader(a);const vid=uuid(p.version_id),v=one(await tx`select version_id,client_id,effective_from,entity_type,packs,accounts,extra_accounts,status,prepared_by from erp_private.client_chart_versions where version_id=${vid}`),note=text(p.note,2000);
  if(note.length<10)fail(400,'Write your reason or what you checked, in at least 10 characters.');
  if(v.status!=='Approved')fail(409,'This chart version is not in use. Refresh and try again.');
  if(p.action==='v3_client_chart_withdraw'){
   await tx`select erp_private.chart_provisional_withdraw(${vid}::uuid,${note})`;
   if(v.prepared_by!==a.staff_id)await notifyOutcome(tx,v.prepared_by,v.client_id,'client chart of accounts','Withdrawn',note,'outcome:chart:'+vid+':Withdrawn');
   return {ok:true,status:'Withdrawn'};
  }
  const own=v.prepared_by===a.staff_id,ownReason=overrideRequested(p);
  if(own&&(a.category_code!=='PARTNER'||ownReason.length<20))fail(403,'You prepared this chart, so a different Manager or Partner makes it final. If nobody else can, a Partner may do it with a reason of at least 20 characters.');
  // The database checks again that nothing is outstanding. A chart the current rules have moved on from is replaced by a new version, not made final.
  const {catalog,...prop}=await proposal(tx,v.client_id,day(v.effective_from));
  const drift=chartDrift({approved:{codes:new Set<string>(v.accounts),entity_type:v.entity_type,packs:v.packs||[],extras:(Array.isArray(v.extra_accounts)?v.extra_accounts:[]).map((x:any)=>x.code)},proposed:prop.accounts,catalog,entityType:prop.client.legal_entity_type||'',packs:prop.packs});
  if(drift.added.length||drift.retired.length||drift.entity_changed||drift.packs_added.length||drift.packs_ended.length)fail(409,'The client’s entity type, activities or accounts have changed since this chart was approved. Propose a new chart version; it replaces this one when approved.');
  await tx`select erp_private.chart_provisional_finalise(${vid}::uuid,${note},${own?ownReason:null})`;
  return {ok:true,status:'Final',not_proposed_now:drift.dropped.map((x:any)=>x.code)};
 }
 // v3_client_chart_review
 leader(a);const v=one(await tx`select * from erp_private.client_chart_versions where version_id=${uuid(p.version_id)} for update`);
 if(String(v.revision)!==revision(p.revision))fail(409,'This chart version changed. Refresh before reviewing.');
 if(v.status!=='Draft')fail(400,'Only a chart version waiting for review can be approved or returned.');
 const status=choice(p.status,['Approved','Returned']),note=text(p.review_note,2000);if(note.length<10)fail(400,'Enter a review note of at least 10 characters.');
 // Partner self-approval override: the preparer may approve only as a Partner, with a recorded reason. Returning one's own chart is not a review.
 const selfReason=overrideRequested(p);let selfOverride:string|null=null;
 if(v.prepared_by===a.staff_id){
  if(!selfReason||status!=='Approved')fail(403,selfApprovalHint(a,'client chart'));
  selfOverride=await recordSelfApproval(tx,a,'client_chart_versions',v.version_id,selfReason);
 }else if(selfReason)fail(400,'You did not prepare this chart, so approve it through the ordinary review without an override reason.');
 await mustBeAskedReviewer(tx,a,v.requested_reviewer_id);
 if(status==='Approved'&&(await tx`select erp_private.is_junior_preparer(${v.prepared_by}) j`)[0]?.j){
  if(!v.checked_by)fail(409,'This chart was prepared by an Assistant. A Supervisor, Manager or Partner must check it before it can be approved.');
  if(v.checked_by===a.staff_id)fail(403,'You checked this chart. A different Manager or Partner must approve it.');
 }
 // Provisional approval asked for by the approver: a reason, a follow-up date, and at least one requirement that is really outstanding.
 const provisional=p.provisional===true,provisionalReason=provisional?cleanReason(p.provisional_reason):'';
 if(provisional){
  if(status!=='Approved')fail(400,'Only an approval can be provisional.');
  if(provisionalReason.length<20||provisionalReason.length>1000)fail(400,'Give the reason for approving before everything is complete (20 to 1,000 characters).');
  if(!(await outstandingFor(tx,v.client_id,day(v.effective_from))).length)fail(400,'Nothing is outstanding for this client. Approve the chart in the ordinary way.');
 }
 let pack:any=null,stockReason='';
 if(status==='Approved'){
  // The missing list is worked out here from the saved records; a list in the request is never read.
  pack=await booksPackFor(tx,v.client_id,day(v.effective_from));
  if(note.includes(PROVISIONAL_MARK))fail(400,'The review note cannot contain the provisional stock marker.');
  if(pack.gaps.length){
   // Never a hard block: approval goes ahead with a typed reason, and the warning stays on the record.
   stockReason=cleanReason(p.stock_gap_reason);if(provisional)stockReason=provisionalReason.slice(0,PROVISIONAL_MAX);
   if(stockReason.length<PROVISIONAL_MIN)fail(400,`Stock settings are incomplete: ${pack.gaps.join('; ')}. You can still approve, but give a reason of at least ${PROVISIONAL_MIN} characters for approving with the stock settings provisional.`);
   if(stockReason.length>PROVISIONAL_MAX)fail(400,`Keep the stock reason to ${PROVISIONAL_MAX} characters or fewer.`);
  }else if(pack.acknowledgement_required&&p.books_pack_reviewed!==true)fail(400,'Confirm that you reviewed the Books set-up pack (stock settings, stock categories and VAT categories shown with the chart) before approving.');
 }
 if(status==='Approved'){
  const prop=await proposal(tx,v.client_id,day(v.effective_from)),codes=new Set(v.accounts);
  const missing=prop.exceptions.filter((e:any)=>!codes.has(e.code));
  if(missing.length)fail(409,`The client has started using accounts outside this version since it was proposed (${missing.slice(0,5).map((e:any)=>e.code).join(', ')}). Return it and propose a new version.`);
 }
 const storedNote=status==='Approved'&&pack?.gaps.length?provisionalNote(note,pack.gaps,stockReason):note;
 await tx`update erp_private.client_chart_versions set status=${status},reviewed_by=${a.staff_id},reviewed_at=now(),review_note=${storedNote},self_approval_override_id=${selfOverride} where version_id=${v.version_id}`;
 // An approval with requirements outstanding is tracked for this client until it is made final or withdrawn, whether it was approved alone or in a bulk run.
 let outstanding:any=null;
 if(status==='Approved'&&(provisional||pack?.gaps.length)){
  outstanding=(await tx`select erp_private.chart_provisional_record(${v.version_id}::uuid,${provisional?provisionalReason:stockReason},${date(p.follow_up_on)||followUpDefault()}::date) o`)[0]?.o;
  if(typeof outstanding==='string')outstanding=JSON.parse(outstanding);
 }
 if(pack&&pack.acknowledgement_required)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values)
  values(${a.auth_user_id},current_user,'client_chart_versions','BOOKS_PACK_REVIEWED',${v.version_id},${tx.json({})},${tx.json({as_at:pack.as_at,gaps:pack.gaps,complete:pack.complete,missing:pack.gaps,provisional:pack.gaps.length>0,provisional_stock_note:pack.gaps.length?stockReason:null,vat_categories_sold:pack.vat_categories_sold,stock:pack.activities.filter((r:any)=>r.needs_stock).map((r:any)=>({activity:r.activity_name,method:r.policy?.inventory_method||null,count_frequency:r.policy?.count_frequency||null,categories:r.categories.map((x:any)=>x.stock_class)})),reviewed_by:a.staff_id})})`;
 if(!selfOverride)await notifyOutcome(tx,v.prepared_by,v.client_id,'client chart of accounts',status,note,'outcome:chart:'+v.version_id+':'+status);
 return {ok:true,status,...(outstanding?{provisional:true,outstanding}:{})};
}
