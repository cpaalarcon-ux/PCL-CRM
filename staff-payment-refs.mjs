// Finance & Billing > Payment references: every payment brought from the previous system, its Odoo reference and its Nexus reference.
// Staff number payments in bulk from an Excel file. The server checks each line and gives the numbers. A payment itself is never changed.
// Clients are told only when a person chooses them and a date here.
import {createListKit} from './staff-list-controls.mjs?v=1';
import {listFrame} from './staff-section-front.mjs?v=20261229-refs&tp=1';
export const REFS_TAB='Payment references';
const TOLD={Scheduled:'Client will be told',Sending:'Being sent',Sent:'Client told',Failed:'Not sent'};
export function createPaymentRefsUI({ctx,financeForm,button,val,money,table,area,check,badge,fact,recordHead,workflow,saveFile,sendTools,changed}){
 const {$,esc,field,form,modal,request,notice,shortDate,firmName,empty}=ctx;
 const plural=(n,one,many=one+'s')=>`${n} ${n===1?one:many}`,tell=m=>setTimeout(()=>notice(m),0),open=(title,html,on=true)=>`<details class="settings-fold section-space"${on?' open':''}><summary>${title}</summary>${html}</details>`;
 let asked={query:'',view:'all',sort:'newest',size:50},state=null;
 function current(){const snapshot=ctx.data(),firm=ctx.firm()||null;if(state?.snapshot!==snapshot||state.firm!==firm)state={snapshot,firm,page:0,result:null,pending:false,error:''};return state;}
 const invalidate=()=>{if(state)state={...state,result:null,pending:false,error:''};};
 const refresh=(page=0)=>{current();state={...state,page,result:null,pending:false,error:''};ctx.render();};
 const kit=createListKit({list:'refs',esc,person:()=>ctx.data().me?.staff_id||'',modal,form,notice,get:()=>asked,set:change=>{asked={...asked,...change};refresh();},move:to=>refresh(Math.floor(to/asked.size)),exportFile:async()=>({file:await request({action:'payment_ref_export',firm_id:ctx.firm()||null,...asked})})});
 const told=x=>{if(!x.notice)return '';const [status,on]=x.notice.split('|');return `<small${status==='Failed'?' class="overdue-text"':''}>${esc(TOLD[status])}${status==='Failed'?'':' '+shortDate(on)}</small>`;};

 function html(tabs){
  const st=current(),r=st.result,write=r?.can_write;
  const primaryHtml=write&&r.counts.numbered<r.counts.all?button('pref-upload','Upload Excel','','class="primary"'):'';
  const moreHtml=r?(write&&r.counts.numbered<r.counts.all?button('pref-template','Download the template'):'')+button('pref-export','Export all references')+(write&&r.counts.numbered?button('pref-tell','Tell clients'):'')+button('pref-messages','Messages to clients'):'';
  return `<section class="card finance-area" data-payment-refs>${listFrame('finance',REFS_TAB,{esc,summary:`KES · ${st.firm?firmName(st.firm):'All firms you can see'}`,primaryHtml,moreHtml})}${tabs}
   <form class="filters" data-refs-search><label>Search<input type="search" name="query" value="${esc(asked.query)}" maxlength="150" placeholder="Either reference, bank code or client"></label><button type="submit">Search</button></form>${kit.views(r?.views)}${kit.tools()}
   ${st.error?`<p role="alert">${esc(st.error)}</p>${button('pref-retry','Retry')}`:r?body(r):'<p role="status">Loading…</p>'}</section>`;
 }
 function body(r){
  const left=r.counts.all-r.counts.numbered;
  return `<p class="info">${left?`${r.counts.numbered} of ${plural(r.counts.all,'payment')} numbered. ${plural(left,'payment')} still ${left===1?'has':'have'} only the Odoo reference.${r.can_write?' Download the template under More, add bank or M-Pesa codes, then upload it.':''}`:r.counts.all?`All ${plural(r.counts.all,'payment')} are numbered.${r.counts.without_code?` ${r.counts.without_code} ${r.counts.without_code===1?'has':'have'} no bank or M-Pesa code yet.`:''}`:'No payment has been brought from the previous system.'}${r.waiting?` ${plural(r.waiting,'message')} to clients waiting.`:''}</p>`
   +(r.rows.length?table(['Nexus reference','Odoo reference','Client / firm','Date','Amount','Bank or M-Pesa code',''],r.rows.map(x=>[x.nexus_reference?`<b>${esc(x.nexus_reference)}</b>${told(x)}`:badge('Not numbered'),esc(x.reference),`${esc(x.company_name)}<small>${esc(x.firm_code||'Firm not given')}</small>`,shortDate(x.doc_date),money(x.total_amount),esc(x.payment_reference||''),button('pref-open','Open',x.doc_id)]))
    +kit.pages({offset:r.page*r.page_size,total:r.total,shown:r.rows.length}):empty('No payment matches.'))
   +(r.files.length?open(`Files uploaded (${r.files.length})`,table(['File','Payments numbered','Uploaded by','Date'],r.files.map(x=>[`<b>${esc(x.batch_ref)}</b><small>${esc(x.file_name)}</small>`,x.line_count,esc(x.created_by_name||''),shortDate(x.created_at)])),false):'');
 }
 async function paint(){
  if(!$('[data-payment-refs]'))return;const st=current(),f=$('[data-refs-search]');
  if(f)f.onsubmit=e=>{e.preventDefault();asked={...asked,query:String(new FormData(f).get('query')||'').trim()};refresh();};
  if(st.pending||st.result||st.error)return;st.pending=true;
  try{const r=await request({action:'payment_ref_list',firm_id:st.firm,page:st.page,...asked});if(state===st)st.result=r;}catch(error){if(state===st)st.error=error.message;}
  finally{st.pending=false;if(state===st&&$('[data-payment-refs]'))ctx.render();}
 }
 const saved=message=>{invalidate();changed();ctx.render();tell(message);};

 // ---- One payment -----------------------------------------------------------------------------------------------------------------
 async function openOne(id){
  const x=await request({action:'payment_ref_read',doc_id:id});
  modal(x.nexus_reference||x.reference,recordHead(`${esc(x.company_name)} · ${esc(x.firm_code||'Firm not given')} · from the previous system`,x.nexus_reference?'Numbered':'Not numbered')
   +`<div class="record-facts">${fact('Nexus reference',esc(x.nexus_reference||'Not given yet'))}${fact('Odoo reference',esc(x.reference))}${fact('Bank or M-Pesa code',esc(x.payment_reference||'Not recorded'))}${fact('Date',shortDate(x.doc_date))}${fact('Amount',money(x.total_amount))}${x.method?fact('Method',esc(x.method)):''}</div>`
   +(x.evidence?`<p class="muted">${esc(x.evidence)}</p>`:'')+(x.duplicate_reason?`<p class="info">The code is used more than once: ${esc(x.duplicate_reason)}</p>`:'')+(x.note?`<p>${esc(x.note)}</p>`:'')+told(x)
   +(x.ref_id&&x.can_write?workflow(button('pref-correct','Correct the code or note',x.doc_id)):'')
   +(x.history.length?`<h3 class="section-space">History</h3>${table(['Date','What','Code after','Reason','By'],x.history.map(h=>[shortDate(h.occurred_at),esc(h.action),esc(h.payment_reference||''),esc(h.reason||''),esc(h.staff_name||'')]))}`:''));
 }
 async function correct(id){
  const x=await request({action:'payment_ref_read',doc_id:id});
  financeForm(`Correct ${x.nexus_reference}`,form(`<p class="info full">Both references, the date and the amount stay as they are.</p>`+field('payment_reference','Bank or M-Pesa code',x.payment_reference||'','text','maxlength="100"')+area('note','Note',x.note||'')
   +`<label class="full" id="prefRepeat"${x.duplicate_reason?'':' hidden'}><span role="status">Why the code repeats (at least 10 characters)</span><textarea name="duplicate_reason" maxlength="500">${esc(x.duplicate_reason||'')}</textarea></label>`+area('reason','Reason for the change (at least 10 characters) *','',true)),
   async f=>{const r=await request({action:'payment_ref_correct',ref_id:x.ref_id,...val(f)});if(r.saved===false){$('#prefRepeat').hidden=false;throw Error(`This code is already on ${r.duplicate}. If one deposit covered both, say why the code repeats and save again.`);}return r;},()=>saved('The code is corrected.'));
 }

 // ---- Upload: check first, then number ---------------------------------------------------------------------------------------------
 const send=(file,mode)=>{const up=new FormData();up.set('file',file);up.set('mode',mode);return request(up,{file:true,uploadKind:'payment_ref'});};
 const lines=(title,rows,on)=>rows.length?open(`${title} (${rows.length})`,table(['Line','What'],rows.map(x=>[x.row||'',esc(x.message)])),on):'';
 const skipped=r=>lines('Already numbered, left as they are',r.already.map(x=>({row:x.row,message:`${x.reference} is ${x.nexus_reference}.${x.differs?' The file has a different bank or M-Pesa code. Open the payment to correct it.':''}`})),r.already.some(x=>x.differs));
 function upload(){
  modal('Upload payment references',form(`<p class="info full">Nexus checks every line and shows you the result before it numbers anything. Amounts, dates, allocations, VAT and balances do not change, and clients are not told.</p>`+field('file','Excel file *','','file','required accept=".xlsx"'),'Check the file'),
   async f=>{const file=f.get('file');if(!file?.name)throw Error('Choose the Excel file.');return {file,out:await send(file,'check')};},({file,out})=>{setTimeout(()=>result(file,out),20);},{refreshWorkspace:false,pendingLabel:'Checking…',pendingMessage:'Checking every line.',successMessage:'Checked.'});
 }
 function result(file,r){
  if(r.status==='VALIDATION_FAILED'){modal('Nothing was numbered',`<p class="notice error" role="alert">${esc(r.message)}</p>${table(['Line','Column','Problem'],r.errors.map(e=>[e.row||'',esc(e.column),esc(e.message)]))}${lines('Please check',r.notices,true)}${skipped(r)}<div class="actions">${button('pref-upload','Choose another file','','class="primary"')}</div>`);return;}
  modal(`Number ${plural(r.counts.to_number,'payment')}`,`${table(['Firm and year','Payments','First number','Last number'],r.ranges.map(x=>[esc(x.series),x.count,esc(x.first),esc(x.last)]))}${lines('Please check',r.notices,true)}${skipped(r)}<p class="muted">A number is permanent once given. The Odoo references stay on the payments.</p><div class="actions"><button type="button" class="primary" id="prefSave">Number these payments</button></div>`);
  $('#prefSave').onclick=async e=>{const b=e.currentTarget;b.disabled=true;try{const out=await send(file,'save');if(out.status!=='SAVED'){result(file,out);return;}$('#editor').close();saved(`${plural(out.numbered,'payment')} numbered (${out.batch_ref}). No client was told.`);}catch(error){$('#editorNotice').textContent=error.message;b.disabled=false;}};
 }

 // ---- Telling clients ---------------------------------------------------------------------------------------------------------------
 const how=r=>r.sending?'Nexus emails each client on the date you choose, from 8 am. You can cancel until then.':'Automatic sending is not connected yet. On the date you choose, the message is ready here for you to send from your own email.';
 async function tellClients(){
  const r=await request({action:'payment_ref_notice_options',firm_id:ctx.firm()||null}),ready=r.rows.filter(x=>x.contacts.length),none=r.rows.filter(x=>!x.contacts.length);
  if(!r.rows.length){modal('Tell clients',empty('Every client with a numbered payment has been told, or has a message waiting.'));return;}
  const names=none.length?`<div class="full">${open(`No email address saved (${none.length})`,`<p>${none.map(x=>esc(x.company_name)).join(', ')}</p>`,false)}</div>`:'';
  if(!ready.length){modal('Tell clients',names);return;}
  financeForm('Tell clients their new references',form(`<p class="info full">${how(r)}</p>`+field('send_on','Date to send *',r.today,'date',`required min="${r.today}"`)
   +`<div class="full"><label><input type="checkbox" id="prefAll"> Choose all ${ready.length}</label>${table(['','Client / firm','Payments','Send to'],ready.map((x,i)=>[`<input type="checkbox" name="pick" value="${i}" aria-label="Tell ${esc(x.company_name)}">`,`${esc(x.company_name)}<small>${esc(x.firm_code)}</small>`,x.payments,`<select name="to${i}" aria-label="Contact for ${esc(x.company_name)}">${x.contacts.map(c=>`<option value="${esc(c.contact_id)}">${esc(c.full_name)}, ${esc(c.email)}</option>`).join('')}</select>`]))}</div>`+names
   +check('confirm','I have checked the clients, the email addresses and the date'),'Schedule the messages'),
   async f=>{const picks=f.getAll('pick').map(Number);if(!picks.length)throw Error('Choose at least one client.');if(f.get('confirm')!=='on')throw Error('Tick the box to confirm that these clients will be told.');
    return request({action:'payment_ref_notice_schedule',send_on:f.get('send_on'),confirm:true,clients:picks.map(i=>({client_id:ready[i].client_id,firm_id:ready[i].firm_id,contact_id:f.get('to'+i)}))});},
   x=>saved(`${plural(x.messages,'message')} scheduled for ${shortDate(x.send_on)}.`));
  $('#prefAll').onchange=e=>{for(const b of $('#editForm').querySelectorAll('[name="pick"]'))b.checked=e.target.checked;};
 }
 let messages=[];
 async function showMessages(){
  const r=await request({action:'payment_ref_notices',firm_id:ctx.firm()||null}),waiting=r.rows.filter(x=>x.status==='Scheduled');messages=r.rows;
  modal('Messages to clients',`<p class="info">${how(r)}</p>${r.can_write&&waiting.length>1?`<div class="actions">${button('pref-cancel',`Cancel all ${waiting.length} waiting`,'all','class="danger"')}</div>`:''}${r.rows.length?table(['Client / firm','Send on','Status','Message',''],r.rows.map(x=>[`${esc(x.company_name)}<small>${esc(x.firm_code)} · ${esc(x.email)}</small>`,shortDate(x.send_on),`${badge(x.status)}${x.sent_at?`<small>${shortDate(x.sent_at)}${x.sent_by_hand?', by a person':''}</small>`:''}${x.problem?`<small class="overdue-text">${esc(x.problem)}</small>`:''}<small>By ${esc(x.created_by_name||'')}</small>`,`<details><summary>${plural(x.payments,'payment')}</summary><p><b>${esc(x.subject)}</b></p><p class="keep-lines">${esc(x.body)}</p></details>`,
   x.status==='Scheduled'&&r.can_write?(!r.sending&&x.send_on<=r.today?button('pref-send','Send from my email',x.notice_id,'class="primary"'):'')+button('pref-cancel','Cancel',x.notice_id):''])):empty('No message has been scheduled. Clients are not told unless you choose Tell clients.')}`);
 }
 function sendMine(id){
  const x=messages.find(y=>y.notice_id===id);if(!x)return;sendTools.open('Email',x.email,x.subject,x.body);
  modal('Did the message go?',`<p>${esc(x.company_name)}, to ${esc(x.email)}.</p><div class="actions"><button type="button" class="primary" id="prefSent">Yes, record it</button><button type="button" id="prefNot">Not sent</button></div>`);
  $('#prefNot').onclick=()=>void showMessages();
  $('#prefSent').onclick=async e=>{const b=e.currentTarget;b.disabled=true;try{await request({action:'payment_ref_notice_decide',notice_ids:[id],decision:'Sent by hand'});saved('Recorded as sent.');await showMessages();}catch(error){$('#editorNotice').textContent=error.message;b.disabled=false;}};
 }
 async function handle(action,id){
  if(!action.startsWith('pref-'))return false;
  if(action==='pref-page')refresh(Math.max(0,Number(id)||0));
  else if(action==='pref-retry')refresh();
  else if(action==='pref-open')await openOne(id);
  else if(action==='pref-correct')await correct(id);
  else if(action==='pref-upload')upload();
  else if(action==='pref-template'){const r=await request({action:'payment_ref_template',firm_id:ctx.firm()||null});saveFile(r);notice(`${plural(r.rows,'payment')} in the template.`);}
  else if(action==='pref-export'){const r=await request({action:'payment_ref_export',firm_id:ctx.firm()||null});saveFile(r);notice(`${plural(r.rows,'payment')} in ${r.file_name}.`);}
  else if(action==='pref-tell')await tellClients();
  else if(action==='pref-messages')await showMessages();
  else if(action==='pref-send')sendMine(id);
  else if(action==='pref-cancel'){const ids=id==='all'?messages.filter(x=>x.status==='Scheduled').map(x=>x.notice_id):[id];await request({action:'payment_ref_notice_decide',notice_ids:ids,decision:'Cancel'});saved(`${plural(ids.length,'message')} cancelled.`);await showMessages();}
  return true;
 }
 return {html,paint,invalidate,handle};
}
