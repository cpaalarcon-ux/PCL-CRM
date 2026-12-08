// The signed engagement letter on Review & activate: one choice, one status line.
// "Attach" = an uploaded PDF (verified on the engagement). "Physical" = held in the physical file, recorded by
// reference and confirmed by a different Manager or Partner. Pure markup and rules; the requests live in staff-suite.mjs.
const day=v=>v?String(v).slice(0,10):'';

// What the person should read about the letter right now. `records` are the client's open letter references
// (letter_ref_list rows); `pdf` is the engagement's uploaded-letter state.
export function letterStatus({records=[],pdf={},today,confirmedReference=null}){
 const live=(records||[]).filter(r=>!r.superseded_at);
 const notExpired=r=>!r.expires_on||day(r.expires_on)>=today;
 const confirmed=live.filter(r=>r.confirmed_at&&notExpired(r));
 if(pdf.verified&&(!pdf.expires_on||day(pdf.expires_on)>=today))return {tone:'good',key:'pdf',text:'Signed letter attached and verified'+(pdf.expires_on?` (expires ${day(pdf.expires_on)})`:'')+'.'};
 if(confirmed.length){const r=confirmed[0];return {tone:'good',key:'confirmed',record:r,text:`Confirmed physical letter on file · ${r.reference}, confirmed by ${r.confirmed_by_name||'a Manager or Partner'}${r.confirmed_at?' on '+day(r.confirmed_at):''}${r.physical_location?` · kept at ${r.physical_location}`:''}${r.expires_on?` · expires ${day(r.expires_on)}`:''}.`};}
 if(confirmedReference)return {tone:'good',key:'confirmed',text:`Confirmed physical letter on file · ${confirmedReference}.`};
 const pending=live.find(r=>!r.confirmed_at);
 if(pending){
  const who=pending.recorded_by_name||'a colleague';
  return pending.can_confirm
   ?{tone:'wait',key:'pending',record:pending,canConfirm:true,text:`Physical letter ${pending.reference} recorded by ${who} on ${day(pending.recorded_at)}. It needs your confirmation.`}
   :{tone:'wait',key:'pending',record:pending,canConfirm:false,text:`Physical letter ${pending.reference} recorded by ${who} on ${day(pending.recorded_at)}. Waiting for ${pending.mine?'another Manager or Partner (not you)':'a Manager or Partner who did not record it'} to confirm.`};
 }
 const expired=live.find(r=>r.confirmed_at&&!notExpired(r));
 if(expired)return {tone:'bad',key:'expired',record:expired,text:`Physical letter ${expired.reference} expired on ${day(expired.expires_on)}. Record the renewed letter.`};
 if(pdf.has_pdf)return {tone:'wait',key:'pdf_unverified',text:'A signed PDF is attached. A different Manager or Partner has to verify it, or choose the PDF in the list and save.'};
 return {tone:'bad',key:'none',text:'No signed letter recorded yet.'};
}

// Which option opens first.
export function defaultMode({records=[],pdf={}}){
 if(pdf.has_pdf||pdf.verified)return 'attach';
 return (records||[]).some(r=>!r.superseded_at)?'physical':'attach';
}

export function letterPanelHtml({esc,status,mode,pending}){
 const cls={good:'badge good',wait:'info',bad:'missing'}[status.tone]||'info';
 const p=pending||null;
 const confirmBtn=status.canConfirm?`<button type="button" class="primary" data-letter-act="confirm" data-record="${esc(status.record.record_id)}">Confirm this letter</button>`:'';
 const fixBtn=status.key==='pending'&&status.record?.mine?`<button type="button" data-letter-act="correct" data-record="${esc(status.record.record_id)}">Correct the reference</button>`:'';
 const form=`<div class="full" id="letterRefBox" ${mode==='physical'?'':'hidden'}>
  <label>Letter reference *<input id="letterRef" maxlength="200" value="${esc(p?.reference||'')}" placeholder="For example EL-2026-014"></label>
  <label>Where it is kept<input id="letterWhere" maxlength="200" value="${esc(p?.physical_location||'')}" placeholder="Cabinet 2, file 14"></label>
  <label>Date signed<input id="letterSigned" type="date" value="${esc(day(p?.signed_on))}"></label>
  <label>Expiry (if any)<input id="letterExpires" type="date" value="${esc(day(p?.expires_on))}"></label>
  <div class="actions"><button type="button" id="letterRecord" class="primary">Record letter reference</button></div>
  <p class="muted">The letter itself stays in the physical file. A different Manager or Partner confirms the reference, then activation can go ahead.</p></div>`;
 return `<section class="full" id="letterPanel"><h3>Signed engagement letter</h3>
  <div class="actions full"><label class="check"><input type="radio" id="letterModeAttach" ${mode==='attach'?'checked':''}> Attach the signed copy</label><label class="check"><input type="radio" id="letterModePhysical" ${mode==='physical'?'checked':''}> It is in the physical file</label></div>
  <p class="${cls}" id="letterStatus" role="status">${esc(status.text)}</p>${confirmBtn||fixBtn?`<div class="actions">${confirmBtn}${fixBtn}</div>`:''}${form}</section>`;
}
