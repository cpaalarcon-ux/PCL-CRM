// Import control (31 Dec 2026): what an upload would do before it is done, the register of every source file of a project, and a file compared with Nexus line by line.
// These screens only read. Importing, mapping, approving and posting stay where they were.
const e0=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const kes=n=>n==null||n===''||!Number.isFinite(Number(n))?'Not given':Number(n).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const count=(n,w)=>`${n} ${w}${n===1?'':'s'}`;
export const monthName=ym=>new Intl.DateTimeFormat('en-KE',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(String(ym).slice(0,7)+'-01T00:00:00Z'));
const inNexus=x=>x?`${e0(x.invoice||'')} · net ${kes(x.net)} · VAT ${kes(x.vat)}${x.month?' · '+e0(monthName(x.month)):''}`:'';

// 1. The rehearsal: the same checks as the import, then everything is taken back.
export function rehearsalView(result,{esc=e0}={}){
 const list=result?.sheets||[],sum=k=>list.reduce((n,x)=>n+Number(x[k]||0),0),fresh=sum('new_count'),same=sum('duplicate_count'),bad=sum('rejected_count'),pending=sum('pending_count');
 const rows=list.map(x=>`<tr><td><b>${esc(x.sheet_name||'This sheet')}</b>${x.duplicate_upload?'<small>This sheet was imported before for this period</small>':''}</td><td>${Number(x.new_count||0)}</td><td>${Number(x.duplicate_count||0)}</td><td>${Number(x.rejected_count||0)}</td><td>${Number(x.pending_count||0)}</td><td>${Number(x.auto_mapped_count||0)}</td></tr>`).join('');
 const conflicts=list.flatMap(x=>(x.rejections||[]).map(r=>({...r,sheet:x.sheet_name}))),known=list.flatMap(x=>(x.same_lines||[]).map(r=>({...r,sheet:x.sheet_name}))),removed=list.flatMap(x=>x.removed_before||[]);
 return `<section class="info" id="rehearsal"><h3>What this upload would do</h3><p><b>${count(fresh,'line')} would be added</b>, ${count(same,'line')} already in Nexus, ${count(bad,'line')} refused, ${count(pending,'credit note')} waiting for details. Nothing has been saved.</p>
  <div class="scroll"><table><thead><tr><th>Sheet</th><th>Would be added</th><th>Already in Nexus</th><th>Refused</th><th>Pending credits</th><th>Mapped by codes</th></tr></thead><tbody>${rows}</tbody></table></div>
  ${removed.length?`<p class="missing">${removed.map(x=>`${count(Number(x.lines),'line')} came in before from ${esc(x.file_name)}, which was removed${x.archive_reason?`: ${esc(x.archive_reason)}`:''}.`).join(' ')} Check that the removal reason no longer applies.</p>`:''}
  ${conflicts.length?`<details open><summary>Refused lines (${bad})</summary><div class="scroll"><table><thead><tr><th>Sheet and row</th><th>In the file</th><th>In Nexus</th><th>Reason</th></tr></thead><tbody>${conflicts.map(r=>`<tr><td>${esc(r.sheet||'')} · ${Number(r.row)}</td><td>${r.file?`${esc(r.file.invoice||'')} · net ${kes(r.file.net)} · VAT ${kes(r.file.vat)}`:''}</td><td>${inNexus(r.existing)}</td><td>${esc(r.reason)}</td></tr>`).join('')}</tbody></table></div>${bad>conflicts.length?`<p class="muted">The first ${conflicts.length} are shown.</p>`:''}</details>`:''}
  ${known.length?`<details><summary>Already in Nexus (${same})</summary><div class="scroll"><table><thead><tr><th>Sheet and row</th><th>In Nexus</th></tr></thead><tbody>${known.map(r=>`<tr><td>${esc(r.sheet||'')} · ${Number(r.row)}</td><td>${inNexus(r.existing)}</td></tr>`).join('')}</tbody></table></div>${same>known.length?`<p class="muted">The first ${known.length} are shown.</p>`:''}</details>`:''}</section>`;
}
export async function rehearse({request,esc=e0,box,button,confirmed,payload}){
 if(!confirmed){box.innerHTML='<p class="missing" role="alert">Tick the confirmation of the client and period first.</p>';return;}
 if(payload.sheets&&!payload.sheets.length){box.innerHTML='<p class="missing" role="alert">Tick at least one sheet.</p>';return;}
 const label=button.textContent;button.disabled=true;button.textContent='Checking against Nexus…';box.setAttribute('aria-busy','true');
 // The pending credit notes are counted here; whether they are kept is still confirmed before the real import.
 try{const r=await request({...payload,allow_pending_credit_details:true,action:'workbook_dry_run'});box.innerHTML=rehearsalView(r,{esc});}
 catch(e){box.innerHTML=`<p class="error" role="alert">${esc(e.message)}</p>`;}
 finally{button.disabled=false;button.textContent=label;box.removeAttribute('aria-busy');}
}

// 2. The register of a project.
const tone=s=>s==='Complete'?'good':s==='Removed'?'':'warn';
export function monthsTable(months,{esc=e0}={}){
 return `<div class="scroll"><table id="importMonths"><thead><tr><th>VAT month</th><th>Sources</th><th>Lines</th><th>Net KES</th><th>VAT KES</th><th>Stock</th><th>Expenses</th><th>Assets</th><th>Not mapped</th><th>State</th></tr></thead><tbody>${(months||[]).map(m=>m.state==='No source'?`<tr><td><b>${esc(monthName(m.month))}</b></td><td colspan="8" class="muted">No purchase source imported. This is not a nil month.</td><td><span class="badge">No source</span></td></tr>`:`<tr><td><b>${esc(monthName(m.month))}</b></td><td>${m.sources}</td><td>${m.lines}</td><td>${kes(m.net)}</td><td>${kes(m.vat)}${m.no_vat?`<small>${count(m.no_vat,'line')} without VAT in the source</small>`:''}</td><td>${kes(m.stock)}</td><td>${kes(m.expense)}</td><td>${kes(m.asset)}</td><td>${kes(m.unmapped)}${m.unmapped_lines?`<small>${count(m.unmapped_lines,'line')}</small>`:''}</td><td><span class="badge ${m.state==='In'?'good':'warn'}">${m.state==='In'?'Imported':`${count(m.attention,'source')} to check`}</span></td></tr>`).join('')}</tbody></table></div>`;
}
export function registerTable(rows,{esc=e0,only='open'}={}){
 const list=(rows||[]).filter(r=>only==='all'||(only==='removed'?r.state==='Removed':only==='open'?!['Complete','Removed'].includes(r.state):r.state!=='Removed'));
 if(!list.length)return `<p class="muted" id="importSources">${only==='open'?'No source needs attention.':'No sources here.'}</p>`;
 return `<div class="scroll"><table id="importSources"><thead><tr><th>Source and sheet</th><th>VAT month</th><th>In the file</th><th>In use</th><th>Already in Nexus</th><th>Refused</th><th>Net KES</th><th>State</th><th></th></tr></thead><tbody>${list.map(r=>r.batch_id?`<tr><td><b>${esc(r.file_name)}</b><small>${esc(r.sheet_name)} · ${esc(r.uploaded_by_name||'')}</small></td><td>${esc(monthName(r.period_start))}</td><td>${r.source_count}</td><td>${r.active}</td><td>${r.duplicate_count}</td><td>${r.rejected_count}${r.refused_open||r.pending?`<small>${r.refused_open} open, ${r.pending} pending</small>`:''}</td><td>${kes(r.net)}</td><td><span class="badge ${tone(r.state)}">${esc(r.state)}</span>${r.next?`<small>${esc(r.next)}</small>`:''}${r.archive_reason?`<small>${esc(r.archive_reason)}</small>`:''}</td><td>${r.state==='Removed'||r.file_hidden?'':`<button type="button" data-import-control="compare" data-id="${esc(r.batch_id)}">Compare with the file</button>`}</td></tr>`:`<tr><td><b>${esc(r.file_name)}</b><small>${esc(r.uploaded_by_name||'')}</small></td><td></td><td colspan="5" class="muted">No lines imported</td><td><span class="badge warn">${esc(r.state)}</span><small>${esc(r.next)}</small></td><td></td></tr>`).join('')}</tbody></table></div>`;
}
const GROUPS=[['imported','The same in Nexus'],['different','A different amount in Nexus'],['waiting','Credit notes waiting for details'],['refused','Refused at import'],['earlier','In Nexus from another file'],['missing','Not in Nexus, with no reason recorded']];
export function compareView(r,{esc=e0}={}){
 const word=Object.fromEntries(GROUPS);
 return `<p class="${r.agrees?'info':'missing'}" role="status"><b>${r.complete?'Every line of the file is in Nexus with the same amount.':r.agrees?'Every line of the file is accounted for. Some lines are not in use yet; the reasons are below.':'The file and Nexus do not agree. Look at the lines below.'}</b></p>
  <p>${esc(r.file_name)} · ${esc(r.sheet_name)} · ${esc(monthName(r.period_start))}</p>
  <div class="scroll"><table id="compareGroups"><thead><tr><th>Lines of the file</th><th>Lines</th><th>Net KES</th></tr></thead><tbody>${GROUPS.map(([k,l])=>r.groups[k].lines||k==='imported'?`<tr><td>${l}</td><td>${r.groups[k].lines}</td><td>${kes(r.groups[k].net)}</td></tr>`:'').join('')}</tbody><tfoot><tr><th>Whole file</th><th>${r.total.lines}</th><th>${kes(r.total.net)}</th></tr></tfoot></table></div>
  <p class="muted">VAT in the file: KES ${kes(r.total.vat)}${r.total.vat_missing?`, and ${count(r.total.vat_missing,'line')} with no VAT amount. A missing amount is not zero.`:'.'}${r.extra.lines?` Nexus also holds ${count(r.extra.lines,'line')} (KES ${kes(r.extra.net)}) that this file does not have.`:''}</p>
  ${r.aside?.lines?`<p class="muted">${count(r.aside.lines,'line')} with no supplier, number or date (KES ${kes(r.aside.net)}) ${r.aside.lines===1?'is':'are'} read as totals or empty lines and left out of the figures above: row ${r.aside.rows.join(', ')}.</p>`:''}
  ${r.lines.length?`<div class="scroll"><table id="compareLines"><thead><tr><th>Row</th><th>Invoice and supplier</th><th>File net</th><th>Nexus net</th><th>Result</th></tr></thead><tbody>${r.lines.map(x=>`<tr><td>${x.row}</td><td><b>${esc(x.invoice)}</b><small>${esc(x.party)}</small></td><td>${kes(x.net)}</td><td>${x.nexus_net==null?'':kes(x.nexus_net)}</td><td>${esc(word[x.group])}<small>${esc(x.reason)}</small></td></tr>`).join('')}</tbody></table></div>${r.more?`<p class="muted">${count(r.more,'more line')} not shown.</p>`:''}`:''}`;
}
export function createImportControlUI(ctx){
 const {$,esc,modal,request,notice}=ctx;let state={pid:null,data:null,only:'open'};
 async function open(pid,year=null){
  const data=await request({action:'workbook_import_register',project_id:pid,...(year?{year}:{})});state={pid,data,only:state.pid===pid?state.only:'open'};paint();
 }
 function paint(){
  const {data,only}=state,years=[...new Set([...data.years,data.year])].sort(),n=k=>registerCount(data,k);
  if($('#editor').open)$('#editor').close();
  modal('Import register',`<p><b>${esc(data.project.client_name)}</b> · ${esc(data.project.project_name)}</p><div class="actions">${years.length>1?`<label>Year <select id="importYear">${years.map(y=>`<option ${y===data.year?'selected':''}>${esc(y)}</option>`).join('')}</select></label>`:''}<button type="button" data-v6="rows" data-id="${esc(state.pid)}">Purchases and expenditure</button></div>
   <h3>Purchases by VAT month, ${esc(data.year)}</h3>${monthsTable(data.months,{esc})}
   <h3>Source files</h3><div class="actions" role="group" aria-label="Show">${[['open','Needs attention'],['used','In use'],['removed','Removed'],['all','All']].map(([k,l])=>`<button type="button" data-import-control="only" data-only="${k}" aria-pressed="${only===k}">${l} (${n(k)})</button>`).join('')}</div>${registerTable([...data.unused,...data.rows],{esc,only})}`);
  $('#editor').classList.add('mapping-workspace');
  const pick=$('#importYear');if(pick)pick.onchange=()=>void open(state.pid,pick.value).catch(e=>notice(e.message,true));
 }
 async function compare(batch){
  const r=await request({action:'workbook_source_compare',batch_id:batch});if($('#editor').open)$('#editor').close();
  modal('File compared with Nexus',compareView(r,{esc})+`<div class="actions"><button type="button" data-import-control="back">Back to the register</button></div>`);$('#editor').classList.add('mapping-workspace');
 }
 document.addEventListener('click',async ev=>{const b=ev.target.closest?.('[data-import-control]');if(!b)return;const act=b.dataset.importControl;b.disabled=true;
  try{if(act==='register')await open(b.dataset.id);else if(act==='only'){state.only=b.dataset.only;paint();}else if(act==='compare')await compare(b.dataset.id);else if(act==='back')paint();}
  catch(e){notice(e.message,true);}finally{b.disabled=false;}});
 return {open,compare};
}
const registerCount=(data,k)=>[...data.unused,...data.rows].filter(r=>k==='all'||(k==='removed'?r.state==='Removed':k==='open'?!['Complete','Removed'].includes(r.state):r.state!=='Removed')).length;
