// The approved routing map (build 2802). One list per client of which of the client's accounts a routing code posts to, for purchases, sales and payroll.
// A Manager or Partner proposes a mapping; a Partner who did not propose it approves it. An approved mapping is ended on a date or withdrawn with a reason, never edited.
// Once approved, every purchase row with that routing code and an invoice date inside the mapping is mapped automatically as "Mapped, awaiting review". Nothing is posted.
const e0=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const day=v=>v?String(v).slice(0,10):'';
export const ROUTING_NOTE='A routing code says which of the client\'s accounts a purchase, sale or payroll line belongs to. For purchases, a pair that follows the approved charts is mapped by itself; any other pair needs a mapping approved for this client. Both uploaded codes are required for automatic mapping. Rows with no approved mapping, or more than one, are listed with the reason. Nothing is posted by a mapping.';
export function mapRows(maps,{me,esc=e0}){
 const mine=me?.staff_id,leader=['PARTNER','MANAGER'].includes(me?.category_code),partner=me?.category_code==='PARTNER';
 return (maps||[]).map(m=>{
  const acts=[m.status==='Draft'&&partner&&m.created_by!==mine?`<button type="button" data-rm="approve" data-id="${esc(m.routing_id)}" data-rev="${esc(m.revision)}">Approve</button>`:'',
   m.status==='Active'&&leader&&!m.effective_to?`<button type="button" data-rm="end" data-id="${esc(m.routing_id)}" data-rev="${esc(m.revision)}">End on a date</button>`:'',
   m.status!=='Inactive'&&(leader||m.status==='Draft'&&m.created_by===mine)?`<button type="button" data-rm="withdraw" data-id="${esc(m.routing_id)}" data-rev="${esc(m.revision)}">Withdraw</button>`:''].join(' ');
  const state=m.status==='Active'?(m.effective_to?'Ended':'Approved'):m.status==='Draft'?'Waiting for approval':'Withdrawn';
  return `<tr data-status="${esc(m.status)}"><td>${esc(m.module)}</td><td><b>${esc(m.routing_code)}</b><small>Version ${esc(m.version||1)}</small>${m.item_code?`<small>TB item code ${esc(m.item_code)}</small>`:''}</td><td>${esc(m.erp_account_code)} · ${esc(m.account_name||'')}${m.side?`<small>${esc(m.side)}</small>`:''}</td><td>${esc(day(m.effective_from))} to ${m.effective_to?esc(day(m.effective_to)):'open'}</td><td><span class="badge ${m.status==='Active'&&!m.effective_to?'good':m.status==='Draft'?'warn':''}">${esc(state)}</span>${m.approved_by_name?`<small>${esc(m.approved_by_name)}</small>`:m.created_by_name?`<small>Proposed by ${esc(m.created_by_name)}</small>`:''}${m.closed_reason?`<small>${esc(m.closed_reason)}</small>`:''}</td><td>${acts}</td></tr>`;
 }).join('');
}
// The Manager's queue (firm approval rule): valid routing code and TB code pairs from uploads that have no approved mapping. Nothing here is mapped or posted.
export function queueRows(queue,{esc=e0}={}){
 const pairs=queue?.pairs||[];
 return pairs.map(x=>`<tr data-state="${esc(x.state)}"><td><b>${esc(x.routing_code)}</b></td><td>${esc(x.tb_code)}${x.account_name?` · ${esc(x.account_name)}`:''}</td><td>${esc(x.rows)}</td><td>${esc(x.first_date)}${x.last_date!==x.first_date?' to '+esc(x.last_date):''}</td><td>${esc(x.state)}${x.drafted_by_name?`<small>Proposed by ${esc(x.drafted_by_name)}</small>`:''}</td><td>${queue.can_propose&&!x.draft_id?`<button type="button" data-rm="suggest" data-rc="${esc(x.routing_code)}" data-tb="${esc(x.tb_code)}">Propose this mapping</button>`:''}</td></tr>`).join('');
}
// Files that use the stock code of the other stock method (31 Dec 2026). The standard account for the same goods is proposed once and approved by a Partner; the uploaded code stays on the line.
export function translationPanel(queue,{esc=e0}={}){
 const list=queue?.translations||[];if(!list.length)return '';
 return `<section class="info full" id="routingTranslations"><h3>Stock codes to change for this client</h3><p>These lines use a Periodic purchase account, but the client is on Perpetual stock. Check the stock method first. If it is right, a Manager proposes the change once and a Partner who did not propose it approves it. The code in the file stays on every line.</p><div class="scroll"><table><thead><tr><th>Code in the file</th><th>Client account</th><th>Lines</th><th>Net KES</th><th>Dates</th><th></th></tr></thead><tbody>${list.map(x=>`<tr><td><b>${esc(x.routing_code)} / ${esc(x.tb_code)}</b><small>${esc(x.account_name||'')}</small></td><td>${x.to_code?`${esc(x.to_code)} · ${esc(x.to_name||'')}`:'No standard account. Choose it on the lines, with a reason.'}</td><td>${esc(x.rows)}</td><td>${esc(Number(x.net||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}))}</td><td>${esc(x.first_date)}${x.last_date!==x.first_date?' to '+esc(x.last_date):''}</td><td>${x.draft_id?`Waiting for a Partner<small>Proposed by ${esc(x.drafted_by_name||'')}</small>`:x.to_code&&queue.can_propose?`<button type="button" data-rm="translate" data-rc="${esc(x.routing_code)}" data-tb="${esc(x.tb_code)}">Propose this change</button>`:''}</td></tr>`).join('')}</tbody></table></div></section>`;
}
// Supplier aliases (build 2899, amendment F): which approved routing code and TB item code a supplier's exact text uses. An alias never approves a pair; it is dated and never edited.
export const ALIAS_NOTE='Supplier aliases are retained in the register. Automatic purchase mapping uses both codes supplied by the file and the dated Partner-approved pair.';
export function aliasRows(list,{me,esc=e0}={}){
 const mine=me?.staff_id,leader=['PARTNER','MANAGER'].includes(me?.category_code),partner=me?.category_code==='PARTNER';
 return (list||[]).map(x=>{
  const acts=[x.status==='Draft'&&partner&&x.created_by!==mine?`<button type="button" data-rm="alias-approve" data-id="${esc(x.alias_id)}" data-rev="${esc(x.revision)}">Approve</button>`:'',
   x.status==='Active'&&leader&&!x.effective_to?`<button type="button" data-rm="alias-end" data-id="${esc(x.alias_id)}" data-rev="${esc(x.revision)}">End on a date</button>`:'',
   x.status!=='Inactive'&&leader?`<button type="button" data-rm="alias-withdraw" data-id="${esc(x.alias_id)}" data-rev="${esc(x.revision)}">Withdraw</button>`:''].join(' ');
  const state=x.status==='Active'?(x.effective_to?'Ended':'Approved'):x.status==='Draft'?'Waiting for approval':'Withdrawn';
  return `<tr data-status="${esc(x.status)}"><td><b>${esc(x.party_label)}</b>${x.description_key?`<small>Description: ${esc(x.description_key)}</small>`:''}</td><td>${esc(x.routing_code)}</td><td>${esc(x.item_code)}${x.account_name?` · ${esc(x.account_name)}`:''}</td><td>${esc(day(x.effective_from))}${x.effective_to?' to '+esc(day(x.effective_to)):' onwards'}</td><td>${esc(state)}${x.created_by_name?`<small>Proposed by ${esc(x.created_by_name)}</small>`:''}${x.approved_by_name?`<small>Approved by ${esc(x.approved_by_name)}</small>`:''}${x.closed_reason?`<small>${esc(x.closed_reason)}</small>`:''}</td><td>${acts}</td></tr>`;
 }).join('');
}
// Firm-wide mappings (27 Dec 2026): approve a pair once and every client uses it, unless the client has its own mapping or an exception.
export const FIRM_NOTE='A firm-wide mapping says which account a routing code and TB code pair belongs to, for every client. Pairs that follow the approved charts no longer need one. A Manager proposes it and a Partner who did not propose it approves it once. The client\'s own mapping always comes first, and each client\'s chart, activity and supplier rules are still checked. Nothing is posted by a mapping.';
export function firmRows(maps,{me,esc=e0}){
 const partner=me?.category_code==='PARTNER';
 return (maps||[]).map(m=>{
  const mineOnly=m.created_by===me?.staff_id,state=m.status==='Active'?(m.effective_to?'Ended':'Approved'):m.status==='Draft'?'Waiting for a Partner':'Withdrawn',ids=`data-id="${esc(m.routing_id)}" data-rev="${esc(m.revision)}"`;
  const acts=[m.status==='Draft'&&partner&&!mineOnly?`<button type="button" class="primary" data-fr="approve" ${ids}>Approve</button>`:'',m.status==='Active'&&!m.effective_to?`<button type="button" data-fr="end" ${ids}>End on a date</button>`:'',m.status!=='Inactive'?`<button type="button" data-fr="withdraw" ${ids}>Withdraw</button>`:''].join(' ');
  return `<tr data-status="${esc(m.status)}"><td><b>${esc(m.routing_code)}</b></td><td>${esc(m.item_code)} · ${esc(m.account_name||'')}</td><td>${esc(day(m.effective_from))} ${m.effective_to?'to '+esc(day(m.effective_to)):'onwards'}</td><td>${esc(state)}<small>${m.approved_by_name?'Approved by '+esc(m.approved_by_name):'Proposed by '+esc(m.created_by_name||'')}</small>${m.closed_reason?`<small>${esc(m.closed_reason)}</small>`:''}</td><td>${acts}</td></tr>`;
 }).join('');
}
export function firmPairRows(pairs,{canPropose=true,esc=e0}={}){
 return (pairs||[]).map(x=>`<tr><td>${canPropose&&x.follows_chart&&!x.state?`<input type="checkbox" name="pair" value="${esc(x.routing_code+'|'+x.item_code)}" checked aria-label="${esc('Propose '+x.routing_code+' / '+x.item_code)}">`:''}</td><td><b>${esc(x.routing_code||'(blank)')}</b></td><td>${esc(x.item_code)}${x.account_name?' · '+esc(x.account_name):''}</td><td>${esc(x.rows)}</td><td>${esc(x.clients)}</td><td>${esc(x.state==='Draft'?'Waiting for a Partner':x.state==='Active'?'Approved; some lines are held for this client or date':x.follows_chart?'Not proposed yet':'Does not match the chart of accounts. Correct the file, or approve it for the one client')}</td></tr>`).join('');
}
// Map every waiting line that now has an approved pair, one page at a time. Each page is saved as it finishes, so it can be run again after a dropped connection.
export async function mapWaitingLines(request,projects,onProgress=()=>{}){
 const out={mapped:0,left:0,failed:[]};
 for(const [i,p] of (projects||[]).entries()){
  let cursor=null,run=null;
  try{do{const r=await request({action:'workbook_auto_map_purchases',project_id:p.project_id,after_row_id:cursor,run_id:run});out.mapped+=r.mapped;out.left+=r.left_for_staff;cursor=r.next_cursor;run=r.run_id;onProgress({...out,project:i+1,projects:projects.length});}while(cursor);}
  catch(e){out.failed.push({project_id:p.project_id,message:e.message});}
 }
 return out;
}
export function createRoutingMapUI(ctx){
 const {$,esc,field,select,form,modal,request,notice}=ctx,d=()=>ctx.data();
 const leaderRole=()=>['PARTNER','MANAGER'].includes(d().me?.category_code),canUse=()=>!['INTERN','ADMIN'].includes(d().me?.category_code);
 let cid='',cur=null;const approvable=()=>d().me?.category_code==='PARTNER'?(cur?.maps||[]).filter(m=>m.status==='Draft'&&m.created_by!==d().me.staff_id):[];
 const reasonBox='<label class="full">Why? *<textarea name="reason" required minlength="10" maxlength="500"></textarea></label>';
 // After an approval the waiting lines are mapped straight away, for this client or for every client the approver can open.
 async function mapNow(projects,then){
  if(!projects?.length)return then();
  modal('Mapping the waiting lines','<p class="info full" id="mapNowState" role="status">Starting…</p><p class="muted full">Keep this window open. Finished pages are saved, so you can run it again if the connection drops.</p>');
  const out=await mapWaitingLines(request,projects,x=>{const t=$('#mapNowState');if(t)t.textContent=`Project ${x.project} of ${x.projects}. ${x.mapped} lines mapped so far.`;});
  notice(`${out.mapped} line${out.mapped===1?'':'s'} mapped for review.${out.left?` ${out.left} still need attention; each shows its reason.`:''}${out.failed.length?` ${out.failed.length} project${out.failed.length===1?'':'s'} could not be finished: ${out.failed[0].message} Press “Map the waiting lines” in Firm-wide mappings to try again.`:''}`,!!out.failed.length);
  return then();
 }
 const approvedForClient=async()=>{const {projects}=await request({action:'routing_map_firm_waiting'}),own=new Set((d().projects||[]).filter(p=>p.client_id===cid).map(p=>p.project_id));return mapNow(projects.filter(p=>own.has(p.project_id)),()=>open(cid));};
 async function openFirm(){
  const r=await request({action:'routing_map_firm_read'}),me=r.me,partner=me.category_code==='PARTNER',canPropose=!(partner&&r.sole_partner),drafts=r.maps.filter(m=>m.status==='Draft'&&m.created_by!==me.staff_id);
  const pairRows=firmPairRows(r.pairs,{canPropose,esc}),open_=canPropose&&r.pairs.some(x=>x.follows_chart&&!x.state),clients=(d().clients||[]).map(c=>[c.client_id,c.legal_name||c.name||c.client_id]),rows=firmRows(r.maps,{me,esc});
  const start=`${(r.pairs.map(x=>x.first_date).filter(Boolean).sort()[0]||new Date().toISOString()).slice(0,4)}-01-01`;
  modal('Firm-wide account mappings',`<p class="info full">${esc(FIRM_NOTE)}</p><div class="actions">${partner&&drafts.length?`<button type="button" class="primary" data-fr="approve-all">Approve all ${drafts.length} I did not propose</button>`:''}${r.ready_rows?`<button type="button" data-fr="map">Map the waiting lines (${esc(r.ready_rows)})</button>`:''}</div>
   ${pairRows?`<section class="full" id="firmPairs"><h3>Pairs waiting in uploads</h3>${partner&&r.sole_partner?'<p class="page-alert wait">You are the only active Partner, so a Manager proposes these and you approve them.</p>':''}<form id="firmPropose"><div class="scroll"><table><thead><tr><th></th><th>Routing code</th><th>TB code</th><th>Lines</th><th>Clients</th><th>State</th></tr></thead><tbody>${pairRows}</tbody></table></div>${open_?`<div class="actions">${field('effective_from','Applies from *',start,'date','required')}<button type="submit" class="primary">Propose the ticked pairs</button></div>`:''}</form></section>`:''}
   ${rows?`<h3>Mappings</h3><div class="scroll full"><table id="firmMapTable"><thead><tr><th>Routing code</th><th>TB code and account</th><th>Valid</th><th>State</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="muted full">No firm-wide mappings yet.</p>'}
   <details class="full"><summary>Open one client\'s own routing map</summary><form id="firmClient">${select('client_id','Client',clients,'','Choose a client')}<button type="submit">Open</button></form></details>`);
  const body=$('#editorBody');if(!body)return;
  const approve=(items,text)=>modal('Approve firm-wide mappings',form(`<p class="info full">${esc(text)} Every client whose approved chart has the account uses it, and waiting lines are mapped for review straight away. Nothing is posted.</p>`,'Approve'),()=>request({action:'routing_map_firm_approve',items:items.map(m=>({routing_id:m.routing_id,revision:m.revision}))}),out=>mapNow(out.projects,openFirm),{refreshWorkspace:false,pendingLabel:'Approving…',pendingMessage:'Approving the mappings.',successMessage:'Approved.'});
  body.onclick=async ev=>{const b=ev.target.closest('[data-fr]');if(!b)return;const id=b.dataset.id,m=r.maps.find(x=>x.routing_id===id),act=b.dataset.fr;
   try{
    if(act==='approve-all')approve(drafts,`${drafts.length} pairs: ${drafts.slice(0,30).map(x=>x.routing_code+' / '+x.item_code).join('; ')}${drafts.length>30?'…':''}.`);
    else if(act==='approve')approve([m],`${m.routing_code} / ${m.item_code} · ${m.account_name||''}.`);
    else if(act==='map')await mapNow((await request({action:'routing_map_firm_waiting'})).projects,openFirm);
    else if(act==='end')modal('End firm-wide mapping',form(field('effective_to','Last day it applies *','','date','required')+reasonBox,'End'),f=>request({action:'routing_map_firm_end',routing_id:id,revision:m.revision,effective_to:f.get('effective_to'),reason:f.get('reason')}),openFirm,{refreshWorkspace:false});
    else if(act==='withdraw')modal('Withdraw firm-wide mapping',form('<p class="info full">No new line is mapped by it for any client. Lines already mapped by it and not yet in a journal need a new approved mapping before they are posted.</p>'+reasonBox,'Withdraw'),f=>request({action:'routing_map_firm_withdraw',routing_id:id,revision:m.revision,reason:f.get('reason')}),openFirm,{refreshWorkspace:false});
   }catch(err){notice(err.message,true);}
  };
  const propose=$('#firmPropose');if(propose)propose.onsubmit=async ev=>{ev.preventDefault();const f=new FormData(propose),pairs=f.getAll('pair').map(v=>{const [routing_code,item_code]=String(v).split('|');return {routing_code,item_code};});
   if(!pairs.length)return notice('Tick at least one pair.',true);
   try{const out=await request({action:'routing_map_firm_propose',pairs,effective_from:f.get('effective_from')});notice(`${out.saved} proposed. A Partner approves them once for every client.${out.problems.length?` ${out.problems.length} not proposed: ${out.problems[0].pair}: ${out.problems[0].issue}`:''}`);await openFirm();}catch(e){notice(e.message,true);}};
  const pick=$('#firmClient');if(pick)pick.onsubmit=ev=>{ev.preventDefault();const v=new FormData(pick).get('client_id');if(v)void open(v).catch(e=>notice(e.message,true));};
 }
 function pickClient(){
  const clients=(d().clients||[]).map(c=>[c.client_id,c.legal_name||c.name||c.client_id]);
  modal('Client routing map',form(select('client_id','Client *',clients,'','Choose a client'),'Open'),async f=>{if(!f.get('client_id'))throw Error('Choose a client.');return f.get('client_id');},id=>open(id),{refreshWorkspace:false,pendingLabel:'Opening…',pendingMessage:'Opening the routing map.',successMessage:'Opened.'});
 }
 async function open(clientId){cid=clientId;cur=await request({action:'routing_map_read',client_id:cid});cur.queue=await request({action:'routing_map_suggestions',client_id:cid}).catch(()=>null);cur.alias=await request({action:'routing_map_alias_read',client_id:cid}).catch(()=>null);cur.firm=await request({action:'routing_map_firm_client',client_id:cid}).catch(()=>null);paint();}
 const aliasPanel=()=>{const l=cur.alias?.aliases||[],r=aliasRows(l,{me:d().me,esc});return `<section class="info full" id="routingAliases"><h3>Supplier aliases</h3><p>${esc(ALIAS_NOTE)}</p>${leaderRole()?'<div class="actions"><button type="button" data-rm="alias-add">Propose an alias</button></div>':''}${r?`<div class="scroll full"><table id="routingAliasTable"><thead><tr><th>Supplier text</th><th>Routing code</th><th>TB item code</th><th>Valid</th><th>State</th><th></th></tr></thead><tbody>${r}</tbody></table></div>`:'<p class="muted">No aliases yet for this client.</p>'}</section>`;};
 const firmPanel=()=>{const f=cur.firm;if(!f||!(f.maps||[]).length&&!(f.exceptions||[]).length&&!(f.standard||[]).length)return '';
  return `<section class="info full" id="routingFirm"><h3>Firm-wide mappings this client uses</h3>${f.maps.length?`<div class="scroll"><table><thead><tr><th>Routing code</th><th>TB code</th><th>Valid</th><th></th></tr></thead><tbody>${f.maps.map(m=>`<tr><td><b>${esc(m.routing_code)}</b></td><td>${esc(m.item_code)} · ${esc(m.account_name||'')}</td><td>${esc(day(m.effective_from))} ${m.effective_to?'to '+esc(day(m.effective_to)):'onwards'}</td><td>${f.can_except?`<button type="button" data-rm="firm-except" data-rc="${esc(m.routing_code)}" data-tb="${esc(m.item_code)}">Do not use for this client</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">None.</p>'}${f.exceptions.length?`<h4>Exceptions</h4><ul>${f.exceptions.map(x=>`<li><b>${esc(x.routing_code)} / ${esc(x.item_code)}</b> is not used from ${esc(day(x.effective_from))}: ${esc(x.reason)} ${f.can_end_exception?`<button type="button" data-rm="firm-except-end" data-id="${esc(x.exception_id)}">Use it again</button>`:''}</li>`).join('')}</ul>`:''}${f.standard?.length?`<details><summary>Standard pairs from the approved charts (${f.standard.length})</summary><p class="muted">The master chart and this client's approved chart are the approval, so these need no other step.</p><div class="scroll"><table><thead><tr><th>Routing code</th><th>TB code</th><th>Lines</th><th></th></tr></thead><tbody>${f.standard.map(m=>`<tr><td><b>${esc(m.routing_code)}</b></td><td>${esc(m.item_code)} · ${esc(m.account_name||'')}</td><td>${esc(m.rows)}</td><td>${f.can_except?`<button type="button" data-rm="firm-except" data-rc="${esc(m.routing_code)}" data-tb="${esc(m.item_code)}">Do not use for this client</button>`:''}</td></tr>`).join('')}</tbody></table></div></details>`:''}</section>`;};
 const accountList=()=>(cur.accounts||[]).map(a=>[a.code,`${a.code} · ${a.name}`]);
 const queuePanel=()=>{const q=cur.queue,qr=q?queueRows(q,{esc}):'';return qr?`<section class="info full" id="routingQueue"><h3>Suggested - Awaiting Approval · ${(q.pairs||[]).length} pair${(q.pairs||[]).length===1?'':'s'}</h3><p>These uploaded routing code and TB code pairs are valid, but no mapping is approved for this client, so nothing is mapped or posted. A Manager proposes each pair; a Partner who did not propose it approves it. Rows missing a code (${esc(q.exception_rows||0)} now) stay in the exception queue for manual review.</p><div class="actions">${q.can_propose&&(q.pairs||[]).some(x=>!x.draft_id)?'<button type="button" data-rm="suggest-all">Propose all</button>':''}</div><div class="scroll"><table><thead><tr><th>Routing code</th><th>TB code</th><th>Rows</th><th>Dates</th><th>State</th><th></th></tr></thead><tbody>${qr}</tbody></table></div></section>`:'';};
 function paint(){
  const maps=cur.maps||[],rows=mapRows(maps,{me:d().me,esc});const approvableList=approvable();
  modal('Routing map',`<p class="info full">${esc(ROUTING_NOTE)}</p><div class="actions">${leaderRole()?'<button type="button" data-rm="add">Propose a mapping</button><button type="button" data-rm="copy">Copy from another client</button><button type="button" data-rm="firm">Firm-wide mappings</button>':''}${approvableList.length?`<button type="button" data-rm="approve-all">Approve all ${approvableList.length} draft${approvableList.length===1?'':'s'} I did not propose</button>`:''}</div>${translationPanel(cur.queue,{esc})}${queuePanel()}${firmPanel()}${rows?`<div class="scroll full"><table id="routingMapTable"><thead><tr><th>For</th><th>Routing code</th><th>Client account</th><th>Valid</th><th>State</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="muted full">No routing mappings yet for this client.</p>'}${aliasPanel()}`);
  const body=$('#editorBody');if(body)body.onclick=async ev=>{const b=ev.target.closest('[data-rm]');if(!b)return;const id=b.dataset.id,rev=b.dataset.rev,act=b.dataset.rm;
   try{
    if(act==='add')add();
    else if(act==='firm')await openFirm();
    else if(act==='firm-except')modal('Do not use for this client',form(`<p class="info full">${esc(b.dataset.rc)} / ${esc(b.dataset.tb)} keeps working for every other client. From the date below, this client's lines with the pair wait for its own mapping.</p>`+field('effective_from','From *','','date','required')+reasonBox,'Save exception'),f=>request({action:'routing_map_firm_except',client_id:cid,routing_code:b.dataset.rc,item_code:b.dataset.tb,effective_from:f.get('effective_from'),reason:f.get('reason')}),()=>open(cid),{refreshWorkspace:false});
    else if(act==='firm-except-end')modal('Use the firm-wide mapping again',form(reasonBox,'Use it again'),f=>request({action:'routing_map_firm_except_end',client_id:cid,exception_id:id,reason:f.get('reason')}),()=>open(cid),{refreshWorkspace:false});
    else if(act==='alias-add')addAlias();
    else if(act==='alias-approve')modal('Approve alias',form('<p class="info full">You did not propose this. Approve only after checking that this supplier text always belongs to this routing code and TB item code. The pair is already approved. This alias entry records supplier text for reference.</p>','Approve'),()=>request({action:'routing_map_alias_approve',client_id:cid,alias_id:id,revision:rev}),()=>open(cid),{refreshWorkspace:false,pendingLabel:'Approving…',pendingMessage:'Approving the alias.'});
    else if(act==='alias-end')modal('End alias',form(field('effective_to','Last day it applies *','','date')+`<label class="full">Why? *<textarea name="reason" required minlength="10" maxlength="500"></textarea></label>`,'End'),f=>request({action:'routing_map_alias_end',client_id:cid,alias_id:id,revision:rev,effective_to:f.get('effective_to'),reason:f.get('reason')}),()=>open(cid),{refreshWorkspace:false,pendingLabel:'Ending…',pendingMessage:'Ending the alias.'});
    else if(act==='alias-withdraw')modal('Withdraw alias',form('<p class="info full">Rows already mapped keep their account, but no new row is mapped by this alias.</p><label class="full">Why? *<textarea name="reason" required minlength="10" maxlength="500"></textarea></label>','Withdraw'),f=>request({action:'routing_map_alias_withdraw',client_id:cid,alias_id:id,revision:rev,reason:f.get('reason')}),()=>open(cid),{refreshWorkspace:false,pendingLabel:'Withdrawing…',pendingMessage:'Withdrawing the alias.'});
    else if(act==='copy')copyFrom();
    else if(act==='translate'){const out=await request({action:'routing_map_translate_propose',client_id:cid,routing_code:b.dataset.rc,tb_code:b.dataset.tb});notice(out.saved?'Change proposed. A Partner who did not propose it approves it, and the waiting lines are then mapped for review.':`Not proposed: ${out.problems?.[0]?.issues?.[0]||'refresh the routing map.'}`,!out.saved);await open(cid);}
    else if(act==='suggest'||act==='suggest-all'){const pairs=act==='suggest'?[{routing_code:b.dataset.rc,tb_code:b.dataset.tb}]:(cur.queue.pairs||[]).filter(x=>!x.draft_id).map(x=>({routing_code:x.routing_code,tb_code:x.tb_code}));const out=await request({action:'routing_map_suggest_propose',client_id:cid,pairs});notice(`${out.saved} draft mapping${out.saved===1?'':'s'} proposed. A Partner who did not propose them approves each one.`+(out.problems?.length?` ${out.problems.length} could not be proposed: ${out.problems[0].issues[0]}`:''));await open(cid);}
    else if(act==='approve-all'){const ids=approvable().map(m=>m.routing_id);modal('Approve all drafts',form(`<p class="info full">You are about to approve ${ids.length} mapping${ids.length===1?'':'s'} that you did not propose: ${esc(approvable().map(m=>m.routing_code+(m.item_code?' / '+m.item_code:'')+' → '+m.erp_account_code).slice(0,12).join('; '))}${ids.length>12?'…':''}. Check the accounts are right for this client. Every purchase row with these codes, dated inside the mapping, is then mapped automatically for review. Nothing is posted. If you proposed any of them, nothing is approved.</p>`,'Approve all'),()=>request({action:'routing_map_approve_batch',client_id:cid,routing_ids:ids}),approvedForClient,{refreshWorkspace:false,pendingLabel:'Approving…',pendingMessage:'Approving the drafts.',successMessage:'Approved.'});}
    else if(act==='approve')modal('Approve mapping',form('<p class="info full">You did not propose this. Approve only after checking the account is right for this client, as the Engagement Partner. Every purchase row with the code, dated inside the mapping, will then be mapped automatically for review.</p>','Approve'),()=>request({action:'routing_map_approve',client_id:cid,routing_id:id,revision:rev}),approvedForClient,{refreshWorkspace:false});
    else if(act==='end')modal('End mapping',form(field('effective_to','Last day it applies *','','date')+`<label class="full">Why? *<textarea name="reason" required minlength="10" maxlength="500"></textarea></label>`,'End'),f=>request({action:'routing_map_end',client_id:cid,routing_id:id,revision:rev,effective_to:f.get('effective_to'),reason:f.get('reason')}),()=>open(cid),{refreshWorkspace:false});
    else if(act==='withdraw')modal('Withdraw mapping',form(`<p class="info full">Rows already mapped keep their classification, but no new row is mapped by it.</p><label class="full">Why? *<textarea name="reason" required minlength="10" maxlength="500"></textarea></label>`,'Withdraw'),f=>request({action:'routing_map_withdraw',client_id:cid,routing_id:id,revision:rev,reason:f.get('reason')}),()=>open(cid),{refreshWorkspace:false});
   }catch(err){notice(err.message,true);}
  };
 }
 function addAlias(){
  const pairs=(cur.alias?.approved_pairs||[]).map(x=>[x.routing_code+'|'+x.item_code,`${x.routing_code} with TB item code ${x.item_code}`]);
  if(!pairs.length){notice('There is no approved purchase mapping yet. A Partner approves the routing code and TB item code first; an alias only points to an approved pair.',true);return;}
  modal('Propose a supplier alias',form(field('party','Supplier name, exactly as on the invoices *','','text')+field('description','Description (only if the same supplier uses different codes for different goods)','','text')+select('pair','Approved pair it uses *',pairs,'','Choose an approved pair')+field('effective_from','Applies from *','','date')+field('effective_to','Applies until (optional)','','date'),'Propose'),
   f=>{const pair=String(f.get('pair')||'').split('|');return request({action:'routing_map_alias_propose',client_id:cid,party:f.get('party'),description:f.get('description')||null,routing_code:pair[0],item_code:pair[1],effective_from:f.get('effective_from'),effective_to:f.get('effective_to')||null});},
   ()=>{notice('Alias proposed. A Partner who did not propose it must approve it before it maps anything.');return open(cid);},{refreshWorkspace:false,pendingLabel:'Proposing…',pendingMessage:'Saving the proposed alias.'});
 }
 function copyFrom(){
  const clients=(d().clients||[]).filter(c=>c.client_id!==cid).map(c=>[c.client_id,c.legal_name||c.name||c.client_id]);
  modal('Copy routing map as drafts',form('<p class="info full">The other client\'s approved mappings that are in force today become new drafts for this client. Nothing maps anything until a different Partner approves each one. Codes this client already has are skipped.</p>'+select('from_client_id','Copy from *',clients,'','Choose a client')+field('effective_from','Apply from *','','date','required'),'Copy as drafts'),
   f=>request({action:'routing_map_copy',client_id:cid,from_client_id:f.get('from_client_id'),effective_from:f.get('effective_from')}),out=>{notice('Copied '+out.saved+' of '+out.offered+' as drafts'+(out.skipped.length?'; '+out.skipped.length+' skipped':'')+'.');return open(cid);},{refreshWorkspace:false,pendingLabel:'Copying…',pendingMessage:'Copying the approved mappings as drafts.',successMessage:'Copied.'});
 }
 function add(){
  const codes=(cur.payroll_codes||[]).map(x=>[x.code,`${x.code} · ${x.label}`]);
  modal('Propose a mapping',form(select('module','For *',['Purchases','Sales','Payroll'],'Purchases','Choose')+field('routing_code','Routing code * (for payroll, one of: '+(codes.map(c=>c[0]).join(', '))+')','','text')+field('item_code','TB item code (required for Purchases)','','text')+select('erp_account_code','Client account *',accountList(),'','Choose an account')+field('effective_from','Applies from *','','date')+field('effective_to','Applies to (leave blank if open)','','date')+field('label','Note (optional)','','text'),'Propose'),
   f=>{
    const module=f.get('module'),itemCode=String(f.get('item_code')||'').trim();
    if(module==='Purchases'&&!itemCode)throw Error('Enter the TB item code to propose the exact purchase pair.');
    return request({action:'routing_map_propose',client_id:cid,module,routing_code:f.get('routing_code'),item_code:itemCode||null,erp_account_code:f.get('erp_account_code'),effective_from:f.get('effective_from'),effective_to:f.get('effective_to')||null,label:f.get('label')||null});
   },()=>open(cid),{refreshWorkspace:false});
 }
 // From a client's own Client Setup screen the id is given and that client's map opens; from the Settings register no client is named, so one is chosen first.
 async function handle(action,id){
  if(action!=='routing-map-open')return false;
  if(id){if($('#editor')?.open)$('#editor').close();await open(id);return true;}
  if(leaderRole())await openFirm();else pickClient();return true;
 }
 return {open,handle,canUse};
}
