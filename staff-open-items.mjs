// The open items of a return's period (server: tax_read.open_items, migration 20270227100000).
// A return is recorded as filed when these are closed, or when a Partner has given a written reason that covers every one of them.
export function openItemsPanel({items,c,partner,esc,money,shortDate,button}){
 if(!items)return '';
 const given=items.override,n=items.count,one=n===1,filed=c.status==='Filed';
 const reason=given?`<p><b>Partner's reason</b> (${esc(given.given_by||'Partner')}, ${esc(shortDate(given.given_at))}, ${given.count} item${given.count===1?'':'s'}): ${esc(given.reason)}</p>`:'';
 if(filed||!n)return filed&&given?`<div class="info"><b>Filed with open items</b>${reason}<p>The items stay on the exceptions list of the month until they are closed. Their lines were not claimed in this return.</p></div>`:'';
 const list=`<details><summary>Show the item${one?'':'s'}</summary><div class="scroll"><table><thead><tr><th>Date</th><th>Item</th><th>Detail</th><th class="num">Amount KES</th></tr></thead><tbody>${items.items.map(x=>`<tr><td>${esc(shortDate(x.on))}</td><td>${esc(x.kind)}</td><td>${esc(x.detail||'')}</td><td class="num">${money(x.amount)}</td></tr>`).join('')}</tbody></table></div>${items.items.length<n?`<p class="muted">The first ${items.items.length} of ${n} are shown. The Exceptions tab of the month lists them all.</p>`:''}</details>`;
 const state=items.claimed?`<p>${items.claimed} of them ${items.claimed===1?'is':'are'} already claimed in the approved figures. Close ${items.claimed===1?'it':'them'}, or correct the return first.</p>`
  :items.covered?`<p>The return can go ahead. VAT KES ${money(items.vat)} on these lines is not claimed, and nothing about them is posted.</p>`
  :`<p>${given?`${items.uncovered} of them came up after the Partner's reason. `:''}Close ${one?'it':'them'} before this return is recorded as filed${partner?', or give a written reason':', or ask a Partner for a written reason'}.</p>`;
 return `<div class="${items.covered&&!items.claimed?'info':'page-alert wait'}"><b>${n} open item${one?'':'s'} in this period</b>${state}${reason}${list}${partner&&!items.covered&&!items.claimed?`<div class="actions">${button('tax-open-items','Go ahead with open items',c.case_id)}</div>`:''}</div>`;
}
export const openItemsForm=(items,{area,money})=>`<p class="info full"><b>${items.count} open item${items.count===1?'':'s'}</b> stay on the exceptions list. Their lines are left out of this return, so VAT KES ${money(items.vat)} is not claimed. Nothing is posted and no duplicate is passed. If a new item comes up later, a new reason is needed.</p>${area('reason','Why must this return go ahead now? (at least 20 characters) *','',true)}`;
