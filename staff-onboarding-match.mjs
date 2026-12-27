// Bulk onboarding screens (27 Dec 2026): match an uploaded workbook to existing clients, decide what is uncertain or different, and the outstanding-items list.
// The server matches, fills and records; this file only shows it and sends what a person decides.
import {bindListTransfer,listTransferHtml} from './staff-list-transfer.mjs?v=2';
const e0=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=(v,one,many=one+'s')=>`${v} ${Number(v)===1?one:many}`;
const when=v=>v?new Date(v).toLocaleString('en-GB',{timeZone:'Africa/Nairobi',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
const badge=s=>`<span class="badge ${s==='Matched'?'ok':s==='Held'?'warn':''}">${s==='Held'?'Needs your decision':e0(s)}</span>`;

export function uploadHtml(list,{esc=e0}={}){
 const kinds={'Online register':'An online register (iTax, BRS)','Prior record':'An earlier file of the firm','Import':'Client papers listed in the workbook','Client statement':'The client’s own statement'};
 const rows=(list.batches||[]).map(b=>`<tr><td>${esc(b.batch_ref)}<small>${esc(b.file_name)}</small></td><td>${esc(when(b.uploaded_at))}<small>${esc(b.uploaded_by_name||'')}</small></td><td>${esc(n(b.row_count,'row'))}<small>${esc(n(b.summary?.filled||0,'field'))} filled</small></td><td>${b.held||b.open_differences?`<span class="badge warn">${esc(b.held+b.open_differences)} to decide</span>`:'<span class="badge ok">Nothing to decide</span>'}</td><td><button type="button" data-match="open" data-id="${esc(b.batch_id)}">Open</button></td></tr>`).join('');
 return `<form id="matchForm" class="grid" autocomplete="off">
  <div class="info full"><p><b>What this does.</b> It matches the workbook to clients already in Nexus, by KRA PIN, and fills only fields that are empty.</p><p><b>What it never does.</b> It does not overwrite a value, add a client or approve anything. The client details it fills are still verified by a different person.</p></div>
  <label>Workbook (.xlsx)<input type="file" name="file" accept=".xlsx" required></label>
  <label>Where the information came from<select name="source_kind" required><option value="">Choose</option>${(list.source_kinds||[]).map(k=>`<option value="${esc(k)}">${esc(kinds[k]||k)}</option>`).join('')}</select></label>
  <details class="full"><summary>How to lay out the workbook</summary><p>One row for each client. Headings: <b>Client Name</b>, <b>KRA PIN</b>, <b>Evidence</b>, then any of these: Sector, Branch, Registration number, Date of incorporation or registration, Registered address, Main contact, Contact phone, Contact email, Financial year end, County, City or town, and the other client detail fields.</p><p><b>Evidence</b> says what supports the row, for example “CR12 of 3 Feb 2026, file 12”. A row without it fills nothing. When one field has its own evidence, add a column such as “Contact phone evidence”.</p><p>A missing sector, branch or PIN goes on the client record itself, as when a Manager edits the client. ID and passport numbers are never read.</p></details>
  <div class="actions full"><button type="button" class="primary" data-match="preview">Check the workbook</button><button type="button" data-v3="outstanding-items">Outstanding items</button></div>
  <div id="matchResults" class="full" aria-live="polite">${rows?`<h3>Earlier uploads</h3><div class="scroll"><table id="matchBatches"><thead><tr><th>Upload</th><th>When</th><th>Result</th><th>State</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="muted">No workbook has been matched yet.</p>'}</div>
 </form>`;
}
export function previewHtml(r,{esc=e0}={}){
 const s=r.summary,cell=row=>{
  const bits=[];
  if(row.filled.length)bits.push(`<li><b>Would fill:</b> ${row.filled.map(i=>`${esc(i.field)}: ${esc(i.value)}`).join('; ')}</li>`);
  if(row.conflicts.length)bits.push(`<li><b>Different, to decide:</b> ${row.conflicts.map(i=>`${esc(i.field)} is “${esc(i.current)}” on file, “${esc(i.file)}” in the workbook`).join('; ')}</li>`);
  if(row.left.length)bits.push(`<li><b>Left out:</b> ${row.left.map(i=>`${esc(i.field)} (${esc(i.why)})`).join(' ')}</li>`);
  if(row.same)bits.push(`<li>${esc(n(row.same,'field'))} already the same</li>`);
  if(row.status==='Held'&&row.candidates.length)bits.push(`<li>Could be: ${row.candidates.map(esc).join('; ')}</li>`);
  return bits.length?`<ul class="plain">${bits.join('')}</ul>`:'';
 };
 const order={Held:0,Matched:1,'No client':2},rows=[...r.rows].sort((a,b)=>order[a.status]-order[b.status]||a.row-b.row);
 return `<div class="notice ${s.held||s.conflicts||s.no_client?'warn':'info'}" id="matchSummary" role="status"><b>${esc(n(s.rows,'row'))} read: ${esc(s.matched)} matched, ${esc(s.held)} uncertain, ${esc(s.no_client)} without a client.</b> ${esc(n(s.filled,'empty field'))} would be filled and ${esc(n(s.conflicts,'difference'))} kept for a decision. Nothing has been saved yet.</div>
  ${(r.notes||[]).map(x=>`<p class="info">${esc(x)}</p>`).join('')}
  <div class="scroll"><table id="matchPreview"><thead><tr><th>Row</th><th>In the workbook</th><th>Client in Nexus</th><th>What would happen</th></tr></thead><tbody>${rows.map(x=>`<tr data-status="${esc(x.status)}"><td>${esc(x.row)}</td><td>${esc(x.name||'No name')}<small>${esc(x.pin||'No PIN')}</small></td><td>${badge(x.status)}${x.client?`<br>${esc(x.client)}`:''}${x.reason?`<small>${esc(x.reason)}</small>`:''}</td><td>${cell(x)}</td></tr>`).join('')}</tbody></table></div>
  ${s.matched||s.held?`<div class="actions"><label class="check"><input type="checkbox" id="matchChecked"> I have checked this list</label><button type="button" class="primary" data-match="save">Save this upload</button></div>`:'<p class="muted">There is nothing to save. Add these clients first, or correct the workbook.</p>'}`;
}
export function batchHtml(r,{esc=e0}={}){
 const b=r.batch,held=r.rows.filter(x=>x.status==='Held'),open=r.items.filter(i=>i.outcome==='Conflict'&&!i.decision),rest=r.rows.filter(x=>x.status!=='Held'),other=r.items.filter(i=>!open.includes(i));
 const heldRow=x=>`<tr data-row="${esc(x.row_id)}"><td>${esc(x.sheet_name||'No name')}<small>Row ${esc(x.row_no)}, ${esc(x.sheet_pin||'no PIN')}</small><small>${esc(x.reason||'')}</small></td><td><label>Which client is it?<select data-match-client><option value="">Choose</option>${x.candidates.map(c=>`<option value="${esc(c.client_id)}">${esc(c.company_name)} (${esc(c.kra_pin||'no PIN')})</option>`).join('')}<option value="none">None of these</option></select></label><label>How you know<input data-match-note maxlength="500"></label><button type="button" class="primary" data-match="confirm" data-id="${esc(x.row_id)}">Save</button></td></tr>`;
 const diff=i=>`<tr data-item="${esc(i.item_id)}"><td>${esc(i.company_name)}<small>${esc(i.field)}</small><br><span class="muted">On file:</span> <b>${esc(i.current_value)}</b><small>${esc(i.current_source)}</small><br><span class="muted">In the workbook:</span> <b>${esc(i.file_value)}</b><small>${esc(i.evidence||'No evidence in the file')}</small></td><td><label>Decision<select data-match-decision><option value="">Choose</option><option value="Keep current">Keep what is on file</option>${i.can_use_file?'<option value="Use the file">Use the workbook’s value</option>':''}<option value="Corrected by hand">Already corrected on the client’s screen</option></select></label><label>Why<input data-match-reason maxlength="500"></label><button type="button" class="primary" data-match="decide" data-id="${esc(i.item_id)}">Save</button></td></tr>`;
 const state={Filled:'Filled','No evidence':'Left out','Not valid':'Left out',Conflict:'Decided'};
 return `<p><b>${esc(b.batch_ref)}</b> ${esc(b.file_name)}<br><span class="muted">${esc(when(b.uploaded_at))} by ${esc(b.uploaded_by_name||'')}</span></p>
  ${held.length?`<h3>Uncertain matches (${held.length})</h3><p class="muted">Nothing from these rows is used until you say which client each one is.</p><div class="scroll"><table id="matchHeld"><thead><tr><th>In the workbook</th><th>Your decision</th></tr></thead><tbody>${held.map(heldRow).join('')}</tbody></table></div>`:''}
  ${open.length?`<h3>Differences (${open.length})</h3><p class="muted">The value on file stays until you decide. If you use the workbook’s value for a client detail, a different person still verifies it.</p><div class="scroll"><table id="matchDifferences"><thead><tr><th>Difference</th><th>Your decision</th></tr></thead><tbody>${open.map(diff).join('')}</tbody></table></div>`:''}
  ${!held.length&&!open.length?'<p class="info">Nothing is waiting for a decision.</p>':''}
  <details><summary>Every row (${rest.length})</summary><div class="scroll"><table id="matchRows"><thead><tr><th>Row</th><th>In the workbook</th><th>Client</th><th>Fields</th></tr></thead><tbody>${rest.map(x=>`<tr><td>${esc(x.row_no)}</td><td>${esc(x.sheet_name||'')}<small>${esc(x.sheet_pin||'')}</small></td><td>${badge(x.status)}${x.company_name?`<br>${esc(x.company_name)}`:''}${x.reason?`<small>${esc(x.reason)}</small>`:''}${x.decided_by_name?`<small>Decided by ${esc(x.decided_by_name)}: ${esc(x.decision_note)}</small>`:''}</td><td>${esc(x.filled)} filled, ${esc(x.same)} the same, ${esc(x.conflicts)} different, ${esc(x.left_out)} left out</td></tr>`).join('')}</tbody></table></div></details>
  ${other.length?`<details><summary>Every field (${other.length})</summary><div class="scroll"><table id="matchItems"><thead><tr><th>Client</th><th>Field</th><th>In the workbook</th><th>Result</th></tr></thead><tbody>${other.map(i=>`<tr><td>${esc(i.company_name)}</td><td>${esc(i.field)}</td><td>${esc(i.file_value)}<small>${esc(i.evidence||'')}</small></td><td>${esc(state[i.outcome])}${i.decision?`: ${esc(i.decision)}<small>${esc(i.decided_by_name||'')}: ${esc(i.decision_reason)}</small>`:i.detail?`<small>${esc(i.detail)}</small>`:''}</td></tr>`).join('')}</tbody></table></div></details>`:''}
  <div class="actions"><button type="button" data-v3="onboarding-match">Back to uploads</button></div>`;
}

// The outstanding-items list: one line for each item, filtered on the screen, exported exactly as shown.
export function filterItems(items,{group='',search='',overdue=false}={}){const q=String(search).trim().toLowerCase();return items.filter(i=>(!group||i.group===group)&&(!overdue||i.overdue)&&(!q||`${i.company_name} ${i.item} ${i.preparer||''}`.toLowerCase().includes(q)));}
export function registerRows(items,{esc=e0}={}){
 if(!items.length)return '<p class="muted">Nothing matches.</p>';
 const by=new Map();for(const i of items){if(!by.has(i.client_id))by.set(i.client_id,[]);by.get(i.client_id).push(i);}
 return `<div class="scroll"><table id="outstandingTable"><thead><tr><th>Client</th><th>Outstanding</th><th>Who</th></tr></thead><tbody>${[...by.values()].map(l=>l.map((i,k)=>`<tr>${k?'':`<td rowspan="${l.length}">${esc(i.company_name)}<small>${i.preparer?'Preparer: '+esc(i.preparer):'No preparer assigned'}</small>${i.follow_up_on?`<small>Follow up by ${esc(i.follow_up_on)}</small>`:''}${i.overdue?'<span class="badge red">Overdue</span>':''}<button type="button" data-outstanding-client="${esc(i.client_id)}">Open client</button></td>`}<td><b>${esc(i.item)}</b><small>${esc(i.detail)}</small></td><td>${esc(i.who)}</td></tr>`).join('')).join('')}</tbody></table></div>`;
}
export function registerHtml(r,{esc=e0}={}){
 const groups=[...new Set(r.items.map(i=>i.group))],clients=new Set(r.items.map(i=>i.client_id)).size;
 return `<p class="info">${esc(r.note)}</p><p role="status" id="outstandingCount"><b>${esc(n(r.items.length,'item'))} for ${esc(clients)} of ${esc(n(r.clients,'client'))}.</b></p>
  ${r.held?.length?`<div class="notice warn"><b>${esc(n(r.held.length,'uploaded row'))} not matched to a client yet.</b> <button type="button" data-v3="onboarding-match">Decide them</button></div>`:''}
  <div class="grid"><label>Kind<select id="outstandingGroup"><option value="">All</option>${groups.map(g=>`<option>${esc(g)}</option>`).join('')}</select></label><label>Find<input type="search" id="outstandingSearch" placeholder="Client, item or preparer"></label><label class="check"><input type="checkbox" id="outstandingOverdue"> Follow-up date passed</label></div>
  ${listTransferHtml()}<div id="outstandingRows">${registerRows(r.items,{esc})}</div>`;
}

export function createOnboardingMatchUI(ctx){
 const {$,esc,request,notice,show,openClient}=ctx,host=()=>$('#editorBody');
 let sent=null;
 const upload=(mode,extra={})=>{const f=new FormData();f.set('mode',mode);f.set('file',sent.file);f.set('source_kind',sent.source_kind);for(const [k,v] of Object.entries(extra))f.set(k,v);return request(f,{file:true,uploadKind:'onboarding_match'});};
 const guard=fn=>async ev=>{const b=ev.target.closest('[data-match]');if(!b||b.disabled)return;b.disabled=true;try{await fn(b);}catch(err){notice(err.message,true);}finally{if(b.isConnected)b.disabled=false;}};
 async function openBatch(id,r){
  r=r||await request({action:'bulk_setup_match_read',batch_id:id});show('Onboarding upload',batchHtml(r,{esc}));
  host().onchange=host().oninput=null;host().onclick=guard(async b=>{const k=b.dataset.match,tr=b.closest('tr');
   if(k==='confirm'){const pick=tr.querySelector('[data-match-client]').value,note=tr.querySelector('[data-match-note]').value.trim();if(!pick)throw Error('Choose a client, or “None of these”.');if(note.length<5)throw Error('Say how you know, in at least 5 characters.');
    const out=await request({action:'bulk_setup_match_confirm',row_id:b.dataset.id,client_id:pick==='none'?null:pick,note});await openBatch(id,out);notice('Decision saved.');}
   if(k==='decide'){const decision=tr.querySelector('[data-match-decision]').value,reason=tr.querySelector('[data-match-reason]').value.trim();if(!decision)throw Error('Choose a decision.');if(reason.length<5)throw Error('Say why, in at least 5 characters.');
    const out=await request({action:'bulk_setup_match_decide',item_id:b.dataset.id,decision,reason});await openBatch(id,out);notice('Decision saved.');}
  });
 }
 async function open(){
  const list=await request({action:'bulk_setup_match_list'});sent=null;show('Match an onboarding workbook',uploadHtml(list,{esc}));
  const h=host();h.oninput=null;h.querySelector('#matchForm').onsubmit=ev=>ev.preventDefault();
  // A changed file or source needs a new check before it can be saved.
  h.onchange=ev=>{if(ev.target.closest('#matchForm')&&['file','source_kind'].includes(ev.target.name)&&sent){sent=null;h.querySelector('#matchResults').innerHTML='<p class="muted">Check the workbook again: the file or its source changed.</p>';}};
  h.onclick=guard(async b=>{const k=b.dataset.match,box=h.querySelector('#matchResults');
   if(k==='open')return openBatch(b.dataset.id);
   if(k==='preview'){const f=new FormData(h.querySelector('#matchForm')),file=f.get('file');if(!file||!file.name)throw Error('Choose the workbook.');if(!f.get('source_kind'))throw Error('Say where the information came from.');
    sent={file,source_kind:f.get('source_kind')};const r=await upload('preview');sent.sha=r.file_sha256;box.innerHTML=previewHtml(r,{esc});}
   if(k==='save'){if(!sent?.sha)throw Error('Check the workbook first.');if(!h.querySelector('#matchChecked')?.checked)throw Error('Tick the box to confirm you have checked the list.');
    const r=await upload('save',{file_sha256:sent.sha});sent=null;await openBatch(r.batch_id);notice(r.message);}
  });
 }
 async function register(){
  const r=await request({action:'client_setup_outstanding_read'});show('Outstanding items',registerHtml(r,{esc}));
  const h=host();let shown=r.items,refresh=()=>{};
  const paint=()=>{if(!h.querySelector('#outstandingGroup'))return;shown=filterItems(r.items,{group:h.querySelector('#outstandingGroup').value,search:h.querySelector('#outstandingSearch').value,overdue:h.querySelector('#outstandingOverdue').checked});h.querySelector('#outstandingRows').innerHTML=registerRows(shown,{esc});
   h.querySelector('#outstandingCount').innerHTML=`<b>${esc(n(shown.length,'item'))} for ${esc(new Set(shown.map(i=>i.client_id)).size)} of ${esc(n(r.clients,'client'))}.</b>`;refresh();};
  h.oninput=paint;h.onchange=paint;h.onclick=ev=>{const b=ev.target.closest('[data-outstanding-client]');if(b)openClient(b.dataset.outstandingClient);};
  refresh=bindListTransfer(h,{title:'Outstanding items',headers:['Client','Preparer','Kind','Outstanding','Detail','Who','Follow up by'],rows:()=>shown.map(i=>[i.company_name,i.preparer||'',i.group,i.item,i.detail,i.who,i.follow_up_on||'']),notice});
 }
 return {open,register,openBatch};
}
