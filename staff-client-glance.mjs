// Client at a glance (29 Nov 2026). One page that shows what is recorded about a client, what the activation minimum still needs, and what to do next.
// It reads one server action and shows what that action returns; Managers and Partners can also confirm the year end and work the pending items here.
// The server and the database enforce every rule again; this file only shows what they allow.
import {addressHtml} from './staff-client-address.mjs?v=20261211-v1';
import {missingPayeCompanions} from './staff-obligation-defaults.mjs?v=20261130-v1';
export function createGlanceUI(ctx){
 const {esc,field,select,form,modal,request,notice,shortDate}=ctx;
 const state={cid:null,host:null,data:null};
 const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
 const KINDS=[['PENDING_PEP_SCREENER','PEP status or named screener'],['PENDING_SCOPE','Firm scope unclear'],['PENDING_OWNERSHIP_REVIEW','Ownership review pending'],['PENDING_ITAX_CHECK','iTax check pending'],['PENDING_REVIEW','Other review pending'],['PENDING_COMPLIANCE_CONFIRMATION','Compliance Lead to confirm']];
 const kindLabel=k=>(KINDS.find(x=>x[0]===k)||[k,k])[1];
 const SOURCES=[['BRS','BRS (company registry)'],['KRA','KRA (iTax profile)'],['CLIENT','The client']];
 const badge=s=>`<span class="badge ${s==='Done'?'good':s==='Proposed'?'warn':'bad'}">${esc(s==='Done'?'Done':s==='Proposed'?'Proposed':'Missing')}</span>`;
 const btn=(a,l,id='',extra='')=>`<button type="button" data-glance="${a}" data-id="${esc(id)}" ${extra}>${esc(l)}</button>`;
 const NAMES={identity:'Legal identity',owners_kyc:'Owners and KYC',activities:'Services and activities',year_end:'Year end',contacts:'Client contact details'};
 function html(x){
  const c=x.client,id=c.client_id,m=x.minimum;
  const ye=x.year_end?`${esc(MONTHS[x.year_end.month-1])} · confirmed by ${esc(x.year_end.confirmed_by_name||'a Manager')} against ${esc(x.year_end.source)} (${esc(x.year_end.reference)}) on ${esc(shortDate(x.year_end.confirmed_at))}`:(c.year_end_month?`${esc(MONTHS[c.year_end_month-1])} on the record, <b>not yet confirmed</b>`:'Not recorded');
  const rows=Object.keys(NAMES).map(k=>`<tr><th>${esc(NAMES[k])}</th><td>${badge(m[k])}</td></tr>`).join('');
  const next=x.next_actions.length?`<ol>${x.next_actions.map(n=>`<li><b>${esc(n.kind==='flag'?kindLabel(n.label):NAMES[n.key]||n.label)}</b> · ${esc(n.text)}${n.kind==='flag'&&x.can_manage?` ${btn('resolve','Resolve',n.key)}`:''}</li>`).join('')}</ol>`:'<p class="muted">Nothing is waiting. The activation minimum is complete.</p>';
  const lead=x.lead?`<h3>From the lead</h3><div class="scroll"><table><tbody>${[['Engagement scope',x.lead.engagement_scope],['Proposed fee',x.lead.proposed_fee?`${x.lead.proposed_fee} ${String(x.lead.fee_frequency||'').toLowerCase()}`:''],['Activity code',x.lead.activity_code],['Entity type',x.lead.entity_type],['Registration number',x.lead.registration_number],['Directors',(x.lead.directors||[]).join(', ')],['Expected year end',x.lead.expected_year_end?MONTHS[x.lead.expected_year_end-1]:'']].map(([l,v])=>`<tr><th>${esc(l)}</th><td style="white-space:pre-wrap">${esc(v||'Not recorded')}</td></tr>`).join('')}</tbody></table></div><p class="muted">What the lead stated. None of it is confirmed until recorded and checked on the set-up sections.</p>`:'';
  const kyc=x.kyc?`${x.kyc.verified?'<span class="badge good">KYC verified</span>':'<span class="badge warn">KYC not verified</span>'} · risk ${esc(x.kyc.risk_rating||'not set')} · ${esc(x.kyc.pep_status||'PEP status not set')}${x.kyc.review_due?` · review due ${esc(shortDate(x.kyc.review_due))}`:''}`:'KYC not started';
  const obl=x.obligations.length?x.obligations.map(o=>`${esc(o.obligation_code)} (${esc(o.applicable==='YES'?'confirmed':o.applicable==='NO'?'not applicable':'to confirm')})`).join(', '):'None recorded yet';
  const gap=missingPayeCompanions(x.obligations.map(o=>o.obligation_code)),suggest=gap.length?`<p class="info">This client has PAYE. By the firm’s default it normally also has ${esc(gap.join(', '))}. Add them in the tax profile as “to confirm” and confirm each one, or leave them out if they do not apply.</p>`:'';
  const act=x.activities.length?x.activities.map(a=>`${esc(a.activity_name)} (${esc(a.pack_code)})`).join(', '):'None recorded yet';
  const manage=x.can_manage?`<div class="actions">${btn('year_end','Confirm the year end',id)}${btn('flag','Add a pending item',id)}</div>`:'';
  return `<p class="info">${x.ready_for_activation?'The activation minimum is complete.':'The activation minimum is not complete yet.'} A signed engagement letter is still needed on each project, and the chart of accounts and opening trial balance are checked before posting.</p>
  <h3>Activation minimum</h3><div class="scroll"><table><tbody>${rows}</tbody></table></div>
  <h3>Next actions</h3>${next}${manage}
  <h3>The client</h3><div class="scroll"><table><tbody><tr><th>KRA PIN</th><td>${esc(c.kra_pin||'Not recorded')}</td></tr><tr><th>Sector and branch</th><td>${esc([c.primary_sector,c.branch_location].filter(Boolean).join(' · '))}</td></tr><tr><th>Year end</th><td>${ye}</td></tr><tr><th>KYC</th><td>${kyc}</td></tr><tr><th>Owners recorded</th><td>${esc(String(x.owners))}</td></tr><tr><th>Activities</th><td>${act}</td></tr><tr><th>Obligations</th><td>${obl}</td></tr></tbody></table></div>${suggest}${lead}`;
 }
 // The Overview's iTax identity card has a slot for the Section A address; it is filled from the same read.
 function fillAddress(cid,x){const slot=typeof document!=='undefined'?document.getElementById('clientIdentityAddress'):null;if(slot&&slot.dataset.id===cid)slot.innerHTML=addressHtml(x.address,esc);}
 async function paint(host,cid){
  state.cid=cid;state.host=host;host.innerHTML='<p class="muted">Loading…</p>';
  try{state.data=await request({action:'client_glance',client_id:cid});host.innerHTML=html(state.data);fillAddress(cid,state.data);}
  catch(e){host.innerHTML=`<p class="info">${esc(e.message||'The client summary could not be loaded.')}</p>`;}
 }
 const repaint=()=>state.host&&state.cid?paint(state.host,state.cid):null;
 function yearEnd(id){
  modal('Confirm the year end',form(select('year_end_month','Year-end month *',MONTHS.map((n,i)=>[String(i+1),n]),state.data?.client?.year_end_month?String(state.data.client.year_end_month):'')+select('source','Confirmed against *',SOURCES,'')+field('source_reference','Reference *','','text','required minlength="5" maxlength="300"')+'<p class="info full">Give the document, the iTax profile date or the client’s letter you checked. A year end is not confirmed without a source and a reference. Your name and the date are recorded.</p>','Confirm'),
   f=>request({action:'year_end_confirm',client_id:id,year_end_month:f.get('year_end_month'),source:f.get('source'),source_reference:f.get('source_reference')}),()=>repaint(),{refreshWorkspace:false,successMessage:'Year end confirmed.'});
 }
 function addFlag(id){
  modal('Add a pending item',form(select('flag_type','Kind *',KINDS,'')+`<label class="full">What needs doing? *<textarea name="description" required minlength="3" maxlength="1000"></textarea></label>`,'Add'),
   f=>request({action:'flag_add',client_id:id,flag_type:f.get('flag_type'),description:f.get('description')}),()=>repaint(),{refreshWorkspace:false,successMessage:'Pending item added.'});
 }
 function resolve(flagId){
  modal('Resolve this item',form('<label class="full">How was it resolved? *<textarea name="note" required minlength="5" maxlength="1000"></textarea></label>','Resolve'),
   f=>request({action:'flag_resolve',flag_id:flagId,resolution_note:f.get('note')}),()=>repaint(),{refreshWorkspace:false,successMessage:'Resolved.'});
 }
 function bulk(){
  modal('Pending items by PIN list',form(select('flag_type','Kind *',KINDS.filter(k=>k[0]!=='PENDING_COMPLIANCE_CONFIRMATION'),'')+`<label class="full">What needs doing? *<textarea name="description" required minlength="3" maxlength="1000"></textarea></label><label class="full">KRA PINs, one per line *<textarea name="pins" required rows="8"></textarea></label><p class="info full">Each client gets one open item. A client that already has the same open item is skipped. PINs that are not on a client you can see are listed afterwards.</p>`,'Add'),
   f=>request({action:'flag_add_many',flag_type:f.get('flag_type'),description:f.get('description'),pins:f.get('pins')}),r=>{const bits=[`${r?.added??0} added`,`${r?.already_open??0} already open`];if(r?.not_found?.length)bits.push(`not found: ${r.not_found.join(', ')}`);if(r?.not_pins?.length)bits.push(`not a KRA PIN: ${r.not_pins.join(', ')}`);notice(bits.join(' · '));},{refreshWorkspace:false});
 }

 // Bulk Import Setup Data (30 Nov 2026): upload stages rows only; "Bulk Confirm Year Ends" is the Manager's confirmation.
 let pendingSetupFile=null;
 const rowList=(items,cols)=>items.length?`<div class="scroll"><table><thead><tr>${cols.map(c=>`<th>${esc(c[0])}</th>`).join('')}</tr></thead><tbody>${items.map(r=>`<tr>${cols.map(c=>`<td>${esc(c[1](r)??'')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:'';
 function importSetup(){
  modal('Bulk Import Setup Data',form('<p class="info full">Excel columns: Client Name, KRA PIN, Activity Code, Year End Month, Confirmation Source (BRS, KRA or Client). The upload checks the file and stages the rows. Nothing is approved until a Manager confirms.</p>'+field('file','Workbook (.xlsx) *','','file','required accept=".xlsx"'),'Check and preview'),
   async f=>{const file=f.get('file');if(!file||!file.name)throw Error('Choose the workbook.');pendingSetupFile=file;const up=new FormData();up.set('file',file);up.set('mode','preview');return await request(up,{file:true,uploadKind:'setup_import'});},
   out=>{
    if(out?.status==='VALIDATION_FAILED'){setTimeout(()=>modal('Nothing was staged',`<p class="missing">${esc(out.message)}</p>`+rowList(out.errors,[['Row',r=>r.row],['Column',r=>r.column||''],['Problem',r=>r.issue]])),20);return;}
    setTimeout(()=>modal('Preview: nothing saved yet',`<p class="info">${esc(out.message)}</p>`+rowList(out.notices||[],[['Row',r=>r.row],['Note',r=>r.issue]])+rowList(out.clients||[],[['Row',r=>r.row],['Client',r=>r.client],['Activity',r=>r.activity_code||''],['Year end',r=>r.year_end_month||''],['Source',r=>r.source||'']])+'<div class="actions"><button type="button" data-setup-stage>Stage for Manager confirmation</button></div>'),20);
   },{refreshWorkspace:false,successMessage:'Workbook checked. See the preview.'});
 }
 async function stageSetup(btn){
  if(!pendingSetupFile)return;btn.disabled=true;
  try{const up=new FormData();up.set('file',pendingSetupFile);up.set('mode','load');const out=await request(up,{file:true,uploadKind:'setup_import'});pendingSetupFile=null;modal('Staged',`<p class="info">${esc(out.message)}</p>`);}
  catch(err){btn.disabled=false;notice(err.message,true);}
 }
 async function confirmList(){
  const out=await request({action:'setup_import_list'});
  const rows=(out.batches||[]).map(b=>`<tr><td>${esc(b.batch_ref)}</td><td>${esc(b.file_name)}</td><td>${esc(b.uploaded_by_name)}</td><td>${esc(b.pending)} pending · ${esc(b.confirmed)} confirmed · ${esc(b.skipped)} skipped</td><td>${b.pending?`<button type="button" data-setup-confirm="${esc(b.batch_id)}">Bulk Confirm Year Ends</button>`:''}</td></tr>`).join('');
  modal('Bulk Confirm Year Ends',`<p class="info">A different Manager or Partner from the uploader confirms. Each year end is recorded with the source named in the file and the batch and row as its reference, and the activity is added from its code.</p>${rows?`<div class="scroll"><table><thead><tr><th>Batch</th><th>File</th><th>Uploaded by</th><th>Rows</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="info">No imports yet.</p>'}`);
 }
 async function confirmBatch(btn){
  btn.disabled=true;
  try{const r=await request({action:'setup_import_confirm',batch_id:btn.dataset.setupConfirm});modal('Confirmed',`<p class="info">${esc(r.message)}</p>`+rowList(r.skipped||[],[['Row',x=>x.row],['Client',x=>x.client],['Skipped because',x=>x.reason]]));}
  catch(err){btn.disabled=false;notice(err.message,true);}
 }

 // Engagement letters held in the physical file, recorded by reference (29 Nov 2026).
 function letterRecord(){
  modal('Record engagement letters by reference',form('<p class="info full">One letter per line: KRA PIN, letter reference, signed date (YYYY-MM-DD), expiry date (optional), where it is kept (optional). A letter in the physical file needs no PDF. A different Manager or Partner confirms it afterwards.</p><label class="full">Letters *<textarea name="lines" rows="8" required placeholder="P000000001A, EL-2026-001, 2026-01-15, , Cabinet 2 shelf 3"></textarea></label>','Record'),
   async f=>await request({action:'letter_ref_record',lines:f.get('lines')}),
   out=>{setTimeout(()=>modal(out?.status==='VALIDATION_FAILED'?'Nothing was recorded':'Recorded',`<p class="${out?.status==='VALIDATION_FAILED'?'missing':'info'}">${esc(out.message)}</p>`+(out.errors?rowList(out.errors,[['Line',r=>r.line],['Problem',r=>r.issue]]):'')),20);},{refreshWorkspace:false,successMessage:'Checked.'});
 }
 async function letterConfirmList(){
  const out=await request({action:'letter_ref_list'});
  const rows=(out.rows||[]).map(r=>`<tr><td>${esc(r.company_name)}</td><td>${esc(r.reference)}</td><td>${esc(r.signed_on?String(r.signed_on).slice(0,10):'')}</td><td>${esc(r.physical_location||'')}</td><td>${esc(r.recorded_by_name||'')}</td><td>${r.confirmed_at?'Confirmed by '+esc(r.confirmed_by_name||''):'Pending'}</td></tr>`).join('');
  modal('Engagement letters on file',`<p class="info">${esc(out.pending)} pending · ${esc(out.confirmed)} confirmed. Confirm only letters you have sighted or that you accept on the recorder’s word; a Manager other than the recorder confirms.</p>${rows?`<div class="scroll"><table><thead><tr><th>Client</th><th>Reference</th><th>Signed</th><th>Kept at</th><th>Recorded by</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="info">No letters recorded yet.</p>'}${out.pending?'<div class="actions"><button type="button" data-letter-confirm-all>Confirm all pending letters</button></div>':''}`);
 }
 async function letterConfirmAll(btn){
  btn.disabled=true;
  try{const r=await request({action:'letter_ref_confirm'});modal('Confirmed',`<p class="info">${esc(r.message)}</p>`);}catch(err){btn.disabled=false;notice(err.message,true);}
 }
 async function handle(a,id){
  if(a==='bulk')return bulk();
  if(a==='year_end')return yearEnd(id);
  if(a==='flag')return addFlag(id);
  if(a==='resolve')return resolve(id);
 }
 if(typeof document!=='undefined')document.addEventListener('click',async e=>{if(e.target.closest?.('[data-letter-record]')){e.preventDefault();letterRecord();return;}if(e.target.closest?.('[data-letter-list]')){e.preventDefault();try{await letterConfirmList();}catch(err){notice(err.message,true);}return;}{const lb=e.target.closest?.('[data-letter-confirm-all]');if(lb){e.preventDefault();await letterConfirmAll(lb);return;}}if(e.target.closest?.('[data-setup-import]')){e.preventDefault();importSetup();return;}if(e.target.closest?.('[data-setup-confirm-list]')){e.preventDefault();try{await confirmList();}catch(err){notice(err.message,true);}return;}{const sb=e.target.closest?.('[data-setup-stage]');if(sb){e.preventDefault();await stageSetup(sb);return;}const cb=e.target.closest?.('[data-setup-confirm]');if(cb){e.preventDefault();await confirmBatch(cb);return;}}if(e.target.closest?.('[data-glance-bulk]')){e.preventDefault();try{bulk();}catch(err){notice(err.message,true);}return;}const b=e.target.closest?.('[data-glance]');if(!b)return;e.preventDefault();try{await handle(b.dataset.glance,b.dataset.id);}catch(err){notice(err.message,true);}});
 return {paint,handle,html,fillAddress};
}
