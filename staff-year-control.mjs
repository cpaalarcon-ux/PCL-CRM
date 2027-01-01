// The two control registers of management (1 Jan 2027): what is left to complete a year, and what each client needs before the next year's work can run.
// One row for each client, one column for each stage. The server works out every state from the records; this page approves, posts and changes nothing.
import {windowPages} from './staff-tool-pages.mjs?v=1&tp=1';
const count=(n,w,many=w+'s')=>`${n} ${n===1?w:many}`;
const TONE={done:'ok',na:'none',approve:'wait',work:'bad',none:'none'},KINDS=[['approve','To approve'],['work','To finish'],['none','Nothing recorded'],['done','Done'],['na','Not needed']];
const STATUS={completion:['Complete','Only approvals left','In progress','Not started'],readiness:['Ready','Ready for monthly work','Only approvals left','Not ready']};
const HELP={
 completion:{title:'How to use this register',steps:['Each row is a client and each column a stage of the year. The figure counts the months that are finished.','Start with Where the work is held. Press a figure to list the clients behind it. A client with months to approve and months missing is in both columns.','Tick clients and press Catch up the ticked clients to work on many of them together. Press a stage in a row to work on that client alone.','Files and months shows the same year in counts, and the months of each client. Unverified data marks a client whose figures still rest on something nobody has confirmed.','Next step says what to do first and who does it. An approval is always made by someone who did not prepare the work.'],note:'A month without a source is shown as missing, never as nil. Record a period with no transactions when there was nothing. Nothing is approved, posted or filed on this page.'},
 readiness:{title:'How to use this register',steps:['Each row is a client and each column something the year needs.','The first five columns are needed before monthly work can run. The others are needed before entries of the year are posted.','Press a figure under Where the work is held to list the clients behind it.','Press a stage in a row to open the client at the right place.'],note:'A client can be ready for monthly work while the earlier year is still being finished. Opening balances then wait for the close of that year.'}};
const waits=c=>c.kind==='approve'||c.count?.approve>0;
export const fits=(r,f)=>(!f.status||r.status===f.status)&&(!f.stage||(f.kind==='approve'?waits(r.cells[f.stage]):r.cells[f.stage].kind===f.kind))&&(!f.owner||(r.owner||'')===(f.owner==='-'?'':f.owner))&&(!f.preparer||(r.preparer||'')===(f.preparer==='-'?'':f.preparer))&&(!f.late||r.late>0)&&(!f.search||r.client_name.toLowerCase().includes(f.search));
// Where a stage is worked on. Returns the attributes of its button.
const WORK=['sales','purchases','payroll','bank','journals'],CLIENT_TAB={kyc:'documents',letter:'setup',tax:'tax',sections:'setup',chart:'setup',paycodes:'setup',stock:'setup'};
export function target(kind,stage,r,esc){
 const client=tab=>`data-client-open="${esc(r.client_id)}" data-client-tab="${tab}"`,project=r.project_id?`data-open-project="${esc(r.project_id)}"`:client('projects');
 if(kind==='readiness')return CLIENT_TAB[stage]?client(CLIENT_TAB[stage]):project;
 if(r.in_grid&&WORK.includes(stage))return `data-year-control="catchup" data-id="${esc(r.in_grid)}" data-value="${stage}"`;
 if(r.project_id&&stage==='annual')return `data-before-filing="${esc(r.project_id+'|'+r.ends)}"`;
 return project;
}
export function stagesView(d,f,{esc}){
 const b=(s,k)=>s[k]?`<button type="button" data-year-control="stage" data-id="${esc(s.key)}" data-value="${k}" aria-pressed="${f.stage===s.key&&f.kind===k}" aria-label="${esc(`${s.label}, ${KINDS.find(x=>x[0]===k)[1].toLowerCase()}: ${count(s[k],'client')}`)}">${s[k]}</button>`:'<span class="muted">0</span>';
 return `<div class="scroll"><table id="yearStages"><thead><tr><th>Stage</th>${KINDS.map(([,l])=>`<th>${l}</th>`).join('')}</tr></thead><tbody>${d.totals.stages.map(s=>`<tr><td><b>${esc(s.label)}</b>${s.monthly?'<small>Needed for monthly work</small>':''}</td>${KINDS.map(([k])=>`<td>${b(s,k)}${k==='approve'&&s.months_to_approve?`<small>${esc(count(s.months_to_approve,s.key==='returns'?'return':'month'))}</small>`:''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
export function ownersView(d,done,{esc}){
 const m=new Map();for(const r of d.rows){const k=r.owner||'',x=m.get(k)||{n:0,done:0,approve:0,late:0};x.n++;if(r.status===done)x.done++;if(r.status==='Only approvals left')x.approve++;x.late+=r.late;m.set(k,x);}
 return `<div class="scroll"><table id="yearOwners"><thead><tr><th>Project owner</th><th>Clients</th><th>${esc(done)}</th><th>Only approvals left</th><th>Late tasks</th></tr></thead><tbody>${[...m].sort((a,b)=>b[1].n-a[1].n).map(([k,x])=>`<tr><td><button type="button" data-year-control="owner" data-value="${esc(k||'-')}">${esc(k||'No owner')}</button></td><td>${x.n}</td><td>${x.done}</td><td>${x.approve}</td><td>${x.late}</td></tr>`).join('')}</tbody></table></div>`;
}
// Completion ticks the project for the catch-up grid. Readiness ticks the client itself.
const tickId=(r,kind)=>kind==='completion'?r.in_grid:r.client_id;
export const PREPARE_MAX=20;
const STEP={there:['Already there',''],make:['Will be made',''],made:['Made',''],blocked:['Needs you first','warn'],none:['Nothing to do','']};
export function prepareView(x,{esc}){
 return `<p role="status"><b>${x.saved?`${count(x.totals.made,'draft')} made`:`${count(x.totals.make,'draft')} can be made`}</b>, ${x.totals.there} already there, ${x.totals.blocked} that need something first.</p>${x.rows.map(r=>`<h3>${esc(r.client_name)}</h3><div class="scroll"><table><tbody>${r.steps.map(s=>`<tr><td>${esc(s.label)}</td><td><span class="badge ${STEP[s.state][1]}">${STEP[s.state][0]}</span></td><td>${esc(s.text)}</td></tr>`).join('')}</tbody></table></div>`).join('')}`;
}
export function listView(d,rows,kind,ticked,{esc}){
 if(!rows.length)return '<p class="muted" id="yearList">No client fits this choice.</p>';
 return `<div class="scroll"><table class="cu-grid" id="yearList"><thead><tr><th>Client</th><th>Status and next step</th>${d.stages.map(s=>`<th>${esc(s.label)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr><td>${tickId(r,kind)?`<label class="check"><input type="checkbox" data-year-tick="${esc(tickId(r,kind))}"${ticked.has(tickId(r,kind))?' checked':''}> <b>${esc(r.client_name)}</b></label>`:`<b>${esc(r.client_name)}</b>`}<small>${[r.owner&&`Owner ${r.owner}`,r.preparer&&`Preparer ${r.preparer}`].filter(Boolean).map(esc).join('<br>')||'No owner'}</small>${r.late?`<small class="error">${esc(count(r.late,'late task'))}</small>`:''}</td><td><b>${esc(r.status)}</b>${r.next?`<small>${esc(r.next.text)}</small><small>${esc(r.next.who)}</small>`:''}</td>${d.stages.map(s=>{const c=r.cells[s.key];return `<td${c.note?.length>40?' class="wide"':''}><button type="button" class="cu-cell" ${target(kind,s.key,r,esc)} aria-label="${esc(`${r.client_name}, ${s.label}: ${c.state}${c.note?', '+c.note:''}`)}"><span class="mw-state ${TONE[c.kind]}">${esc(c.state)}</span></button>${c.note?`<small>${esc(c.note)}</small>`:''}</td>`;}).join('')}</tr>`).join('')}</tbody></table></div>`;
}
// The year in counts. One row for each client; Months opens its months under it. The figures come from the same records as the stages.
export const COLUMNS=[['expected','Expected','Files the client needs: sales, purchases and bank each month, and payroll where it is registered for PAYE or this is not known'],['received','Received','A file, a typed summary or a recorded declaration that there was nothing'],['validated','Validated','Received, and not in draft or returned'],['mapped','Mapped or approved','Every line has an account, or the summary is approved'],['review','Awaiting review','Summaries and journals that wait for a decision'],['posted','Months posted',''],['reconciled','Bank agreed','Months whose bank statements agree from opening to closing balance'],['filed','Returns filed','VAT and PAYE returns recorded as filed in Nexus'],['closed','Months closed',''],['exceptions','Exceptions','Lines without an account or confirmed VAT, credit notes, duplicates and stock items that are open']];
const OF={received:'expected',validated:'expected',mapped:'expected',posted:'months',reconciled:'months',filed:'returns',closed:'months'};
const figure=(p,k,months)=>k==='filed'&&!p.returns?p.known?'None needed':'Not known':OF[k]?`${p[k]} of ${OF[k]==='months'?months:p[OF[k]]}`:String(p[k]);
export function progressSummary(t){
 return `<div class="scroll"><table id="yearTotals"><thead><tr><th>Periods</th><th>Clients</th><th>Unverified data</th></tr></thead><tbody><tr><td><b>${t.complete} of ${t.months}</b> client months complete</td><td><b>${t.ready} of ${t.clients}</b> ready to close<small>${t.closed_clients} closed</small></td><td><b>${t.unverified} of ${t.clients}</b> clients</td></tr></tbody></table></div>`;
}
export function progressView(d,rows,opened,{esc}){
 if(!rows.length)return '<p class="muted" id="yearList">No client fits this choice.</p>';
 const month=m=>new Intl.DateTimeFormat('en-KE',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01T00:00:00Z')),list=(r,m='')=>`data-review-list="open" data-client="${esc(r.client_id)}" data-month="${m}" data-year="${d.year}"`;
 return `<div class="scroll"><table id="yearList" class="year-progress"><thead><tr><th>Client</th><th>Next step</th>${COLUMNS.map(([,l,t])=>`<th${t?` title="${esc(t)}"`:''}>${l}</th>`).join('')}<th>Oldest open record</th><th>${d.year} closing balances</th><th>${d.year+1} opening balances</th></tr></thead><tbody>${rows.map(r=>{const p=r.progress,open=opened.has(r.client_id);
  return `<tr><td><b>${esc(r.client_name)}</b><small>${r.owner?`Owner ${esc(r.owner)}`:'No owner'}</small><small>${p.complete} of ${p.months} months complete</small><div class="actions"><button type="button" data-year-control="months" data-id="${esc(r.client_id)}" aria-expanded="${open}">${open?'Hide months':'Months'}</button><button type="button" ${list(r)}>Review list</button></div>${p.unverified.length?`<span class="badge warn">Unverified data</span>${p.unverified.map(x=>`<small>${esc(x)}</small>`).join('')}`:''}</td><td>${r.next?`${esc(r.next.text)}<small>${esc(r.next.who)}</small>`:'Nothing left'}</td>${COLUMNS.map(([k])=>`<td>${figure(p,k,p.months)}</td>`).join('')}<td>${r.age==null?'None':count(r.age,'day')}</td><td>${esc(p.closing)}</td><td>${esc(p.next_opening)}</td></tr>${open?p.periods.map(x=>`<tr class="year-month"><td><div class="actions"><span>${esc(month(x.month))}</span><button type="button" ${list(r,x.month)} aria-label="${esc(`Review list: ${r.client_name}, ${month(x.month)}`)}">Records</button></div></td><td>${x.complete?'Complete':x.unverified?'VAT without evidence':''}</td>${COLUMNS.map(([k])=>`<td>${figure(x,k,1)}</td>`).join('')}<td></td><td></td><td></td></tr>`).join(''):''}`;}).join('')}</tbody></table></div>`;
}
export function createYearControlUI(ctx){
 const {esc,modal,request,notice,openCatchUp,firm=()=>'',document:doc=globalThis.document}=ctx,page=ctx.page||windowPages(modal),PAGE={completion:'year-completion',readiness:'year-readiness'};
 const fresh=()=>({status:'',stage:'',kind:'',owner:'',preparer:'',late:false,search:''});
 let kind='completion',d=null,f=fresh(),ticked=new Set(),asked=0,body=null,counts=false;const opened=new Set();const years={};
 const nowYear=()=>new Date(Date.now()+3*3600000).getUTCFullYear();
 // Until June the year to complete is the one that just ended.
 const usual=k=>{const now=new Date(Date.now()+3*3600000),done=Math.max(2026,now.getUTCMonth()<6?nowYear()-1:nowYear());return k==='completion'?done:done+1;};
 const prepareLabel=()=>`Prepare ${d.year} for the ticked clients (${ticked.size})`;
 const shown=()=>d.rows.filter(r=>fits(r,f));
 const people=k=>{const names=[...new Set(d.rows.map(r=>r[k]||''))].sort();return names.map(x=>`<option value="${esc(x||'-')}"${f[k]===(x||'-')?' selected':''}>${esc(x||'Nobody')}</option>`).join('');};
 const listHtml=()=>{const rows=shown(),stage=d.stages.find(s=>s.key===f.stage);return `<div class="actions"><p role="status"><b>${count(rows.length,'client')}</b>${stage?`: ${esc(stage.label)}, ${KINDS.find(x=>x[0]===f.kind)[1].toLowerCase()}`:''}</p>${Object.values(f).some(Boolean)?'<button type="button" data-year-control="clear">Show all clients</button>':''}${counts&&d.progress?'':kind==='completion'?`<button type="button" data-year-control="tick">Tick all shown</button>${ticked.size?'<button type="button" data-year-control="untick">Untick all</button>':''}<button type="button" class="primary" data-year-control="catchup"${ticked.size?'':' disabled'}>Catch up the ticked clients (${ticked.size})</button>`:`<button type="button" data-year-control="tick">Tick the first ${PREPARE_MAX} shown</button>${ticked.size?'<button type="button" data-year-control="untick">Untick all</button>':''}<button type="button" class="primary" data-year-control="prepare"${ticked.size?'':' disabled'}>${prepareLabel()}</button>`}</div>${counts&&d.progress?progressView(d,rows,opened,{esc}):listView(d,rows,kind,ticked,{esc})}`;};
 const html=()=>`<div class="actions"><label>Year<select data-year-pick="year">${Array.from({length:d.last-2025},(_,i)=>2026+i).filter(y=>kind==='completion'||y>2026||d.last===2026).map(y=>`<option${y===d.year?' selected':''}>${y}</option>`).join('')}</select></label><button type="button" data-year-control="${kind==='completion'?'readiness':'completion'}">${kind==='completion'?`Open ${d.year+1} readiness`:`Open ${d.year-1} completion`}</button></div>
  ${d.rates.length?`<p class="page-alert wait" role="status">Tax rates of January ${d.year} that are not approved yet: ${d.rates.map(esc).join(', ')}. A Partner or Tax Lead who did not prepare them approves them in Settings.</p>`:''}
  <div class="wk-switch" role="group" aria-label="Status">${STATUS[kind].map(s=>`<button type="button" class="chip${f.status===s?' on':''}" data-year-control="status" data-value="${esc(s)}" aria-pressed="${f.status===s}">${esc(s)} <span class="n">${d.totals.statuses[s]||0}</span></button>`).join('')}</div>
  <h2>Where the work is held</h2>${stagesView(d,f,{esc})}<details><summary>By project owner</summary>${ownersView(d,STATUS[kind][0],{esc})}</details>
  <h2>Clients</h2><div class="year-filters"><label>Find a client<input type="search" data-year-find maxlength="80" value="${esc(f.search)}"></label><label>Project owner<select data-year-pick="owner"><option value="">All</option>${people('owner')}</select></label><label>Preparer<select data-year-pick="preparer"><option value="">All</option>${people('preparer')}</select></label><label class="check"><input type="checkbox" data-year-pick="late"${f.late?' checked':''}> Only clients with late tasks</label></div>
  ${d.progress?`<div class="wk-switch" role="group" aria-label="Columns"><button type="button" class="chip${counts?'':' on'}" data-year-control="view" data-value="stages" aria-pressed="${!counts}">Stages</button><button type="button" class="chip${counts?' on':''}" data-year-control="view" data-value="counts" aria-pressed="${counts}">Files and months</button></div>${counts?progressSummary(d.progress):''}`:''}
  <div id="yearClients">${listHtml()}</div>`;
 function paint(){body=page.draw(PAGE[kind],'',`${d.year} ${kind}`,html(),{help:HELP[kind],moreHtml:'<button type="button" data-year-control="export">Download as Excel</button>'});wire();}
 const list=()=>{const box=body?.querySelector('#yearClients');if(box){box.innerHTML=listHtml();wireList();}};
 function wireList(){body?.querySelectorAll('[data-year-tick]').forEach(c=>c.onchange=()=>{ticked[c.checked?'add':'delete'](c.dataset.yearTick);const b=body.querySelector('.primary[data-year-control="catchup"],.primary[data-year-control="prepare"]');if(b){b.disabled=!ticked.size;b.textContent=kind==='completion'?`Catch up the ticked clients (${ticked.size})`:prepareLabel();}});}
 function wire(){
  if(!body)return;wireList();
  const find=body.querySelector('[data-year-find]');if(find)find.oninput=()=>{f.search=find.value.trim().toLowerCase();list();};
  body.querySelectorAll('[data-year-pick]').forEach(s=>s.onchange=()=>{const k=s.dataset.yearPick;if(k==='year'){years[kind]=Number(s.value);ticked=new Set();void load().catch(e=>notice(e.message,true));return;}f[k]=k==='late'?s.checked:s.value;list();});
 }
 async function load(){const n=++asked,k=kind,r=await request({action:k==='completion'?'work_year_completion':'work_year_readiness',year:years[k]||usual(k),firm_id:firm()||null});if(n!==asked)return;d=r;paint();}
 async function open(k){if(!await page.open(PAGE[k]))return;if(k!==kind||!d){d=null;f=fresh();ticked=new Set();}kind=k;await load();}
 // The preview runs the same steps as the saving and changes nothing. Only drafts are made.
 async function prepare(){
  if(ticked.size>PREPARE_MAX){notice(`Tick up to ${PREPARE_MAX} clients at a time.`,true);return;}
  const ask={year:d.year,client_ids:[...ticked]},x=await request({action:'work_year_prepare_read',...ask}),title=`Prepare ${d.year}`;
  modal(title,prepareView(x,{esc})+(x.totals.make?`<form id="editForm"><p class="info full">Only drafts are made, and nothing is made twice. Another Manager or Partner approves the charts and mappings. Opening balances, activation and posting stay separate.</p><div class="actions full"><button type="submit" class="primary">Make ${count(x.totals.make,'draft')}</button></div></form>`:''),x.totals.make?()=>request({action:'work_year_prepare',...ask,confirm:true}):null,async r=>{ticked=new Set();await load();modal(title,prepareView(r,{esc}),null,null,{refreshWorkspace:false});},{refreshWorkspace:false,successMessage:'Drafts made.'});
 }
 function save(r){const bytes=Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=doc.createElement('a');a.href=url;a.download=r.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 doc?.addEventListener('click',async ev=>{const b=ev.target.closest?.('[data-year-control]');if(!b||b.disabled)return;const act=b.dataset.yearControl,v=b.dataset.value||'';
  if(!['completion','readiness'].includes(act)&&!d)return;
  b.disabled=true;
  try{
   if(act==='completion'||act==='readiness'){if(d&&kind!==act)years[act]=d.year+(act==='readiness'?1:-1);await open(act);}
   else if(act==='export')save(await request({action:kind==='completion'?'work_year_completion':'work_year_readiness',year:d.year,firm_id:firm()||null,export:true}));
   else if(act==='catchup')await openCatchUp(d.year,b.dataset.id?[b.dataset.id]:[...ticked],v);
   else if(act==='prepare')await prepare();
   else if(act==='tick'){for(const r of shown()){const x=tickId(r,kind);if(x&&(kind==='completion'||ticked.size<PREPARE_MAX))ticked.add(x);}list();}
   else if(act==='view'){counts=v==='counts';paint();}
   else if(act==='months'){if(!opened.delete(b.dataset.id))opened.add(b.dataset.id);list();}
   else if(act==='untick'){ticked=new Set();list();}
   else{
    if(act==='clear')f=fresh();else if(act==='status')f.status=f.status===v?'':v;else if(act==='owner')f.owner=f.owner===v?'':v;
    else if(act==='stage'){const same=f.stage===b.dataset.id&&f.kind===v;f.stage=same?'':b.dataset.id;f.kind=same?'':v;}
    paint();if(act!=='clear')body?.querySelector('#yearClients')?.scrollIntoView?.({block:'start'});
   }
  }catch(e){notice(e.message||'That could not be loaded.',true);}finally{b.disabled=false;}});
 // Another firm was chosen at the top of the workspace: read the register again for it.
 const changed=()=>{if(d&&body?.isConnected){ticked=new Set();void load().catch(e=>notice(e.message,true));}};
 return {open,changed};
}
