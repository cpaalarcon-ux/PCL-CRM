import {lettersCard} from './staff-letters-card.mjs';
// Client profile tabs reuse scoped workspace records. Credential details are fetched only when KRA access opens.
import {workspaceHeader} from './staff-workspace-header.mjs?v=20261119-nav-v1';
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
import {docRequestShell} from './staff-doc-requests.mjs?v=20261109-dr-v1';
import {lifecycleParts,routingCard,lifecycleBadge,commAccessCard,commExternalAllowed} from './staff-client-lifecycle.mjs?v=20261109-ptm-v1&rev=20261119-nav&status=20261127-v1';
import {clientSpine,spineHtml} from './staff-setup-spine.mjs?v=20261118-ready-v1';
import {gatesHtml} from './staff-work-ready.mjs?v=20261118-ready-v1';
// Navigation step 5 (11 Dec 2026): five tabs, in the order a client is taken on and served. Each tab holds one or more sections;
// the section keys are the old tab keys, so every existing "open the client file on X" link still lands in the right place.
export const PROFILE_TABS=[['overview','Overview'],['details','Client details'],['contacts','Contacts'],['documents','KYC documents'],['aml','AML scope'],['understanding','Understanding the client'],['setup','Client set-up'],['tax','Tax profile'],['projects','Projects & tasks'],['activity','Communications & changes']];
export const PROFILE_GROUPS=[['overview','Overview',['overview']],['details','Client details',['details']],['kyc','Know your client',['contacts','documents','aml','understanding']],['setup','Set-up',['setup','tax','credentials']],['work','Work',['projects']],['activity','Activity',['activity']]];
// Old keys that are now part of another section.
export const PROFILE_ALIASES={glance:'overview'};
export const groupOf=key=>PROFILE_GROUPS.find(g=>g[2].includes(PROFILE_ALIASES[key]||key))?.[0]||'overview';

export function clientProfile(ctx){
 const {data:d,clientId,tab:askedTab='overview',esc,shortDate,badge,staffName,structureLabel,progress,status,step,leader,wr,requireChart,activity,register}=ctx;
 const c=d.clients.find(x=>x.client_id===clientId);
 const back='<button type="button" data-view="clients">Back to clients</button>';
 if(!c)return `<section class="card"><h2>Client unavailable</h2><p>This client is not available in your current workspace. Refresh, or ask your Manager to check your assignment.</p>${back}</section>`;
 const id=esc(c.client_id),suite=d.suite||{},seen=!!c.details_visible;
 // Build 2848: the Set-up tab is for Managers and Partners (it holds the set-up screens that used to sit behind a card menu item).
 const shown=PROFILE_TABS.filter(([k])=>(k!=='setup'||leader)&&(!['details','aml','understanding'].includes(k)||!['INTERN','ADMIN'].includes(ctx.category||'')));
 if(d.client_vault_access?.includes(clientId)&&!shown.some(([k])=>k==='credentials'))shown.push(['credentials','KRA access']);
 const tab=PROFILE_ALIASES[askedTab]||askedTab,cur=shown.some(([k])=>k===tab)?tab:'overview';
 const letters=lettersCard(d.me,'olt-for-client',id,'Letters to this client, and to the lead it came from, with their signed PDFs.');
 const host=name=>`<div id="clientTabHost" class="section-space" data-tab="${name}" data-id="${id}"><p class="muted">Loading…</p></div>`;
 const btn=(attrs,label,cls='')=>`<button type="button" class="${cls}" ${attrs}>${esc(label)}</button>`;
 const projects=d.projects.filter(p=>p.client_id===c.client_id),pids=new Set(projects.map(p=>p.project_id));
 const open=t=>!['Completed','Cancelled'].includes(t.status),tasks=d.tasks.filter(t=>pids.has(t.project_id));
 const contacts=(suite.contacts||[]).filter(x=>x.client_id===c.client_id);
 const contactHeads=['Name','Position','Role','Email','Phone','Checked',...(leader?['']:[])],contactRow=x=>`<tr><td>${esc(x.full_name)}${x.is_primary?' '+badge('Primary'):''}</td><td>${esc(x.job_title||'')}</td><td>${esc(x.role_in_decision||'')}</td><td>${esc(x.email_address||'')}</td><td>${esc(x.phone_number||'')}${x.preferred_channel?`<small>Prefers ${esc(x.preferred_channel)}</small>`:''}</td><td>${x.verified_on?esc(shortDate(x.verified_on))+`<small>${esc(x.verified_source||'')}</small>`:'<span class="muted">Not recorded</span>'}</td>${leader?`<td>${btn(`data-suite="contact-edit" data-id="${esc(x.contact_id)}"`,'Edit')}</td>`:''}</tr>`;
 const table=(heads,rows,empty)=>rows.length?`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`:`<p class="empty">${esc(empty)}</p>`;
 function profileRegisterPage(){
  const scope=register,result=scope.result,rows=result?.rows||[];
  const topics=`<div class="actions" aria-label="Client file registers">${scope.available.map(([kind,label])=>btn(`data-client-file-register="${kind}" aria-current="${scope.register===kind}"`,label,scope.register===kind?'primary':'' )).join('')}</div>`;
  const search=scope.available.length?`<form class="filters" data-client-file-search><label>Search records<input type="search" name="query" maxlength="150" value="${esc(scope.query||'')}"></label><button type="submit">Search</button></form>`:'';
  let body='';
  if(result&&scope.register==='contacts')body=table(contactHeads,rows.map(contactRow),'No contacts match.')
    +`<div class="section-space">${routingCard(c,result.routing,leader&&scope.options,esc)}
     ${leader&&!scope.options?btn('data-client-file-routing','Edit contact routing'):''}</div>`;
  if(result&&scope.register==='owners')body=table(['Name','KRA PIN','Association','Share'],
   rows.map(x=>`<tr><td>${esc(x.full_name)}</td><td>${esc(x.kra_pin||'Not recorded')}</td><td>${esc(x.control_basis||'')}</td><td>${esc(String(Number(x.ownership_percentage||0)))}%</td></tr>`),'No owners match.')
   +`<p>Shares across all owners total ${esc(String(Number(result.owner_total||0)))}%.</p>`;
  if(result&&scope.register==='evidence')body=table(['Requirement','Evidence','Reference or note'],rows.map(x=>{
   const digital=x.evidence_form==='upload';
   return `<tr><td>${esc(x.document_type)}</td><td>${digital?'Digital upload':x.evidence_form==='physical'?'Physical sighting':'Online check'}</td>
    <td>${esc(digital?[x.doc_ref,x.file_name].filter(Boolean).join(' · '):x.evidence_form==='physical'?x.physical_location:x.online_reference)}
    ${x.file_name?btn(`data-download="${esc(x.document_id)}"`,'Download'):''}</td></tr>`;
  }),'No KYC evidence matches.');
  if(result&&['permanent_files','other_files'].includes(scope.register))body=table(['File','Category','Added','Action'],
   rows.map(x=>`<tr><td>${esc([x.doc_ref,x.file_name].filter(Boolean).join(' · '))}</td><td>${esc(x.category||'')}</td><td>${esc(shortDate(x.uploaded_at))}</td>
    <td>${x.file_removed_at?'Removed under retention':btn(`data-download="${esc(x.document_id)}"`,'Download')}</td></tr>`),'No client files match.');
  const range=rows.length?`${result.page*result.page_size+1}–${result.page*result.page_size+rows.length}`:'0';
  const pager=result?`<nav class="actions" aria-label="Client file pages">
   <button type="button" data-client-file-page="${result.page-1}" ${result.page===0?'disabled':''}>Previous page</button>
   <span>${range} of ${result.total} records</span>
   <button type="button" data-client-file-page="${result.page+1}" ${result.has_more?'':'disabled'}>Next page</button></nav>`:'';
  const error=scope.error?`<p role="alert">${esc(scope.error)}</p>${scope.available.length?btn(`data-client-file-page="${scope.page}"`,'Retry'):''}`:'';
  const edit=leader?scope.register==='contacts'?btn(`data-suite="contact-new" data-id="${id}"`,'Add contact','primary')+btn(`data-suite="compliance" data-id="${id}"`,'Edit owners and KYC'):btn(`data-suite="compliance" data-id="${id}"`,'Open KYC & evidence','primary'):'';
  return topics+search+edit+(error||(scope.pending?'<p role="status">Loading client records…</p>':body+pager));
 }
 const pane={
  overview:()=>{
   // Navigation step 5a: one screen. Card 1 follows the iTax profile order (Section A business, D associates, E tax agent);
   // the iTax check, KRA account, compliance certificate and returns strip follow in step 5b/5c. Editing stays on Set-up.
   const ye=c.year_end_month&&c.year_end_day?`${String(c.year_end_day).padStart(2,'0')}/${String(c.year_end_month).padStart(2,'0')}`:'';
   const structure=structureLabel?structureLabel(c,esc).replace(/<[^>]*>/g,''):c.legal_structure;
   const row=([l,v])=>`<tr><th scope="row">${esc(l)}</th><td>${v?esc(v):'<span class="muted">Not recorded</span>'}</td></tr>`;
   const sectionA=[['KRA PIN',c.kra_pin],['Business name',c.company_name],['Business type',structure],['Accounting family',c.legal_entity_type],['Registration date',c.incorporation_date?shortDate(c.incorporation_date):''],['Accounting period end',ye],['Sector of the economy',c.primary_sector],['Branch',c.branch_location],['Registration evidence',c.entity_evidence]];
   const projectsOpen=projects.filter(p=>!['Completed','Cancelled','Closed'].includes(p.status)),openTasks=tasks.filter(open),today=new Date().toISOString().slice(0,10),soon=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
   const dueSoon=openTasks.filter(t=>t.due_at&&String(t.due_at).slice(0,10)<=soon).sort((a,b)=>String(a.due_at).localeCompare(String(b.due_at))).slice(0,8);
   const pills=leader&&progress?`${wr?gatesHtml(wr,{esc,requireChart}):''}${spineHtml(clientSpine(progress),{esc})}${step?`<p><b>Next step:</b> ${esc(step.title)}${step.detail?` · ${esc(step.detail)}`:''}</p>`:''}`:'';
   if(!seen)return `${pills}<p class="info">Client details open once work for this client is allocated to you.</p>${host('glance')}`;
   return `${pills}<div class="client-overview-grid">
    <section class="card section-space" id="clientIdentityCard"><div class="section-head"><h3>iTax identity</h3>${shown.some(([k])=>k==='details')?btn(`data-cprofile-tab="details"`,'Update details','secondary'):''}</div>
     <div class="scroll"><table><tbody>${sectionA.map(row).join('')}</tbody></table></div>
     <div id="clientIdentityAddress" data-id="${id}"><p class="muted">Loading the address…</p></div>

     <p class="muted">The iTax profile PDF can be attached to an iTax check. ID numbers, dates of birth and bank account numbers are never stored.</p></section>
    <section class="card section-space" id="clientDueCard"><h3>What is due and our work</h3><p>${projectsOpen.length} open project${projectsOpen.length===1?'':'s'} · ${openTasks.length} open task${openTasks.length===1?'':'s'}</p>
     ${dueSoon.length?`<div class="scroll"><table><thead><tr><th>Due</th><th>Task</th><th>Person</th></tr></thead><tbody>${dueSoon.map(t=>`<tr><td>${String(t.due_at).slice(0,10)<today?'<span class="missing">Overdue</span> ':''}${esc(shortDate(t.due_at))}</td><td>${btn(`data-open-task="${esc(t.task_id)}"`,t.task_name,'link')}</td><td>${esc(staffName(t.assigned_to))}</td></tr>`).join('')}</tbody></table></div>`:'<p class="empty">Nothing due in the next 30 days.</p>'}
     ${btn('data-cprofile-tab="projects"','Open Work')}</section>
   </div>${host('glance')}`;
  },
  contacts:()=>{
   if(register)return profileRegisterPage();
   const owners=(suite.owners||[]).filter(o=>o.client_id===c.client_id),total=owners.reduce((t,o)=>t+Number(o.ownership_percentage||0),0);
   const ownerRows=owners.map(o=>`<tr><td>${esc(o.full_name)}</td><td>${esc(o.kra_pin||'Not recorded')}</td><td>${esc(o.control_basis||'')}</td><td>${esc(String(Number(o.ownership_percentage||0)))}%</td></tr>`);
   return `<h4>Directors, partners and owners</h4>${owners.length?`<div class="scroll"><table><thead><tr><th>Name</th><th>KRA PIN</th><th>Association</th><th>Share</th></tr></thead><tbody>${ownerRows.join('')}</tbody></table></div><p class="${Math.abs(total-100)<0.001?'muted':'missing'}">Shares total ${esc(String(Math.round(total*100)/100))}%${Math.abs(total-100)<0.001?'':' (must total 100%)'}</p>`:'<p class="empty">No owners recorded yet. Add them under Know your client.</p>'}${table(contactHeads,contacts.map(contactRow),'No contacts recorded yet.')}${leader?`<div class="actions section-space">${btn(`data-suite="contact-new" data-id="${id}"`,'Add contact','primary')+btn(`data-suite="compliance" data-id="${id}"`,'Edit owners and KYC')}</div>`:''}<div class="section-space">${seen?routingCard(c,suite.contacts||[],leader,esc):''}</div>`;},
  projects:()=>`${projects.length?'<div class="client-project-list">'+projects.map(p=>{const mine=tasks.filter(t=>t.project_id===p.project_id),o=mine.filter(open);return `<div class="task"><div><b>${esc(p.project_name)}</b><small>${esc(p.status||'')} · ${o.length} open of ${mine.length} tasks</small></div>${btn(`data-open-project="${esc(p.project_id)}"`,'Open project')}</div>`;}).join('')+'</div>':'<p class="empty">No project is linked to this client yet.</p>'}${tasks.filter(open).length?`<h3>Open tasks</h3>${table(['Task','Status','Due','Assigned to'],tasks.filter(open).slice(0,25).map(t=>`<tr><td>${btn(`data-open-task="${esc(t.task_id)}"`,t.task_name,'link')}</td><td>${badge(t.status)}</td><td>${esc(t.due_at?shortDate(t.due_at):'—')}</td><td>${esc(staffName(t.assigned_to))}</td></tr>`),'')}`:''}`,
  documents:()=>{
   if(register)return profileRegisterPage()+docRequestShell(c.client_id,d.me.category_code,esc);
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
    ${letters}${docRequestShell(c.client_id,d.me.category_code,esc)}`;
  },
  activity:()=>{
   const access=commAccessCard(c,d.me.category_code,esc)+letters;
   if(activity){
    const list=activity.result,rows=list?.rows||[],count=rows.length;
    const range=count?`${list.page*list.page_size+1}–${list.page*list.page_size+count}`:'0';
    return `<div class="section-space">${access}</div>`+
     (activity.error?`<p role="alert">${esc(activity.error)}</p><button type="button" data-client-activity-page="${activity.page}">Retry</button>`:activity.pending?'<p role="status">Loading client activity…</p>':
      (count?`<div class="client-activity-list">${rows.map(item=>`<div class="task"><div><b>${esc(item.kind)}</b> · ${esc(item.body)}<small>${esc(shortDate(item.occurred))} · ${esc(item.note)}</small></div></div>`).join('')}</div>`:'<p class="empty">No communication or changes recorded for this client.</p>')
      +`<nav class="actions" aria-label="Client activity pages"><button type="button" data-client-activity-page="${list.page-1}" ${list.page===0?'disabled':''}>Previous page</button>
       <span>${range} of ${list.total} activity records</span><button type="button" data-client-activity-page="${list.page+1}" ${list.has_more?'':'disabled'}>Next page</button></nav>`);
   }
   const role=d.me.category_code,locked=!commExternalAllowed(role,c.comm_access_level),comms=(suite.communications||[]).filter(x=>x.client_id===c.client_id&&(!locked||x.channel==='Internal note')).map(x=>({at:x.communication_date,kind:x.channel,text:x.subject,note:x.channel==='Internal note'?'Internal':'Client communication'}));
   const kyc=(suite.kyc_changes||[]).filter(x=>x.client_id===c.client_id).map(x=>({at:x.recorded_at,kind:'KYC change',text:x.change_reason||'KYC record changed',note:'Internal'}));
   const items=[...comms,...kyc].sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,60);
   return `<div class="section-space">${access}</div>`+(items.length?'<div class="client-activity-list">'+items.map(i=>`<div class="task"><div><b>${esc(i.kind)}</b> · ${esc(i.text)}<small>${esc(shortDate(i.at))} · ${esc(i.note)}</small></div></div>`).join('')+'</div>':'<p class="empty">No communication or changes recorded for this client yet.</p>');
  },
  credentials:()=>host('credentials'),
  // One page to see and update everything recorded about the client, in the order of the iTax taxpayer profile (staff-client-details.mjs).
  details:()=>seen?host('details'):'<p class="info">Client details open once work for this client is allocated to you.</p>',
  aml:()=>host('aml'),
  glance:()=>host('glance'),
  understanding:()=>host('understanding'),
  setup:()=>`${leader?host('setup'):''}`,
  tax:()=>{
   const tps=(suite.tax_profiles||[]).filter(x=>x.client_id===c.client_id);
   return `<div id="clientReturnsHost" class="itax-host" data-id="${id}"><p class="muted">Loading returns…</p></div>
    <div id="clientItaxHost" class="itax-host" data-id="${id}"><p class="muted">Loading the iTax check…</p></div>${table(['Status','From','To','Entity','Regime'],tps.map(x=>`<tr><td>${badge(x.status)}</td><td>${esc(shortDate(x.effective_from))}</td><td>${esc(x.effective_to?shortDate(x.effective_to):'Open')}</td><td>${esc(x.entity_type||'')}</td><td>${esc(x.regime||'')}</td></tr>`),'No tax profile recorded yet.')}${leader?`<div class="actions section-space">${btn(`data-suite="tax-profile" data-id="${id}"`,'Open tax profile','primary')}${btn(`data-v3="returns" data-id="${id}"`,'Payroll returns')}${btn(`data-v3="exceptions" data-id="${id}"`,'Tax rule exceptions')}${btn(`data-suite="routing-map-open" data-id="${id}"`,'Routing map')}</div>`:''}<p class="muted">A tax profile says which returns apply. No tax rate is entered here; rates come from the dated rules register.</p>${leader?host('tax'):''}`;
  }
 }[cur]();
 const groups=PROFILE_GROUPS.map(([g,l,keys])=>[g,l,keys.filter(k=>shown.some(([s])=>s===k))]).filter(([,,keys])=>keys.length),curGroup=groupOf(cur),inGroup=(groups.find(([g])=>g===curGroup)?.[2]||[]);
 const label=k=>shown.find(([s])=>s===k)?.[1]||k;
 const tabs=`<div class="tabs" role="tablist" aria-label="Client file sections">${groups.map(([g,l,keys])=>`<button type="button" role="tab" id="cptab-${g}" aria-selected="${g===curGroup}" aria-controls="cppane" data-cprofile-tab="${keys[0]}" data-cprofile-group="${g}" class="${g===curGroup?'on':''}">${esc(l)}</button>`).join('')}</div>${inGroup.length>1?`<div class="subtabs actions" role="group" aria-label="${esc(groups.find(([g])=>g===curGroup)[1])} sections">${inGroup.map(k=>`<button type="button" data-cprofile-tab="${k}" class="${k===cur?'on':'secondary'}"${k===cur?' aria-current="true"':''}>${esc(label(k))}</button>`).join('')}</div>`:''}`;
 // The same page top as a project: the trail and Back come from the page shell; workspaceHeader is the line that stays in view while the page is scrolled.
 const comp=register?.result?.kyc_check||(suite.compliance||[]).find(x=>x.client_id===c.client_id),pending=register&&!register.result;
 const notes=`<button type="button" class="badge ${comp?.verified_at?'good':'warn'}" data-cprofile-tab="documents">${comp?.verified_at?'KYC verified':pending?'KYC status':'KYC not verified'}</button>${status?`<span class="badge ${esc(status.tone)}" data-client-status="${id}"${status.reasons?.length?` title="${esc(status.reasons.join('. '))}"`:''}>${esc(status.label)}</span>`:''}${lifecycleBadge(c,esc)}`;
 const facts=seen?[c.kra_pin||'KRA PIN missing',structureLabel?structureLabel(c,esc).replace(/<[^>]*>/g,''):'',c.year_end_month&&c.year_end_day?'Year end '+String(c.year_end_day).padStart(2,'0')+'/'+String(c.year_end_month).padStart(2,'0'):'',c.owner_staff_id?'Client owner '+staffName(c.owner_staff_id):''].filter(Boolean).join(' · '):'';
 const life=leader?lifecycleParts(c,ctx.category,esc,shortDate):{note:'',buttons:''};
 return `${workspaceHeader({client:c.company_name,status:status?.label||'',esc})}
 <section class="card client-profile" aria-labelledby="clientProfileTitle">${pageFrame({title:c.company_name,titleId:'clientProfileTitle',summaryHtml:`${notes}<span>${esc(facts)}</span>`,moreHtml:life.buttons,esc,
  ...(leader?{primary:{label:'Continue set-up',data:{'data-setup-guide':c.client_id}},more:[{label:'Edit client details',data:{'data-client':c.client_id}},{label:'Client accounts',data:{'data-client-accounts':c.client_id}}]}:{}),
  help:{steps:['Overview shows who the client is and what is due.','Client details is one page, in the order of the iTax profile, to see and update what is recorded.','Know your client holds contacts, KYC evidence and the AML record.','Set-up holds the client year, the accounts and the tax profile.','Work lists the projects and open tasks. Activity lists messages and changes.']}})}${life.note}${tabs}<div id="cppane" role="tabpanel" aria-labelledby="cptab-${curGroup}" data-section="${cur}" class="section-space">${pane}</div></section>`;
}
