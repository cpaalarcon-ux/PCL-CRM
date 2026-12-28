// Bulk client set-up screen (build 2842): one set-up choice applied to many clients, with a preview, a check of every row, the rows that pass applied and the rest listed
// separately with the reason. Each row goes through the same single-client rules on the server; a bulk run approves nothing and posts nothing.
const e0=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// What the form submits, as the request the server expects. Pure, so the screen and its tests agree on one shape.
export function buildPayload(state){
 const rows=(state.selected||[]).map(c=>({client_id:c.client_id,client_label:c.client_label||null,...(c.firm_id?{firm_id:c.firm_id}:{})}));
 if(state.operation==='ENGAGEMENT')return {operation:'ENGAGEMENT',template_id:state.template_id,service_code:state.service_code,period_start:state.period_start,period_end:state.period_end,scope:state.scope,responsible_staff:state.responsible_staff,reviewer_staff:state.reviewer_staff,rows};
 if(state.operation==='PROJECT_DRAFT')return {operation:'PROJECT_DRAFT',service_code:state.service_code||'',starts_on:state.starts_on||'',ends_on:state.ends_on||'',frequency:state.frequency||'',responsible_staff:state.responsible_staff||'',reviewer_staff:state.reviewer_staff||'',rows};
 if(state.operation==='ENGAGEMENT_ACTIVATE'||state.operation==='KYC_VERIFY')return {operation:state.operation,review_note:state.review_note||'',rows};
 if(state.operation==='ONBOARD_RUN')return {operation:'ONBOARD_RUN',source_kind:state.source_kind||'',source_note:state.source_note||'',effective_from:state.effective_from||'',note:state.note||'',rows,...(state.rule_based?{rule_based:true}:{})};
 if(state.operation==='SECTIONS_SEND')return {operation:'SECTIONS_SEND',source_kind:state.source_kind||'',source_note:state.source_note||'',rows};
 if(state.operation==='ENGAGEMENT_TEAM')return {operation:'ENGAGEMENT_TEAM',team_staff:state.team_staff||'',rows};
 if(state.operation==='CHART_PROPOSE')return {operation:'CHART_PROPOSE',effective_from:state.effective_from,note:state.note||'',rows};
 if(state.operation==='CHART_APPROVE')return {operation:'CHART_APPROVE',review_note:state.review_note||'',books_pack_reviewed:state.books_pack_reviewed===true,...(String(state.self_approval_reason||'').trim()?{self_approval_reason:String(state.self_approval_reason).trim()}:{}),rows};
 const own=String(state.self_approval_reason||'').trim()?{self_approval_reason:String(state.self_approval_reason).trim()}:{};
 if(state.operation==='CHART_PROVISIONAL')return {operation:'CHART_PROVISIONAL',provisional_reason:state.provisional_reason||'',follow_up_on:state.follow_up_on||'',books_pack_reviewed:state.books_pack_reviewed===true,...own,rows};
 if(state.operation==='CHART_TRACK')return {operation:'CHART_TRACK',provisional_reason:state.provisional_reason||'',follow_up_on:state.follow_up_on||'',rows};
 if(state.operation==='CHART_FINALISE')return {operation:'CHART_FINALISE',review_note:state.review_note||'',...own,rows};
 return {operation:'PAYROLL_RETURNS',return_codes:state.return_codes||[],effective_from:state.effective_from,note:state.note||'',rows};
}
// A preview counts only for exactly what was previewed: change anything and the apply button switches off again.
export const payloadKey=payload=>JSON.stringify(payload);

// The chart choices list only the clients they can apply to: a chart waiting for approval, an approved chart with no
// provisional record (optionally only those approved on or after a date), or a provisional chart to make final.
export function clientsFor(clients,operation,approvedFrom=''){
 if(operation==='CHART_APPROVE'||operation==='CHART_PROVISIONAL')return clients.filter(c=>c.chart_waiting);
 if(operation==='CHART_TRACK')return clients.filter(c=>c.chart_untracked_approved_on&&(!approvedFrom||c.chart_untracked_approved_on>=approvedFrom)).map(c=>({...c,note:'Chart approved on '+c.chart_untracked_approved_on}));
 if(operation==='CHART_FINALISE')return clients.filter(c=>c.chart_provisional);
 return clients;
}
const inDays=n=>new Date(Date.now()+n*86400000).toLocaleDateString('en-CA',{timeZone:'Africa/Nairobi'});
export function optionsHtml(opts,{esc=e0}={}){
 const staff=[...new Map((opts.staff||[]).map(s=>[s.staff_id,s])).values()];
 const sel=(name,label,list,ph)=>`<label>${esc(label)}<select name="${name}" required><option value="">${esc(ph)}</option>${list.map(([v,t])=>`<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select></label>`;
 return `<form id="bulkForm" class="grid" autocomplete="off">
  <p class="info full">${esc(opts.note)} Up to ${esc(opts.max_rows)} clients in one run.</p>
  ${sel('operation','What to set up',opts.operations.map(o=>[o.code,o.label]),'Choose')}
  <fieldset class="full" data-op="ENGAGEMENT" hidden><legend>Service from an approved template</legend>
   ${sel('template_id','Approved service template',(opts.templates||[]).map(t=>[t.template_id,`${t.name} (version ${t.version}${t.effective_from?', from '+t.effective_from:''}${t.last_reviewed?', reviewed '+t.last_reviewed:''})`]),'Choose')}
   <label>Service<select name="service_code" required><option value="">Choose the template first</option></select></label>
   <label>Period starts<input type="date" name="period_start" required></label><label>Period ends<input type="date" name="period_end" required></label>
   ${sel('responsible_staff','Assistant (task owner)',staff.filter(s=>s.category_code==='ASSISTANT').map(s=>[s.staff_id,`${s.full_name} (${String(s.category_code).toLowerCase()})`]),'Choose')}
   ${sel('reviewer_staff','Reviewer (a different person)',staff.filter(s=>['PARTNER','MANAGER','SUPERVISOR'].includes(s.category_code)).map(s=>[s.staff_id,`${s.full_name} (${String(s.category_code).toLowerCase()})`]),'Choose')}
   <label class="full">Scope<textarea name="scope" required minlength="10" maxlength="2000"></textarea></label>
   <p class="muted full">The template and the client’s confirmed profile decide which tasks are made. A client without an approved chart of accounts, or already set up for an overlapping period, is listed below with the reason.</p>
  </fieldset>
  <fieldset class="full" data-op="PROJECT_DRAFT" hidden><legend>Draft project for one service</legend>
   <div class="info full"><p><b>What this does.</b> It makes one draft project for each ticked client that is ready. A draft releases no tasks until a Manager or Partner activates it.</p><p><b>What the preview shows.</b> Everything a client still needs, all at once. A client that already has an open project for the service is left out, so none is made twice.</p></div>
   ${sel('service_code','Service',(opts.services||[]).map(s=>[s.service_code,s.service_name]),'Choose')}
   <label>How often<select name="frequency"><option value="">Usual for the service (monthly for tax, once for others)</option>${['Once-off','Weekly','Monthly','Weekly + Monthly','Weekly + Monthly + Annually','Quarterly','Annually'].map(f=>`<option>${f}</option>`).join('')}</select></label>
   <label>Work starts (first day of a month)<input type="date" name="starts_on" required></label><label>Work runs through<input type="date" name="ends_on" required></label>
   ${sel('responsible_staff','Assistant (task owner)',staff.filter(s=>s.category_code==='ASSISTANT').map(s=>[s.staff_id,`${s.full_name} (${String(s.category_code).toLowerCase()})`]),'Choose')}
   ${sel('reviewer_staff','Reviewer (a different person)',staff.filter(s=>['PARTNER','MANAGER','SUPERVISOR'].includes(s.category_code)).map(s=>[s.staff_id,`${s.full_name} (${String(s.category_code).toLowerCase()})`]),'Choose')}
   <p class="muted full">For tax work, only the taxes in the client’s verified tax profile are scheduled. The others are added on the project once the profile is verified. A provisional chart is enough for a draft project.</p>
  </fieldset>
  <fieldset class="full" data-op="PAYROLL_RETURNS" hidden><legend>Payroll returns</legend>
   <div class="full">${(opts.returns||[]).map(r=>`<label class="check"><input type="checkbox" name="return_codes" value="${esc(r.return_code)}"> ${esc(r.label)}</label>`).join(' ')}</div>
   <label>First day it applies<input type="date" name="effective_from" required></label><label>Note (optional)<input name="note" maxlength="500"></label>
   <p class="muted full">A return can be chosen only when a firm export profile for it is published in Settings. A client that already has the return chosen is listed below as skipped.</p>
  </fieldset>
  <fieldset class="full" data-op="ENGAGEMENT_ACTIVATE" hidden><legend>Activate draft engagements</legend>
   <label class="full">Why you are activating (at least 10 characters)<input name="review_note" required minlength="10" maxlength="2000"></label>
   <p class="muted full">Every draft engagement of each ticked client goes through the normal activation. One that is missing verified KYC, enhanced due diligence approval, a verified signed letter or required client set-up information is listed below with the missing item.</p>
  </fieldset>
  <fieldset class="full" data-op="KYC_VERIFY" hidden><legend>Verify KYC files</legend>
   <label class="full">Why you are verifying (at least 10 characters)<input name="review_note" required minlength="10" maxlength="2000"></label>
   <p class="muted full">The normal verification applies: you cannot verify a file you last edited, and missing or expired evidence stops that client. A client that needs enhanced due diligence is left for its own screen.</p>
  </fieldset>
  <fieldset class="full" data-op="ONBOARD_RUN" hidden><legend>Run onboarding</legend>
   <label class="check full"><input type="checkbox" name="rule_based"> Use verified Nexus facts to propose missing activities and check KYC and POCAMLA readiness</label>
   <label>Where the set-up information came from<select name="source_kind" required><option value="">Choose</option>${['BRS','KRA','Permanent file','Client document','Other approved source'].map(k=>`<option value="${esc(k)}">${esc(k)}</option>`).join('')}</select></label>
   <label>Source note (optional)<input name="source_note" maxlength="500"></label>
   <label>Proposed activity or chart date<input type="date" name="effective_from" required></label>
   <label>Chart note (optional)<input name="note" maxlength="500"></label>
   <p class="muted full">Preview the next step for each selected client. Rule-based preparation uses exact activity matches from verified records and skips protected or held clients. Activity proposals and chart drafts go through independent review. KYC verification, MLRO decisions and activation use their existing approval steps.</p>
  </fieldset>
  <fieldset class="full" data-op="SECTIONS_SEND" hidden><legend>Send set-up for approval</legend>
   <label>Where the information came from<select name="source_kind" required><option value="">Choose</option>${['BRS','KRA','Permanent file','Client document','Other approved source'].map(k=>`<option value="${esc(k)}">${esc(k)}</option>`).join('')}</select></label>
   <label>Note (optional)<input name="source_note" maxlength="500"></label>
   <p class="muted full">Sections with something recorded are sent. A client that does not meet the minimum is listed below with what is missing. Nothing is approved here.</p>
  </fieldset>
  <fieldset class="full" data-op="ENGAGEMENT_TEAM" hidden><legend>Add a person to engagement teams</legend>
   ${sel('team_staff','Person to add',staff.map(s=>[s.staff_id,`${s.full_name} (${String(s.category_code).toLowerCase()})`]),'Choose')}
   <p class="muted full">The person is added to every open engagement of each ticked client, if they are eligible for that firm. Others are listed below.</p>
  </fieldset>
  <fieldset class="full" data-op="CHART_PROPOSE" hidden><legend>Client chart of accounts: prepare</legend>
   <label>Chart applies from<input type="date" name="effective_from" required></label><label>Note (optional)<input name="note" maxlength="500"></label>
   <p class="muted full">Each chart is made from the client's confirmed legal entity, approved activities, tax profile and industry packs, as on the client's own screen, and waits for review. A client with no approved activity, no confirmed entity type, or a chart already waiting is listed below with the reason.</p>
  </fieldset>
  <fieldset class="full" data-op="CHART_APPROVE" hidden><legend>Client chart of accounts: approve</legend>
   <label class="full">Why you are approving (at least 10 characters)<input name="review_note" required minlength="10" maxlength="2000"></label>
   <label class="check full"><input type="checkbox" name="books_pack_reviewed"> I have reviewed the Books set-up pack (stock settings, stock categories and VAT categories) for these clients</label>
   <p class="muted full">Only a Manager or Partner who did not prepare the chart can approve it. A chart prepared by an Assistant needs a check first. A client whose stock settings are incomplete is listed below: choose “approve waiting client charts provisionally” for those.</p>
   <details class="full"><summary>Partner override: approve charts I prepared myself</summary>
    <p class="info">Use this only when no other Manager or Partner can review. Charts you prepared are then approved as a <b>Partner self-approval</b>, not an independent review: each one is recorded with your name and this reason, flagged on the chart and listed under Partner self-approvals for quality review. Charts prepared by others are reviewed in the ordinary way. Partners only.</p>
    <label class="full">Why no one else can review these charts (at least 20 characters)<textarea name="self_approval_reason" minlength="20" maxlength="2000"></textarea></label>
   </details>
  </fieldset>
  <fieldset class="full" data-op="CHART_PROVISIONAL" hidden><legend>Client chart of accounts: approve provisionally</legend>
   <div class="info full"><p><b>What this does.</b> The chart can be used at once: draft engagement, opening TB, uploads, mapping, posting, tax working papers and returns.</p><p><b>What stays blocked.</b> Final client reports, until the chart is made final. The existing KYC, letter and opening TB checks for activating an engagement are unchanged.</p><p><b>How it ends.</b> When a client's outstanding items are done, a Manager or Partner makes its chart final. It can be withdrawn only while nothing has been recorded with it.</p></div>
   <label class="full">Why these charts are approved before everything is complete (at least 20 characters)<textarea name="provisional_reason" required minlength="20" maxlength="1000"></textarea></label>
   <label>Follow up by (within 90 days)<input type="date" name="follow_up_on" required min="${inDays(1)}" max="${inDays(90)}" value="${inDays(30)}"></label>
   <label class="check full"><input type="checkbox" name="books_pack_reviewed"> I have reviewed the stock settings, stock categories and VAT categories shown as outstanding in the preview</label>
   <p class="muted full">The preview lists what is outstanding for each client, read from its records. Only a Manager or Partner who did not prepare a chart can approve it. A chart prepared by an Assistant needs a check first.</p>
   <details class="full"><summary>Partner override: approve charts I prepared myself</summary>
    <p class="info">Use this only when no other Manager or Partner can review. Each one is recorded as a <b>Partner self-approval</b> with your name and this reason. Partners only.</p>
    <label class="full">Why no one else can review these charts (at least 20 characters)<textarea name="self_approval_reason" minlength="20" maxlength="2000"></textarea></label>
   </details>
  </fieldset>
  <fieldset class="full" data-op="CHART_TRACK" hidden><legend>Client chart of accounts: track approved charts as provisional</legend>
   <div class="info full"><p><b>What this does.</b> It is for charts that were approved while details were still missing. Each one gets a list of what is outstanding, a follow-up date and its own history.</p><p><b>What changes.</b> Final client reports are held until the chart is made final. The chart stays in use, and the approval keeps its reviewer, date and note.</p></div>
   <label>Show charts approved on or after<input type="date" name="approved_from"></label>
   <label>Follow up by (within 90 days)<input type="date" name="follow_up_on" required min="${inDays(1)}" max="${inDays(90)}" value="${inDays(30)}"></label>
   <label class="full">Why these charts are tracked as provisional (at least 20 characters)<textarea name="provisional_reason" required minlength="20" maxlength="1000"></textarea></label>
   <p class="muted full">The preview lists what is outstanding for each client. A client with nothing outstanding is left out and its chart stays approved.</p>
  </fieldset>
  <fieldset class="full" data-op="CHART_FINALISE" hidden><legend>Client chart of accounts: make final</legend>
   <label class="full">What you checked (at least 10 characters)<input name="review_note" required minlength="10" maxlength="2000"></label>
   <p class="muted full">A client with anything still outstanding is listed below with the items. The person who prepared a chart does not make it final.</p>
   <details class="full"><summary>Partner override: make final charts I prepared myself</summary>
    <label class="full">Why no one else can do it (at least 20 characters)<textarea name="self_approval_reason" minlength="20" maxlength="2000"></textarea></label>
   </details>
  </fieldset>
  <div class="full"><label>Find a client<input type="search" id="bulkSearch" placeholder="Type part of a name"></label>
   <div class="actions"><button type="button" data-bulk="all">Tick all shown</button><button type="button" data-bulk="none">Clear ticks</button><span id="bulkCount" class="muted"></span></div>
   <div class="scroll" id="bulkClients">${clientRows(opts.clients||[],{esc})}</div></div>
  <div class="actions full"><button type="button" class="primary" data-bulk="preview">Preview</button><button type="button" data-bulk="runs">Past runs</button><button type="button" data-bulk="self-approvals">Partner self-approvals</button><button type="button" data-bulk="provisional">Provisional charts</button></div>
  <div id="bulkResults" class="full" aria-live="polite"></div>
 </form>`;
}
export function clientRows(clients,{esc=e0,search=''}={}){
 const q=String(search||'').trim().toLowerCase(),list=clients.filter(c=>!q||String(c.company_name).toLowerCase().includes(q));
 if(!list.length)return '<p class="muted">No client matches.</p>';
 return `<table id="bulkClientTable"><thead><tr><th></th><th>Client</th><th>Handling firm</th></tr></thead><tbody>${list.map(c=>{
  const firms=c.firms||[];
  const firm=firms.length>1?`<select aria-label="Handling firm for ${esc(c.company_name||c.client_name||'this client')}" data-bulk-firm="${esc(c.client_id)}"><option value="">Choose</option>${firms.map(f=>`<option value="${esc(f.firm_id)}">${esc(f.legal_name)}</option>`).join('')}</select>`:firms.length===1?esc(firms[0].legal_name):'<span class="badge warn">Not linked</span>';
  return `<tr data-client="${esc(c.client_id)}"><td><input type="checkbox" data-bulk-pick="${esc(c.client_id)}" aria-label="Select ${esc(c.company_name)}"></td><td>${esc(c.company_name)}${c.chart_waiting?.prepared_by_me?' <small class="muted">You prepared this chart</small>':''}${c.note?`<small>${esc(c.note)}</small>`:''}</td><td>${firm}</td></tr>`;}).join('')}</tbody></table>`;
}
// The result table of a preview or an apply: the rows that passed (or were applied) first, then the exceptions as their own list with the reason for each.
export function resultsHtml(res,{esc=e0}={}){
 const s=res.summary,good=res.results.filter(r=>r.outcome!=='Skipped'),bad=res.results.filter(r=>r.outcome==='Skipped');
 const word=res.applied?'applied':'ready to apply';
 const line=r=>`<tr data-outcome="${esc(r.outcome)}"><td>${esc(r.client_label||'Client not available')}</td><td>${esc(r.item)}</td><td>${r.outcome==='Applied'?'<span class="badge ok">Applied</span>':'<span class="badge ok">Ready</span>'}${r.note?`<small>${esc(r.note)}</small>`:''}</td></tr>`;
 const ex=r=>`<tr data-outcome="Skipped"><td>${esc(r.client_label||'Client not available')}</td><td>${esc(r.item)}</td><td>${esc(r.reason)}</td></tr>`;
 return `<div class="notice ${s.skipped?'warn':'info'}" id="bulkSummary" role="status"><b>${esc(s.total)} row${s.total===1?'':'s'} checked: ${esc(s.ready)} ${word}, ${esc(s.skipped)} not.</b>${res.applied?' Each client has its own record in the audit trail. Nothing was posted.':' Nothing has been changed yet.'}</div>
  ${good.length?`<h3>${res.applied?'Applied':'Ready'} (${good.length})</h3><div class="scroll"><table id="bulkReady"><thead><tr><th>Client</th><th>Item</th><th>Result</th></tr></thead><tbody>${good.map(line).join('')}</tbody></table></div>`:''}
  ${bad.length?`<h3>Exceptions: not ${res.applied?'applied':'ready'} (${bad.length})</h3><p class="muted">Fix the reason and run these again on their own; they did not stop the others.</p><div class="scroll"><table id="bulkExceptions"><thead><tr><th>Client</th><th>Item</th><th>Why</th></tr></thead><tbody>${bad.map(ex).join('')}</tbody></table></div>`:''}`;
}
export function runsHtml(res,{esc=e0}={}){
 if(!res.runs.length)return '<p class="muted">No bulk run has been made yet.</p>';
 return `<div class="scroll"><table id="bulkRuns"><thead><tr><th>When</th><th>What</th><th>By</th><th>Applied</th><th>Not applied</th><th></th></tr></thead><tbody>${res.runs.map(r=>`<tr><td>${esc(String(r.created_at).slice(0,16).replace('T',' '))}</td><td>${esc(r.operation_label)}</td><td>${esc(r.created_by_name||'')}</td><td>${esc(r.applied_count)}</td><td>${esc(r.skipped_count)}</td><td><button type="button" data-bulk="run" data-id="${esc(r.run_id)}">Open</button></td></tr>`).join('')}</tbody></table></div>`;
}
// Quality review list of Partner self-approval overrides (charts, tax profiles, opening TBs).
export function selfApprovalsHtml(res,{esc=e0}={}){
 const head=`<p class="info">${esc(res.note||'')}</p>`;
 if(!res.overrides.length)return head+'<p class="muted">No Partner self-approval has been recorded.</p>';
 return head+`<div class="scroll"><table id="bulkSelfApprovals"><thead><tr><th>When</th><th>Client</th><th>Item</th><th>Partner</th><th>Reason</th></tr></thead><tbody>${res.overrides.map(r=>`<tr><td>${esc(String(r.created_at).slice(0,16).replace('T',' '))}</td><td>${esc(r.company_name)}</td><td>${esc(r.kind_label)}<small>${esc(r.record_label)}</small></td><td>${esc(r.partner_name||'')}</td><td>${esc(r.reason)}</td></tr>`).join('')}</tbody></table></div>`;
}
// Follow-up list of provisional charts: what is still outstanding for each client, who approved it and why, and every step taken since.
export function provisionalHtml(res,{esc=e0}={}){
 const day=v=>String(v||'').slice(0,10),step={APPROVED_PROVISIONALLY:'Approved provisionally',TRACKED_LATER:'Tracked as provisional after approval',MADE_FINAL:'Made final',WITHDRAWN:'Withdrawn'};
 const head=`<p class="info">${esc(res.note||'')}</p>`;
 if(!res.rows.length)return head+'<p class="muted">No chart has been approved provisionally.</p>';
 const open=res.rows.filter(r=>r.status==='Open'),items=l=>l.length?`<ul class="plain">${l.map(x=>`<li><b>${esc(x.label)}</b><small>${esc(x.detail)}</small></li>`).join('')}</ul>`:'';
 const line=r=>{const done=r.outstanding.filter(x=>r.status!=='Withdrawn'&&!r.now_outstanding.some(n=>n.code===x.code));
  const state=r.status==='Open'?(r.newer_version?'<span class="badge">Newer version approved</span>':r.now_outstanding.length?`<span class="badge warn">${esc(r.now_outstanding.length)} outstanding</span>`:'<span class="badge ok">Ready to make final</span>'):`<span class="badge">${esc(r.status)}</span>`;
  return `<tr data-provisional="${esc(r.version_id)}"><td>${esc(r.company_name)}<small>From ${esc(r.effective_from)}, prepared by ${esc(r.prepared_by_name||'')}</small></td><td>${state}${r.overdue?' <span class="badge red">Follow-up overdue</span>':''}<small>Follow up by ${esc(r.follow_up_on)}</small></td><td>${items(r.now_outstanding)}${done.length?`<small>Done since approval: ${esc(done.map(x=>x.label).join('; '))}</small>`:''}</td><td><details><summary>${esc(r.events.length)} step${r.events.length===1?'':'s'}</summary><ul class="plain">${r.events.map(e=>`<li><b>${esc(step[e.event_type]||e.event_type)}</b> by ${esc(e.actor_name||'')} on ${esc(day(e.created_at))}<small>${esc(e.note)}${e.own_work_reason?` (own work: ${esc(e.own_work_reason)})`:''}</small></li>`).join('')}</ul></details>${r.status==='Open'?`<button type="button" data-bulk="withdraw" data-id="${esc(r.version_id)}">Withdraw</button>`:''}</td></tr>`;};
 return head+`<p><b>${esc(open.length)} open</b>, ${esc(open.filter(r=>!r.now_outstanding.length).length)} ready to make final, ${esc(open.filter(r=>r.overdue).length)} overdue.</p><div class="scroll"><table id="bulkProvisional"><thead><tr><th>Client</th><th>State</th><th>Outstanding now</th><th>Audit trail</th></tr></thead><tbody>${res.rows.map(line).join('')}</tbody></table></div>`;
}
export const withdrawHtml=(id,name,{esc=e0}={})=>`<div class="notice warn" id="bulkWithdraw"><p><b>Withdraw the provisional chart of ${esc(name)}?</b> It stops being in use and a new chart has to be prepared. This is refused once the client has a client year, an account mapping, a mapped line or an active engagement.</p><label>Reason (at least 10 characters)<input id="bulkWithdrawNote" maxlength="2000"></label><div class="actions"><button type="button" data-bulk="provisional">Keep it</button><button type="button" class="primary" data-bulk="withdraw-confirm" data-id="${esc(id)}">Withdraw</button></div></div>`;
export function runHtml(res,{esc=e0}={}){
 const results=res.rows.map(r=>({row_no:r.row_no,client_id:r.client_id,client_label:r.client_label,item:r.item,outcome:r.outcome,reason:r.reason,note:r.record_ref?'Record '+String(r.record_ref).slice(0,8):null}));
 return `<p><b>${esc(res.run.operation_label)}</b><br><span class="muted">${esc(String(res.run.created_at).slice(0,16).replace('T',' '))} by ${esc(res.run.created_by_name||'')}</span></p>`+resultsHtml({applied:true,results,summary:{total:res.summary.total,ready:res.summary.applied,skipped:res.summary.skipped}},{esc});
}

export function createBulkSetupUI(ctx){
 const {$,esc,request,notice,show}=ctx;
 let opts=null,previewed=null;
 const host=()=>$('#editorBody');
 const picked=()=>[...host().querySelectorAll('[data-bulk-pick]:checked')].map(x=>{const id=x.dataset.bulkPick,c=opts.clients.find(y=>y.client_id===id),firm=host().querySelector(`[data-bulk-firm="${id}"]`)?.value||'';return {client_id:id,client_label:c?.company_name||null,firm_id:firm||(c?.firms?.length===1?c.firms[0].firm_id:'')};});
 function state(){
  const f=new FormData(host().querySelector('#bulkForm')),o=f.get('operation')||'';
  return {operation:o,template_id:f.get('template_id')||'',service_code:f.get('service_code')||'',period_start:f.get('period_start')||'',period_end:f.get('period_end')||'',starts_on:f.get('starts_on')||'',ends_on:f.get('ends_on')||'',frequency:f.get('frequency')||'',scope:f.get('scope')||'',responsible_staff:f.get('responsible_staff')||'',reviewer_staff:f.get('reviewer_staff')||'',return_codes:f.getAll('return_codes'),effective_from:f.get('effective_from')||'',note:f.get('note')||'',review_note:f.get('review_note')||'',books_pack_reviewed:f.get('books_pack_reviewed')==='on',self_approval_reason:f.get('self_approval_reason')||'',provisional_reason:f.get('provisional_reason')||'',follow_up_on:f.get('follow_up_on')||'',rule_based:f.get('rule_based')==='on',source_kind:f.get('source_kind')||'',source_note:f.get('source_note')||'',team_staff:f.get('team_staff')||'',selected:picked()};
 }
 let shownFor='';
 const approvedFrom=()=>host().querySelector('[name=approved_from]')?.value||'';
 const sync=()=>{const h=host(),o=h.querySelector('[name=operation]').value;
  const list=o+(o==='CHART_TRACK'?'|'+approvedFrom():'');
  if(shownFor!==list){shownFor=list;h.querySelector('#bulkClients').innerHTML=clientRows(clientsFor(opts.clients,o,approvedFrom()),{esc,search:h.querySelector('#bulkSearch').value});}
  for(const fs of h.querySelectorAll('fieldset[data-op]')){const on=fs.dataset.op===o;fs.hidden=!on;for(const i of fs.querySelectorAll('input,select,textarea'))i.disabled=!on;}
  const t=opts.templates.find(x=>x.template_id===h.querySelector('[name=template_id]').value),sv=h.querySelector('[data-op="ENGAGEMENT"] [name=service_code]');
  if(o==='ENGAGEMENT'&&sv&&sv.dataset.for!==(t?.template_id||'')){sv.dataset.for=t?.template_id||'';sv.innerHTML=t?(t.services.length===1?'':'<option value="">Choose</option>')+t.services.map(s=>`<option value="${esc(s.service_code)}">${esc(s.service_name)}</option>`).join(''):'<option value="">Choose the template first</option>';}
  h.querySelector('#bulkCount').textContent=picked().length+' ticked';
  const apply=h.querySelector('[data-bulk="apply"]');if(apply){const ok=previewed&&previewed.key===payloadKey(buildPayload(state()))&&previewed.ready>0;apply.disabled=!ok;const box=h.querySelector('#bulkConfirm');if(box){box.disabled=!ok;if(!ok)box.checked=false;}}
 };
 async function open(preset='',clientIds){
  opts=await request({action:'bulk_setup_options'});previewed=null;
  if(clientIds){
   const allowed=new Set(clientIds);
   opts={...opts,clients:opts.clients.filter(client=>allowed.has(client.client_id))};
  }
  shownFor='';show('Bulk client set-up',optionsHtml(opts,{esc}));
  const h=host();if(preset&&opts.operations.some(o=>o.code===preset))h.querySelector('[name=operation]').value=preset;sync();
  h.oninput=ev=>{if(ev.target.id==='bulkSearch'){h.querySelector('#bulkClients').innerHTML=clientRows(clientsFor(opts.clients,h.querySelector('[name=operation]').value,approvedFrom()),{esc,search:ev.target.value});}sync();};
  h.onchange=sync;
  h.onclick=async ev=>{const b=ev.target.closest('[data-bulk]');if(!b)return;const k=b.dataset.bulk;
   if(k==='all'){for(const x of h.querySelectorAll('[data-bulk-pick]'))x.checked=true;sync();}
   else if(k==='none'){for(const x of h.querySelectorAll('[data-bulk-pick]'))x.checked=false;sync();}
   else if(k==='preview')await preview();
   else if(k==='apply')await apply();
   else if(k==='runs'){try{const r=await request({action:'bulk_setup_runs_read'});h.querySelector('#bulkResults').innerHTML='<h3>Past runs</h3>'+runsHtml(r,{esc});}catch(err){notice(err.message,true);}}
   else if(k==='self-approvals'){try{const r=await request({action:'bulk_setup_self_approvals_read'});h.querySelector('#bulkResults').innerHTML='<h3>Partner self-approvals</h3>'+selfApprovalsHtml(r,{esc});}catch(err){notice(err.message,true);}}
   else if(k==='provisional')await provisional();
   else if(k==='withdraw'){const row=b.closest('tr');h.querySelector('#bulkResults').insertAdjacentHTML('afterbegin',withdrawHtml(b.dataset.id,row?.querySelector('td')?.firstChild?.textContent||'this client',{esc}));for(const x of h.querySelectorAll('#bulkWithdraw~#bulkWithdraw'))x.remove();h.querySelector('#bulkWithdrawNote').focus();}
   else if(k==='withdraw-confirm'){const note=h.querySelector('#bulkWithdrawNote').value.trim();if(note.length<10){notice('Give the reason in at least 10 characters.',true);return;}try{await request({action:'v3_client_chart_withdraw',version_id:b.dataset.id,note});notice('The provisional chart was withdrawn.');await provisional();}catch(err){notice(err.message,true);}}
   else if(k==='run'){try{const r=await request({action:'bulk_setup_run_read',run_id:b.dataset.id});h.querySelector('#bulkResults').innerHTML='<h3>Run</h3>'+runHtml(r,{esc});}catch(err){notice(err.message,true);}}
  };
 }
 async function provisional(){try{const r=await request({action:'bulk_setup_provisional_read'});host().querySelector('#bulkResults').innerHTML='<h3>Provisional charts</h3>'+provisionalHtml(r,{esc});}catch(err){notice(err.message,true);}}
 async function preview(){
  const h=host(),p=buildPayload(state());
  if(!p.operation){notice('Choose what to set up.',true);return;}if(!p.rows.length){notice('Tick at least one client.',true);return;}
  try{const r=await request({action:'bulk_setup_preview',...p});previewed={key:payloadKey(p),ready:r.summary.ready};
   h.querySelector('#bulkResults').innerHTML=resultsHtml(r,{esc})+(r.summary.ready?`<div class="actions"><label class="check"><input type="checkbox" id="bulkConfirm" disabled> I have checked this list</label><button type="button" class="primary" data-bulk="apply" disabled>Apply to ${esc(r.summary.ready)} ready row${r.summary.ready===1?'':'s'}</button></div>`:'<p class="muted">Nothing is ready to apply. Fix the reasons above and preview again.</p>');
   sync();}catch(err){notice(err.message,true);}
 }
 async function apply(){
  const h=host(),p=buildPayload(state());
  if(!previewed||previewed.key!==payloadKey(p)){notice('Preview again: the list or the choices changed.',true);return;}
  if(!h.querySelector('#bulkConfirm')?.checked){notice('Tick the box to confirm you have checked the list.',true);return;}
  try{const r=await request({action:'bulk_setup_apply',confirm:true,...p});previewed=null;
   h.querySelector('#bulkResults').innerHTML=resultsHtml(r,{esc});notice(`${r.summary.applied} applied, ${r.summary.skipped} not applied.`);sync();}catch(err){notice(err.message,true);}
 }
 return {open};
}
