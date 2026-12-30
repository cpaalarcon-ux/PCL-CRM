// Settings, Firm: "Settings readiness" and "Scheduled jobs" (30 Dec 2026). Both read only: every button opens the setting's own page, where its own approval rule applies.
import {nameAndNumber} from './staff-numbers.mjs';
const TONE={Ready:'ok','To finish':'warn','Not set':'warn',Running:'ok','Not run yet':'','Running, with failures':'warn',Late:'bad',Failed:'bad','Not scheduled':'bad','Switched off':'bad'};
const tag=(s,esc)=>`<span class="badge ${TONE[s]||''}">${esc(s)}</span>`;
export function readinessView(r,{esc,shortDate,filter='all'}){
 const rows=filter==='open'?r.rows.filter(x=>x.status!=='Ready'):r.rows;let last='';
 const body=rows.map(x=>`${x.group!==last?(last=x.group,`<tr class="hub-group"><th colspan="6">${esc(x.group)}</th></tr>`):''}<tr data-readiness="${esc(x.key)}"><td><b>${esc(x.title)}</b>${x.where?`<small>${esc(x.where)}</small>`:''}</td><td>${tag(x.status,esc)}${x.status==='Ready'?'':`<small>${esc(x.outstanding)}</small>`}</td><td>${esc(x.owner)}${x.owner_tag?`<small>${esc(nameAndNumber(x.owner_tag))}</small>`:''}${x.owner_confirmed===null?'':`<small>${x.owner_confirmed?'Confirmed':'Suggested, not confirmed'}</small>`}</td><td>${esc(x.approver)}</td><td>${x.changed?`Changed ${esc(shortDate(x.changed))}`:'<span class="muted">Not recorded</span>'}${x.reviewed?`<small>Last decision ${esc(shortDate(x.reviewed))}</small>`:''}${x.next?`<small>${x.next.lapsed?'Ended':'Next ends'} ${esc(shortDate(x.next.date))}: ${esc(x.next.label)}</small>`:''}</td><td>${x.go?`<button type="button" data-suite="readiness-go" data-id="${esc(x.key)}" aria-label="Open ${esc(x.title)}">Open</button>`:''}</td></tr>`).join('');
 return `<section class="card" id="settingsReadiness"><div class="section-head"><div><h2>Settings readiness</h2><p class="muted">${esc(r.ready)} of ${esc(r.total)} settings are ready. An owner looks after a setting. Being the owner does not let anyone approve it.</p></div><div class="actions"><button type="button" data-suite="readiness-filter" data-id="${filter==='open'?'all':'open'}" aria-pressed="${filter==='open'}">${filter==='open'?'Show all':'Show only what is open'}</button><button type="button" data-suite="readiness-go" data-id="owners">Confirm owners</button></div></div>
 ${rows.length?`<div class="scroll"><table><thead><tr><th>Setting</th><th>State</th><th>Owner</th><th>Who approves</th><th>Dates</th><th>Action</th></tr></thead><tbody>${body}</tbody></table></div>`:'<p class="ok">Every setting is ready.</p>'}</section>`;
}
export function jobsView(r,{esc,stamp}){
 if(!r.available)return '<section class="card" id="scheduledJobs"><h2>Scheduled jobs</h2><p class="info">The scheduler’s log is not available here, so nothing can be said about the jobs.</p></section>';
 return `<section class="card" id="scheduledJobs"><div class="section-head"><div><h2>Scheduled jobs</h2><p class="muted">Work that Nexus does by itself. ${r.problems?`<b class="bad-text">${esc(r.problems)} ${r.problems===1?'job needs':'jobs need'} attention.</b> Tell the person who maintains Nexus.`:'Every job ran when it should.'} Checked ${esc(stamp(r.checked_at))} EAT.</p></div><button type="button" data-suite="jobs-refresh" data-id="">Check again</button></div>
 <div class="scroll"><table><thead><tr><th>Job</th><th>State</th><th>When</th><th>Last run</th><th class="num">Last 7 days</th></tr></thead><tbody>${r.rows.map(j=>`<tr data-job="${esc(j.name)}"><td><b>${esc(j.title)}</b><small>${esc(j.area)}</small></td><td>${tag(j.status,esc)}${j.note?`<small>${j.last_failed?`Failed ${esc(stamp(j.last_failed))}: `:''}${esc(j.note)}</small>`:j.last_failed?`<small>Last failure ${esc(stamp(j.last_failed))}</small>`:''}</td><td>${esc(j.schedule)}</td><td>${j.last_start?`${esc(stamp(j.last_start))}${j.seconds!=null?`<small>Took ${esc(j.seconds)} seconds</small>`:''}`:'<span class="muted">No run yet</span>'}</td><td class="num">${esc(j.runs)} runs<small>${esc(j.failed)} failed</small></td></tr>`).join('')}</tbody></table></div></section>`;
}
export function createReadinessUI(ctx){
 const {request,esc,shortDate}=ctx,PAGES={ready:{action:'settings_overview_readiness',ok:r=>Array.isArray(r?.rows),title:'Settings readiness'},jobs:{action:'settings_overview_jobs',ok:r=>Array.isArray(r?.rows),title:'Scheduled jobs'}};
 const state={ready:{},jobs:{}};let filter='all';
 const stamp=v=>new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'}).format(new Date(v));
 async function load(k){
  const s=state[k];if(s.loading)return;s.loading=true;
  try{const r=await request({action:PAGES[k].action});if(!PAGES[k].ok(r))throw Error('The answer was not in the expected form.');s.data=r;s.failed='';}catch(e){s.failed=e.message||'This page could not be loaded.';}
  finally{s.loading=false;ctx.render();}
 }
 function page(k,draw){
  const s=state[k];
  if(s.failed)return `<section class="card"><h2>${PAGES[k].title}</h2><p class="error" role="alert">${esc(s.failed)}</p><button type="button" data-suite="readiness-retry" data-id="${k}">Try again</button></section>`;
  if(!s.data){queueMicrotask(()=>load(k));return `<section class="card"><h2>${PAGES[k].title}</h2><p class="muted" role="status">Loading…</p></section>`;}
  return draw(s.data);
 }
 async function handle(action,id){
  if(action==='readiness-filter'){filter=id==='open'?'open':'all';ctx.render();return true;}
  if(action==='jobs-refresh'){state.jobs={};ctx.render();return true;}
  if(action==='readiness-retry'){if(state[id])state[id]={};ctx.render();return true;}
  if(action==='readiness-go'){const r=id==='owners'?{title:'Owner of each setting',where:'Staff & Access, Approvals',go:{view:'staff',at:'approvals'}}:state.ready.data?.rows.find(x=>x.key===id);if(r?.go){state.ready={};await ctx.openSection(r.go,{title:r.title,where:r.where||'Settings'});}return true;}
  return false;
 }
 return {readiness:()=>page('ready',r=>readinessView(r,{esc,shortDate,filter})),jobs:()=>page('jobs',r=>jobsView(r,{esc,stamp})),handle};
}
