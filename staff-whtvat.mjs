// Withholding VAT this client kept back from its suppliers, one payment month at a time. The server (wht-vat-actions.ts, wht-vat-rules.mjs) owns every rule and calculation: the rate is the
// effective-dated rule on each payment date, and the routing and TB codes are read from the original purchase. This file never asks for a code. The certificates the client RECEIVES are linked
// to sales invoices from the credit panel on the VAT return.
export const WHTVAT_NOTE='Upload the completed KRA withholding VAT template after the purchases. Each line finds its purchase by supplier PIN and invoice number and keeps the routing and TB codes that purchase already has. The rate is the rule in force on that date of payment. VAT withheld goes to 21030; the purchase and its input VAT are not posted again.';
export function createWhtVatUI(ctx,{back}={}){
 const {$,esc,field,select,form,modal,request,notice,projectName}=ctx;
 const money=v=>Number(v||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}),many=(n,one,more=one+'s')=>`${n} ${n===1?one:more}`;
 const button=(action,label,id='',extra='')=>`<button type="button" data-whtvat="${action}" data-id="${esc(id)}" ${extra}>${esc(label)}</button>`;
 const table=(heads,rows)=>`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const show=(title,html,save,done,opts)=>{if($('#editor').open)$('#editor').close();modal(title,html,save,done,opts);$('#editor').classList.add('mapping-workspace');};
 const download=r=>{const bytes=Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0)),u=URL.createObjectURL(new Blob([bytes],{type:r.mime})),a=document.createElement('a');a.href=u;a.download=r.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 const reasonBox=(label,name='reason',min=10)=>`<label class="full">${esc(label)} * <textarea name="${name}" required minlength="${min}" maxlength="500"></textarea></label>`;
 let pid='',month='',data=null,file=null;
 // The codes of the purchase as they stand now; what is missing or in conflict is said, with the suggestion the server offers.
 const codeCell=l=>!(l.codes||[]).length?'<small class="muted">Not visible to you</small>':l.codes.map(c=>c.state==='Inherited'?`${esc(c.routing_code)} / ${esc(c.tb_code)}<small> ${esc(c.name)}</small>`
  :`<span class="warn">${esc(c.state==='Missing'?'Codes missing':c.state==='Conflict'?'Codes in conflict':'Purchase replaced')}</span><small> ${esc(c.reason)}${c.suggestion?` Suggested: ${esc(c.suggestion.routing_code)} / ${esc(c.suggestion.tb_code)} ${esc(c.suggestion.name)}, from ${esc(c.suggestion.from)}.`:''}</small>`).join('<br>');
 const purchaseLabel=g=>`${g.supplier||'No name'}${g.supplier_pin?' '+g.supplier_pin:', no PIN'} · ${g.invoice_no} · ${g.invoice_date||'no date'} · ${money(g.taxable)} before VAT`;
 async function open(id,m){
  pid=id;month=m||month||new Date().toISOString().slice(0,7);
  const r=await request({action:'whtvat_read',project_id:pid,month});data=r;
  const t=r.schedule_totals,ready=r.setup.every(x=>x.ok||x.key==='chart'),recon=r.reconciliation,position=r.months.find(x=>x.month===month);
  const waiting=r.waiting.map(l=>[`${esc(l.supplier_name||'')}<small> ${esc(l.supplier_pin)}</small>`,`${esc(l.invoice_no)}<small> ${esc(l.invoice_date)}</small>`,esc(l.payment_date),money(l.invoice_net),money(l.vat_whole),
    `<b>${esc(l.state==='Held'?'Waiting for its purchase':l.state==='Exception'?'Exception':'Match to confirm')}</b><br><small>${esc(l.state==='Awaiting confirmation'?`${l.chosen.by} chose ${l.chosen.purchase?purchaseLabel(l.chosen.purchase):'a purchase that has changed'}. ${l.chosen.reason}`:l.reason)}${l.returned_note?' Returned: '+esc(l.returned_note):''}</small>`,
    [l.choices.length?button('choose','Choose purchase',l.line_id):'',l.can_confirm?button('confirm','Confirm or return',l.line_id):'',button('withdraw','Withdraw',l.line_id)].join('')]);
  show('Withholding VAT from suppliers · '+month,
   `<p><b>${esc(projectName(pid))}</b> · client PIN ${esc(r.client_pin||'not recorded')}</p><p class="info full">${esc(WHTVAT_NOTE)}</p>`
   +`<div class="filters">${field('whtvat_month','Payment month',month,'month')}<button type="button" data-whtvat="load">Show month</button></div>`
   +r.setup.filter(x=>!x.ok).map(x=>`<p class="missing">${esc(x.text)}</p>`).join('')
   +(r.rate.error?'':`<p>Rate in force at the end of ${esc(month)}: <b>${esc(r.rate.rate)}%</b> (${esc(r.rate.label)}).</p>`)
   +`<div class="actions">${button('upload','Upload KRA template',pid,ready?'':'disabled')}${button('manual','Add one payment',pid,ready?'':'disabled')}${button('template','Download blank template',pid)}${button('export','Download schedule (Excel)',pid,t.active?'':'disabled')}${button('back','Back to the withholding schedule',pid)}</div>`
   +(waiting.length?`<h3>To settle (${waiting.length})</h3><p>These payments are not recorded yet. Settle them soon: VAT withheld on them is owed to KRA.</p><div class="actions">${button('recheck','Check again',pid)}</div>`+table(['Supplier','Invoice','Paid','Amount before VAT','VAT to withhold','What is open',''],waiting):'')
   +`<h3>Recorded for ${esc(month)}</h3><p>${many(t.active,'payment')} · VAT withheld <b>${money(t.whole)}</b>${r.journal.drafts.length?` · draft journal ${esc(r.journal.drafts.join(', '))}`:''}</p>`
   +(r.schedule.length?`<div class="actions">${button('journal',r.journal.drafts.length?'Draft the journal again':'Draft the month\'s journal',pid,r.journal.to_enter||r.journal.drafts.length?'':'disabled')}</div>`+table(['Supplier','Invoice','Paid','Amount before VAT','Rate','VAT withheld','Codes of the purchase','Journal',''],r.schedule.map(l=>[`${esc(l.supplier_name)}<small> ${esc(l.supplier_pin)}</small>`,`${esc(l.invoice_no)}<small> ${esc(l.invoice_date)}</small>`,`${esc(l.payment_date)}<small> pay KRA by ${esc(l.pay_by)}</small>`,money(l.invoice_net),`${esc(l.rate)}%`,money(l.vat_whole),
     l.status==='Voided'?`<small class="warn">Voided: ${esc(l.void_reason)}</small>`:codeCell(l)+(l.purchase_posted?'':'<br><small>The purchase is not posted yet.</small>'),l.status==='Voided'?'':`${esc(l.journal_state)}${l.journal_reference?`<small> ${esc(l.journal_reference)}</small>`:''}`,l.status==='Active'&&!['Submitted','Posted'].includes(l.journal_state)?button('void','Void',l.line_id):'']))
    :'<p class="muted">No payments recorded for this month yet.</p>')
   +`<h3>Paid to KRA</h3>`+(r.months.length?table(['Payment month','Withheld','Paid to KRA','Still to pay','Late',''],r.months.map(x=>[esc(x.month),money(x.withheld),money(x.remitted),money(x.balance)+(x.next_due?`<small> next by ${esc(x.next_due)}</small>`:''),x.overdue?`<span class="warn">${money(x.overdue)}</span>`:'',x.balance>0?button('remit','Link a payment',x.month,r.bank.length?'':'disabled'):''])):'<p class="muted">Nothing is withheld yet.</p>')
   +(r.exact_matches.length?`<p class="info">${many(r.exact_matches.length,'bank payment')} on 21030 equal${r.exact_matches.length===1?'s':''} what a month still owes. ${button('remit-match','Link',pid)}</p>`:'')
   +(r.remittances.length?table(['Month','Amount','PRN','Linked by',''],r.remittances.map(x=>[esc(x.month),money(x.amount),esc(x.prn||''),esc(x.linked_name||''),button('unlink','Remove',x.link_id)])):'')
   +`<p><small>KRA asks agents to pay within five working days after the deduction. Public holidays are not counted here.</small></p>`
   +`<h3>Check against the ledger at ${esc(recon.as_at)}</h3>`+table(['Schedule: withheld less paid','Ledger: balance of 21030','Difference'],[[money(recon.register),money(recon.ledger),recon.difference?`<span class="warn">${money(recon.difference)}</span>`:money(0)]])
   +(recon.difference?`<p>${recon.not_posted?`${money(recon.not_posted)} of ${esc(month)} is not in a posted journal. `:''}Payments to KRA reach the ledger with the bank journal.</p>`:''),undefined,undefined);
  const input=$('#editorBody [name=whtvat_month]');if(input)input.value=month;
 }
 const resultView=r=>{const c=r.counts;return `<p>${many(c.lines,'line')}: <b>${c.recorded}</b> matched to a purchase, <b>${c.held}</b> waiting for a purchase, <b>${c.exceptions}</b> to settle${c.duplicates?`, ${c.duplicates} left out because they are in Nexus already`:''}. VAT withheld on matched lines: <b>${money(r.withheld)}</b>.${r.waiting_vat?` On the others: ${money(r.waiting_vat)}, also owed to KRA.`:''}</p>`
   +(c.codes_open?`<p class="missing">${many(c.codes_open,'matched purchase')} ${c.codes_open===1?'has':'have'} codes missing or in conflict. The withholding is still recorded. Settle the codes on the purchases screen.</p>`:'')+(r.codes_ignored?'<p class="info">The file has routing or TB codes. They are not used: the codes come from the purchase.</p>':'')
   +table(['Line','Supplier','Invoice','Paid','Amount before VAT','VAT','Result','Codes of the purchase'],r.lines.map(l=>[l.source_row,`${esc(l.supplier_name)}<small> ${esc(l.supplier_pin)}</small>`,esc(l.invoice_no),esc(l.payment_date),money(l.invoice_net),money(l.vat_whole),`<b>${esc(l.state==='Recorded'?'Matched':l.state==='Held'?'Waiting':l.state)}</b>${l.reason?`<br><small>${esc(l.reason)}</small>`:''}`,l.state==='Recorded'?codeCell(l):'']));};
 const send=mode=>{const up=new FormData();up.set('file',file);up.set('mode',mode);up.set('project_id',pid);return request(up,{file:true,uploadKind:'whtvat'});};
 function uploadForm(){
  show('Upload the KRA withholding VAT template',form('<p class="full">Use section B of the KRA return (sheet B_VAT_WHT_Dtls), saved as .xlsx. Upload the purchases first. No codes are needed.</p>'+field('file','Completed template (.xlsx) *','','file','required accept=".xlsx"'),'Check the file'),
   async f=>{file=f.get('file');if(!file?.name)throw Error('Choose the completed template.');return send('preview');},
   r=>{if(r.status==='VALIDATION_FAILED')return show('Nothing was recorded',`<p class="missing">${esc(r.message)}</p>`+table(['Row','Column','What to correct'],r.errors.map(x=>[x.row,esc(x.column),esc(x.issue)]))+`<div class="actions">${button('refresh','Back',pid)}</div>`);
    show('Preview: nothing saved yet',resultView(r)+`<div class="actions">${button('save','Save these lines',pid,r.counts.lines===r.counts.duplicates?'disabled':'')}${button('refresh','Cancel',pid)}</div>`);},{refreshWorkspace:false,successMessage:'File checked. Nothing is saved yet.',pendingLabel:'Checking…',pendingMessage:'Matching the lines to the purchases.'});
 }
 const day0=()=>month+'-'+String(Math.min(new Date().getDate(),28)).padStart(2,'0');
 function manualForm(){
  show('Add one payment',form(`<p class="full">Nexus finds the purchase and takes its codes. If the purchase is not in Nexus yet, the payment waits for it.</p>`
   +field('supplier_pin','Supplier PIN *','','text','required maxlength="11"')+field('invoice_no','Supplier invoice number *','','text','required maxlength="40"')+field('invoice_date','Invoice date *','','date','required')
   +field('invoice_net','Amount before VAT that this payment covers *','','number','required min="0.01" step="0.01"')+field('payment_date','Date the supplier was paid *',day0(),'date','required')
   +field('evidence_reference','Evidence: payment advice or bank reference *','','text','required maxlength="150"'),'Add payment'),
   f=>request({action:'whtvat_agent_add',project_id:pid,supplier_pin:f.get('supplier_pin'),invoice_no:f.get('invoice_no'),invoice_date:f.get('invoice_date'),invoice_net:f.get('invoice_net'),payment_date:f.get('payment_date'),evidence_reference:f.get('evidence_reference')}),
   async r=>{notice(r.state==='Recorded'?`Recorded. VAT withheld ${money(r.vat_whole)}.`:`Saved, but not recorded yet. ${r.reason}`);await open(pid,r.month);});
 }
 function chooseForm(id){
  const l=data.waiting.find(x=>x.line_id===id);
  show('Choose the purchase',form(`<p class="full"><b>${esc(l.supplier_name||l.supplier_pin)}</b>, invoice ${esc(l.invoice_no)} of ${esc(l.invoice_date)}, ${money(l.invoice_net)} before VAT. ${esc(l.reason)}</p>`+select('purchase','Purchase in Nexus *',l.choices.map((g,i)=>[String(i),purchaseLabel(g)]),'','Choose purchase')+reasonBox('How do you know it is the same invoice?')
   +'<p class="full">A different Manager or Partner confirms the match before it is recorded.</p>','Send for confirmation'),f=>{const g=l.choices[Number(f.get('purchase'))];if(!g||f.get('purchase')==='')throw Error('Choose the purchase.');return request({action:'whtvat_choose',project_id:pid,line_id:id,row_ids:g.row_ids,reason:f.get('reason')});},async()=>{notice('Sent for confirmation.');await open(pid,month);});
 }
 function confirmForm(id){
  const l=data.waiting.find(x=>x.line_id===id);
  show('Confirm the match',form(`<p class="full">File: ${esc(l.supplier_name||'')} ${esc(l.supplier_pin)}, invoice ${esc(l.invoice_no)} of ${esc(l.invoice_date)}, ${money(l.invoice_net)} before VAT.<br>Purchase: ${esc(l.chosen.purchase?purchaseLabel(l.chosen.purchase):'changed since it was chosen')}.<br>${esc(l.chosen.by)}: ${esc(l.chosen.reason)}</p>`
   +select('decision','Decision *',[['confirm','Confirm: it is the same invoice'],['return','Return: it is another invoice']],'','Choose')+'<label class="full">Note (needed when you return it) <textarea name="note" maxlength="500"></textarea></label>','Save decision'),
   f=>request({action:'whtvat_confirm',project_id:pid,line_id:id,decision:f.get('decision'),note:f.get('note')||''}),async r=>{notice(r.returned?'Returned.':'Confirmed and recorded.');await open(pid,r.month||month);});
 }
 const reasonForm=(title,label,action,key,id,done,after=()=>'')=>show(title,form(reasonBox(label),title),f=>request({action,project_id:pid,[key]:id,reason:f.get('reason')}),async r=>{notice(done+after(r));await open(pid,month);});
 function remitForm(m){
  const x=data.months.find(v=>v.month===m);
  show('Link a payment to KRA',form(`<p class="full">${esc(m)}: ${money(x.balance)} is still to be paid.</p>`+select('bank_row_id','Bank payment on 21030 *',data.bank.map(b=>[b.row_id,`${b.date} · ${b.description||b.reference||'payment'} · ${money(b.unlinked)} not linked`]),'','Choose payment')
   +field('amount','Amount for this month (empty: as much as fits)','','number','min="0.01" step="0.01"')+field('prn','KRA payment number (PRN)','','text','maxlength="60"'),'Link payment'),
   f=>request({action:'whtvat_remit_link',project_id:pid,month:m,bank_row_id:f.get('bank_row_id'),amount:f.get('amount'),prn:f.get('prn')}),async()=>{notice('Payment linked.');await open(pid,month);});
 }
 document.addEventListener('click',async e=>{const b=e.target.closest('[data-whtvat]');if(!b)return;b.disabled=true;
  try{const a=b.dataset.whtvat,id=b.dataset.id;
   if(a==='load'){const m=$('#editorBody [name=whtvat_month]')?.value;if(m)await open(pid,m);}
   else if(a==='refresh')await open(pid,month);
   else if(a==='upload')uploadForm();else if(a==='manual')manualForm();else if(a==='choose')chooseForm(id);else if(a==='confirm')confirmForm(id);else if(a==='remit')remitForm(id);
   else if(a==='save'){const r=await send('load');if(r.status!=='LOADED')throw Error(r.message);notice(`Saved. ${r.counts.recorded} recorded, ${r.counts.held+r.counts.exceptions} to settle.`);await open(pid,r.lines.find(l=>l.state==='Recorded')?.payment_date.slice(0,7)||month);file=null;}
   else if(a==='recheck'){const r=await request({action:'whtvat_recheck',project_id:pid});notice(`${r.recorded} recorded now, ${r.still_open} still open.`);await open(pid,month);}
   else if(a==='journal'){const r=await request({action:'whtvat_journal',project_id:pid,month});notice(`Draft journal ${r.reference}: ${money(r.amount)} from 20000 to 21030. Send it for review from the client ledger; a different Manager or Partner posts it.`);await open(pid,month);}
   else if(a==='remit-match'){const r=await request({action:'whtvat_remit_match',project_id:pid});notice(`${many(r.linked,'payment')} linked.`);await open(pid,month);}
   else if(a==='void')reasonForm('Void this line','Why is this line voided?','whtvat_agent_void','line_id',id,'Line voided.',r=>r.draft?` Draft journal ${r.draft} again before it goes for review.`:'');
   else if(a==='withdraw')reasonForm('Withdraw this line','Why is this line withdrawn?','whtvat_withdraw','line_id',id,'Line withdrawn.');
   else if(a==='unlink')reasonForm('Remove this link','Why is this link removed?','whtvat_remit_unlink','link_id',id,'Link removed.');
   else if(a==='template')download(await request({action:'whtvat_template',project_id:pid}));
   else if(a==='export'){const r=await request({action:'whtvat_agent_export',project_id:pid,month});download(r);notice(r.issues.length>1?'Downloaded. Open the Start Here sheet: it lists what still needs attention.':'Downloaded.');}
   else if(a==='back')back?.(pid,month);
  }catch(error){notice(error.message,true);}finally{b.disabled=false;}
 });
 return {open};
}
