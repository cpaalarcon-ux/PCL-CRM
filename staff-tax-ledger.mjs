// Ledger tab of the client tax area (28 Dec 2026): each approved return compared with the client's own iTax ledger, by tax head and month, with a
// reviewer's sign-off. Reading and working out are done by the server (tax-ledger-rules.mjs); this file only draws and sends what was typed.
const defaultEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MONTH=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const TONE={not_approved:'',unpaid:'warn',to_reconcile:'info',waiting:'warn',returned:'bad',changed:'bad',difference:'bad',owing:'warn',reconciled:'good'};
const kes=v=>v==null?'':(n=>n<0?`(${n.toFixed(2).replace('-','').replace(/\B(?=(\d{3})+(?!\d))/g,',')})`:n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,','))(Number(v));
const dayName=v=>v?`${Number(String(v).slice(8,10))} ${MONTH[Number(String(v).slice(5,7))-1]} ${String(v).slice(0,4)}`:'';
const month=p=>p.starts_on.slice(0,7)===p.ends_on.slice(0,7)?`${MONTH[Number(p.starts_on.slice(5,7))-1]} ${p.starts_on.slice(0,4)}`:`Year to ${dayName(p.ends_on)}`;
const line=(label,amount,source,strong=false)=>`<tr${strong?' class="total"':''}><th scope="row">${label}</th><td class="num">${amount}</td><td>${source}</td></tr>`;

export function ledgerListHtml(x,head,selected,{esc=defaultEsc}={}){
 const rows=x.periods.filter(p=>p.head===head),several=new Set(rows.map(p=>p.kind)).size>1;
 return `<div class="tax-heads" role="group" aria-label="Tax head">${x.heads.map(h=>`<button type="button" class="tax-head${h===head?' on':''}" aria-pressed="${h===head}" data-taxarea="ledger-head" data-id="${esc(h)}">${esc(h)}</button>`).join('')}</div>
  <ul class="tax-period-list">${rows.map(p=>`<li><button type="button" class="tax-period${p.key===selected?' on':''}" aria-pressed="${p.key===selected}" data-taxarea="ledger-period" data-id="${esc(p.key)}"><span>${several?`${esc(p.kind)}, `:''}${esc(month(p))}</span><span class="badge ${TONE[p.state]||''}">${esc(p.state_label)}</span></button></li>`).join('')}</ul>`;
}

function readingForm(p,today,esc){
 return `<form class="form-grid tax-recon-form" data-taxarea-reconform><p class="full">Open the client’s iTax ledger for this tax and period, then enter what it shows. Enter 0 where iTax shows nothing, and a minus sign for a credit.</p>
  <label>Principal on iTax (KES)<input name="itax_principal" inputmode="decimal" required></label><label>Penalty on iTax (KES)<input name="itax_penalty" inputmode="decimal" value="0"></label>
  <label>Interest on iTax (KES)<input name="itax_interest" inputmode="decimal" value="0"></label><label>Day you read iTax<input name="read_on" type="date" value="${esc(today)}" max="${esc(today)}" required></label>
  <label class="full">iTax ledger reference or page you read<input name="itax_reference" minlength="3" maxlength="120" required></label>
  <label class="full">Explanation (needed when iTax and Nexus differ, or iTax shows a penalty or interest)<textarea name="explanation" maxlength="1000" rows="2"></textarea></label>
  <p class="full" role="status" data-recon-preview></p>
  <div class="actions full"><button type="submit" class="primary">Save for sign-off</button><button type="button" data-taxarea="ledger-cancel">Cancel</button></div></form>`;
}
function decideForm(r,esc){
 return `<form class="form-grid tax-recon-form" data-taxarea-decideform data-recon="${esc(r.recon_id)}"><label class="full">Note (needed when you return it)<textarea name="note" maxlength="1000" rows="2"></textarea></label>
  <div class="actions full">${r.stale?'':'<button type="submit" class="primary" name="decision" value="Signed off">Sign off</button>'}<button type="submit" name="decision" value="Returned">Return to preparer</button></div></form>`;
}

export function ledgerDetailHtml(p,{esc=defaultEsc,today='',canRecord=false,canDecide=false,recording=false,checkButton='',penaltyButton=''}={}){
 if(!p)return '<p class="muted">Choose a month on the left.</p>';
 const title=`<h3>${esc(p.kind)}, ${esc(month(p))}</h3>`,r=p.recon;
 if(!p.approved)return `<div class="section-head">${title}<span class="badge">${esc(p.state_label)}</span></div><p class="muted">The return is ${esc(p.return_status)}. It can be reconciled once it is approved.</p>${checkButton||penaltyButton?`<div class="actions">${checkButton}${penaltyButton}</div>`:''}`;
 const itax=r&&!recording,agrees=r&&Number(r.difference)===0;
 const table=`<div class="scroll"><table class="tax-recon"><thead><tr><th>Line</th><th class="num">KES</th><th>Source</th></tr></thead><tbody>
  ${line('Tax due on the approved return',kes(p.due),`${esc(p.return_status)} return${p.amended?', latest amendment':''}`)}
  ${line('Less payments',kes(p.paid?-p.paid:0),p.prns.length?`PRN ${esc(p.prns.join(', '))}`:p.paid?'Linked bank payments':'No payment linked yet')}
  ${line('Balance in Nexus',kes(p.balance),'',true)}
  ${itax?line('iTax ledger balance, principal',kes(r.itax_principal),`Read on ${esc(dayName(r.read_on))} by ${esc(r.prepared_by_name||'a team member')}, ${esc(r.itax_reference)}`):''}
  ${itax&&(r.itax_penalty||r.itax_interest)?line('iTax penalty and interest',`${kes(r.itax_penalty)} and ${kes(r.itax_interest)}`,'Not part of the comparison'):''}
  ${itax?line('Difference',kes(r.difference),`<span class="badge ${agrees?'good':'bad'}">${agrees?'Agrees':'Does not agree'}</span>`,true):''}</tbody></table></div>`;
 const changed=r?.stale&&!recording?`<p class="page-alert bad" role="alert">The return or its payments changed after iTax was read. Then: tax due ${kes(r.tax_due)}, paid ${kes(r.paid)}. ${r.status==='Recorded'?'A Manager or Partner returns it, then iTax is read again.':'Read iTax again for this period.'}</p>`:'';
 const story=r&&!recording?`${r.explanation?`<p><b>Explanation:</b> ${esc(r.explanation)}</p>`:''}<p class="muted">${r.status==='Recorded'?'Waiting for a different Manager or Partner to sign off.':`${esc(r.status)} by ${esc(r.decided_by_name||'')} on ${esc(dayName(r.decided_on))}${r.sole_practitioner?' (sole practitioner)':''}${r.decision_note?`: ${esc(r.decision_note)}`:'.'}`}${p.earlier?` ${esc(String(p.earlier))} earlier reading${p.earlier===1?'':'s'} kept on record.`:''}</p>`:'';
 const waiting=r?.status==='Recorded',may=canRecord&&!waiting;
 const buttons=recording?'':`${may?`<button type="button" class="primary" data-taxarea="ledger-record">${r?'Read iTax again':'Compare with iTax'}</button>`:''}${checkButton}${penaltyButton}`;
 return `<div class="section-head">${title}<span class="badge ${TONE[p.state]||''}">${esc(p.state_label)}</span></div>${changed}${table}${story}
  ${recording&&may?readingForm(p,today,esc):''}${waiting&&canDecide?decideForm(r,esc):''}${buttons?`<div class="actions">${buttons}</div>`:''}`;
}

export function createTaxLedgerUI({request,esc=defaultEsc,canRecord=()=>false,canDecide=()=>false,onChange=()=>{}}={}){
 let key='',shown='',data=null,head='',selected='',recording=false;
 const current=()=>data?.periods?.find(p=>p.key===selected)||null;
 function choose(){
  if(!data.heads.includes(head))head=data.heads[0]||'';
  const rows=data.periods.filter(p=>p.head===head);
  if(!rows.some(p=>p.key===selected))selected=(rows.find(p=>['difference','changed','returned'].includes(p.state))||rows.find(p=>p.approved)||rows[0])?.key||'';
 }
 async function load(clientId,year,want){
  try{const r=await request({action:'tax_ledger_read',client_id:clientId,year});if(key!==want)return;data=Array.isArray(r?.periods)?r:{error:'The tax ledger returned an incomplete response.'};}
  catch(e){if(key!==want)return;data={error:e?.message||'The tax ledger could not be loaded.'};}
  if(!data.error)choose();
  onChange();
 }
 function html(clientId,year,buttons={}){
  const want=`${clientId}|${year}`;
  if(key!==want){key=want;data=null;if(shown!==want){shown=want;selected='';recording=false;}void load(clientId,year,want);}
  const extra=buttons.checkButton||buttons.penaltyButton?`<div class="actions">${buttons.checkButton||''}${buttons.penaltyButton||''}</div>`:'';
  if(!data)return '<p role="status">Loading the ledger…</p>';
  if(data.error)return `<p class="error" role="alert">${esc(data.error)}</p>${extra}`;
  if(!data.periods.length)return `<p class="muted">No return is prepared for this financial year yet. A month appears here once its return is started.</p>${extra}`;
  const p=current();
  return `<div class="tax-two-pane"><nav class="tax-pane-list" aria-label="Tax head and month">${ledgerListHtml(data,head,selected,{esc})}</nav><div class="tax-pane-detail">${ledgerDetailHtml(p,{esc,today:data.today,recording,
   canRecord:canRecord(),canDecide:canDecide()&&data.can_sign,...buttons})}</div></div>`;
 }
 function bind(h,showError){
  const f=h.querySelector('[data-taxarea-reconform]'),p=current();
  if(f&&p){
   const preview=f.querySelector('[data-recon-preview]'),num=v=>/^-?[\d,]+(\.\d{1,2})?$/.test(String(v).trim())?Number(String(v).replace(/,/g,'')):null;
   f.elements.itax_principal.addEventListener('input',()=>{const v=num(f.elements.itax_principal.value),d=v===null?null:Math.round((p.balance-v)*100)/100;preview.textContent=d===null?'':d===0?'Agrees with the balance in Nexus.':`Difference KES ${kes(d)}. Explain it below.`;});
   f.addEventListener('submit',async e=>{e.preventDefault();const b=f.querySelector('[type=submit]');b.disabled=true;
    try{await request({action:'tax_ledger_record',case_id:p.case_id,...Object.fromEntries(new FormData(f))});recording=false;refresh();onChange();}catch(err){b.disabled=false;showError(f,err);}});
  }
  const d=h.querySelector('[data-taxarea-decideform]');
  d?.addEventListener('submit',async e=>{e.preventDefault();const decision=e.submitter?.value||'Signed off';
   try{await request({action:'tax_ledger_decide',recon_id:d.dataset.recon,decision,note:new FormData(d).get('note')||''});refresh();onChange();}catch(err){showError(d,err);}});
 }
 function handle(action,id){
  if(action==='ledger-head'){head=id;selected='';recording=false;if(data?.periods)choose();}
  else if(action==='ledger-period'){selected=id;recording=false;}
  else if(action==='ledger-record')recording=true;
  else if(action==='ledger-cancel')recording=false;
  else return false;
  onChange();return true;
 }
 // The chosen head and month stay, so a saved reading comes back to the same place.
 function refresh(){key='';data=null;}
 return {html,bind,handle,refresh};
}
