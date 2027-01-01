// Correct the start date of a client's business activity: choose the activity, see what the change touches, then send it for a check and an approval.
// The server decides what is possible; this file only draws the two screens.
const e0=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
export function chooseHtml(r,{esc=e0,shortDate=e0,chosen=''}={}){
 if(r.open)return `<p class="info">A correction for this client is already waiting: <b>${esc(r.open.summary)}</b> (${r.open.status==='Checked'?'checked, waiting for approval':'waiting for a check'}, prepared by ${esc(r.open.proposed_by_name||'a colleague')}). It is under Clients, Proposed changes.</p>`;
 if(!r.activities?.length)return '<p class="info">This client has no business activity yet. Add the activity first, with the date the business began it.</p>';
 return `<p class="info full">Use this when the date in Nexus is wrong, for example the day the activity was typed instead of the day the business began it. If the activity really changed, add or end an activity instead.</p>
 <fieldset class="full"><legend>Which activity has the wrong start date? *</legend>${r.activities.map(a=>`<label class="obligation-choice"><input type="checkbox" name="activity_ids" value="${esc(a.activity_id)}"${a.activity_id===chosen||r.activities.length===1?' checked':''}><span>${esc(a.activity_name)} · recorded from ${esc(shortDate(a.effective_from))}${a.effective_to?' to '+esc(shortDate(a.effective_to)):''}<small>${esc(a.evidence||'')}</small></span></label>`).join('')}</fieldset>
 <label>Correct start date *<input type="date" name="new_from" required></label>`;
}
export function chooseStockHtml(r,{esc=e0,shortDate=e0,chosen=''}={}){
 if(r.open)return `<p class="info">A stock date correction for this client is already waiting: <b>${esc(r.open.summary)}</b> (${r.open.status==='Checked'?'checked, waiting for approval':'waiting for a check'}, prepared by ${esc(r.open.proposed_by_name||'a colleague')}). It is under Clients, Proposed changes.</p>`;
 if(!r.policies?.length)return '<p class="info">This client has no stock settings yet. Set up stock first, with the date the settings began.</p>';
 return `<p class="info full">Use this when the date in Nexus is wrong. If the client really changed how it keeps stock, save a stock change instead.</p>
 <fieldset class="full"><legend>Which stock settings have the wrong start date? *</legend>${r.policies.map(x=>`<label class="obligation-choice"><input type="radio" name="policy_id" required value="${esc(x.policy_id)}"${x.policy_id===chosen||r.policies.length===1?' checked':''}><span>${esc(x.activity_name)} · ${esc(x.inventory_method)}, counted ${esc(String(x.count_frequency||'').toLowerCase())} · recorded from ${esc(shortDate(x.effective_from))}<small>The activity is recorded from ${esc(shortDate(x.activity_from))}. Stock settings cannot start before it.</small></span></label>`).join('')}</fieldset>
 <label>Correct start date *<input type="date" name="new_from" required></label>`;
}
const count=(n,one,many)=>n?`<li>${n} ${n===1?one:many}</li>`:'';
export function impactHtml(i,{esc=e0,shortDate=e0}={}){
 if(!i)return '';
 const kept=(i.locked_returns||[]).map(t=>`<li>${esc(t.kind)} return, ${esc(shortDate(t.starts_on))} to ${esc(shortDate(t.ends_on))}: ${esc(t.status==='Filed'?'filed':'approved')}</li>`).join('')
  +count(i.posted_journals,'posted journal','posted journals')+count(i.approved_reports,'approved report','approved reports')+count(i.closed_periods,'closed ledger period','closed ledger periods')+count(i.stock_controls,'submitted or approved stock period','submitted or approved stock periods');
 return `<ul>${(i.activities||[]).map(a=>`<li><b>${esc(a.activity_name)}</b>: start date ${esc(shortDate(a.old_from))} becomes <b>${esc(shortDate(i.new_from))}</b></li>`).join('')}</ul>
 <p>Dates affected: ${esc(shortDate(i.affected_from))} to ${esc(shortDate(i.affected_to))}.</p>
 ${kept?`<h3>Already approved, posted or filed in these dates</h3><ul>${kept}</ul>`:'<p>No approved, posted or filed record falls in these dates.</p>'}
 ${i.open_returns?`<p>${i.open_returns} return${i.open_returns===1?' is':'s are'} still being prepared for these dates. Calculate ${i.open_returns===1?'it':'them'} again after the correction.</p>`:''}
 ${(i.warnings||[]).map(w=>`<p class="missing">${esc(w)}</p>`).join('')}
 <p class="info">${i.needs_partner?'A Partner must approve this correction.':'A Manager or Partner approves this correction.'} The person who prepares it, the person who checks it and the person who approves it must be three different people.</p>`;
}
export function confirmHtml(i,opts={}){
 return `<div class="full">${impactHtml(i,opts)}</div>
 <label class="full">Why is the recorded date wrong? *<textarea name="reason" required minlength="10" maxlength="1000" placeholder="For example: 2 December is the day the activity was typed into Nexus."></textarea></label>
 <label class="full">Record that proves the correct date *<textarea name="evidence" required minlength="20" maxlength="1000" placeholder="For example: first sales invoice number and date, business permit number, or registration certificate."></textarea></label>
 <label class="full"><input type="checkbox" name="confirm_preview" required> I read what this correction affects</label>`;
}
// Shown under the stock date: the settings cannot start before the activity, so say how to fix the activity.
export function stockDateHelp(activity,{esc=e0,shortDate=e0,clientId=''}={}){
 if(!activity)return '';
 return `This activity is recorded from ${esc(shortDate(activity.effective_from))}, so stock settings cannot start earlier. If the business began it before that day, <button type="button" class="link" data-v3="activity-dates" data-id="${esc(clientId)}" data-activity="${esc(activity.activity_id)}">correct the start date</button> first.`;
}
export function createActivityDatesUI({esc,shortDate,form,request,show,after}){
 async function open(id,chosen=''){
  const r=await request({action:'v3_activities_dates_read',client_id:id}),o={esc,shortDate,chosen},title='Correct a start date · '+r.client.company_name;
  if(r.open||!r.activities.length){show(title,chooseHtml(r,o));return;}
  show(title,form(chooseHtml(r,o),'See what it affects'),async f=>{
   const activity_ids=f.getAll('activity_ids').map(String);if(!activity_ids.length)throw Error('Tick the activity whose start date is wrong.');
   return {picked:{activity_ids,new_from:f.get('new_from')},...await request({action:'v3_activities_date_preview',client_id:id,activity_ids,new_from:f.get('new_from')})};
  },out=>confirm(id,title,out),{refreshWorkspace:false});
 }
 function confirm(id,title,out,action='v3_activities_date_propose'){
  show(title,form(confirmHtml(out.impact,{esc,shortDate}),'Send for a check'),f=>request({action,client_id:id,...out.picked,reason:f.get('reason'),evidence:f.get('evidence'),confirm_preview:f.has('confirm_preview')}),()=>after?.(id),{successMessage:'Sent for a check. Follow it under Clients, Proposed changes. The date has not changed yet.'});
 }
 async function openStock(id,chosen=''){
  const r=await request({action:'v3_activities_stock_dates_read',client_id:id}),o={esc,shortDate,chosen},title='Correct a stock start date · '+r.client.company_name;
  if(r.open||!r.policies.length){show(title,chooseStockHtml(r,o));return;}
  show(title,form(chooseStockHtml(r,o),'See what it affects'),async f=>{
   const picked={policy_id:f.get('policy_id'),new_from:f.get('new_from')};if(!picked.policy_id)throw Error('Choose the stock settings whose start date is wrong.');
   return {picked,...await request({action:'v3_activities_stock_date_preview',client_id:id,...picked})};
  },out=>confirm(id,title,out,'v3_activities_stock_date_propose'),{refreshWorkspace:false});
 }
 return {open,openStock};
}
