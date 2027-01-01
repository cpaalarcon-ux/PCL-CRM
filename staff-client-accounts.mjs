// Client accounts: what each client owes each firm, money received, tax withheld, and requests a Partner decides.
// The server repeats every check; this file only helps the person fill the forms in.
import {createListKit} from './staff-list-controls.mjs?v=1';
import {listFrame} from './staff-section-front.mjs?v=20261229-refs&tp=1';
const round=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
export const METHODS=['Cash','M-Pesa','Bank','Cheque','Card','Other'];
export const EVIDENCE=['M-Pesa reference','Cheque number','Bank transfer reference','Cash receipt number','Upload document'];
export const EVIDENCE_FOR={'M-Pesa':'M-Pesa reference',Cheque:'Cheque number',Bank:'Bank transfer reference',Cash:'Cash receipt number'};
// Oldest due first: each invoice is filled before the next one. An invoice dated after the money came in is left out.
export function oldestFirst(open,amount,received=''){
 let left=round(Number(amount)||0);const out=new Map();
 for(const x of [...open].sort((a,b)=>String(a.due_date||a.doc_date).localeCompare(String(b.due_date||b.doc_date))||String(a.doc_date).localeCompare(String(b.doc_date))||String(a.reference).localeCompare(String(b.reference)))){
  if(left<=0)break;if(received&&x.doc_date>received)continue;
  const take=Math.min(left,Number(x.balance));out.set(x.kind+':'+x.id,round(take));left=round(left-take);
 }
 return out;
}
export const netLabel=net=>Number(net)<0?'Credit available':'Net amount due';

export function createClientAccountsUI({ctx,financeForm,button,val,money,table,area,badge,fact,recordHead,workflow,clientOptions,tabs,financeWrite,leader,partner,can,openPrevious,savePdf,print,newInvoice,openStatement}){
 const {$,esc,field,select,form,modal,request,notice,shortDate,today,firmName,empty}=ctx,d=()=>ctx.data();
 const reason=(label='Reason (at least 10 characters) *',name='reason')=>`<label class="full">${esc(label)}<textarea name="${name}" required minlength="10" maxlength="1000"></textarea></label>`;
 const tell=message=>setTimeout(()=>notice(message),0);
 const alone=what=>partner()?`<p class="info full">As a Partner you can do this in one step. Your reason is kept with the ${what}.</p>`:`<p class="info full">This is sent to a Partner. Nothing changes until a Partner approves it.</p>`;
 // Reversals, refunds and cancellations all answer in the same way: done, or waiting for a Partner.
 function ask(title,body,payload,{label='Send for approval',done='Done.',then}={}){
  financeForm(title,form(body,partner()?label.replace('Send for approval','Confirm'):label),f=>request({...payload,...val(f)}),r=>{tell(r?.requested?'Sent to a Partner for approval.':done);then?.(r);});
 }
 const tiles=p=>`<div class="record-facts" aria-label="Account summary">${fact('Open invoices',`${money(p.open)}<small>${p.open_count} invoice${p.open_count===1?'':'s'}</small>`)}${fact('Overdue',`${money(p.overdue)}<small>${p.overdue_count} invoice${p.overdue_count===1?'':'s'}</small>`)}${fact('Not yet due',money(p.not_yet_due))}${fact('Unused credit',money(p.unused_credit))}${fact(netLabel(p.net_due),money(Math.abs(p.net_due)))}</div>`;
 const days=x=>x.days_overdue>0?`<span class="overdue-text">${x.days_overdue} day${x.days_overdue===1?'':'s'} overdue</span>`:'Not yet due';
 const openTable=(rows,client,firms)=>table(['Invoice',...(firms?['Firm']:[]),'Date','Due','Total','Paid','Credited','Tax withheld','Balance',''],rows.map(x=>[`<b>${esc(x.reference)}</b>${x.kind==='previous'?'<small>Previous system</small>':''}`,...(firms?[esc(firmName(x.firm_id))]:[]),shortDate(x.doc_date),`${shortDate(x.due_date||x.doc_date)}<small>${days(x)}</small>`,money(x.total),money(x.paid),money(x.credited),money(x.withheld),`<b>${money(x.balance)}</b>`,
  x.kind==='invoice'?button('invoice-view','Open',x.id)+(financeWrite()?button('credit-new','Issue credit note',x.id):''):button('acct-previous','Open',x.id,`data-client="${esc(client.client_id)}" data-name="${esc(client.company_name)}"`)]));

 // ---- The list of clients ------------------------------------------------------------------------------------------------
 let state=null;
 function listState(){const snapshot=d(),firm=ctx.firm()||null;if(state?.snapshot!==snapshot||state.firm!==firm)state={snapshot,firm,page:0,query:state?.query||'',look:state?.look||{view:'all',sort:'owed',size:25},result:null,waiting:null,pending:false,error:''};return state;}
 function invalidate(){if(state)state={...state,result:null,waiting:null,pending:false,error:''};}
 const kit=createListKit({list:'accounts',esc,person:()=>d().me.staff_id,modal,form,notice,get:()=>listState().look,set:change=>{const st=listState();Object.assign(st,{look:{...st.look,...change},page:0,result:null,error:''});ctx.render();},move:to=>{const st=listState();Object.assign(st,{page:Math.floor(to/st.look.size),result:null,error:''});ctx.render();},exportFile:()=>{const st=listState();return request({action:'billing_client_accounts',firm_id:st.firm,query:st.query,...st.look,export:true});}});
 const requestRows=(w)=>[...w.requests.map(x=>[`<b>${esc(x.kind)}</b><small>${esc(x.target_label)}</small>`,`${esc(x.company_name)}<small>${esc(x.firm_code)}</small>`,money(x.amount),`${esc(x.reason)}<small>${esc(x.requested_by_name||'')}, ${shortDate(x.requested_at)}</small>`,x.status==='Requested'
   ?(partner()&&can('billing_request_decide')?button('acct-request-approve','Approve',x.approval_id,`data-own="${x.requested_by===d().me.staff_id}" data-label="${esc(x.kind+' · '+x.target_label)}"`)+button('acct-request-reject','Reject',x.approval_id,`data-label="${esc(x.kind+' · '+x.target_label)}"`):'')+(x.requested_by===d().me.staff_id?button('acct-request-withdraw','Withdraw',x.approval_id,`data-label="${esc(x.kind+' · '+x.target_label)}"`):'')
   :`${badge(x.status)}<small>${esc(x.decided_by_name||'')}${x.decision_note?': '+esc(x.decision_note):''}</small>`]),
  ...w.withholdings.map(x=>withholdingRow(x,true))];
 const withholdingRow=(x,wide)=>[`<b>${wide?'Tax withheld':esc(x.tax_kind)}</b><small>${esc(x.certificate_number)}, ${shortDate(x.certificate_date)}</small>${x.evidence_file?`<small>File: ${esc(x.evidence_file)}</small>`:''}`,wide?`${esc(x.company_name)}<small>${esc(x.firm_code)}</small>`:esc(x.invoice_reference),money(x.amount),`${wide?esc(x.tax_kind+' on '+x.invoice_reference):badge(x.status)}<small>Recorded by ${esc(x.prepared_by_name||'')}</small>`,
   x.status==='Submitted'&&leader()&&financeWrite()&&can('billing_withholding_decide')&&(partner()||x.prepared_by!==d().me.staff_id)?button('acct-wht-approve','Approve',x.withholding_id,`data-own="${x.prepared_by===d().me.staff_id}" data-label="${esc(x.certificate_number)}"`)+button('acct-wht-reject','Reject',x.withholding_id,`data-label="${esc(x.certificate_number)}"`)
   :x.status==='Approved'&&partner()&&can('billing_withholding_reverse')?button('acct-wht-reverse','Reverse',x.withholding_id,`class="danger" data-label="${esc(x.certificate_number)}"`):x.status==='Submitted'?'<small>Waiting for a Manager or Partner</small>':''];
 function html(header){
  const st=listState(),r=st.result,w=st.waiting,rows=w?requestRows(w):[];
  return `<section class="card finance-area" data-client-accounts>${listFrame('finance','Client accounts',{esc,summary:`KES · ${st.firm?firmName(st.firm):'All firms you can see'}`,primaryHtml:financeWrite()?button('acct-receive','+ Receive money','','class="primary"'):''})}${header}
   ${rows.length?`<details class="settings-fold section-space" open><summary>Waiting for approval (${rows.length})</summary>${table(['Request','Client / firm','Amount','Reason','Action'],rows)}</details>`:''}
   <form class="filters" data-account-search><label>Search client<input type="search" name="query" value="${esc(st.query)}" maxlength="150" placeholder="Client or firm"></label><button type="submit">Search</button></form>${kit.views(r?.views)}${kit.tools()}
   ${st.error?`<p role="alert">${esc(st.error)}</p>${button('acct-retry','Retry')}`:!r?'<p role="status">Loading client accounts…</p>':r.rows.length?`<details class="settings-fold section-space" open><summary>Client accounts</summary>`+table(['Client / firm','Open invoices','Overdue','Not yet due','Unused credit','Net amount due',''],[...r.rows.map(x=>[`<b>${esc(x.company_name)}</b><small>${esc(x.firm_code)}</small>`,`${money(x.open)}<small>${x.open_count} invoice${x.open_count===1?'':'s'}</small>`,Number(x.overdue)>0?`<span class="overdue-text">${money(x.overdue)}</span>`:money(0),money(x.not_yet_due),money(x.unused_credit),Number(x.net_due)<0?`${money(-x.net_due)}<small>Credit available</small>`:`<b>${money(x.net_due)}</b>`,button('acct-open','Open',x.client_id,`data-firm="${esc(x.firm_id)}"`)]),
     ['<b>All clients in this list</b>',money(r.totals.open),money(r.totals.overdue),money(r.totals.not_yet_due),money(r.totals.unused_credit),`<b>${money(r.totals.net_due)}</b>`,'']])
    +`</details>${kit.pages({offset:r.page*r.page_size,total:r.total,shown:r.rows.length})}`:empty(st.query||st.look.view!=='all'?'No client matches this search.':'No client owes anything and no credit is held.')}</section>`;
 }
 async function paint(){
  if(!$('[data-client-accounts]'))return;
  const st=listState(),search=$('[data-account-search]');
  if(search)search.onsubmit=e=>{e.preventDefault();const v=Object.fromEntries(new FormData(search));Object.assign(listState(),{query:v.query,page:0,result:null,error:''});ctx.render();};
  if(st.pending||st.result||st.error)return;
  st.pending=true;
  try{const [result,waiting]=await Promise.all([request({action:'billing_client_accounts',page:st.page,query:st.query,...st.look,firm_id:st.firm}),st.waiting||request({action:'billing_requests'})]);if(state===st)Object.assign(st,{result,waiting});}
  catch(error){if(state===st)st.error=error.message;}
  finally{st.pending=false;if(state===st&&$('[data-client-accounts]'))ctx.render();}
 }

 // ---- One client ---------------------------------------------------------------------------------------------------------
 let last=null;
 async function openAccount(client_id,firm_id=''){
  const r=await request({action:'billing_client_account',client_id,firm_id:firm_id||null}),c=r.client,several=r.firms.length>1,receipts=r.receipts;last={client_id,firm_id,...r};
  const one=several?'':r.firms[0]?.firm_id||firm_id;
  modal(`Client account · ${c.company_name}`,recordHead(`${c.kra_pin?'KRA PIN '+esc(c.kra_pin)+' · ':''}${several?'All firms you can see':esc(firmName(one))}`,'')+tiles(r.position)
   +workflow((financeWrite()&&one!==undefined?button('acct-receive','Receive money',client_id,`class="primary" data-firm="${esc(one||'')}"`):'')+(financeWrite()?button('acct-invoice-new','New invoice',client_id,`data-firm="${esc(one||'')}"`):'')
    +(leader()&&can('statement')?button('acct-statement','Statement of account',client_id,`data-firm="${esc(one||'')}"`)+button('acct-excel','Download Excel',client_id,`data-firm="${esc(one||'')}"`):'')
    +(financeWrite()&&r.position.overdue>0&&Number(r.position.net_due)>0&&can('billing_reminder_prepare')?several?'<small class="muted">To send a reminder, open one firm below.</small>':button('bill-remind','Send reminder',client_id,`data-client="${esc(client_id)}" data-firm="${esc(one||'')}"`):'')
    +(firm_id&&(d().client_firms||[]).filter(x=>x.client_id===client_id).length>1?button('acct-open','Show all firms',client_id):''))
   +(several?`<h3 class="section-space">By firm</h3>${table(['Firm','Open invoices','Overdue','Not yet due','Unused credit','Net amount due',''],r.firms.map(f=>[esc(f.firm_code),money(f.open),money(f.overdue),money(f.not_yet_due),money(f.unused_credit),Number(f.net_due)<0?`${money(-f.net_due)}<small>Credit available</small>`:money(f.net_due),button('acct-open','Open',client_id,`data-firm="${esc(f.firm_id)}"`)]))}<p class="muted">Money received by one firm is never used on another firm's invoices.</p>`:'')
   +`<h3 class="section-space">Open invoices</h3>${r.open.length?openTable(r.open,c,several):empty('Nothing is owed.')}`
   +(r.credits.length?`<h3 class="section-space">Unused credit</h3>${table(['From','Date','Kept for','Received','Left',''],r.credits.map(x=>[`<b>${esc(x.receipt_number)}</b><small>${esc(x.method)}</small>`,shortDate(x.received_date),esc(x.project_name||x.purpose||'Any invoice'),money(x.amount),`<b>${money(x.balance)}</b>`,financeWrite()?(r.open.some(o=>o.firm_id===x.firm_id)&&can('billing_credit_apply')?button('acct-use-credit','Use on an invoice',x.advance_id):'')+(leader()&&can('advance_refund')?button('acct-refund','Refund',x.advance_id):''):'']))}`:'')
   +(receipts.length?`<h3 class="section-space">Money received</h3>${table(['Receipt','Date','Method','Evidence','Amount','Status',''],receipts.map(x=>[`<b>${esc(x.receipt_number)}</b><small>${esc(x.created_by_name||'')}</small>`,shortDate(x.received_date),esc(x.method),esc(x.evidence_reference||x.evidence_file||'Document on file'),money(x.amount),badge(x.reversed_on?'Reversed':'Received'),button('acct-receipt-open','Open',x.client_receipt_id)]))}`:'')
   +(r.withholdings.length?`<h3 class="section-space">Tax withheld by the client</h3>${table(['Certificate','Invoice','Amount','Status',''],r.withholdings.map(x=>withholdingRow(x)))}`:'')
   +(r.requests.length?`<h3 class="section-space">Requests</h3>${table(['Request','Client / firm','Amount','Reason','Decision'],requestRows({requests:r.requests,withholdings:[]}))}`:''));
 }
 const again=()=>last&&openAccount(last.client_id,last.firm_id);

 // ---- Receive money ------------------------------------------------------------------------------------------------------
 async function upload(file,client_id,firm_id){const f=new FormData();f.set('file',file);f.set('client_id',client_id);f.set('firm_id',firm_id);f.set('category','Billing Evidence');return (await request(f,{file:true})).document_id;}
 function receive({client_id='',firm_id='',item=null,amount=''}={}){
  const request_id=crypto.randomUUID();let open=[],loaded='',uploaded=null;
  financeForm('Receive money',form(`<p class="info full">One receipt can pay several invoices of one client and one firm. Anything left over is kept as the client's credit.</p>`
   +select('client_id','Client *',clientOptions(),client_id)+select('firm_id','Firm that received the money *',[])
   +field('received_date','Date received *',today(),'date',`required max="${today()}"`)+field('amount','Amount received (KES) *',amount,'number','required min="0.01" step="0.01"')
   +select('method','Payment method *',METHODS,'Bank')+select('evidence_type','Evidence *',EVIDENCE,'Bank transfer reference')
   +`<label data-evidence="text"><span id="evidenceLabel">Bank transfer reference *</span><input name="evidence_reference" type="text" maxlength="100" autocomplete="off" required></label><label data-evidence="file" hidden>Payment document *<input name="evidence_file" type="file" accept=".pdf,.png,.jpg,.jpeg" disabled></label>`
   +'<div class="full" id="receiptAccount" hidden></div>'
   +`<div class="full" id="receiptDuplicate" hidden><p class="error" role="alert"></p><label>Why this is a separate payment (at least 10 characters) *<textarea name="duplicate_reason" minlength="10" maxlength="500" disabled></textarea></label></div>`
   +`<div class="full" id="receiptInvoices"><p class="muted">Choose the client and firm to see the open invoices.</p></div>`+field('note','Note (optional)','','text','maxlength="500"'),'Save receipt'),
   async f=>{
    const v=val(f);if(loaded!==v.client_id+v.firm_id)throw Error('Wait for the open invoices to load, then save again.');
    const share=shares();if(share.left<0)throw Error(`${money(-share.left)} more than the amount received is shared out. Lower one of the amounts.`);
    let document_id;
    if(v.evidence_type==='Upload document'){
     const file=editor().elements.evidence_file.files[0];if(!file)throw Error('Choose the payment document. The receipt is not saved without it.');
     if(uploaded?.file!==file||uploaded.at!==loaded)uploaded={file,at:loaded,id:await upload(file,v.client_id,v.firm_id)};document_id=uploaded.id;
    }
    const r=await request({action:'billing_receipt_add',request_id,client_id:v.client_id,firm_id:v.firm_id,received_date:v.received_date,amount:v.amount,method:v.method,evidence_type:v.evidence_type,...(document_id?{evidence_document_id:document_id}:{evidence_reference:v.evidence_reference}),duplicate_reason:v.duplicate_reason||'',receiving_account_id:v.receiving_account_id||null,note:v.note,allocations:share.rows});
    if(r.saved===false){
     const box=$('#receiptDuplicate');box.hidden=false;box.querySelector('p').textContent='This payment evidence is already on '+r.duplicates.map(x=>`${x.receipt_number} (${shortDate(x.received_date)}, ${money(x.amount)})`).join('; ')+'. Do not record the same money twice.';
     const why=box.querySelector('textarea');why.disabled=false;why.required=true;throw Error('Check whether this money is already recorded. If it is a separate payment, give the reason and save again.');
    }
    return r;
   },r=>showReceipt(r));
  const editor=()=>$('#editForm'),f=editor(),box=()=>$('#receiptInvoices');
  const inputs=()=>[...box().querySelectorAll('[data-allocate]')];
  function shares(){const rows=inputs().filter(x=>Number(x.value)>0).map(x=>({kind:x.dataset.kind,id:x.dataset.allocate,amount:round(x.value)})),used=round(rows.reduce((t,x)=>t+x.amount,0));return {rows,used,left:round(Number(f.elements.amount.value||0)-used)};}
  function preview(){
   const s=shares(),out=$('#receiptPreview');for(const x of inputs()){const cell=x.closest('tr').querySelector('[data-after]');cell.textContent=money(round(Number(x.max)-Number(x.value||0)));}
   if(out){out.classList.toggle('error',s.left<0);out.innerHTML=s.left<0?`${money(-s.left)} more than the amount received is shared out.`:`Paid to invoices <b>${money(s.used)}</b> · Kept as client credit <b>${money(s.left)}</b>`;}
  }
  function fill(map){for(const x of inputs())if(!x.disabled)x.value=map.get(x.dataset.kind+':'+x.dataset.allocate)||'';preview();}
  function draw(){
   const received=f.elements.received_date.value,kept=new Map(inputs().map(x=>[x.dataset.kind+':'+x.dataset.allocate,x.value]));
   box().innerHTML=open.length?`<h3>Open invoices</h3><div class="actions"><button type="button" data-fill>Pay the oldest due first</button><button type="button" data-clear>Clear amounts</button></div><div class="scroll"><table><thead><tr><th>Invoice</th><th>Due</th><th>Balance</th><th>Pay now (KES)</th><th>Left after</th></tr></thead><tbody>${open.map(x=>{const late=received&&x.doc_date>received;return `<tr><td><b>${esc(x.reference)}</b>${x.kind==='previous'?'<small>Previous system</small>':''}</td><td>${shortDate(x.due_date||x.doc_date)}<small>${days(x)}</small></td><td>${money(x.balance)}</td><td>${late?'<small>Dated after this money came in. Keep the money as credit, then use it on this invoice.</small>':''}<input type="number" min="0" step="0.01" max="${x.balance}" aria-label="Amount for ${esc(x.reference)}" data-kind="${x.kind}" data-allocate="${esc(x.id)}" ${late?'disabled hidden':`value="${esc(kept.get(x.kind+':'+x.id)||'')}"`}></td><td data-after></td></tr>`;}).join('')}</tbody></table></div><p class="info" id="receiptPreview" role="status"></p>`
    :'<p class="info" id="receiptPreview" role="status">No invoice is open. The whole amount is kept as the client\'s credit.</p>';
   const a=box().querySelector('[data-fill]');if(a){a.onclick=()=>fill(oldestFirst(open,f.elements.amount.value,f.elements.received_date.value));box().querySelector('[data-clear]').onclick=()=>fill(new Map());preview();}
  }
  // Asked only when a Partner has listed this firm's accounts in Settings, Billing & rates.
  function into(list){const host=$('#receiptAccount');host.hidden=!list.length;host.innerHTML=list.length?select('receiving_account_id','Account that received the money *',list.map(x=>[x.account_id,x.label]),list.length===1?list[0].account_id:''):'';if(list.length)f.elements.receiving_account_id.required=true;}
  async function loadOpen(){
   const c=f.elements.client_id.value,x=f.elements.firm_id.value,key=c+x;loaded='';open=[];into([]);if(!c||!x){box().innerHTML='<p class="muted">Choose the client and firm to see the open invoices.</p>';return;}
   box().innerHTML='<p role="status">Loading open invoices…</p>';
   try{const r=await request({action:'billing_receipt_options',client_id:c,firm_id:x});if(editor()!==f||f.elements.client_id.value+f.elements.firm_id.value!==key)return;open=r.open;loaded=key;into(r.accounts||[]);draw();
    if(item){const target=box().querySelector(`[data-allocate="${CSS.escape(item)}"]`);if(target&&!target.disabled){target.value=target.max;if(!f.elements.amount.value)f.elements.amount.value=target.max;}item=null;preview();}
   }catch(error){if(editor()===f)box().innerHTML=`<p class="error" role="alert">${esc(error.message)}</p>`;}
  }
  function firms(chosen=''){
   const linked=(d().client_firms||[]).filter(x=>x.client_id===f.elements.client_id.value).map(x=>x.firm_id),list=d().firms.filter(x=>linked.includes(x.firm_id)),pick=chosen||(list.length===1?list[0].firm_id:list.some(x=>x.firm_id===ctx.firm())?ctx.firm():'');
   f.elements.firm_id.innerHTML='<option value="">Choose the firm…</option>'+list.map(x=>`<option value="${esc(x.firm_id)}"${x.firm_id===pick?' selected':''}>${esc(firmName(x.firm_id))}</option>`).join('');
  }
  // Only one evidence field is active. Changing the type clears the other one.
  function evidence(){
   const type=f.elements.evidence_type.value,file=type==='Upload document',ref=f.elements.evidence_reference,doc=f.elements.evidence_file;
   ref.closest('label').hidden=file;doc.closest('label').hidden=!file;ref.disabled=file;doc.disabled=!file;ref.required=!file;doc.required=file;ref.value='';doc.value='';uploaded=null;if(!file)$('#evidenceLabel').textContent=type+' *';
   const dup=$('#receiptDuplicate');dup.hidden=true;const why=dup.querySelector('textarea');why.disabled=true;why.required=false;why.value='';
  }
  for(const n of ['client_id','firm_id','method','evidence_type'])f.elements[n].required=true;
  f.elements.client_id.onchange=()=>{firms();void loadOpen();};f.elements.firm_id.onchange=()=>void loadOpen();
  f.elements.method.onchange=()=>{const e=EVIDENCE_FOR[f.elements.method.value];if(e&&f.elements.evidence_type.value!==e){f.elements.evidence_type.value=e;evidence();}};
  f.elements.evidence_type.onchange=evidence;f.elements.received_date.onchange=()=>{if(loaded)draw();};f.elements.amount.oninput=preview;box().addEventListener('input',preview);
  firms(firm_id);void loadOpen();
 }
 function showReceipt(x){
  const r=x.receipt,live=!r.reversed_on;
  modal(`Receipt ${r.receipt_number}`,recordHead(`${esc(r.company_name)} · ${esc(r.firm_code)}`,live?'Received':'Reversed')
   +`<div class="record-facts">${fact('Date received',shortDate(r.received_date))}${fact('Amount',money(r.amount))}${fact('Method',esc(r.method))}${r.receiving_account?fact('Received in',esc(r.receiving_account)):''}${fact(esc(r.evidence_type==='Upload document'?'Document':r.evidence_type),esc(r.evidence_reference||r.evidence_file||'On file'))}${fact('Recorded by',esc(r.created_by_name||''))}${live?'':fact('Reversed on',shortDate(r.reversed_on))}</div>`
   +(r.duplicate_reason?`<p class="info">Same reference as another receipt. Reason given: ${esc(r.duplicate_reason)}</p>`:'')+(r.note?`<p>${esc(r.note)}</p>`:'')
   +(live?`<div class="record-share" role="group" aria-label="Receipt document">${button('acct-receipt-print','Print',r.client_receipt_id)}${button('acct-receipt-pdf','Download PDF',r.client_receipt_id)}</div>`:'')
   +`<h3 class="section-space">Where the money went</h3>${table(['Invoice','Receipt line','Amount',''],[...x.allocations.map(l=>[`<b>${esc(l.reference)}</b>${l.kind==='previous'?'<small>Previous system</small>':''}`,esc(l.receipt_number),money(l.amount),l.kind==='invoice'?button('invoice-view','Open',l.id):button('acct-previous','Open',l.id,`data-client="${esc(r.client_id)}" data-name="${esc(r.company_name)}"`)]),...(x.credit?[['<b>Client credit</b>',esc(x.credit.receipt_number),money(x.credit.amount),`<small>${money(x.credit.balance)} left</small>`]]:[])])}`
   +workflow((live&&financeWrite()&&can('billing_receipt_reverse')?x.reversal_requested?'<span class="muted">A reversal is waiting for a Partner.</span>':button('acct-receipt-reverse','Reverse receipt',r.client_receipt_id,`class="danger" data-label="${esc(r.receipt_number)}" data-date="${esc(r.received_date)}"`):'')+button('acct-open','Client account',r.client_id,`data-firm="${esc(r.firm_id)}"`)));
 }

 // ---- Beside an invoice ----------------------------------------------------------------------------------------------------
 const panel=(ref,status='Posted',who={})=>`<div class="section-space" id="invoiceAccount" data-owner='${esc(JSON.stringify({client_id:who.client_id,firm_id:who.firm_id}))}' data-ref='${esc(JSON.stringify(ref))}' data-status="${esc(status)}"><p role="status" class="muted">Loading the client account…</p></div>`;
 async function paintPanel(){
  const host=$('#invoiceAccount');if(!host)return;const ref=JSON.parse(host.dataset.ref),id=ref.invoice_id||ref.doc_id,posted=host.dataset.status==='Posted';
  try{
   const r=await request({action:'billing_invoice_account',...ref});if(!host.isConnected)return;const write=financeWrite(),attr=`data-kind="${ref.invoice_id?'invoice_id':'doc_id'}"`;
   host.innerHTML=`<h3>Client account with this firm</h3>${tiles(r.position)}`
    +(r.other_open.length?`<details><summary>Other open invoices (${r.other_open.length})</summary>${openTable(r.other_open,{client_id:r.other_open[0].client_id,company_name:ctx.clientName(r.other_open[0].client_id)},false)}</details>`:'')
    +(r.requests.length?`<h3 class="section-space">Requests</h3>${table(['Request','Client / firm','Amount','Reason','Decision'],requestRows({requests:r.requests,withholdings:[]}))}`:'')
    +(r.withholdings.length||posted&&write?`<h3 class="section-space">Tax withheld by the client</h3>${r.withholdings.length?table(['Certificate','Invoice','Amount','Status',''],r.withholdings.map(x=>withholdingRow(x))):'<p class="muted">None recorded.</p>'}${posted&&write&&can('billing_withholding_add')?button('acct-wht-new','Record tax withheld',id,attr):''}`:'')
    +`<h3 class="section-space">Files</h3>${r.attachments.length?table(['File','Added'],r.attachments.map(x=>[`<b>${esc(x.label)}</b><small>${esc(x.file_name||'Not available to you')}</small>`,`${shortDate(x.created_at)}<small>${esc(x.created_by_name||'')}</small>`])):'<p class="muted">No files.</p>'}${write&&can('billing_attachment_add')?button('acct-attach','Add a file',id,attr):''}`
    +(r.history.length?`<details class="section-space"><summary>History (${r.history.length})</summary>${table(['When','What','By'],r.history.map(x=>[esc(new Date(x.at).toLocaleString('en-GB',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'})),`${esc(x.step)}${x.detail?`<small>${esc(x.detail)}</small>`:''}`,esc(x.staff_name||'')]))}</details>`:'');
  }catch(error){if(host.isConnected)host.innerHTML=`<p class="error" role="alert">The client account did not load. ${esc(error.message)}</p>`;}
 }
 const target=b=>({[b.dataset.kind]:b.dataset.id});

 async function handle(action,id,b){
  if(!action.startsWith('acct-'))return false;
  const label=b?.dataset.label||'';
  if(action==='acct-retry'){const st=listState();st.result=null;st.error='';ctx.render();}
  else if(action==='acct-open')await openAccount(id,b?.dataset.firm||'');
  else if(action==='acct-invoice-new')await newInvoice({client_id:id,firm_id:b?.dataset.firm||''});
  else if(action==='acct-statement')openStatement({client_id:id,firm_id:b?.dataset.firm||''});
  else if(action==='acct-excel')savePdf(await request({action:'statement',view:'Detailed',client_id:id,firm_id:b?.dataset.firm||'',combine:'false',starts_on:today().slice(0,4)+'-01-01',ends_on:today(),output:'xlsx'}));
  else if(action==='acct-receive')receive({client_id:id||'',firm_id:b?.dataset.firm||''});
  else if(action==='acct-previous')await openPrevious(b.dataset.client,b.dataset.name,id);
  else if(action==='acct-receipt-open')showReceipt(await request({action:'billing_receipt_read',client_receipt_id:id}));
  else if(action==='acct-receipt-pdf')savePdf(await request({action:'billing_receipt_pdf',client_receipt_id:id}));
  else if(action==='acct-receipt-print')print(await request({action:'billing_receipt_pdf',client_receipt_id:id}));
  else if(action==='acct-receipt-reverse')ask('Reverse receipt '+label,`<p class="full">The whole receipt is taken back: every invoice it paid is owed again and any credit it left is removed. The receipt stays on record.</p>${alone('reversal')}`+field('payment_date','Reversal date *',today(),'date',`required min="${esc(b.dataset.date||'')}" max="${today()}"`)+reason(),{action:'billing_receipt_reverse',client_receipt_id:id,request_id:crypto.randomUUID()},{done:'The receipt is reversed.'});
  else if(action==='acct-refund'){const x=last.credits.find(c=>c.advance_id===id);ask('Refund client credit',`<p class="full">${esc(x.receipt_number)} · ${money(x.balance)} left</p>${alone('refund')}`+field('amount','Amount to refund (KES) *',x.balance,'number',`required min="0.01" max="${x.balance}" step="0.01"`)+select('method','Refund method *',METHODS,'Bank')+field('movement_date','Date *',today(),'date',`required max="${today()}"`)+field('reference','Refund reference or signed voucher *','','text','required maxlength="200"')+reason(),{action:'advance_refund',advance_id:id,request_id:crypto.randomUUID()},{done:'The refund is recorded.',then:again});}
  else if(action==='acct-use-credit'){
   const x=last.credits.find(c=>c.advance_id===id),open=last.open.filter(o=>o.firm_id===x.firm_id&&(!x.project_id||x.project_id===o.project_id));if(!open.length)throw Error('This credit is kept for a project with no open invoice.');
   const request_id=crypto.randomUUID();
   financeForm('Use client credit',form(`<p class="full">${esc(x.receipt_number)} · ${money(x.balance)} left. No new money is recorded.</p>`+select('item','Invoice *',open.map(o=>[o.kind+':'+o.id,`${o.reference} · ${money(o.balance)} owed`]),open[0].kind+':'+open[0].id)+field('amount','Amount (KES) *',Math.min(Number(x.balance),Number(open[0].balance)),'number',`required min="0.01" max="${x.balance}" step="0.01"`)+field('payment_date','Date *',today(),'date',`required max="${today()}"`),'Use credit'),
    f=>{const {item,...v}=val(f),[kind,key]=item.split(':');return request({action:kind==='invoice'?'advance_apply':'billing_credit_apply',advance_id:id,request_id,...(kind==='invoice'?{invoice_id:key}:{doc_id:key}),...v});},()=>{tell('The credit is used on the invoice.');void again();});
   const f=$('#editForm');f.elements.item.onchange=()=>{const o=open.find(y=>y.kind+':'+y.id===f.elements.item.value);if(o)f.elements.amount.value=Math.min(Number(x.balance),Number(o.balance));};
  }
  else if(['acct-request-approve','acct-request-reject','acct-request-withdraw'].includes(action)){
   const decision={approve:'Approve',reject:'Reject',withdraw:'Withdraw'}[action.slice(13)],own=b.dataset.own==='true';
   financeForm(`${decision}: ${label}`,form(decision==='Approve'?`<p class="info full">Approving carries it out straight away.</p>${own?reason('You sent this request. Reason for approving it yourself (at least 10 characters) *','override_reason'):''}`+area('note','Note (optional)'):decision==='Reject'?area('note','Reason for rejecting *','',true):'<p class="full">The request is taken back. Nothing changes on the account.</p>',decision),f=>request({action:'billing_request_decide',approval_id:id,decision,...val(f)}),()=>tell(decision==='Approve'?'Approved and carried out.':decision==='Reject'?'Rejected.':'Withdrawn.'));
  }
  else if(action==='acct-wht-new'||action==='acct-attach'){
   const ref=target(b),host=$('#invoiceAccount'),who=JSON.parse(host?.dataset.owner||'null'),wht=action==='acct-wht-new',request_id=crypto.randomUUID();
   if(!who)throw Error('Open the invoice again, then try once more.');
   financeForm(wht?'Record tax withheld':'Add a file to this invoice',form(wht?`<p class="info full">Tax the client withheld from this invoice is recorded apart from money received. It lowers the balance after another Manager or a Partner approves it.</p>`+select('tax_kind','Tax withheld *',['Income tax','VAT'],'Income tax')+field('amount','Amount withheld (KES) *','','number','required min="0.01" step="0.01"')+field('certificate_number','Certificate number *','','text','required maxlength="100"')+field('certificate_date','Certificate date *',today(),'date',`required max="${today()}"`)+'<label class="full">Certificate file<input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg"></label>'
    :field('label','What the file is *','','text','required maxlength="200"')+'<label class="full">File *<input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.xlsx" required></label>',wht?'Submit for approval':'Add file'),async f=>{
     const file=f.get('file'),v=val(f);delete v.file;const doc=file?.name?await upload(file,who.client_id,who.firm_id):null;if(!wht&&!doc)throw Error('Choose the file.');
     return wht?request({action:'billing_withholding_add',request_id,...ref,...v,evidence_document_id:doc}):request({action:'billing_attachment_add',...ref,label:v.label,document_id:doc});
    },()=>tell(wht?'Sent for approval.':'The file is added to the invoice.'));
  }
  else if(action==='acct-wht-approve'||action==='acct-wht-reject'){const yes=action==='acct-wht-approve',own=b.dataset.own==='true';financeForm(`${yes?'Approve':'Reject'} certificate ${label}`,form(yes?`<p class="full">The amount comes off the invoice balance.</p>${own?reason('You recorded this. Reason for approving it yourself (at least 10 characters) *','override_reason'):''}`:area('note','Reason for rejecting *','',true),yes?'Approve':'Reject'),f=>request({action:'billing_withholding_decide',withholding_id:id,decision:yes?'Approve':'Reject',...val(f)}),()=>tell(yes?'Approved.':'Rejected.'));}
  else if(action==='acct-wht-reverse')financeForm(`Reverse certificate ${label}`,form('<p class="full">The invoice is owed this amount again. The certificate stays on record.</p>'+reason(),'Reverse'),f=>request({action:'billing_withholding_reverse',withholding_id:id,...val(f)}),()=>tell('Reversed.'));
  return true;
 }
 return {html,paint,invalidate,handle,upload,receive,ask,alone,reason,panel,paintPanel};
}
