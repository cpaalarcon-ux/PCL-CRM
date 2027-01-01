// Finance & Billing > Petty cash: the one cash box of an office, shared by the firms. Used by staff-petty-cash.mjs.
// A payout always names the firm that pays and the firm that benefits. Where they differ, one firm owes the other. The server repeats every rule.
export function createPettyBoxUI({ctx,button,money,clientOptions,data,done}){
 const {$,esc,field,select,form,modal,request,shortDate,badge,empty}=ctx;
 const small=t=>t?`<small>${esc(t)}</small>`:'',tone=(text,kind)=>`<span class="badge ${kind}">${esc(text)}</span>`;
 const table=(heads,rows)=>`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const area=(name,label,required=true)=>`<label class="full">${esc(label)}<textarea name="${name}" ${required?'required minlength="10"':''} maxlength="500"></textarea></label>`;
 const cash=(name,label,value='')=>field(name,label,value,'number','required min="0" step="0.01"');
 const options=(list,empty)=>`${empty?`<option value="">${esc(empty)}</option>`:''}${list.map(([v,l])=>`<option value="${esc(v)}">${esc(l)}</option>`).join('')}`;
 const boxes=()=>data().boxes||[],open=()=>boxes().filter(b=>b.status==='Active'),boxOf=id=>boxes().find(b=>b.box_id===id);
 const mine=b=>b.custodian_id===data().me,free=f=>Number(f.balance)-Number(f.waiting),funding=b=>b.firms.filter(f=>f.float_id);
 const handover=b=>b.counts.find(c=>c.handover_status==='Waiting'),unexplained=b=>b.counts.filter(c=>Number(c.variance)!==0&&!c.reviewed_by_name);

 // ---- The box ---------------------------------------------------------------------------------------------------------------------
 const floatRow=id=>data().floats.find(f=>f.float_id===id);
 function card(b){
  if(b.status!=='Active')return '';
  const w=handover(b),receiver=w?.handed_to===data().me,use=b.role!=='Receiver',last=b.counts[0],today=last?.counted_on===data().today;
  return `<section class="card section-space" aria-label="${esc(b.office)} cash box"><h3>${esc(b.office)} cash box</h3>
   <p>Cash that should be in the box: <b>${money(b.cash)}</b>. Held by <b>${esc(b.custodian_name)}</b>, deputy ${esc(b.deputy_name)}. ${last?`Last count ${esc(shortDate(last.counted_on))}: ${money(last.counted_amount)}.`:''}${b.locked_through?` Locked up to ${esc(shortDate(b.locked_through))}.`:''}</p>
   ${w?`<p class="info full" role="status">${esc(w.counted_by_name)} counted ${money(w.counted_amount)} to hand the box to ${esc(w.handed_to_name)}. ${receiver?'Count the cash and confirm it.':'Payouts wait until it is confirmed.'}</p>`:use&&!today?'<p class="info full" role="status">Not counted today yet.</p>':''}
   ${table(['Firm','In the box','Waiting for approval','Left to use',''],b.firms.map(f=>{const fl=floatRow(f.float_id);return [esc(f.firm_code),f.float_id?money(f.balance):'No cash in the box',f.float_id?money(f.waiting):'',f.float_id?`<b>${money(free(f))}</b>`:small('Other firms pay for it'),fl?.open_topup_id?'<small>Top-up waiting</small>':Number(fl?.unreplenished)>0?button('petty-topup','Request top-up',f.float_id):''];}))}
   <div class="actions section-space">${w?`${receiver?button('petty-box-receive','Confirm the cash',w.count_id,'class="primary"'):''} ${button('petty-box-cancel','Cancel the handover',w.count_id)}`:use?`${button('petty-box-pay','Record a payout',b.box_id,'class="primary"')} ${button('petty-box-count','Count the cash',b.box_id)} ${button('petty-box-handover','Hand over the box',b.box_id)}`:''}${data().can_decide&&!mine(b)&&use?` ${button('petty-box-lock','Lock a period',b.box_id)} ${button('petty-box-close','Close the box',b.box_id)}`:''}</div></section>`;
 }
 const panel=()=>open().map(card).join('');

 // ---- Payouts, one line for each receipt --------------------------------------------------------------------------------------------
 function vouchers(){
  const by=new Map();for(const e of data().expenses)if(e.voucher_id)by.set(e.voucher_id,[...(by.get(e.voucher_id)||[]),e]);
  return [...by.values()];
 }
 function payouts(){
  const d=data(),rows=vouchers().slice(0,60).map(parts=>{
   const e=parts[0],own=e.prepared_by===d.me,held=boxes().some(b=>mine(b)&&b.firms.some(f=>parts.some(x=>x.float_id===f.float_id))),total=parts.reduce((n,x)=>n+Number(x.amount),0),decide=e.status==='Submitted'&&d.can_decide&&!held;
   return [esc(shortDate(e.expense_date))+small('No. '+e.payment_reference),`${esc(e.category)}${small(e.description+(e.payee?' · '+e.payee:''))}${e.client_name?small('For '+e.client_name+(e.billable?', recharge to client':'')):''}`,
    parts.map(x=>`<div>${esc(x.firm_code)} paid${x.benefit_firm_code&&x.benefit_firm_code!==x.firm_code?` for <b>${esc(x.benefit_firm_code)}</b>`:''}${parts.length>1?': '+money(x.amount):''}</div>`).join('')+small(e.split_basis),money(total),
    `${badge(e.status)}${small((e.prepared_by_name||'')+(e.decided_by_name?', then '+e.decided_by_name:''))}${small(e.status==='Reversed'?e.reverse_reason:e.status==='Rejected'?e.decision_note:'')}`,
    decide?`${button('petty-box-decide','Approve',e.voucher_id,'data-decision="Approve"')} ${button('petty-box-decide','Reject',e.voucher_id,'data-decision="Reject"')}${own?small('You recorded it: another Partner approves it'):''}`:e.status==='Approved'&&d.can_manage&&!held&&!parts.some(x=>x.topup_id)?button('petty-box-reverse','Reverse',e.voucher_id):''];});
  return `<h3>Payouts from the cash box</h3>${rows.length?table(['Date','What for','Firms','Amount','Status',''],rows):empty('No payout recorded yet.')}`;
 }
 const waiting=()=>vouchers().filter(v=>v[0].status==='Submitted').length;

 // ---- Between firms ---------------------------------------------------------------------------------------------------------------
 function between(){
  const d=data(),list=d.between||[],code=id=>list.find(x=>x.debtor_firm_id===id)?.debtor_code||list.find(x=>x.creditor_firm_id===id)?.creditor_code||'';
  return `<p class="muted">When the box pays with one firm's cash for another firm's cost, the firm that benefits owes the firm that paid. Only approved payouts count. This is kept apart from client invoices and accounts.</p>`
   +(list.length?table(['Firm that owes','Owed to','Costs paid for it','Paid back','Still owed',''],list.map(x=>[esc(x.debtor_code),esc(x.creditor_code),money(x.costs),money(x.settled),`<b>${money(Math.max(0,x.owed))}</b>${Number(x.owed)<0?small(`Paid back ${money(-x.owed)} too much after a reversal`):''}`,d.can_decide&&Number(x.owed)>0?button('petty-box-settle','Record money paid back',`${x.debtor_firm_id}|${x.creditor_firm_id}`):''])):empty('No firm owes another firm for petty cash.'))
   +(d.settlements?.length?`<h3>Money paid back</h3>${table(['Date','From','To','Amount','Reference','Recorded by',''],d.settlements.map(s=>[esc(shortDate(s.settled_on)),esc(code(s.debtor_firm_id)),esc(code(s.creditor_firm_id)),money(s.amount),esc(s.reference),esc(s.recorded_by_name||''),s.reversed_at?badge('Reversed')+small(s.reverse_reason):d.can_decide?button('petty-box-settle-reverse','Reverse',s.settlement_id):'']))}`:'');
 }
 // ---- Counts ----------------------------------------------------------------------------------------------------------------------
 function counts(){
  const d=data();return boxes().map(b=>`<h3>${esc(b.office)} cash box</h3>${table(['Date','Kind','Should be','Counted','Difference','Counted by',''],b.counts.map(c=>{const diff=Number(c.variance)!==0;return [esc(shortDate(c.counted_on)),c.kind==='Handover'?`Handover${small(`to ${c.handed_to_name}`)}${small({Waiting:'waiting',Received:'confirmed by both',Cancelled:'cancelled'}[c.handover_status])}`:'Count',money(c.expected_amount),money(c.counted_amount),diff?tone(money(c.variance),'bad')+small(c.note):money(0),esc(c.counted_by_name||''),
   diff?c.reviewed_by_name?small(`${c.reviewed_by_name}: ${c.review_note}`):d.can_manage&&!mine(b)&&c.counted_by!==d.me?button('petty-box-review','Record what was found',c.count_id):small('Somebody else looks into it'):''];}))}`).join('');
 }
 const alerts=()=>open().filter(b=>unexplained(b).length).map(b=>`The <b>${esc(b.office)}</b> cash box has a difference nobody has looked into. See Cash counts.`);

 // ---- Forms -----------------------------------------------------------------------------------------------------------------------
 function openBox(){
  const d=data(),people=d.people.filter(p=>p.staff_id!==d.me).map(p=>[p.staff_id,p.label]),everyone=d.people.map(p=>[p.staff_id,p.label]);
  modal('Open the cash box',form(`<p class="info full">Count the cash first. Enter how much of it belongs to each firm. Enter 0 for a firm that puts no cash in but whose costs the box may pay, and leave a firm empty if it does not use the box.</p>`
   +field('office','Office *','','text','required minlength="3" maxlength="80"')+select('custodian_id','Who holds the cash *',[['','Choose'],...people])+select('deputy_id','Deputy, when that person is away *',[['','Choose'],...everyone])
   +cash('counted_amount','Cash counted (KES) *')+field('funding_reference','Where the cash came from (cheque or bank reference) *','','text','required minlength="3" maxlength="120"')
   +`<fieldset class="full"><legend>Share of each firm (KES)</legend>${d.firms.map(f=>`<label>${esc(f.firm_code)}<input type="number" min="0" step="0.01" data-share="${esc(f.firm_id)}"></label>`).join('')}<p id="boxSum" role="status" class="muted"></p></fieldset>`,'Open the cash box'),
   f=>request({action:'petty_cash_box_open',request_id:crypto.randomUUID(),office:f.get('office'),custodian_id:f.get('custodian_id'),deputy_id:f.get('deputy_id'),counted_amount:f.get('counted_amount'),funding_reference:f.get('funding_reference'),shares:shares()}),done('Cash box opened.'));
  const shares=()=>[...$('#editForm').querySelectorAll('[data-share]')].filter(i=>i.value!=='').map(i=>({firm_id:i.dataset.share,amount:Number(i.value)}));
  const root=$('#editForm');if(root)root.oninput=()=>{const sum=shares().reduce((n,x)=>n+x.amount,0),all=Number(root.querySelector('[name="counted_amount"]').value||0);$('#boxSum').textContent=`Shares add up to ${money(sum)}. ${Math.abs(sum-all)<0.005?'They equal the cash counted.':`They must equal the cash counted, ${money(all)}.`}`;};
 }
 function pay(b){
  const d=data(),rows=()=>[...$('#boxParts').children],read=()=>rows().map(r=>({fund_firm_id:r.querySelector('[data-p="fund"]').value,benefit_firm_id:r.querySelector('[data-p="benefit"]').value,amount:r.querySelector('[data-p="amount"]').value}));
  const row=n=>`<div class="form-grid" data-part><label>Firm whose cash pays *<select data-p="fund" required>${options(funding(b).map(f=>[f.firm_id,`${f.firm_code} (${money(free(f))} left)`]),'Choose')}</select></label><label>Firm that benefits *<select data-p="benefit" required>${options(b.firms.map(f=>[f.firm_id,f.firm_code]),'Choose')}</select></label><label>Amount (KES) *<input data-p="amount" type="number" min="0.01" step="0.01" required></label>${n?'<button type="button" data-drop style="align-self:end">Remove</button>':''}</div>`;
  modal('Record a payout',form(`<p class="info full">Enter it when the cash leaves the box. A Partner then approves it.</p>`
   +field('expense_date','Date *',d.today,'date',`required max="${d.today}"`)+field('voucher','Receipt or voucher number *','','text','required minlength="2" maxlength="60"')+field('payee','Who was paid *','','text','required minlength="2" maxlength="80"')+select('category','What for *',d.categories.map(c=>[c,c]))+field('description','Description *','','text','required minlength="3" maxlength="300"')+field('total','Total on the receipt (KES) *','','number','required min="0.01" step="0.01"')
   +`<fieldset class="full"><legend>Whose cash, and for which firm</legend><div id="boxParts">${row(0)}</div><button type="button" id="boxSplit">+ Split with another firm</button><p id="boxPart" role="status" class="muted"></p></fieldset><div id="boxBasis" class="full" hidden>${field('split_basis','How was it split? *','','text','maxlength="200"')}</div>`
   +select('client_id','Client (if for a client)',[['','None, firm cost'],...clientOptions()])+'<label class="full"><input type="checkbox" name="billable"> Recharge this cost to the client invoice</label>','Record payout'),
   f=>request({action:'petty_cash_box_pay',request_id:crypto.randomUUID(),box_id:b.box_id,...Object.fromEntries(['expense_date','voucher','payee','category','description','total','split_basis','client_id'].map(k=>[k,f.get(k)||''])),billable:f.get('billable')==='on',parts:read()}),done('Payout recorded. It is waiting for a Partner.','Costs and top-ups'));
  const root=$('#editForm');if(!root)return;
  const code=id=>b.firms.find(f=>f.firm_id===id)?.firm_code||'',total=root.querySelector('[name="total"]');
  const show=()=>{
   const many=rows().length>1,basis=root.querySelector('[name="split_basis"]');$('#boxBasis').hidden=!many;basis.required=many;
   if(!many)rows()[0].querySelector('[data-p="amount"]').value=total.value;
   const parts=read(),sum=parts.reduce((n,x)=>n+Number(x.amount||0),0),owes=parts.filter(x=>x.fund_firm_id&&x.benefit_firm_id&&x.fund_firm_id!==x.benefit_firm_id&&Number(x.amount)>0).map(x=>`${code(x.benefit_firm_id)} will owe ${code(x.fund_firm_id)} ${money(x.amount)}.`);
   $('#boxPart').textContent=[many&&Math.abs(sum-Number(total.value||0))>=0.005?`The amounts add up to ${money(sum)}. They must equal the receipt, ${money(total.value||0)}.`:'',...owes].filter(Boolean).join(' ');
   for(const r of rows())r.querySelector('[data-p="amount"]').readOnly=!many;
  };
  root.oninput=show;root.onchange=show;
  $('#boxSplit').onclick=()=>{if(rows().length<10){$('#boxParts').insertAdjacentHTML('beforeend',row(rows().length));show();}};
  $('#boxParts').onclick=e=>{if(e.target.closest('[data-drop]')){e.target.closest('[data-part]').remove();show();}};
  show();
 }
 async function handle(action,id,el){
  if(!action.startsWith('petty-box-'))return false;
  const d=data();
  if(action==='petty-box-open'){openBox();return true;}
  if(action==='petty-box-settle'){
   const [debtor,creditor]=id.split('|'),x=d.between.find(y=>y.debtor_firm_id===debtor&&y.creditor_firm_id===creditor);if(!x)return true;
   modal('Record money paid back',form(`<p class="info full">${esc(x.debtor_code)} owes ${esc(x.creditor_code)} <b>${money(x.owed)}</b>. Record what was paid between the two firms.</p>`+field('amount','Amount paid (KES) *',x.owed,'number',`required min="0.01" max="${esc(x.owed)}" step="0.01"`)+field('settled_on','Date paid *',d.today,'date',`required max="${d.today}"`)+field('reference','Bank or cheque reference *','','text','required minlength="3" maxlength="120"'),'Record payment'),
    f=>request({action:'petty_cash_box_settle',request_id:crypto.randomUUID(),debtor_firm_id:debtor,creditor_firm_id:creditor,amount:f.get('amount'),settled_on:f.get('settled_on'),reference:f.get('reference')}),done('Payment between the firms recorded.'));return true;
  }
  if(action==='petty-box-settle-reverse'){modal('Reverse this payment',form(area('reason','Reason *'),'Reverse'),f=>request({action:'petty_cash_box_settle_reverse',settlement_id:id,reason:f.get('reason')}),done('Payment reversed.'));return true;}
  if(action==='petty-box-decide'||action==='petty-box-reverse'){
   const parts=d.expenses.filter(e=>e.voucher_id===id);if(!parts.length)return true;
   const e=parts[0],approve=el?.dataset.decision==='Approve',line=`<p class="info full"><b>${esc(e.category)}</b>: ${esc(e.description)}${e.payee?' · '+esc(e.payee):''}<br>${money(parts.reduce((n,x)=>n+Number(x.amount),0))}, receipt ${esc(e.payment_reference)}</p>`;
   if(action==='petty-box-reverse')modal('Reverse this payout',form(line+'<p class="muted full">The cash must be back in the box. The entry stays on record as reversed, and what one firm owes another is corrected with it.</p>'+area('reason','Reason *'),'Reverse payout'),f=>request({action:'petty_cash_box_reverse',voucher_id:id,reason:f.get('reason')}),done('Payout reversed.'));
   else modal(`${approve?'Approve':'Reject'} this payout`,form(line+(approve?area('note','Note (optional)',false):'<p class="muted full">The cash must go back into the box.</p>'+area('note','Reason *'))+(e.prepared_by===d.me?'<p class="muted full">You recorded this payout. You may decide it only where the firm is a sole practice, with a reason that is kept on record.</p>'+area('override_reason','Why are you deciding your own payout? *'):''),approve?'Approve':'Reject'),
    f=>request({action:'petty_cash_box_decide',voucher_id:id,decision:el.dataset.decision,note:f.get('note'),override_reason:f.get('override_reason')||''}),done(approve?'Payout approved.':'Payout rejected.'));
   return true;
  }
  const b=boxOf(id)||boxes().find(x=>x.counts.some(c=>c.count_id===id)),c=b?.counts.find(x=>x.count_id===id);if(!b)return true;
  if(action==='petty-box-pay')pay(b);
  if(action==='petty-box-count')modal('Count the cash',form(`<p class="info full">Count all the cash in the box. It should be <b>${money(b.cash)}</b>.</p>`+cash('counted_amount','Cash counted (KES) *')+area('note','Explanation, needed if it is different',false),'Save count'),f=>request({action:'petty_cash_box_count',request_id:crypto.randomUUID(),box_id:id,counted_amount:f.get('counted_amount'),note:f.get('note')}),done('Count saved.'));
  if(action==='petty-box-handover'){
   const others=d.can_manage?d.people.filter(p=>p.staff_id!==b.custodian_id).map(p=>[p.staff_id,p.label]):[[b.deputy_id,b.deputy_name]];
   modal('Hand over the box',form(`<p class="info full">Count the cash together. It should be <b>${money(b.cash)}</b>. The person who takes the box then confirms the same amount with their own sign-in.</p>`+select('hand_to','Who takes the box *',others,b.deputy_id)+cash('counted_amount','Cash counted (KES) *')+area('note','Explanation, needed if it is different',false),'Hand over'),f=>request({action:'petty_cash_box_count',request_id:crypto.randomUUID(),box_id:id,hand_to:f.get('hand_to'),counted_amount:f.get('counted_amount'),note:f.get('note')}),done('The other person now confirms the cash.'));
  }
  if(action==='petty-box-receive')modal('Confirm the cash',form('<p class="info full">Count the cash yourself. Once you confirm, you hold the box and answer for it.</p>'+cash('counted_amount','Cash you counted (KES) *'),'I hold the box'),f=>request({action:'petty_cash_box_receive',count_id:id,counted_amount:f.get('counted_amount')}),done('You now hold the cash box.'));
  if(action==='petty-box-cancel')modal('Cancel the handover',form(`<p class="info full">${esc(b.custodian_name)} keeps the box.</p>`,'Cancel the handover'),()=>request({action:'petty_cash_box_receive',count_id:id,cancel:true}),done('Handover cancelled.'));
  if(action==='petty-box-review')modal('What was found',form(`<p class="info full">The box should have had ${money(c.expected_amount)} and had ${money(c.counted_amount)}. Explanation given: ${esc(c.note)}</p>`+area('note','What did you find? *'),'Save'),f=>request({action:'petty_cash_box_review',count_id:id,note:f.get('note')}),done('Saved.'));
  if(action==='petty-box-lock')modal('Lock a period',form('<p class="info full">After this, nobody can enter a payout dated up to this day. A mistake is corrected by reversing the entry. Every payout up to this day must be decided, and the cash counted.</p>'+field('through','Lock everything up to *','','date',`required max="${d.today}"`),'Lock'),f=>request({action:'petty_cash_box_lock',box_id:id,through:f.get('through')}),done('Period locked.'));
  if(action==='petty-box-close')modal('Close the cash box',form('<p class="info full">Every payout must be decided and covered by a top-up first. The cash then goes back to the firms.</p>'+area('note','Reason *'),'Close the box'),f=>request({action:'petty_cash_box_close',box_id:id,note:f.get('note')}),done('Cash box closed.'));
  return true;
 }
 return {panel,payouts,waiting,between,counts,alerts,handle,open,any:()=>boxes().length>0,handles:a=>a.startsWith('petty-box-')};
}
