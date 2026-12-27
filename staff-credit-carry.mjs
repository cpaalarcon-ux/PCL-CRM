// Credit brought forward from the previous period on the VAT and income tax screens. The server works out every figure
// (credit-carry-rules.mjs); this file only shows it and offers the choice to leave the credit out.
const day=v=>new Date(String(v).slice(0,10)+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const periodWord=kind=>kind==='VAT'?'month':'financial year';

// The part of the prepare form. With no completed earlier return, VAT keeps the typed first-period credit and income tax shows nothing.
export function carryFields({kind,carry,inputs={},esc,money,field,area,check,num}){
 if(!carry)return kind==='VAT'?num('opening_credit','Opening credit · first period only')+field('opening_credit_basis','Opening credit evidence',inputs.opening_credit_basis||''):'';
 const from=`${esc(day(carry.from_ends_on))}${carry.from_project?` (${esc(carry.from_project)})`:''}`;
 if(!(carry.available>0))return `<p class="info full"><b>Credit brought forward: none.</b> The return for the ${periodWord(kind)} ending ${from} left no credit.</p>`;
 return `<section class="full info"><p><b>Credit brought forward automatically: ${money(carry.available)}</b><br>From the ${esc(String(carry.from_status||'').toLowerCase())} return for the ${periodWord(kind)} ending ${from}. This ${periodWord(kind)}'s figures reduce it, increase it or use it all, and any balance moves to the next ${periodWord(kind)}.</p>`
  +(kind==='VAT'?'':field('credit_carry_basis','iTax ledger entry or overpayment voucher number *',inputs.credit_carry_basis||''))
  +`<details${inputs.credit_carry_excluded?' open':''}><summary>Leave this credit out</summary>${check('credit_carry_excluded','Do not bring this credit forward (for example, a refund was claimed)',inputs.credit_carry_excluded===true)}${area('credit_carry_reason','Reason for leaving it out',inputs.credit_carry_reason||'')}</details></section>`;
}

// Opening credit, what the period did to it, and what moves on.
export function movementPanel({kind,movement:m,esc,money,table}){
 if(!m||!(m.opening||m.closing||m.left_out))return '';
 const word=periodWord(kind);
 return `<section class="section-space" id="creditMovement"><h3>Credit movement <span class="badge ${m.closing>0?'good':'warn'}">${esc(m.effect)}</span></h3>${table(['Step','Amount'],[
  [`Credit brought forward${m.from_ends_on?`<small>From the ${word} ending ${esc(day(m.from_ends_on))}${m.from_project?' · '+esc(m.from_project):''}</small>`:''}`,money(m.opening)],
  [`Used against this ${word}'s tax`,money(m.used?-m.used:0)],[`Added by this ${word}`,money(m.added)],[`<b>Credit moving to the next ${word}</b>`,`<b>${money(m.closing)}</b>`]])}${m.left_out>0?`<p class="info"><b>Left out:</b> ${money(m.left_out)} from the previous ${word} was not brought forward. ${esc(m.left_out_reason)}</p>`:''}</section>`;
}
export function pendingNote({kind,pending:p,esc,money}){
 return p?`<p class="info"><b>Pending ${kind==='VAT'?'VAT':'income tax'} credit:</b> ${money(p.amount)} from the ${periodWord(kind)} ending ${esc(day(p.from_ends_on))}, ${esc(p.status)} but not yet locked or filed. It is not counted yet. ${esc(p.note)}</p>`:'';
}
