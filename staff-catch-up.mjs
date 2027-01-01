// Catch up a year (screen). One page for many clients: the year at a glance, the sales and payroll summaries that wait, the journals and purchase VAT month by month,
// and the payroll mapping. Every press uses the same server actions as the client's own pages, one month at a time, so a long run never fails as a whole.
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
import {monthName,dayName} from './staff-month-work.mjs?v=20270410-month-v13';
const HELP={title:'How to catch up a year',steps:['The year at a glance shows what each client still needs in each month. Tick the clients you want to work on.',
 'Under Sales and payroll, tick the summaries you compared with their files and confirm them together. The ones with a difference are listed apart: open each and decide it on its own.',
 'Under Payroll mapping, a Manager copies an approved payroll mapping to other clients as drafts, and a Partner who did not propose them approves the drafts.',
 'Under Journals and VAT, confirm the purchase VAT that agrees with the eTIMS export, then draft the journals of the ticked clients for the whole year, then submit your drafts that agree with their records.',
 'A different Manager or Partner approves the submitted journals in the review queue or in the month of the client.'],note:'Nobody approves their own work here, and nothing is posted without an approval. Missing files must still be uploaded, or recorded as a period with no transactions.'};
const money=n=>Number(n||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const count=(n,one,many=one+'s')=>`${n} ${n===1?one:many}`;
const COLUMNS=[['sales','Sales'],['purchases','Purchases'],['payroll','Payroll'],['bank','Bank'],['journals','Journals']];
const HAS=c=>!['Missing','Nothing'].includes(c.state);
export function createCatchUpUI(ctx){
 const {esc,modal,request,notice,openMonth,openSummary,openJournals}=ctx;
 let st=null;
 const lead=()=>['PARTNER','MANAGER'].includes(st.read.me.category_code),reviews=()=>lead()||st.read.me.category_code==='SUPERVISOR';
 const here=mine=>st===mine&&!!document.querySelector('#cuPane');
 const tag=(state,tone)=>`<span class="mw-state ${esc(tone)}">${esc(state)}</span>`;
 const list=xs=>xs.length?`<ul class="mj-notes">${xs.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'';
 const chosen=()=>st.read.clients.filter(c=>st.clients.has(c.project_id));
 const resultsHtml=()=>!st.results?'':`<section class="page-alert ${st.results.problems.length?'wait':''}" role="status"><strong>${esc(st.results.text)}</strong>${st.results.problems.length?`<details${st.results.problems.length<9?' open':''}><summary>Not done (${st.results.problems.length})</summary><ul>${st.results.problems.map(p=>`<li><b>${esc(p.where)}</b>: ${esc(p.reason)}</li>`).join('')}</ul></details>`:''}</section>`;

 // The year at a glance: one row for each client, one column for each month, for the record that was chosen.
 const gridPane=()=>{
  const r=st.read;if(!r.clients.length)return '<p class="muted">No active accounting or tax engagement is available to you.</p>';
  const need=c=>c.months.filter(m=>!['ok'].includes(m[st.column].tone)).length,rows=st.need?r.clients.filter(need):r.clients;
  return `<div class="grid"><label>Show<select data-cu-column>${COLUMNS.map(([k,l])=>`<option value="${k}"${st.column===k?' selected':''}>${esc(l)}</option>`).join('')}</select></label><label>Find a client<input type="search" data-cu-find></label><label class="check"><input type="checkbox" data-cu-need${st.need?' checked':''}> Only clients with something left</label></div>
   <div class="actions"><button type="button" data-cu-all="yes">Tick all shown</button><button type="button" data-cu-all="no">Untick all</button><span class="muted"><span data-cu-count>${st.clients.size}</span> ticked</span></div>
   ${rows.length?`<div class="scroll"><table class="cu-grid"><thead><tr><th>Client</th>${r.months.map(m=>`<th>${esc(monthName(m+'-01').slice(0,3))}</th>`).join('')}</tr></thead><tbody>${rows.map(c=>`<tr data-cu-name="${esc(c.client_name.toLowerCase())}"><td><label class="check"><input type="checkbox" data-cu-client="${esc(c.project_id)}"${st.clients.has(c.project_id)?' checked':''}> ${esc(c.client_name)}</label>${c.has_year?c.year_open?'':'<small>The ledger year is closed</small>':'<small>No ledger year yet</small>'}</td>${c.months.map(m=>`<td><button type="button" class="cu-cell" data-cu-month="${esc(c.project_id+'|'+m.month)}" aria-label="${esc(`${c.client_name}, ${monthName(m.month+'-01')}: ${m[st.column].state}`)}">${tag(m[st.column].state,m[st.column].tone)}</button></td>`).join('')}</tr>`).join('')}</tbody></table></div>`:'<p>Every client is complete for this record.</p>'}`;
 };

 const what=i=>`${i.kind==='Sales'&&i.source_type==='Z_REPORT'?'Z report sales':i.kind} ${i.starts_on.slice(0,7)===i.ends_on.slice(0,7)?monthName(i.starts_on):`${dayName(i.starts_on)} to ${dayName(i.ends_on)}`}`;
 const sumRow=(i,tick)=>`<tr><td>${tick?`<input type="checkbox" data-cu-pick="${esc(i.import_id)}" aria-label="Choose ${esc(i.client_name+', '+what(i))}"${st.picked.has(i.import_id)?' checked':''}>`:''}</td><td><b>${esc(i.client_name)}</b><small>${esc(what(i))}</small></td><td>${i.figures.map(([l,v])=>`<small>${esc(l)}: ${l==='Employees'?esc(v):money(v)}</small>`).join('')}</td><td>${list([...i.held,...i.know])}${i.notes?`<small>Note: ${esc(i.notes)}</small>`:''}</td><td>${esc(i.prepared_by_name||'')}</td><td><button type="button" data-cu-open="${esc(i.project_id+'|'+i.import_id)}">Open</button></td></tr>`;
 const sumTable=(rows,tick)=>`<div class="scroll"><table><thead><tr><th></th><th>Client and period</th><th>Figures (KES)</th><th>What to know</th><th>Prepared by</th><th></th></tr></thead><tbody>${rows.map(i=>sumRow(i,tick)).join('')}</tbody></table></div>`;
 const importsPane=()=>{
  if(!st.sums)return '<p class="muted" role="status">Loading…</p>';
  const all=st.sums.imports,drafts=all.filter(i=>i.can_submit),ready=all.filter(i=>i.can_decide&&!i.held.length),held=all.filter(i=>i.can_decide&&i.held.length),wait=all.filter(i=>i.mine&&i.status==='Submitted');
  return `${st.sums.more?'<p class="page-alert wait" role="status">Only the first 500 are shown. Decide these first, then open the page again.</p>':''}
   ${reviews()?`<section><h3>Ready to confirm together (${ready.length})</h3>${ready.length?`<div class="actions"><button type="button" data-cu-picks="ready">Tick all</button><button type="button" data-cu-picks="none">Untick all</button></div>${sumTable(ready,true)}
    <form class="mj-decide" data-cu-decide><label>Your note<textarea name="note" rows="2" minlength="${esc(st.sums.min_note)}" maxlength="4000" required></textarea></label><label class="check"><input type="checkbox" name="reviewed"> I compared the ticked summaries with their files.</label><div class="actions"><button type="submit" class="primary" value="Confirmed">Confirm the ticked summaries</button><button type="submit" value="Returned">Return the ticked summaries</button></div></form>`:'<p class="muted">Nothing is waiting that you can confirm in a group.</p>'}</section>
   ${held.length?`<section><h3>Open these one by one (${held.length})</h3>${sumTable(held,false)}</section>`:''}`:''}
   ${drafts.length?`<section><h3>Your drafts to submit (${drafts.length})</h3>${sumTable(drafts,true)}<div class="actions"><button type="button" data-cu-picks="drafts">Tick all</button><button type="button" class="primary" data-cu-submit-sums>Submit the ticked drafts</button></div></section>`:''}
   ${wait.length?`<section><h3>You prepared these, so another person decides (${wait.length})</h3>${sumTable(wait,false)}</section>`:''}${!all.length?'<p>No sales or payroll summary is waiting for you.</p>':''}`;
 };

 const vatKey=(v,b)=>`${v.project_id}|${v.month}|${b.key}`;
 const vatHtml=()=>{
  if(!st.vat)return '';
  const good=st.vat.filter(v=>v.batches.some(b=>!b.mine)&&v.can_confirm),mixed=[...new Map(good.filter(v=>v.mixed).map(v=>[v.project_id,v.client_name])).entries()],left=st.vat.filter(v=>v.lines);
  return `<h4>Purchase VAT to confirm</h4>${good.length?`<div class="scroll"><table><thead><tr><th></th><th>Client and month</th><th>Account</th><th>VAT rate</th><th>Lines</th><th>Net KES</th><th>VAT KES</th></tr></thead><tbody>${good.flatMap(v=>v.batches.filter(b=>!b.mine).map(b=>`<tr><td><input type="checkbox" data-cu-vat="${esc(vatKey(v,b))}" aria-label="Choose ${esc(`${v.client_name}, ${monthName(v.month+'-01')}, ${b.account_name}`)}"${st.vatPicked.has(vatKey(v,b))?' checked':''}></td><td><b>${esc(v.client_name)}</b><small>${esc(monthName(v.month+'-01'))}</small></td><td>${esc(b.account_code)} ${esc(b.account_name)}</td><td>${esc(b.rate)}</td><td>${esc(b.n)}</td><td>${money(b.net)}</td><td>${money(b.vat)}</td></tr>`)).join('')}</tbody></table></div>
   <form class="mj-decide" data-cu-vat-form>${mixed.map(([id,name])=>`<label>${esc(name)} also makes exempt sales. What are these purchases used for?<select name="used|${esc(id)}" required><option value="">Choose…</option><option value="Taxable">Taxable sales only (full claim)</option><option value="Mixed">Both taxable and exempt sales (share the VAT)</option><option value="Exempt">Exempt sales only (no claim)</option></select></label>`).join('')}<label>What you checked<textarea name="note" rows="2" minlength="10" maxlength="1000" required></textarea></label><label class="check"><input type="checkbox" name="reviewed"> I read the ticked batches.</label><div class="actions"><button type="submit" class="primary">Confirm the ticked batches</button></div></form>`:'<p class="muted">No batch agrees with an eTIMS export that you can confirm.</p>'}
   ${left.length?`<details><summary>Lines that still need someone (${left.length} months)</summary><ul>${left.map(v=>`<li><b>${esc(v.client_name)}, ${esc(monthName(v.month+'-01'))}</b>: ${esc(v.matched)} of ${esc(count(v.lines,'line'))} agree. ${esc(v.warning||v.held.map(h=>`${h.n}: ${h.reason}`).join(' '))}${v.batches.some(b=>b.mine)?' You imported some of them, so another person confirms those.':''}</li>`).join('')}</ul></details>`:''}`;
 };
 const runPane=()=>{
  const cs=chosen();if(!cs.length)return '<p>Tick the clients under The year first.</p>';
  const closed=cs.filter(c=>!c.year_open),jobs=cells('journals').length;
  return `<p><strong>${esc(count(cs.length,'client'))}</strong>: ${esc(cs.map(c=>c.client_name).join(', '))}</p>${closed.length?`<p class="page-alert wait" role="status">No open ledger year, so they are left out of the journals: ${esc(closed.map(c=>c.client_name).join(', '))}. A Manager opens the year in the client ledger.</p>`:''}
   <div class="grid"><label>From<select data-cu-span="first">${st.read.months.map(m=>`<option value="${m}"${st.first===m?' selected':''}>${esc(monthName(m+'-01'))}</option>`).join('')}</select></label><label>To<select data-cu-span="last">${st.read.months.map(m=>`<option value="${m}"${st.last===m?' selected':''}>${esc(monthName(m+'-01'))}</option>`).join('')}</select></label></div>
   <section><h3>1. Purchase VAT</h3><p>Read what agrees with each client's eTIMS export, then confirm it in batches.</p><div class="actions"><button type="button" data-cu-run="vat">Read the purchase VAT</button></div>${vatHtml()}</section>
   <section><h3>2. Draft the journals</h3><p>Sales, purchases, payroll, stock, depreciation and bank, for ${esc(count(jobs,'client month'))} with records. A second press adds only what is new.</p><div class="actions"><button type="button" class="primary" data-cu-run="draft"${jobs?'':' disabled'}>Draft the journals</button></div></section>
   <section><h3>3. Submit your drafts</h3><p>Only drafts that agree with their records are sent. The others stay in the month for you to open.</p><div class="actions"><button type="button" data-cu-run="submit"${jobs?'':' disabled'}>Submit my drafts that agree</button></div></section>`;
 };
 // The client months a run covers: those that hold something to work on.
 function cells(kind){
  return chosen().filter(c=>kind==='vat'||c.year_open).flatMap(c=>c.months.filter(m=>m.month>=st.first&&m.month<=st.last&&(kind==='vat'?HAS(m.purchases):[m.sales,m.purchases,m.payroll,m.bank].some(HAS)||m.journals.state!=='None')).map(m=>({project_id:c.project_id,client_name:c.client_name,month:m.month,where:`${c.client_name}, ${monthName(m.month+'-01')}`})));
 }

 const mapPane=()=>{
  if(!lead())return '<p>A Manager or Partner prepares the payroll mapping.</p>';if(!st.maps)return '<p class="muted" role="status">Loading…</p>';
  const cs=st.maps.clients,from=cs.filter(c=>c.active.length),without=cs.filter(c=>c.payroll&&!c.active.length&&!c.drafts.length),drafts=cs.filter(c=>c.drafts.length),partner=st.read.me.category_code==='PARTNER';
  const codes=ms=>`<table><tbody>${ms.map(m=>`<tr><td>${esc(m.code)}</td><td>${esc(m.account)} ${esc(m.account_name||'')}</td></tr>`).join('')}</tbody></table>`,src=from.find(c=>c.client_id===st.source);
  return `<section><h3>Payroll clients with no mapping (${without.length})</h3>${!without.length?'<p>Every client with a payroll has a mapping or drafts.</p>':!from.length?'<p>No client has an approved payroll mapping to copy. Propose one in the client ledger, under Routing map.</p>':`<label>Copy the approved mapping of<select data-cu-source><option value="">Choose a client…</option>${from.map(c=>`<option value="${esc(c.client_id)}"${st.source===c.client_id?' selected':''}>${esc(c.client_name)} (${esc(count(c.active.length,'code'))})</option>`).join('')}</select></label>${src?`<details><summary>What will be copied</summary>${codes(src.active)}</details>`:''}
   <div class="na-clients">${without.map(c=>`<label class="check"><input type="checkbox" data-cu-copy="${esc(c.client_id)}"${st.copy.has(c.client_id)?' checked':''}> ${esc(c.client_name)}</label>`).join('')}</div><div class="actions"><button type="button" data-cu-copies>Tick all</button><button type="button" class="primary" data-cu-map-copy>Save as drafts from 1 January ${esc(st.read.year)}</button></div>`}</section>
   <section><h3>Drafts waiting for a Partner (${drafts.length})</h3>${drafts.length?`<div class="scroll"><table><thead><tr><th></th><th>Client</th><th>Codes and accounts</th><th>Proposed by</th></tr></thead><tbody>${drafts.map(c=>{const mine=c.drafts.some(m=>m.mine);return `<tr><td>${partner&&!mine?`<input type="checkbox" data-cu-approve="${esc(c.client_id)}" aria-label="Choose ${esc(c.client_name)}"${st.approve.has(c.client_id)?' checked':''}>`:''}</td><td><b>${esc(c.client_name)}</b></td><td><details><summary>${esc(count(c.drafts.length,'code'))}</summary>${codes(c.drafts)}</details></td><td>${esc([...new Set(c.drafts.map(m=>m.by))].join(', '))}${mine?'<small>You proposed these, so another Partner approves them</small>':''}</td></tr>`;}).join('')}</tbody></table></div>${partner?'<label class="check"><input type="checkbox" data-cu-map-read> I read the codes and accounts of the ticked clients.</label><div class="actions"><button type="button" class="primary" data-cu-map-approve>Approve the ticked clients</button></div>':'<p class="muted">A Partner who did not propose them approves them.</p>'}`:'<p class="muted">None.</p>'}</section>`;
 };

 const TABS=()=>[{code:'grid',label:'The year',count:0},{code:'imports',label:'Sales and payroll',count:(st.sums?.imports||[]).filter(i=>i.can_decide||i.can_submit).length},...(lead()?[{code:'map',label:'Payroll mapping',count:0}]:[]),{code:'run',label:'Journals and VAT',count:0}];
 const html=()=>pageFrame({title:'Catch up '+st.read.year,summary:'Bring a year up to date for many clients at once',help:HELP,esc,more:[{label:'Back to Monthly work',data:{'data-cu-back':'1'}},...(Number(st.read.year)>2025?[{label:'Open '+(Number(st.read.year)-1),data:{'data-cu-year':String(Number(st.read.year)-1)}}]:[]),...(st.read.year<st.read.today.slice(0,4)?[{label:'Open '+(Number(st.read.year)+1),data:{'data-cu-year':String(Number(st.read.year)+1)}}]:[])],
  tabs:{active:st.tab,attribute:'data-cu-tab',panel:'cuPane',tabs:TABS()}})+`<div id="cuPane" role="tabpanel"><p id="cuProgress" role="status" aria-live="polite"></p>${resultsHtml()}${st.tab==='imports'?importsPane():st.tab==='map'?mapPane():st.tab==='run'?runPane():gridPane()}</div>`;
 function paint(){modal('Catch up '+st.read.year,html(),null,null,{refreshWorkspace:false});wire();}
 async function readGrid(year=st.read.year){const mine=st,r=await request({action:'catch_up_read',year});if(st!==mine)return;st.read=r;if(!r.months.includes(st.first)||!r.months.includes(st.last)){st.first=r.months[0];st.last=r.months.at(-1);}const live=new Set(r.clients.map(c=>c.project_id));st.clients=new Set([...st.clients].filter(id=>live.has(id)));}
 async function loadSums(){const mine=st,s=await request({action:'catch_up_imports',year:st.read.year});if(st!==mine)return;st.sums=s;st.picked=new Set();}
 async function loadMaps(){const mine=st,m=await request({action:'catch_up_mappings',year:st.read.year});if(st!==mine)return;st.maps=m;st.copy=new Set();st.approve=new Set();if(!m.clients.some(c=>c.client_id===st.source&&c.active.length))st.source='';}
 async function tab(code){const mine=st;st.tab=code;st.results=null;const need=code==='imports'&&!st.sums?loadSums:code==='map'&&!st.maps?loadMaps:null;paint();if(need){await need();if(here(mine)&&st.tab===code)paint();}}
 async function busy(button,label,fn){if(st.busy)return;st.busy=true;const mine=st,was=button?.textContent;if(button){button.disabled=true;button.textContent=label;}try{await fn();}catch(e){if(st===mine)notice(e.message||'That could not be done.',true);}finally{mine.busy=false;if(button?.isConnected){button.disabled=false;button.textContent=was;}}}
 // Runs one request after another and names what could not be done. It stops when the page is left; what was done stays done.
 async function each(items,label,fn){
  const mine=st,problems=[];let i=0;
  for(const x of items){
   if(!here(mine))return null;
   const p=document.querySelector('#cuProgress');if(p)p.textContent=`${label} ${++i} of ${items.length}: ${x.where}. Keep this page open.`;
   try{await fn(x,problems);}catch(e){problems.push({where:x.where,reason:e.message||'It could not be done.'});}
  }
  return here(mine)?problems:null;
 }
 async function decideSums(ids,body,verb){
  const rows=st.sums.imports.filter(i=>ids.has(i.import_id)),parts=[];if(!rows.length)throw Error('Tick at least one summary.');
  for(let i=0;i<rows.length;i+=st.sums.max)parts.push({where:`${rows[i].client_name} and others`,rows:rows.slice(i,i+st.sums.max)});
  let done=0;const problems=await each(parts,'Saving group',async(x,bad)=>{const r=await request({...body,imports:x.rows.map(i=>({import_id:i.import_id,revision:i.revision}))});done+=r.done;for(const q of r.refused)bad.push({where:`${q.client_name}, ${q.kind.toLowerCase()} ${monthName(q.starts_on)}`,reason:q.reason});});
  if(!problems)return;await Promise.all([loadSums(),readGrid()]);st.results={text:`${count(done,'summary','summaries')} ${verb}.`,problems};paint();
 }
 const RUN={
  async vat(){const todo=cells('vat');if(!todo.length)throw Error('These clients have no purchases in these months.');const got=[],problems=await each(todo,'Reading',async x=>{const v=await request({action:'month_vat_read',project_id:x.project_id,month:x.month});if(v.lines)got.push(v);});if(!problems)return;st.vat=got;st.vatPicked=new Set(got.flatMap(v=>v.can_confirm?v.batches.filter(b=>!b.mine).map(b=>vatKey(v,b)):[]));st.results={text:got.length?`${count(got.length,'client month')} with purchases to confirm.`:'All purchases of these months are confirmed.',problems};paint();},
  async draft(){let made=0,fresh=0;const problems=await each(cells('journals'),'Drafting',async(x,bad)=>{const r=await request({action:'month_journals_draft',project_id:x.project_id,month:x.month,confirm_banks:[]});made+=r.made||0;fresh+=r.refreshed||0;for(const s of r.skipped||[])bad.push({where:`${x.where}, ${s.label}`,reason:s.reason});for(const g of r.groups||[])if(g.state==='Blocked')bad.push({where:`${x.where}, ${g.label}`,reason:[...g.problems,...g.left.map(l=>`${l.n} not ready: ${l.reason}`)].join(' ')||'It is not ready.'});});
   if(!problems)return;await readGrid();st.results={text:`${count(made,'journal')} drafted${fresh?`, ${fresh} brought up to date`:''}. Nothing is posted.`,problems};paint();},
  async submit(){let sent=0;const problems=await each(cells('journals'),'Submitting',async(x,bad)=>{const base={project_id:x.project_id,month:x.month},r=await request({action:'month_journals_read',...base}),mine=(r.journals||[]).filter(j=>j.can_submit),ok=mine.filter(j=>!j.stale&&j.tie?.ok);
    for(const j of mine)if(!ok.includes(j))bad.push({where:`${x.where}, ${j.reference}`,reason:j.stale?'The records changed after it was drafted. Draft the journals again.':j.tie?'It differs from its records. Open it.':'It was typed by staff. Open it, compare it with the evidence and submit it there.'});
    if(!ok.length)return;const s=await request({action:'month_journals_submit',...base,journals:ok.map(j=>({journal_id:j.journal_id,revision:j.revision}))});sent+=s.sent;for(const k of s.skipped||[])bad.push({where:`${x.where}, ${k.label}`,reason:k.reason});});
   if(!problems)return;await readGrid();st.results={text:`${count(sent,'journal')} submitted.`,problems};paint();}
 };
 async function confirmVat(f){
  const used=id=>f.get('used|'+id)||null,todo=st.vat.map(v=>({v,where:`${v.client_name}, ${monthName(v.month+'-01')}`,keys:new Set(v.batches.filter(b=>st.vatPicked.has(vatKey(v,b))).map(b=>b.key))})).filter(x=>x.keys.size);
  if(!todo.length)throw Error('Tick at least one batch.');if(!f.has('reviewed'))throw Error('Tick the box to confirm that you read these batches.');
  let done=0;const kept=[];
  const problems=await each(todo,'Confirming',async x=>{
   const base={project_id:x.v.project_id,month:x.v.month};let v=x.v,left=1;
   while(left){const now=v.batches.filter(b=>x.keys.has(b.key));if(!now.length)throw Error('The batches changed. Read the purchase VAT again.');
    const r=await request({action:'month_vat_confirm',...base,batches:now.map(b=>b.key),seen:Object.fromEntries(now.map(b=>[b.key,{n:b.n,vat:b.vat}])),note:f.get('note'),input_attribution:used(x.v.project_id),confirm_reviewed:true});done+=r.confirmed;left=r.left;if(left)v=await request({action:'month_vat_read',...base});}
   kept.push(x.v);});
  if(!problems)return;st.vat=st.vat.filter(v=>!kept.includes(v));st.vatPicked=new Set();await readGrid();st.results={text:`${count(done,'line')} confirmed. Read the purchase VAT again to see what is left.`,problems};paint();
 }
 function wire(){
  const el=document.querySelector('#editorBody');if(!el)return;
  const on=(s,fn)=>el.querySelectorAll(s).forEach(fn),tick=(set,v,yes)=>set[yes?'add':'delete'](v),say=e=>notice(e.message||'That could not be loaded.',true);
  // While a run is going, its page stays as it is.
  const free=fn=>(...x)=>{if(st.busy)notice('Wait until the work on this page is done.',true);else fn(...x);};
  on('[data-cu-tab]',b=>b.onclick=free(()=>void tab(b.dataset.cuTab).catch(say)));on('[data-cu-back]',b=>b.onclick=()=>void openMonth(null));on('[data-cu-year]',b=>b.onclick=free(()=>void open(b.dataset.cuYear).catch(say)));
  on('[data-cu-column]',s=>s.onchange=()=>{st.column=s.value;paint();});on('[data-cu-need]',c=>c.onchange=()=>{st.need=c.checked;paint();});
  on('[data-cu-find]',i=>i.oninput=()=>{const q=i.value.trim().toLowerCase();on('[data-cu-name]',r=>{r.hidden=!r.dataset.cuName.includes(q);});});
  const counted=()=>{st.vat=null;on('[data-cu-count]',t=>{t.textContent=st.clients.size;});};
  on('[data-cu-client]',c=>c.onchange=()=>{tick(st.clients,c.dataset.cuClient,c.checked);counted();});
  on('[data-cu-all]',b=>b.onclick=()=>{const yes=b.dataset.cuAll==='yes';if(!yes)st.clients.clear();on('[data-cu-name]',r=>{if(yes&&r.hidden)return;const c=r.querySelector('input');c.checked=yes;tick(st.clients,c.dataset.cuClient,yes);});counted();});
  on('[data-cu-month]',b=>b.onclick=()=>{const [p,m]=b.dataset.cuMonth.split('|');void openJournals(p,m);});
  on('[data-cu-pick]',c=>c.onchange=()=>tick(st.picked,c.dataset.cuPick,c.checked));
  on('[data-cu-picks]',b=>b.onclick=()=>{const k=b.dataset.cuPicks;for(const i of st.sums.imports){if(k==='ready'&&i.can_decide&&!i.held.length||k==='drafts'&&i.can_submit)st.picked.add(i.import_id);if(k==='none'&&i.can_decide)st.picked.delete(i.import_id);}on('[data-cu-pick]',c=>{c.checked=st.picked.has(c.dataset.cuPick);});});
  on('[data-cu-open]',b=>b.onclick=free(()=>{const [p,i]=b.dataset.cuOpen.split('|');void openSummary(p,i);}));
  const of=k=>new Set(st.sums.imports.filter(i=>i[k]&&st.picked.has(i.import_id)).map(i=>i.import_id));
  on('[data-cu-decide]',f=>f.onsubmit=e=>{e.preventDefault();const decision=e.submitter?.value,v=new FormData(f);if(decision)void busy(e.submitter,'Saving…',async()=>{if(decision==='Confirmed'&&!v.has('reviewed'))throw Error('Tick the box to confirm that you compared these summaries with their files.');await decideSums(of('can_decide'),{action:'catch_up_imports_decide',decision,note:v.get('note'),confirm_reviewed:v.has('reviewed')},decision==='Confirmed'?'confirmed':'returned');});});
  on('[data-cu-submit-sums]',b=>b.onclick=()=>void busy(b,'Submitting…',()=>decideSums(of('can_submit'),{action:'catch_up_imports_submit'},'submitted')));
  on('[data-cu-span]',s=>s.onchange=free(()=>{st[s.dataset.cuSpan]=s.value;if(st.first>st.last)st[s.dataset.cuSpan==='first'?'last':'first']=s.value;st.vat=null;paint();}));
  on('[data-cu-run]',b=>b.onclick=()=>void busy(b,'Working…',RUN[b.dataset.cuRun]));
  on('[data-cu-vat]',c=>c.onchange=()=>tick(st.vatPicked,c.dataset.cuVat,c.checked));on('[data-cu-vat-form]',f=>f.onsubmit=e=>{e.preventDefault();const v=new FormData(f);void busy(e.submitter,'Confirming…',()=>confirmVat(v));});
  on('[data-cu-source]',s=>s.onchange=()=>{st.source=s.value;paint();});on('[data-cu-copy]',c=>c.onchange=()=>tick(st.copy,c.dataset.cuCopy,c.checked));on('[data-cu-copies]',b=>b.onclick=()=>on('[data-cu-copy]',c=>{c.checked=true;st.copy.add(c.dataset.cuCopy);}));on('[data-cu-approve]',c=>c.onchange=()=>tick(st.approve,c.dataset.cuApprove,c.checked));
  const maps=async(ids,label,text,fn)=>{let n=0;const todo=st.maps.clients.filter(c=>ids.has(c.client_id)).map(c=>({...c,where:c.client_name}));if(!todo.length)throw Error('Tick at least one client.');const problems=await each(todo,label,async(c,bad)=>{n+=await fn(c,bad);});if(!problems)return;await loadMaps();st.results={text:text(n),problems};paint();};
  on('[data-cu-map-copy]',b=>b.onclick=()=>void busy(b,'Saving…',async()=>{if(!st.source)throw Error('Choose the client to copy from.');const from=st.source;await maps(st.copy,'Saving',n=>`${count(n,'code')} saved as drafts. A Partner who did not propose them approves them.`,async(c,bad)=>{const r=await request({action:'routing_map_copy',client_id:c.client_id,from_client_id:from,effective_from:st.read.year+'-01-01',modules:['Payroll']});for(const q of r.skipped||[])bad.push({where:`${c.client_name}${q.routing_code?', '+q.routing_code:''}`,reason:q.issues.join(' ')});return r.saved;});}));
  on('[data-cu-map-approve]',b=>b.onclick=()=>void busy(b,'Approving…',async()=>{if(!el.querySelector('[data-cu-map-read]')?.checked)throw Error('Tick the box to confirm that you read the codes and accounts.');await maps(st.approve,'Approving',n=>`${count(n,'code')} approved.`,async c=>(await request({action:'routing_map_approve_batch',client_id:c.client_id,routing_ids:c.drafts.map(m=>m.routing_id)})).approved);}));
 }
 const fresh=()=>({read:null,tab:'grid',column:'sales',need:false,clients:new Set(),picked:new Set(),sums:null,maps:null,source:'',copy:new Set(),approve:new Set(),vat:null,vatPicked:new Set(),results:null,busy:false,first:'',last:''});
 async function open(year,{clients=[],column=''}={}){const mine=st=fresh(),r=await request({action:'catch_up_read',year:String(year||new Date(Date.now()+3*3600000).getUTCFullYear())});if(st!==mine)return;st.read=r;st.first=r.months[0];st.last=r.months.at(-1);const here=new Set(r.clients.map(x=>x.project_id));st.clients=new Set(clients.filter(id=>here.has(id)));if(COLUMNS.some(([k])=>k===column))st.column=column;paint();}
 return {open,_test:{html,cells,set:x=>{st={...fresh(),...x};st.first||=st.read.months[0];st.last||=st.read.months.at(-1);return st;}}};
}
