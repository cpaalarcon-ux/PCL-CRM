// Tax planning status report (staff only): preview the month beside the year to date, download the PDF with its printed reference, confirm the tax positions (a Manager or Partner who did not generate it)
// and look a report up by its reference. The server owns every rule; this file draws what it returns and sends what is typed.
export function createTaxStatusUI(ctx,{payload,show,defaults}){
 const {esc,form,request,notice}=ctx;
 const btn=(a,l,id='',off=false)=>`<button type="button" data-tps="${a}" data-id="${esc(id)}" ${off?'disabled':''}>${esc(l)}</button>`;
 const kes=v=>v===null||v===undefined?'-':Math.round(v).toLocaleString('en-US');
 const ROWS=[['Income','income'],['Expenses','expenses'],['Profit','profit'],['Indicative corporate tax','indicative_tax'],['Output VAT','output_vat'],['Input VAT','input_vat'],['VAT payable','vat_payable'],['Gross pay','gross_pay'],['PAYE','paye'],['SHIF','shif'],['Housing Levy','ahl'],['NSSF','nssf'],['NITA','nita'],['Total payroll remittances','payroll_remittances'],['Withholding tax','wht']];
 let asOf='';
 // These screens only read figures or call their own actions, so the workspace is not reloaded after a lookup. A reload reopened the ledger window over the result.
 const QUIET={refreshWorkspace:false};
 const day=d=>String(d||'').slice(0,10);
 const regRow=x=>`<tr><td>${esc(x.reference)}</td><td>${esc(x.as_of)}</td><td>${esc(x.generated_name||'')}<br><small class="muted">${esc(day(x.generated_at))}</small></td>
  <td>${x.confirmed?`<span class="badge good">Confirmed</span><br><small class="muted">${esc(x.confirmed_name||'')} · ${esc(day(x.confirmed_at))}</small>`:'<span class="badge warn">Not confirmed</span>'}</td>
  <td>${x.confirmed?'':btn('confirm','Confirm tax positions',x.pack_id,!x.can_confirm)}${!x.confirmed&&!x.can_confirm&&x.confirm_blocked?`<br><small class="muted">${esc(x.confirm_blocked)}</small>`:''}</td></tr>`;
 function choose(){
  const d=(defaults&&defaults())||{};
  show('Tax planning status',form(`<label>As of<input type="date" name="as_of" value="${esc(asOf||d.as_of||'')}" required></label>
   <p class="info full">The month beside the financial year to date: income tax, VAT, payroll and its taxes, and withholding tax. Nothing here posts a journal or changes a figure.</p>`,'Show the status'),
   async f=>{asOf=String(f.get('as_of')||'');return await request({...payload('ledger_tps_read'),as_of:asOf});},data=>view(data),QUIET);
 }
 function view(data){
  const m=data.model;
  show('Tax planning status',`<p class="info full">${esc(m.client.name)} as of ${esc(m.as_of)}. <span class="${m.is_final?'badge good':'badge red'}">${esc(m.status_word)}</span> <small class="muted">Fingerprint ${esc(data.fingerprint.slice(0,16))}</small></p>
   <div class="scroll"><table><thead><tr><th>KES</th><th>Month</th><th>Year to date</th></tr></thead><tbody>${ROWS.map(([l,k])=>`<tr><td>${esc(l)}</td><td>${kes(m.month[k])}</td><td>${kes(m.ytd[k])}</td></tr>`).join('')}</tbody></table></div>
   <h4>Status</h4><ul>${m.lights.map(x=>`<li><span class="${x.state==='Pass'?'badge good':'badge red'}">${esc(x.state)}</span> ${esc(x.label)}<br><small class="muted">${esc(x.detail)}</small></li>`).join('')}</ul>
   <h4>Reports already generated</h4><div class="scroll"><table><thead><tr><th>Reference</th><th>As of</th><th>Generated</th><th>Tax Lead</th><th></th></tr></thead><tbody>${data.register.length?data.register.map(regRow).join(''):'<tr><td colspan="5">None yet.</td></tr>'}</tbody></table></div>
   <div class="actions">${data.can_generate?btn('pdf','Generate PDF'):''}${btn('lookup','Look up a reference')}${btn('choose','Another date')}</div>`);
 }
 async function reopen(){view(await request({...payload('ledger_tps_read'),as_of:asOf}));}
 async function download(){
  const x=await request({...payload('ledger_tps_generate'),as_of:asOf}),bytes=Uint8Array.from(atob(x.base64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:x.mime_type})),link=document.createElement('a');
  link.href=url;link.download=x.file_name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  notice(`${x.status_word} report ${x.reference} downloaded.`);await reopen();
 }
 async function confirm(id){await request({...payload('ledger_tps_confirm'),pack_id:id,as_of:asOf});notice('Tax positions confirmed.');await reopen();}
 function lookup(){
  show('Look up a report',form(`<label class="full">Reference<input name="reference" required maxlength="40" placeholder="TPS-P051509092S-20261031-01" autocomplete="off"></label>
   <p class="info full">For signed-in staff only. Enter the reference printed in the footer of the report.</p>`,'Look up'),
   f=>request({...payload('ledger_tps_lookup'),reference:f.get('reference')}),r=>{
   const ev=(r.events||[]).map(e=>`<li>${esc(e.event==='TaxLeadConfirmed'?'Tax Lead confirmed':e.event)} by ${esc(e.by||'')} (${esc(e.staff_id||'')}) on ${esc(day(e.at))}${e.filed_on?` · filed ${esc(day(e.filed_on))}`:''}${e.reference?` · ${esc(e.reference)}`:''}</li>`).join('');
   show('Report found',`<p><b>${esc(r.reference)}</b> as of ${esc(day(r.as_of))}</p><p>Generated by ${esc(r.generated_by_name||'')} (${esc(r.generated_by_staff_id||'')}) on ${esc(day(r.generated_at))}</p>
    <p>Tax Lead: <span class="${r.tax_lead_confirmed?'badge good':'badge warn'}">${r.tax_lead_confirmed?'Confirmed':'Not confirmed'}</span></p><ul>${ev||'<li>No sign-off, confirmation or filing yet.</li>'}</ul>
    <p class="muted"><small>Fingerprint ${esc(r.fingerprint)}</small></p><p class="muted"><small>${esc(r.note||'')}</small></p><div class="actions">${btn('lookup','Look up another')}${btn('choose','Back to the status')}</div>`);},QUIET);
 }
 const handlers={choose:()=>choose(),pdf:()=>download(),confirm:id=>confirm(id),lookup:()=>lookup()};
 document.addEventListener('click',async e=>{const b=e.target.closest('[data-tps]');if(!b||b.disabled)return;b.disabled=true;try{await handlers[b.dataset.tps]?.(b.dataset.id);}catch(error){notice(error.message,true);}finally{b.disabled=false;}});
 return {open:choose,lookup};
}
