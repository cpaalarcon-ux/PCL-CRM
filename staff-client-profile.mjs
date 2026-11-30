// Client profile tabs reuse scoped workspace records. Credential details are fetched only when KRA access opens.
import {workspaceHeader} from './staff-workspace-header.mjs?v=20261119-nav-v1';
import {docRequestShell} from './staff-doc-requests.mjs?v=20261109-dr-v1';
import {lifecycleBar,routingCard,lifecycleBadge,commAccessCard,commExternalAllowed} from './staff-client-lifecycle.mjs?v=20261109-ptm-v1&rev=20261119-nav&status=20261127-v1';
import {clientSpine,spineHtml} from './staff-setup-spine.mjs?v=20261118-ready-v1';
import {gatesHtml} from './staff-work-ready.mjs?v=20261118-ready-v1';
export const PROFILE_TABS=[['overview','Overview'],['glance','At a glance'],['contacts','Contacts'],['projects','Projects & Tasks'],['setup','Set-up'],['documents','Documents / KYC'],['activity','Communication & Activity'],['tax','Tax & returns'],['aml','AML scope'],['understanding','Understanding the client']];

export function clientProfile(ctx){
 const {data:d,clientId,tab='overview',esc,shortDate,badge,staffName,structureLabel,progress,status,step,leader,wr,requireChart}=ctx;
 const c=d.clients.find(x=>x.client_id===clientId);
 const back='<button type="button" data-view="clients">Back to clients</button>';
 if(!c)return `<section class="card"><h2>Client unavailable</h2><p>This client is not available in your current workspace. Refresh, or ask your Manager to check your assignment.</p>${back}</section>`;
 const id=esc(c.client_id),suite=d.suite||{},seen=!!c.details_visible;
 // Build 2848: the Set-up tab is for Managers and Partners (it holds the set-up screens that used to sit behind a card menu item).
 const shown=PROFILE_TABS.filter(([k])=>(k!=='setup'||leader)&&(!['aml','understanding'].includes(k)||!['INTERN','ADMIN'].includes(ctx.category||'')));
 if(d.client_vault_access?.includes(clientId))shown.splice(shown.findIndex(([k])=>k==='tax')+1,0,['credentials','KRA access']);
 const cur=shown.some(([k])=>k===tab)?tab:'overview';
 const host=name=>`<div id="clientTabHost" class="section-space" data-tab="${name}" data-id="${id}"><p class="muted">Loading…</p></div>`;
 const btn=(attrs,label,cls='')=>`<button type="button" class="${cls}" ${attrs}>${esc(label)}</button>`;
 const projects=d.projects.filter(p=>p.client_id===c.client_id),pids=new Set(projects.map(p=>p.project_id));
 const open=t=>!['Completed','Cancelled'].includes(t.status),tasks=d.tasks.filter(t=>pids.has(t.project_id));
 const contacts=(suite.contacts||[]).filter(x=>x.client_id===c.client_id);
 const table=(heads,rows,empty)=>rows.length?`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`:`<p class="empty">${esc(empty)}</p>`;
 const pane={
  overview:()=>{
   const fields=[['KRA PIN',c.kra_pin],['Sector',c.primary_sector],['Branch',c.branch_location],['Legal structure',structureLabel?structureLabel(c,esc).replace(/<[^>]*>/g,''):c.legal_structure],['Accounting family',c.legal_entity_type],['Financial year-end',c.year_end_month&&c.year_end_day?`${String(c.year_end_day).padStart(2,'0')}/${String(c.year_end_month).padStart(2,'0')}`:''],['Incorporation date',c.incorporation_date],['Entity evidence',c.entity_evidence],['Client owner',c.owner_staff_id?staffName(c.owner_staff_id):'']];
   const pills=leader&&progress?`${wr?gatesHtml(wr,{esc,requireChart}):''}${spineHtml(clientSpine(progress),{esc})}${step?`<p><b>Next step:</b> ${esc(step.title)}${step.detail?` · ${esc(step.detail)}`:''}</p>`:''}`:'';
   return `${pills}${seen?`<div class="scroll"><table><tbody>${fields.map(([l,v])=>`<tr><th>${esc(l)}</th><td>${esc(v||'Not recorded')}</td></tr>`).join('')}</tbody></table></div>`:'<p class="info">Client details open once work for this client is allocated to you.</p>'}${leader?`<div class="actions section-space">${btn(`data-client="${id}"`,'Edit client details')}${btn(`data-setup-guide="${id}"`,'Continue set-up','primary')}${btn(`data-client-accounts="${id}"`,'Client accounts')}</div>`:''}`;
  },
  contacts:()=>`${table(['Name','Position','Role','Email','Phone'],contacts.map(x=>`<tr><td>${esc(x.full_name)}</td><td>${esc(x.job_title||'')}</td><td>${esc(x.role_in_decision||'')}</td><td>${esc(x.email_address||'')}</td><td>${esc(x.phone_number||'')}</td></tr>`),'No contacts recorded yet.')}${leader?`<div class="actions section-space">${btn(`data-suite="compliance" data-id="${id}"`,'Add or edit contacts','primary')}</div>`:''}<div class="section-space">${seen?routingCard(c,suite.contacts||[],leader,esc):''}</div>`,
  projects:()=>`${projects.length?'<div class="client-project-list">'+projects.map(p=>{const mine=tasks.filter(t=>t.project_id===p.project_id),o=mine.filter(open);return `<div class="task"><div><b>${esc(p.project_name)}</b><small>${esc(p.status||'')} · ${o.length} open of ${mine.length} tasks</small></div>${btn(`data-open-project="${esc(p.project_id)}"`,'Open project')}</div>`;}).join('')+'</div>':'<p class="empty">No project is linked to this client yet.</p>'}${tasks.filter(open).length?`<h3>Open tasks</h3>${table(['Task','Status','Due','Assigned to'],tasks.filter(open).slice(0,25).map(t=>`<tr><td>${btn(`data-open-task="${esc(t.task_id)}"`,t.task_name,'link')}</td><td>${badge(t.status)}</td><td>${esc(t.due_at?shortDate(t.due_at):'—')}</td><td>${esc(staffName(t.assigned_to))}</td></tr>`),'')}`:''}`,
  documents:()=>{
   const comp=(suite.compliance||[]).find(x=>x.client_id===c.client_id);
   const evidence=(suite.kyc_evidence||[]).filter(x=>x.client_id===c.client_id);
   const files=d.documents.filter(x=>x.client_id===c.client_id&&!x.project_id&&!x.deleted_at&&!x.archived_at);
   const setupFiles=files.filter(x=>x.category==='Permanent File');
   const byId=new Map(setupFiles.map(x=>[x.document_id,x]));
   const rows=evidence.map(x=>{
    const digital=x.evidence_form==='upload',doc=byId.get(x.document_id);
    const how=digital?'Digital upload':x.evidence_form==='physical'?'Physical sighting':'Online check';
    const detail=digital?[doc?.doc_ref,doc?.file_name].filter(Boolean).join(' · '):x.evidence_form==='physical'?x.physical_location:x.online_reference;
    return `<tr><td>${esc(x.document_type||'')}</td><td>${esc(how)}</td><td>${esc(detail||'')}${doc?'<br>'+btn(`data-download="${esc(doc.document_id)}"`,'Download') :''}</td></tr>`;
   });
   const fileRows=docs=>docs.slice(0,50).map(f=>`<tr><td>${esc([f.doc_ref,f.file_name].filter(Boolean).join(' · '))}</td><td>${esc(f.category||'')}</td><td>${esc(f.uploaded_at?shortDate(f.uploaded_at):'')}</td><td>${btn(`data-download="${esc(f.document_id)}"`,'Download')}</td></tr>`);
   const other=files.filter(x=>x.category!=='Permanent File');
   return `<div class="section-head"><h3>Client setup documents</h3>${leader?btn(`data-suite="compliance" data-id="${id}"`,'Open KYC & evidence','primary'):''}</div>
    <p>${comp?.verified_at?`<span class="badge good">KYC verified</span> ${esc(shortDate(comp.verified_at))}`:'<span class="badge warn">KYC not verified</span>'}</p>
    ${table(['Requirement','Evidence','Reference or note'],rows,'No KYC evidence recorded yet.')}
    <h3>Permanent File uploads</h3>${table(['File','Category','Added','Action'],fileRows(setupFiles),'No Permanent File documents uploaded yet.')}
    ${other.length?`<details class="settings-fold section-space"><summary>Other client files</summary>${table(['File','Category','Added','Action'],fileRows(other),'')}</details>`:''}
    ${docRequestShell(c.client_id,d.me.category_code,esc)}`;
  },
  activity:()=>{
   const role=d.me.category_code,locked=!commExternalAllowed(role,c.comm_access_level),comms=(suite.communications||[]).filter(x=>x.client_id===c.client_id&&(!locked||x.channel==='Internal note')).map(x=>({at:x.communication_date,kind:x.channel,text:x.subject,note:x.channel==='Internal note'?'Internal':'Client communication'}));
   const kyc=(suite.kyc_changes||[]).filter(x=>x.client_id===c.client_id).map(x=>({at:x.recorded_at,kind:'KYC change',text:x.change_reason||'KYC record changed',note:'Internal'}));
   const items=[...comms,...kyc].sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,60);
   return `<div class="section-space">${commAccessCard(c,role,esc)}</div>`+(items.length?'<div class="client-activity-list">'+items.map(i=>`<div class="task"><div><b>${esc(i.kind)}</b> · ${esc(i.text)}<small>${esc(shortDate(i.at))} · ${esc(i.note)}</small></div></div>`).join('')+'</div>':'<p class="empty">No communication or changes recorded for this client yet.</p>');
  },
  credentials:()=>host('credentials'),
  aml:()=>host('aml'),
  glance:()=>host('glance'),
  understanding:()=>host('understanding'),
  setup:()=>`${leader?host('setup'):''}`,
  tax:()=>{
   const tps=(suite.tax_profiles||[]).filter(x=>x.client_id===c.client_id);
   return `${table(['Status','From','To','Entity','Regime'],tps.map(x=>`<tr><td>${badge(x.status)}</td><td>${esc(shortDate(x.effective_from))}</td><td>${esc(x.effective_to?shortDate(x.effective_to):'Open')}</td><td>${esc(x.entity_type||'')}</td><td>${esc(x.regime||'')}</td></tr>`),'No tax profile recorded yet.')}${leader?`<div class="actions section-space">${btn(`data-suite="tax-profile" data-id="${id}"`,'Open tax profile','primary')}${btn(`data-v3="returns" data-id="${id}"`,'Payroll returns')}${btn(`data-v3="exceptions" data-id="${id}"`,'Tax rule exceptions')}${btn(`data-suite="routing-map-open" data-id="${id}"`,'Routing map')}</div>`:''}<p class="muted">A tax profile says which returns apply. No tax rate is entered here; rates come from the dated rules register.</p>${leader?host('tax'):''}`;
  }
 }[cur]();
 const tabs=`<div class="tabs" role="tablist" aria-label="Client file sections">${shown.map(([k,l])=>`<button type="button" role="tab" id="cptab-${k}" aria-selected="${k===cur}" aria-controls="cppane" data-cprofile-tab="${k}" class="${k===cur?'on':''}">${esc(l)}</button>`).join('')}</div>`;
 return `<div class="workspace-breadcrumb" role="navigation" aria-label="Client breadcrumb"><a href="#view=clients" data-workspace-view="clients">Clients</a><span aria-hidden="true">/</span><span aria-current="page">${esc(c.company_name)}</span></div>
 ${workspaceHeader({client:c.company_name,status:status?.label||'',esc})}
 <section class="card client-profile" aria-labelledby="clientProfileTitle"><div class="section-head"><div><span class="eyebrow">CLIENT FILE</span><h2 id="clientProfileTitle" tabindex="-1">${esc(c.company_name)}</h2>${seen?`<p class="muted">${esc([c.kra_pin||'KRA PIN missing',structureLabel?structureLabel(c,esc).replace(/<[^>]*>/g,''):''].filter(Boolean).join(' · '))}</p>`:''}</div>${status?`<span class="badge ${esc(status.tone)}" data-client-status="${id}"${status.reasons?.length?` title="${esc(status.reasons.join('. '))}"`:''}>${esc(status.label)}</span>`:''}${lifecycleBadge(c,esc)}</div>${leader?lifecycleBar(c,ctx.category,esc,shortDate):''}${tabs}<div id="cppane" role="tabpanel" aria-labelledby="cptab-${cur}" class="section-space">${pane}</div></section>`;
}
