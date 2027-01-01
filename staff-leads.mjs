import {createListKit} from './staff-list-controls.mjs?v=1';
import {siblingTabs,listFrame} from './staff-section-front.mjs?v=20261229-refs&tp=1';
export function createLeadsUI(ctx){
 const {esc,field,select,form,modal,notice,badge,shortDate,firmName,clientName}=ctx;
 const d=()=>ctx.data(),modern=()=>typeof ctx.readPage==='function'&&Array.isArray(d()?.workspace_sections),stages=['New Lead','Contacted','Scoping & KYC','Proposal Sent','Negotiation','Accepted','Lost','Converted'];
 const life=new AbortController();
 let page=0,query='',look={view:'all',sort:'newest',size:25},snapshot=null,firmId=null,cached=null,pending=null,searchTimer;
 const request=async (payload,options)=>{const result=await ctx.request(payload,options);if(['lead_save','lead_archive','lead_convert','lead_promotion_confirm'].includes(payload?.action)){cached=null;pending=null;}return result;};
 const currentKey=()=>JSON.stringify([page,stage,query,firmId,look]);
 const list=()=>modern()?(cached?.snapshot===d()&&cached.key===currentKey()?cached.rows||[]:[]):d().suite.leads||[];
 function resetPage(){page=0;cached=null;pending=null;}
 function renderPage(){
  const input=document.activeElement?.id==='leadSearch'?document.activeElement:null,selection=input?[input.selectionStart,input.selectionEnd]:null;
  ctx.render();
  if(selection){const next=document.getElementById('leadSearch');next?.focus({preventScroll:true});next?.setSelectionRange(...selection);}
 }
 function queuePage(){
  if(!modern()||ctx.view?.()!=='leads')return;
  if(snapshot!==d()||firmId!==(ctx.firm()||null)){snapshot=d();firmId=ctx.firm()||null;resetPage();}
  const key=currentKey(),before=snapshot;
  if(cached?.key===key&&(cached.error||Date.now()-cached.at<60000)||pending?.key===key)return;
  const entry={key,snapshot:before};pending=entry;
  void ctx.readPage({page,stage,query,firmId,look}).then(result=>{
   if(pending!==entry||d()!==before||ctx.view?.()!=='leads'||key!==currentKey())return;
   if(page>0&&result.rows.length===0&&result.total<=page*look.size){page=Math.max(0,Math.ceil(result.total/look.size)-1);cached=null;return;}
   cached={...result,key,snapshot:before,at:Date.now()};
  }).catch(error=>{
   if(pending===entry&&d()===before&&ctx.view?.() ==='leads')cached={key,snapshot:before,error:error.message||'The leads could not load.'};
  }).finally(()=>{
   if(pending===entry){pending=null;if(d()===before&&ctx.view?.()==='leads')renderPage();}
  });
 }
 const btn=(a,l,id='')=>`<button type="button" data-lead="${a}" data-id="${esc(id)}">${esc(l)}</button>`;
 const kit=createListKit({list:'leads',signal:life.signal,esc,person:()=>d().me.staff_id,modal,form,notice,get:()=>({...look,stage}),set:({stage:next,...change})=>{if(next&&['Inbox','All',...stages.slice(1),'Archived'].includes(next))stage=next;look={...look,...change};resetPage();ctx.render();},move:to=>{page=Math.floor(to/look.size);cached=null;pending=null;ctx.render();},exportFile:()=>ctx.exportPage({stage,query,firmId,look})});
 const stageLabel=s=>({Inbox:'New leads',Converted:'Client linked'})[s]||s;
 let stage='Inbox';
 function sourceLabel(x){
  if(!x.public_source_url)return '';
  const label=esc(x.public_source_reference);
  let link=label;
  try{
   const url=new URL(x.public_source_url);
   if(url.protocol==='https:'&&!url.username&&!url.password)link=`<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  }catch{/* The stored reference is still shown. */}
  return `<small>${link} · ${shortDate(x.public_source_seen_on)}</small>`;
 }
 const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'].map((m,i)=>[String(i+1),m]),CODES=[['AGR','AGR · Agriculture'],['CON','CON · Construction'],['EDU','EDU · Education'],['HLT','HLT · Healthcare'],['HSP','HSP · Hospitality'],['MFG','MFG · Manufacturing'],['PET','PET · Petroleum & LPG'],['PRF','PRF · Professional'],['RNT','RNT · Rental'],['RTL','RTL · Retail'],['SRV','SRV · Services'],['WHL','WHL · Wholesale']],FREQ=[['MONTHLY','Monthly'],['QUARTERLY','Quarterly'],['ANNUAL','Annual']];
 function render(){const paged=modern();if(paged)queuePage();const scoped=list().filter(x=>!ctx.firm()||x.firm_id===ctx.firm()),match=(x,s)=>s==='Archived'?!!x.archived_at:!x.archived_at&&(s==='All'||x.stage===(s==='Inbox'?'New Lead':s)),rows=paged?scoped:scoped.filter(x=>match(x,stage));
  const ready=paged&&cached?.key===currentKey()&&!cached.error,counts=ready?cached.counts:null;
  const pager=ready?`<div id="leadPageSummary" role="status">${kit.pages({offset:page*look.size,total:cached.total,shown:rows.length})}</div>`:paged?(cached?.key===currentKey()&&cached.error?`<p role="alert">${esc(cached.error)}</p>${btn('retry','Retry lead page')}`:'<p role="status">Loading leads…</p>'):'';
  return `<section class="card">${listFrame('leads',stage,{title:'Leads & Pipeline',esc,primary:{label:'+ New lead',data:{'data-lead':'new'}},moreHtml:btn('public','+ Public source')})}
   <div class="actions subnav">${siblingTabs('leads',stage,['Inbox','All',...stages.slice(1),'Archived']).map(s=>`<button data-lead="filter" data-id="${esc(s)}" aria-pressed="${s===stage}" class="${s===stage?'primary':''}">${esc(stageLabel(s))} (${paged?(counts?counts[s]||0:'…'):scoped.filter(x=>match(x,s)).length})</button>`).join('')}</div>
   <input id="${paged?'leadSearch':'search'}" class="search" aria-label="Search leads" placeholder="Search company, contact, source or PIN" value="${paged?esc(query):''}">${paged?kit.views(ready?cached.views:null)+kit.tools():''}
   <div class="scroll"><table data-views="Stage / qualification"><thead><tr><th>Company / contact</th><th>Firm / service</th><th>Source</th><th>Stage / qualification</th><th>Follow-up</th><th>Action</th></tr></thead><tbody>
   ${rows.map(x=>`<tr data-search="${esc([x.company_name,x.contact_name,x.kra_pin,x.public_source_reference,x.public_source_url].join(' ').toLowerCase())}">
     <td><b>${esc(x.company_name)}</b><small>${esc(x.contact_name||'Contact missing')} · ${esc(x.email||x.phone||'Contact details missing')}</small>${x.potential_pie?'<span class="missing">Potential PIE — assess during KYC</span>':''}</td>
     <td>${esc(firmName(x.firm_id))}<small>${esc(d().services.find(s=>s.service_code===x.service_code)?.service_name||x.service_code)}</small></td>
     <td>${esc(x.lead_source)}${sourceLabel(x)}</td>
     <td>${badge(x.archived_at?'Archived':stageLabel(x.stage))} ${badge(x.temperature)}
      ${!x.client_id&&x.public_source_url?badge(x.intake?.brs_verification?'BRS verified':'BRS pending'):''}
      ${!x.client_id&&x.intake?.court_review?badge(x.intake.court_review.reviewed_by?'Court matter cleared':'Partner review pending'):''}</td><td>${shortDate(x.followup_date)}${x.followup_date&&x.followup_date.slice(0,10)<=ctx.today()&&!['Lost','Converted'].includes(x.stage)?'<span class="missing">Follow-up due</span>':''}</td>
     <td>${btn('docs','Documents',x.lead_id)}${ctx.canLog?.()?`<button type="button" data-suite="plg-lead" data-id="${esc(x.lead_id)}">Letters and calls</button>`:''}${x.client_id?`<small>Linked to ${esc(clientName(x.client_id))}</small>`+(ctx.canConvert?.()?btn('convert','Promotion preview',x.lead_id)+(!x.archived_at&&x.stage==='Converted'?btn('archive','Archive lead',x.lead_id):''):''):(ctx.canEdit?.()?btn('edit','Open / edit',x.lead_id):'')+(ctx.canConvert?.()?btn('convert','Promote to Client',x.lead_id):'')}</td>
    </tr>`).join('')}</tbody></table></div> ${pager}${!rows.length&&(!paged||ready)?'<p class="info">No leads in this view.</p>':''}</section>`;
 }
 function qualificationFields(x){
  if(!x.lead_id||x.client_id)return '';
  const intake=x.intake||{},brs=intake.brs_verification,court=intake.court_review;
  const registry=x.public_source_url?(brs?`<p class="info full">BRS verified · ${esc(brs.reference)} · ${shortDate(brs.verified_at)}</p>`:
   '<p class="info full">BRS pending. Use the official search to check the registered name, entity type and registration number.</p>')+
   (ctx.canConvert?.()?field('brs_reference','Official BRS search reference',brs?.reference,'text','maxlength="250"')+
    '<label class="full"><input type="checkbox" name="confirm_brs" value="yes"> Confirm the lead identity matches the official BRS search</label>':''):'';
  const canClear=court&&d().me?.category_code==='PARTNER'&&d().me.staff_id!==court.reported_by;
  return registry+field('court_reference','Court matter reference, if applicable',court?.reference,'text','maxlength="250"')+
   (court?`<p class="info full">${court.reviewed_by?`Court matter cleared · ${esc(court.review_reference)} · ${shortDate(court.reviewed_at)}`:'Partner review pending'}</p>`:'')+
   (canClear?field('court_review_reference','Partner clearance reference',court.review_reference,'text','maxlength="250"')+
    '<label class="full"><input type="checkbox" name="clear_court" value="yes"> Clear the recorded court matter for onboarding</label>':'');
 }
 function edit(x={},publicEntry=false){const request_id=crypto.randomUUID(),intake=x.intake||{},linked=!!x.client_id;modal(linked?'Edit intake checklist':x.lead_id?'Update lead':publicEntry?'New lead from a public source':'New lead',form(
  (linked?`<p class="full"><b>${esc(x.company_name)}</b></p>`:field('company_name','Company name *',x.company_name,'text','required maxlength="200"')+select('firm_id','Handling firm *',d().firms.map(f=>[f.firm_id,f.legal_name]),x.firm_id)+
  field('kra_pin','KRA PIN (if known)',x.kra_pin,'text','maxlength="11"')+field('contact_name','Contact person',x.contact_name)+field('email','Email',x.email,'email')+field('phone','Phone',x.phone)+
  select('primary_sector','Primary sector *',d().sectors.map(s=>s.name),x.primary_sector)+select('branch_location','Branch *',['Nairobi','Bungoma','Kisii','Other'],x.branch_location)+select('service_code','Initial service *',d().services.map(s=>[s.service_code,s.service_name]),x.service_code)+select('lead_source','Lead source *',['Referral','Website','Networking','Existing Client (Cross-sell)','Tender','Other'],x.lead_source||(publicEntry?'Website':'Referral'))+
  (publicEntry||x.public_source_url?field('public_source_url','Public source URL',x.public_source_url,'url','required maxlength="1000"')+field('public_source_reference','Public item reference',x.public_source_reference,'text','required maxlength="200"')+field('public_source_seen_on','Date found',x.public_source_seen_on||ctx.today(),'date','required'):'')+
  select('temperature','Qualification',['Cold','Warm','Hot'],x.temperature||'Cold')+(!x.lead_id&&publicEntry?'':select('stage','Pipeline stage',stages.filter(s=>s!=='Converted'),x.stage||'New Lead'))+field('followup_date','Follow-up date',x.followup_date?.slice(0,10),'date'))+
  select('expected_year_end','Expected year end (month)',MONTHS,x.expected_year_end?String(x.expected_year_end):'','Not known yet')+field('year_end_day','Expected year-end day',intake.year_end_day,'number','min="1" max="31" step="1"')+field('entity_type','Entity type',x.entity_type,'text',linked&&intake.brs_verification?'readonly':'')+field('registration_number','Registration number',x.registration_number,'text',linked&&intake.brs_verification?'readonly':'')+select('activity_code','Activity code',CODES,x.activity_code||'','Not known yet')+
  qualificationFields(x)+
  field('secondary_activity','Secondary activity',intake.secondary_activity)+field('ownership_reference','Ownership file reference',intake.ownership_reference)+field('tax_obligations','Reported tax obligations',intake.tax_obligations)+
  field('kyc_references','Restricted KYC file references',intake.kyc_references)+field('aml_reference','POCAMLA review reference',intake.aml_reference)+
  `<label class="full">Directors (one per line)<textarea name="directors" maxlength="3200">${esc((x.directors||[]).join('\n'))}</textarea></label><label class="full">Engagement scope<textarea name="engagement_scope" maxlength="8000">${esc(x.engagement_scope||'')}</textarea></label>`+
  field('proposed_fee','Proposed fee',x.proposed_fee,'number','min="0" step="0.01"')+select('fee_frequency','Fee frequency',FREQ,x.fee_frequency||'','Not set')+
  (linked?'':`<label class="full">Scoping / activity notes<textarea name="notes" maxlength="8000">${esc(x.notes||'')}</textarea></label>`)),f=>request({action:'lead_save',...Object.fromEntries(f),lead_id:x.lead_id,revision:x.revision,request_id}));
  if(linked)return;
  const formEl=document.querySelector('#editorBody form');for(const key of ['firm_id','primary_sector','branch_location','service_code'])formEl.elements[key].required=true;
  if(x.lead_id){formEl.elements.firm_id.disabled=true;const h=document.createElement('input');h.type='hidden';h.name='firm_id';h.value=x.firm_id;formEl.append(h);}
 }
 const checkTable=rows=>`<div class="scroll full"><table><thead><tr><th>Checklist item</th><th>Details on file</th><th>Reference</th></tr></thead><tbody>${rows.map(r=>`<tr><th>${esc(r.label)}</th><td>${esc(r.value||'Still needed')}</td><td>${esc(r.reference||'')}</td></tr>`).join('')}</tbody></table></div>`;
 const setupLink=id=>`<button type="button" data-client-open="${esc(id)}" data-client-tab="setup">Open Client Set-up</button>`;
 async function preview(x,pid){
  const input={lead_id:x.lead_id,revision:x.revision,project_id:pid};
  const r=await request({action:'lead_promotion_preview',...input});
  const heading=`<p class="full"><b>${esc(x.company_name)}</b> · ${esc(firmName(x.firm_id))}</p>`;
  if(r.handoff){
   modal('Intake handoff confirmed',heading+`<p>Reference ${esc(r.handoff.handoff_id)}</p><button type="button" data-lead-intake-project="${esc(r.handoff.project_id)}">View confirmed handoff</button>`);
   return;
  }
  if(!x.client_id){
   const holds=r.checks.filter(c=>c.pending&&!c.ok);
   if(holds.length){
    modal('Promotion preview',heading+checkTable(r.rows)+`<ul class="full">${holds.map(c=>`<li>${esc(c.pending)}</li>`).join('')}</ul>`+btn('edit','Open / edit',x.lead_id));
    return;
   }
   modal('Promotion preview',form(heading+checkTable(r.rows)+select('client_id','Link an existing client',d().clients.map(c=>[c.client_id,c.company_name]),'','Create new client profile')+
    '<p class="info full">Prepare the client profile and create the service draft. Then complete client acceptance and record the signed letter. Any documents on the lead are copied to the client’s Permanent File; the lead keeps its originals.</p>','Prepare or link profile'),
   f=>request({action:'lead_convert',...input,client_id:f.get('client_id')}),saved=>{stage='Converted';if(saved?.message)setTimeout(()=>notice(saved.message),0);ctx.render();});
   return;
  }
  const options=r.projects.map(p=>[p.project_id,p.project_name]);
  const chooser=options.length?select('intake_project','Draft project',options,pid||'','Choose the draft'):'';
  const status=`<ul class="full">${r.checks.map(c=>`<li>${esc(c.label)} · ${c.ok?'Ready':'Pending'}</li>`).join('')}</ul>`;
  const canConfirm=r.checks.every(c=>c.ok);
  const draft=options.length?'':`<button type="button" data-v6="project" data-intake-client="${esc(x.client_id)}" data-intake-firm="${esc(x.firm_id)}" data-intake-service="${esc(x.service_code)}">Prepare draft project</button>`;
  const subject=heading+setupLink(x.client_id)+btn('edit','Edit intake checklist',x.lead_id)+draft+chooser+status+
   (r.schedule?`<p class="full">Service dates ${esc(r.schedule.starts_on)} to ${esc(r.schedule.ends_on||'Pending')}</p>`:'');
  const refs=r.rows.filter(row=>row.value).map(row=>field('ref_'+row.key,'Evidence ref for '+row.label,row.reference||'','text',
   `maxlength="250"${row.key==='scope'?' required':''}${row.reference?' readonly':''}`)).join('');
  modal('Promotion preview',canConfirm?form(subject+checkTable(r.rows)+
   '<p class="info full">Enter a reference for each detail you are confirming. These details will be visible on the client and project and can support their existing setup reviews.</p>'+
   select('letter_id','Confirmed signed letter',r.letters.map(l=>[l.id,l.kind+' · '+l.label]),'','Choose a signed letter')+refs+
   '<label class="full"><input type="checkbox" name="letter_covers_scope" required> I checked that the signed letter covers this service, scope and the dates shown.</label>','Confirm handoff'):
   subject+checkTable(r.rows),canConfirm?f=>{
    const references=Object.fromEntries(r.rows.filter(row=>String(f.get('ref_'+row.key)||'').trim()).map(row=>[row.key,f.get('ref_'+row.key)]));
    return request({action:'lead_promotion_confirm',...input,preview_token:r.preview_token,letter_id:f.get('letter_id'),letter_covers_scope:f.has('letter_covers_scope'),references});
   }:null,saved=>notice('Intake handoff saved · '+saved.handoff.handoff_id));
  const box=document.querySelector('#editorBody [name="intake_project"]');
  if(box)box.onchange=()=>preview(x,box.value||undefined).catch(e=>notice(e.message,true));
 }
 async function openIntake(input){
  const r=await request({action:'lead_intake_read',...input});
  const pending=r.leads.filter(x=>!r.handoffs.some(h=>h.lead_id===x.lead_id));
  const confirmed=r.handoffs.map(h=>{
   const selected=new Set(h.confirmed_details.rows.map(row=>row.key));
   const remaining=(r.leads.find(x=>x.lead_id===h.lead_id)?.rows||[]).filter(row=>!selected.has(row.key));
   return `<h3>${esc(h.project_name)}</h3><p>Handoff ${esc(h.handoff_id)} · ${esc(h.confirmed_details.letter_reference)} · ${esc(h.confirmed_details.starts_on)} to ${esc(h.confirmed_details.ends_on)}</p>${checkTable(h.confirmed_details.rows)}${remaining.length?'<h4>Still to confirm</h4>'+checkTable(remaining):''}`;
  }).join('');
  modal('Intake checklist',confirmed+pending.map(x=>`<h3>${esc(x.company_name)} · Awaiting handoff</h3>${checkTable(x.rows)}${ctx.canConvert?.()?btn('edit','Edit intake checklist',x.lead_id)+btn('convert','Promotion preview',x.lead_id):''}`).join('')+(!r.leads.length&&!r.handoffs.length?'<p>No intake handoff is linked to this record.</p>':''));
 }
 const fileSize=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB';
 // Lead documents: attach-only copies of identity documents. They are copied, never moved, into the client's Permanent File on conversion.
 async function documents(x){
  const r=await request({action:'lead_documents_read',lead_id:x.lead_id});
  const linked=!!x.client_id,canChange=!linked&&ctx.canEdit?.();
  const current=r.documents.filter(doc=>!doc.removed_at),removed=r.documents.filter(doc=>doc.removed_at);
  const row=doc=>`<tr><td><b>${esc(doc.document_type)}</b>${doc.description?`<small>${esc(doc.description)}</small>`:''}</td><td>${esc(doc.file_name)}<small>${fileSize(Number(doc.file_size_bytes))}</small></td>
   <td>${esc(doc.uploaded_by_name||'')}<small>${shortDate(doc.uploaded_at)}</small></td>
   <td>${doc.removed_at?`Removed ${shortDate(doc.removed_at)}<small>${esc(doc.remove_reason)}</small>`:doc.copies?'Copied to the client file':linked?'Not copied':'On the lead'}</td>
   <td><button type="button" data-lead-doc-download="${esc(doc.lead_document_id)}" data-name="${esc(doc.file_name)}">Download</button>${canChange&&!doc.removed_at?`<button type="button" data-lead-doc-remove="${esc(doc.lead_document_id)}" data-lead-id="${esc(x.lead_id)}">Remove</button>`:''}</td></tr>`;
  const table=rows=>`<div class="scroll full"><table><thead><tr><th>Document</th><th>File</th><th>Added by</th><th>Status</th><th>Action</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>`;
  const heading=`<p class="full"><b>${esc(x.company_name)}</b> · ${esc(firmName(x.firm_id))}</p>`+
   `<p class="info full">Attach PDF, PNG or JPEG copies only. Nothing is read from the file: type the details on the lead yourself. ${linked?'This lead is linked to a client, so its documents were copied to the client’s Permanent File and stay here unchanged.':'When the lead is linked to a client, each document is copied to the client’s Permanent File and the lead keeps its original.'}</p>`+
   (current.length?table(current):'<p class="full">No documents on this lead yet.</p>')+(removed.length?'<h4 class="full">Removed</h4>'+table(removed):'');
  if(!canChange){modal('Lead documents',heading);return;}
  modal('Lead documents',form(heading+select('document_type','Document *',r.types,'','Choose the document')+field('description','Description (required for Other)','','text','maxlength="200"')+
   field('file','File (PDF, PNG or JPEG, up to 10 MB) *','','file','required accept=".pdf,.png,.jpg,.jpeg"'),'Attach document'),f=>{
    if(!f.get('file')?.name)throw Error('Choose the document to attach.');
    if(!f.get('document_type'))throw Error('Choose which document this is.');
    f.set('lead_id',x.lead_id);
    return request(f,{file:true,uploadKind:'lead_document'});
   },saved=>{notice(saved.already_uploaded?'This file is already on the lead.':'Document attached to the lead.');return documents(x);},{refreshWorkspace:false,successMessage:'Document attached.'});
 }
 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-lead],[data-lead-intake-client],[data-lead-intake-project],[data-lead-doc-download],[data-lead-doc-remove]');
  if(!b)return;
  try{
   if(b.dataset.leadDocDownload){
    b.disabled=true;
    try{const blob=await request({action:'lead_document_download',lead_document_id:b.dataset.leadDocDownload},{blob:true}),u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=b.dataset.name||'lead-document';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
    finally{b.disabled=false;}
    return;
   }
   if(b.dataset.leadDocRemove){
    const reason=prompt('Why is this document being removed? (at least 5 characters)');
    if(reason===null)return;
    await request({action:'lead_document_remove',lead_document_id:b.dataset.leadDocRemove,reason});
    const lead=list().find(x=>x.lead_id===b.dataset.leadId);
    notice('Document removed from the lead.');
    if(lead)await documents(lead);
    return;
   }
   if(b.dataset.leadIntakeClient)return await openIntake({client_id:b.dataset.leadIntakeClient});
   if(b.dataset.leadIntakeProject)return await openIntake({project_id:b.dataset.leadIntakeProject});
   if(b.dataset.lead==='filter'){stage=b.dataset.id;resetPage();ctx.render();return;}
   if(b.dataset.lead==='retry'){cached=null;pending=null;ctx.render();return;}
   if(b.dataset.lead==='new'||b.dataset.lead==='public')return edit({},b.dataset.lead==='public');
   const x=list().find(x=>x.lead_id===b.dataset.id);if(!x)throw Error('Refresh the lead list before continuing.');
   if(b.dataset.lead==='edit')edit(x);
   if(b.dataset.lead==='docs')await documents(x);
   if(b.dataset.lead==='convert')await preview(x);
   if(b.dataset.lead==='archive'){
    modal('Archive linked lead',form(
     `<p class="full"><b>${esc(x.company_name)}</b></p><p class="full">Move this lead to Archived. The linked client, project and handoff keep their current records.</p>`,
     'Archive lead'),async()=>{
      await request({action:'lead_archive',lead_id:x.lead_id});
      stage='Archived';
     });
   }
  }catch(err){notice(err.message,true);}
 },{signal:life.signal});
 document.addEventListener('input',event=>{
  if(event.target?.id!=='leadSearch'||!modern())return;
  const next=event.target.value.trim().slice(0,150);clearTimeout(searchTimer);
  searchTimer=setTimeout(()=>{if(ctx.view?.()!=='leads'||next===query)return;query=next;resetPage();renderPage();},350);
 },{signal:life.signal});
 return {render,stage:()=>stage,setStage(next){if(next===stage||!['Inbox','All',...stages.slice(1),'Archived'].includes(next))return;stage=next;query='';resetPage();},reset(){life.abort();clearTimeout(searchTimer);snapshot=null;cached=null;pending=null;query='';page=0;}};
}
