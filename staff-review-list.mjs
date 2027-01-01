// The single review list (1 Jan 2027): every record that one person prepares and another decides, for one year, in one table with its state and what stops it.
// The server works out the states and the filters. Journals can be decided here several at a time; each other record opens at the place where it is decided.
import {windowPages} from './staff-tool-pages.mjs?v=1&tp=1';
import {DECISIONS,sharedDecisions,decisionWindow} from './staff-work-queue.mjs?v=20261119-draft-v1&rev=20261119-2903&dw=1';
const TONE={'Needs information':'bad','Ready for review':'wait',Returned:'bad','Pending Partner':'wait',Approved:'ok','Applied or posted':'ok',Closed:'none'};
const HELP={title:'How to use this list',steps:['Press a state to list its records, or a reason under What stops them.','Each row says what stops the record and who decides it. Press the button in the row to open the record itself.','Tick journals to check, return or approve several together. Nexus tests each one again, and if one is not allowed none is changed.','Use the filters for one client, project, month, preparer or reviewer.'],note:'Nobody can decide work they prepared. A figure that is not known is shown as missing, never as nil. Opening this list changes nothing.'};
const monthName=ym=>new Intl.DateTimeFormat('en-KE',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(ym+'-01T00:00:00Z'));
const kes=n=>n==null?'':Number(n).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
export const periodText=(r,year)=>r.to==='9999-12'?(r.from>year+'-01'?'From '+monthName(r.from):'All '+year):r.from===r.to?monthName(r.from):`${monthName(r.from)} to ${monthName(r.to)}`;
export const ageDays=(at,now=Date.now())=>{const t=new Date(at).getTime();return Number.isFinite(t)?Math.max(0,Math.floor((now-t)/864e5)):null;};
// Where a record is worked on. Returns the attributes of its button and its words.
export function opens(r,esc){
 const client=tab=>`data-client-open="${esc(r.client_id)}" data-client-tab="${tab}"`,review=kind=>`data-my-review="${kind}" data-id="${esc(r.id)}" data-client="${esc(r.client_id)}" data-project="${esc(r.project_id)}" data-period="${esc(r.period_id)}"`,project=`data-open-project="${esc(r.project_id)}"`;
 if(r.kind==='journal')return [review('journal'),'Open journal'];
 if(r.kind==='report')return [review('report'),'Open report'];
 if(r.kind==='chart')return [review('chart'),'Open chart'];
 if(r.kind==='setup')return [review('setup'),'Open change'];
 if(r.kind==='lines')return [`data-import-control="register" data-id="${esc(r.project_id)}"`,'Open import register'];
 if(r.kind==='exception')return [`data-exception="open" data-id="${esc(r.client_id)}"`,'Open exceptions'];
 if(r.kind==='routing')return [`data-suite="routing-map-open" data-id="${esc(r.client_id)}"`,'Open routing map'];
 if(r.kind==='account')return [client('setup'),'Open client set-up'];
 if(r.kind==='taxprofile')return [client('tax'),'Open tax profile'];
 if(r.kind==='rule')return ['data-workspace-view="settings"','Open Settings'];
 return [project,'Open project'];
}
export function rowsView(r,year,picked,{esc}){
 if(!r.rows.length)return '<p class="muted" id="reviewRows">No record fits this choice.</p>';
 return `<div class="scroll"><table id="reviewRows"><thead><tr><th>Client</th><th>Record</th><th>Period</th><th>State</th><th>Who</th><th>Net or total KES</th><th></th></tr></thead><tbody>${r.rows.map(x=>{const [attrs,label]=opens(x,esc),age=ageDays(x.at),open=!['Approved','Applied or posted','Closed'].includes(x.status);
  return `<tr><td>${x.can.length?`<label class="check"><input type="checkbox" data-review-tick="${esc(x.key)}"${picked.has(x.key)?' checked':''} aria-label="Select ${esc(x.title)}"> <b>${esc(x.client_name)}</b></label>`:`<b>${esc(x.client_name)}</b>`}${x.project_name?`<small>${esc(x.project_name)}</small>`:''}</td><td>${esc(x.title)}<small>${esc(r.labels.kinds[x.kind])}</small></td><td>${esc(periodText(x,year))}</td><td class="wide"><span class="mw-state ${TONE[x.status]}">${esc(x.status)}</span>${x.why?`<small>${esc(x.why)}</small>`:''}${open&&age!=null?`<small>${age} day${age===1?'':'s'}</small>`:''}</td><td>${x.preparer?`<small>Prepared by ${esc(x.preparer)}</small>`:''}${x.reviewer?`<small>Reviewer ${esc(x.reviewer)}</small>`:''}</td><td>${kes(x.amount)}</td><td><button type="button" ${attrs} aria-label="${esc(`${label}: ${x.client_name}, ${x.title}`)}">${label}</button></td></tr>`;}).join('')}</tbody></table></div>`;
}
export function createReviewListUI(ctx){
 const {esc,modal,form,request,notice,firm=()=>'',document:doc=globalThis.document}=ctx,page=ctx.page||windowPages(modal);
 const nowYear=()=>new Date(Date.now()+3*3600000).getUTCFullYear(),fresh=()=>({status:'open',blocker:'',kind:'',client:'',project:'',month:'',preparer:'',reviewer:'',search:'',from:0});
 // Until June the year being finished is the one that just ended.
 let year=new Date(Date.now()+3*3600000).getUTCMonth()<6?nowYear()-1:nowYear(),f=fresh(),d=null,body=null,asked=0;const picked=new Map();
 const selected=()=>[...picked.values()];
 const option=(k,v,l)=>`<option value="${esc(v)}"${f[k]===v?' selected':''}>${esc(l)}</option>`,choose=(k,label,list)=>`<label>${label}<select data-review-pick="${k}"><option value="">All</option>${list.map(([v,l])=>option(k,v,l)).join('')}</select></label>`;
 const people=list=>list.map(x=>[x||'-',x||'Nobody']);
 const bar=()=>{const sel=selected();if(!sel.length)return '';const can=sharedDecisions(sel);return `<div class="wq-bar" role="group" aria-label="Actions for the selected journals"><b>${sel.length} selected · KES ${kes(sel.reduce((n,x)=>n+Number(x.amount||0),0))}</b> ${can.map(k=>`<button type="button" data-review-list="decide" data-value="${k}"${k==='approve'?' class="primary"':''}>${esc(DECISIONS[k].label)}</button>`).join(' ')||'<span class="muted">These journals need different decisions. Select ones that need the same decision.</span>'} <button type="button" data-review-list="untick">Clear</button></div>`;};
 function html(){
  const s=d.states,open=d.labels.states.slice(0,4).reduce((n,x)=>n+(s[x]||0),0),chip=(v,l,n)=>`<button type="button" class="chip${f.status===v?' on':''}" data-review-list="status" data-value="${esc(v)}" aria-pressed="${f.status===v}">${esc(l)} <span class="n">${n}</span></button>`,last=d.from+d.rows.length,o=d.options;
  return `<div class="actions"><label>Financial year<select data-review-pick="year">${Array.from({length:nowYear()-2024},(_,i)=>2025+i).map(y=>`<option${y===year?' selected':''}>${y}</option>`).join('')}</select></label><button type="button" data-year-control="completion" data-leaders-only>Year completion</button><button type="button" data-exception="open">Exception register</button></div>
  <div class="wk-switch" role="group" aria-label="State">${chip('open','All open',open)}${d.labels.states.map(x=>chip(x,x,s[x]||0)).join('')}</div>
  ${Object.keys(d.blockers).length?`<h2>What stops them</h2><div class="wk-switch" id="reviewBlockers" role="group" aria-label="What stops them">${Object.entries(d.labels.blockers).filter(([k])=>d.blockers[k]).map(([k,l])=>`<button type="button" class="chip${f.blocker===k?' on':''}" data-review-list="blocker" data-value="${k}" aria-pressed="${f.blocker===k}">${esc(l)} <span class="n">${d.blockers[k]}</span></button>`).join('')}</div>`:''}
  <form id="reviewFind" class="year-filters"><label>Search<input name="search" type="search" maxlength="100" value="${esc(f.search)}"></label>${choose('client','Client',o.clients.map(x=>[x.id,x.name]))}${choose('project','Project',o.projects.map(x=>[x.id,x.name]))}${choose('month','Month',Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`).map(m=>[m,monthName(m)]))}${choose('kind','Record',o.kinds.map(k=>[k,d.labels.kinds[k]]))}${choose('preparer','Preparer',people(o.preparers))}${choose('reviewer','Reviewer',people(o.reviewers))}<div class="actions"><button type="submit">Search</button><button type="button" data-review-list="clear">Clear</button></div></form>
  <p role="status"><b>${d.total} record${d.total===1?'':'s'}</b></p><div id="reviewBar">${bar()}</div>${rowsView(d,year,picked,{esc})}
  ${d.total>d.page?`<div class="actions"><button type="button" data-review-list="page" data-value="${d.from-d.page}"${d.from?'':' disabled'}>Previous</button><span>${d.from+1} to ${last} of ${d.total}</span><button type="button" data-review-list="page" data-value="${d.from+d.page}"${last<d.total?'':' disabled'}>Next</button></div>`:''}`;
 }
 function paint(){
  body=page.draw('review-list','',`Review list ${year}`,html(),{help:HELP});if(!body)return;
  if(ctx.leader&&!ctx.leader())body.querySelector('[data-leaders-only]')?.remove();
  body.querySelectorAll('[data-review-pick]').forEach(s=>s.onchange=()=>{const k=s.dataset.reviewPick;if(k==='year'){year=Number(s.value);f={...f,month:'',from:0};picked.clear();}else f={...f,[k]:s.value,from:0,...(k==='client'?{project:''}:{})};go();});
  body.querySelector('#reviewFind').onsubmit=ev=>{ev.preventDefault();f={...f,search:ev.target.elements.namedItem('search').value.trim(),from:0};go();};
  body.querySelectorAll('[data-review-tick]').forEach(c=>c.onchange=()=>{const k=c.dataset.reviewTick,x=d.rows.find(r=>r.key===k);if(c.checked)picked.set(k,x);else picked.delete(k);body.querySelector('#reviewBar').innerHTML=bar();});
 }
 const go=()=>void load().catch(e=>notice(e.message||'The list could not be loaded.',true));
 async function load(){const n=++asked,r=await request({action:'work_review_list',year,...f,firm_id:firm()||null});if(n!==asked)return;d=r;for(const x of r.rows)if(picked.has(x.key)){if(x.can.length)picked.set(x.key,x);else picked.delete(x.key);}paint();}
 async function open(){if(!await page.open('review-list'))return;await load();}
 doc?.addEventListener('click',async ev=>{const b=ev.target.closest?.('[data-review-list]');if(!b||b.disabled)return;const act=b.dataset.reviewList,v=b.dataset.value||'';
  if(act!=='open'&&!d)return;b.disabled=true;
  try{
   if(act==='open'){if(b.dataset.client){year=Number(b.dataset.year)||year;f={...fresh(),client:b.dataset.client,month:b.dataset.month||''};picked.clear();}await open();}
   else if(act==='untick'){picked.clear();paint();}
   else if(act==='decide'){const sel=selected(),cap=d.caps[v];if(sel.length>cap){notice(`Choose up to ${cap} journals at a time for this.`,true);return;}if(sharedDecisions(sel).includes(v))decisionWindow({esc,form,modal,request,notice},v,sel,async()=>{picked.clear();await load();});}
   else{
    if(act==='clear'){f=fresh();picked.clear();}else if(act==='status')f={...f,status:v,from:0};else if(act==='blocker')f={...f,blocker:f.blocker===v?'':v,from:0};else if(act==='page')f={...f,from:Math.max(0,Number(v))};
    await load();
   }
  }catch(e){notice(e.message||'The list could not be loaded.',true);}finally{b.disabled=false;}});
 return {open,changed:()=>{if(d&&body?.isConnected){picked.clear();f.from=0;go();}}};
}
