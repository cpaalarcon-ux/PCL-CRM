// Build 2842: bulk client set-up. Pure rules, no database, no clock.
// One set-up choice is applied to many clients. Each row is checked on its own through the same single-client rules (the server calls the existing action per row,
// inside a savepoint), so a row that passes here is applied exactly as if it had been done by hand, and a row that fails never blocks the others.
import {RETURNS,RETURN_CODES} from './export-profile-rules.mjs';
import {sourceProblem} from './setup-review-rules.mjs';
import {selfApprovalReason} from './self-approval-rules.mjs';
export const MAX_ROWS=200;
export const OPERATIONS=Object.freeze({
 ENGAGEMENT:'Set up a service for several clients (from an approved service template)',
 PROJECT_DRAFT:'Create the draft project for several clients (eligibility and duplicates are checked first)',
 PAYROLL_RETURNS:'Choose the payroll returns several clients file (NSSF, SHIF, PAYE P10)',
 CHART_PROPOSE:'Prepare the client chart of accounts for several clients',
 CHART_APPROVE:'Approve the waiting client charts of accounts (a different Manager or Partner from the preparer)',
 CHART_PROVISIONAL:'Approve waiting client charts provisionally (requirements still outstanding are recorded for each client)',
 CHART_TRACK:'Track charts already approved as provisional (hold final reports until the missing details are done)',
 CHART_FINALISE:'Make provisional client charts final (nothing may be outstanding)',
 ENGAGEMENT_ACTIVATE:'Activate the draft engagements of several clients (KYC, letter and engagement checks must pass)',
 KYC_VERIFY:'Verify the KYC files of several clients (a different Manager or Partner from the last editor)',
 SECTIONS_SEND:'Send the set-up sections of several clients for approval (the minimum must be met)',
 ENGAGEMENT_TEAM:'Add one person to the engagement team of several clients',
 ONBOARD_RUN:'Run onboarding: do the next preparing step for each client (send set-up, prepare the chart)'
});
export const CHART_ITEM='Client chart of accounts';
export const ITEMS=Object.freeze({ENGAGEMENT_ACTIVATE:'Draft engagements',KYC_VERIFY:'KYC file',SECTIONS_SEND:'Set-up sections',ENGAGEMENT_TEAM:'Engagement team',ONBOARD_RUN:'Next step'});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
const validDate=v=>{if(!DATE.test(v))return false;const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;};
const isId=v=>typeof v==='string'&&UUID.test(v);

// Checks what is common to every row and turns the submitted list into one entry per client and item. A request-level problem stops the whole run (nothing can be applied);
// a row-level problem only skips that row. Returns {problem} or {common,rows:[{row_no,client_id,item,input,problem?}]}.
export function expandRun(p){
 const op=clean(p?.operation);if(!OPERATIONS[op])return {problem:'Choose what to set up for these clients.'};
 const list=Array.isArray(p.rows)?p.rows:[];
 if(!list.length)return {problem:'Choose at least one client.'};
 if(list.length>MAX_ROWS)return {problem:`A run takes up to ${MAX_ROWS} clients. Split the list.`};
 let common,items;
 if(op==='ENGAGEMENT'){
  const scope=clean(p.scope),from=clean(p.period_start),to=clean(p.period_end);
  if(!isId(p.template_id))return {problem:'Choose the approved service template.'};
  if(!clean(p.service_code))return {problem:'Choose the service.'};
  if(!validDate(from)||!validDate(to))return {problem:'Enter the first and last day of the period.'};
  if(to<from)return {problem:'The period cannot end before it starts.'};
  if(scope.length<10||scope.length>2000)return {problem:'Describe the scope in at least 10 characters.'};
  if(!isId(p.responsible_staff)||!isId(p.reviewer_staff))return {problem:'Choose the responsible person and the reviewer.'};
  common={operation:op,template_id:p.template_id,service_code:clean(p.service_code),period_start:from,period_end:to,scope,responsible_staff:p.responsible_staff,reviewer_staff:p.reviewer_staff};
  items=[clean(p.service_code)];
 }else if(op==='PROJECT_DRAFT'){
  const from=clean(p.starts_on),to=clean(p.ends_on),freq=clean(p.frequency);
  if(!clean(p.service_code))return {problem:'Choose the service.'};
  if(!validDate(from)||!validDate(to))return {problem:'Enter the first and last day of the work.'};
  if(to<from)return {problem:'The work cannot end before it starts.'};
  if(!isId(p.responsible_staff)||!isId(p.reviewer_staff))return {problem:'Choose the preparer and the reviewer.'};
  if(p.responsible_staff===p.reviewer_staff)return {problem:'The reviewer must be a different person from the preparer.'};
  common={operation:op,service_code:clean(p.service_code),starts_on:from,ends_on:to,frequency:freq||null,responsible_staff:p.responsible_staff,reviewer_staff:p.reviewer_staff};
  items=['Draft project'];
 }else if(op==='CHART_PROPOSE'){
  const from=clean(p.effective_from),note=clean(p.note);
  if(!validDate(from))return {problem:'Choose the date the charts apply from.'};
  if(note.length>500)return {problem:'The note is too long (500 characters at most).'};
  common={operation:op,effective_from:from,note:note||null};
  items=[CHART_ITEM];
 }else if(op==='CHART_APPROVE'){
  const note=clean(p.review_note);
  if(note.length<10||note.length>2000)return {problem:'Write why you are approving these charts, in at least 10 characters.'};
  // Partner self-approval override: optional. When given, charts the Partner prepared are approved as self-approvals with this reason;
  // charts prepared by someone else are reviewed in the ordinary way.
  const selfReason=clean(p.self_approval_reason);
  if(selfReason){const problem=selfApprovalReason(selfReason);if(problem)return {problem};}
  common={operation:op,review_note:note,books_pack_reviewed:p.books_pack_reviewed===true,...(selfReason?{self_approval_reason:selfReason}:{})};
  items=[CHART_ITEM];
 }else if(op==='CHART_PROVISIONAL'){
  const reason=clean(p.provisional_reason),due=clean(p.follow_up_on),selfReason=clean(p.self_approval_reason);
  if(reason.length<20||reason.length>1000)return {problem:'Write why these charts are approved before everything is complete, in 20 to 1,000 characters.'};
  if(!validDate(due))return {problem:'Choose the date to follow up the outstanding items.'};
  if(selfReason){const problem=selfApprovalReason(selfReason);if(problem)return {problem};}
  common={operation:op,provisional_reason:reason,follow_up_on:due,books_pack_reviewed:p.books_pack_reviewed===true,...(selfReason?{self_approval_reason:selfReason}:{})};
  items=[CHART_ITEM];
 }else if(op==='CHART_TRACK'){
  const reason=clean(p.provisional_reason),due=clean(p.follow_up_on);
  if(reason.length<20||reason.length>1000)return {problem:'Write why these charts are tracked as provisional, in 20 to 1,000 characters.'};
  if(!validDate(due))return {problem:'Choose the date to follow up the outstanding items.'};
  common={operation:op,provisional_reason:reason,follow_up_on:due};
  items=[CHART_ITEM];
 }else if(op==='CHART_FINALISE'){
  const note=clean(p.review_note),selfReason=clean(p.self_approval_reason);
  if(note.length<10||note.length>2000)return {problem:'Write what you checked before making these charts final, in at least 10 characters.'};
  if(selfReason){const problem=selfApprovalReason(selfReason);if(problem)return {problem};}
  common={operation:op,review_note:note,...(selfReason?{self_approval_reason:selfReason}:{})};
  items=[CHART_ITEM];
 }else if(op==='ENGAGEMENT_ACTIVATE'||op==='KYC_VERIFY'){
  const note=clean(p.review_note);
  if(note.length<10||note.length>2000)return {problem:'Write why you are doing this, in at least 10 characters.'};
  common={operation:op,review_note:note};
  items=[ITEMS[op]];
 }else if(op==='SECTIONS_SEND'){
  const kind=clean(p.source_kind),note=clean(p.source_note).slice(0,500);
  const problem=sourceProblem(kind,note);if(problem)return {problem};
  common={operation:op,source_kind:kind,source_note:note};
  items=[ITEMS[op]];
 }else if(op==='ONBOARD_RUN'){
  const kind=clean(p.source_kind),snote=clean(p.source_note).slice(0,500),from=clean(p.effective_from),cnote=clean(p.note);
  const problem=sourceProblem(kind,snote);if(problem)return {problem};
  if(!validDate(from))return {problem:'Choose the date the charts apply from.'};
  if(cnote.length>500)return {problem:'The chart note is too long (500 characters at most).'};
  common={operation:op,source_kind:kind,source_note:snote,effective_from:from,note:cnote||null,...(p.rule_based===true?{rule_based:true}:{})};
  items=[ITEMS[op]];
 }else if(op==='ENGAGEMENT_TEAM'){
  if(!isId(p.team_staff))return {problem:'Choose the person to add to the engagement teams.'};
  common={operation:op,team_staff:p.team_staff};
  items=[ITEMS[op]];
 }else{
  const codes=[...new Set((Array.isArray(p.return_codes)?p.return_codes:[]).map(clean))];
  if(!codes.length||codes.some(c=>!RETURNS[c]))return {problem:'Choose at least one return.'};
  const from=clean(p.effective_from),note=clean(p.note);
  if(!validDate(from))return {problem:'Say the first day these returns apply.'};
  if(note.length>500)return {problem:'The note is too long (500 characters at most).'};
  common={operation:op,return_codes:RETURN_CODES.filter(c=>codes.includes(c)),effective_from:from,note:note||null};
  items=common.return_codes;
 }
 const rows=[],seen=new Set();let n=0;
 for(const r of list){
  const label=clean(r?.client_label||'').slice(0,200)||null;
  const cid=r?.client_id;
  for(const item of items){
   n++;
   const base={row_no:n,client_id:isId(cid)?cid:null,client_label:label,item:op==='PAYROLL_RETURNS'?(RETURNS[item]?.label||item):item,key:item};
   if(!isId(cid)){rows.push({...base,problem:'This row has no valid client reference.'});continue;}
   const dup=cid+'|'+item;if(seen.has(dup)){rows.push({...base,problem:'This client is listed more than once for the same item. Only the first row is used.'});continue;}
   seen.add(dup);
   if(op==='ENGAGEMENT'||op==='PROJECT_DRAFT'){
    const firm=r.firm_id==null||r.firm_id===''?null:r.firm_id;
    if(firm!==null&&!isId(firm)){rows.push({...base,problem:'The handling firm reference is not valid.'});continue;}
    const resp=r.responsible_staff||common.responsible_staff,rev=r.reviewer_staff||common.reviewer_staff;
    if(!isId(resp)||!isId(rev)){rows.push({...base,problem:'The responsible person or reviewer reference is not valid.'});continue;}
    rows.push({...base,input:{client_id:cid,firm_id:firm,responsible_staff:resp,reviewer_staff:rev}});
   }else if(op==='PAYROLL_RETURNS')rows.push({...base,input:{client_id:cid,return_code:item}});
   else rows.push({...base,input:{client_id:cid}});
  }
 }
 return {common,rows};
}

// Turns what one row did into the line shown to the person and stored in the audit record.
export const verdict=(row,applied,detail)=>applied?{...pick(row),outcome:'Applied',reason:null,record_ref:detail?.record_ref||null,note:detail?.note||null}
 :{...pick(row),outcome:'Skipped',reason:clean(detail?.reason||'Not applied.').slice(0,600),record_ref:null,note:null};
const pick=r=>({row_no:r.row_no,client_id:r.client_id,client_label:r.client_label||null,item:r.item});

// A preview verdict: ready means every check the apply would make passed; the row has not been applied.
export const previewVerdict=(row,ready,detail)=>ready?{...pick(row),outcome:'Ready',reason:null,note:detail?.note||null}:{...pick(row),outcome:'Skipped',reason:clean(detail?.reason||'Not ready.').slice(0,600),note:null};

export function summarise(results){
 const ready=results.filter(r=>r.outcome==='Ready'||r.outcome==='Applied');
 const skipped=results.filter(r=>r.outcome==='Skipped');
 return {total:results.length,ready:ready.length,applied:results.filter(r=>r.outcome==='Applied').length,skipped:skipped.length,exceptions:skipped.map(r=>({row_no:r.row_no,client_id:r.client_id,client_label:r.client_label,item:r.item,reason:r.reason}))};
}
