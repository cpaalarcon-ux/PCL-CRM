// The project register: every engagement the person may open, in one list, whatever its status. A Draft or closed project is found here as easily as an active one.
// The list, who may see it and the next step of each project come from the server. Opening a row opens the project page; nothing is changed here.
import {ITEM_MODES,loadViewMode,saveViewMode,groupColumns,kanban,listTable} from './staff-items-view.mjs?v=20261107-annualpack-v3';
export const REGISTER_STATUSES=[['current','Active and Draft'],['Active','Active'],['Draft','Draft'],['Archived','Closed'],['all','All statuses']];
// The financial year a project is in, by the server's rule (projectYear in project-register-rules.mjs; a test keeps them equal): the client's year that holds
// today, kept inside the schedule. A project can run for several years, so a year that holds today is called the current one: it is not the year in its name.
const iso=v=>String(v||'').slice(0,10),yearEndOn=(y,m,d)=>`${y}-${String(m).padStart(2,'0')}-${String(Math.min(d,new Date(Date.UTC(y,m,0)).getUTCDate())).padStart(2,'0')}`;
export function projectFinancialYear(client,schedule,today){
 const m=Number(client?.year_end_month),d=Number(client?.year_end_day);if(!m||!d)return null;
 const from=iso(schedule?.starts_on),to=iso(schedule?.ends_on);let at=today;if(from&&at<from)at=from;if(to&&at>to)at=to;
 let year=Number(at.slice(0,4));if(yearEndOn(year,m,d)<at)year++;
 const start=new Date(yearEndOn(year-1,m,d)+'T00:00:00Z');start.setUTCDate(start.getUTCDate()+1);
 return {year,starts_on:start.toISOString().slice(0,10),ends_on:yearEndOn(year,m,d)};
}
// The accounting year a project opens on: the one that ends in the project's own year. Without one, the newest, as before.
export const projectLedgerPeriod=(periods,year)=>(year&&periods.find(p=>iso(p.ends_on).slice(0,4)===String(year)))||periods[0]||null;
export const isCurrentYear=(year,today)=>!!year&&iso(year.starts_on)<=today&&today<=iso(year.ends_on);
const statusName=s=>s==='Archived'?'Closed':s;
export function createProjectRegister(ctx){
 const {esc,request,render,firm=()=>'',firms=()=>[],staffName,shortDate,badge,today,snapshot,document:doc=globalThis.document}=ctx;
 let storage=null;try{storage=globalThis.localStorage;}catch{/* the display choice is only a convenience */}
 const blank=()=>({search:'',firm_id:'',service:'',year:'',status:'current'});
 let st={filters:blank(),offset:0,read:null,key:'',busy:false,error:''},seen=null,ticket=0,topFirm=firm(),mode=loadViewMode(storage,'projects');
 const wanted=()=>({...st.filters,firm_id:firm()||st.filters.firm_id});
 const keyNow=()=>JSON.stringify([wanted(),st.offset]);
 // While a list loads, the rows already on the page stay, so the page keeps its place when the person comes back to it.
 async function load(){
  const mine=++ticket;st.key=keyNow();st.busy=true;st.error='';
  try{const q=wanted(),r=await request({action:'project_register',...q,firm_id:q.firm_id||undefined,year:q.year||undefined,offset:st.offset});if(mine!==ticket)return;st.read=r;}
  catch(e){if(mine!==ticket)return;st.read=null;st.error=e.message||'The project register could not be loaded.';}
  st.busy=false;render();
 }
 const opt=(v,l,on)=>`<option value="${esc(v)}"${String(v)===String(on)?' selected':''}>${esc(l)}</option>`;
 function filters(){
  const f=st.filters,now=Number(today().slice(0,4)),years=[now+1,now,now-1,now-2,now-3,now-4],all=firms(),fixed=firm();
  return `<form class="wk-filters" data-pr-search><label>Client or project<input type="search" name="search" maxlength="120" value="${esc(f.search)}"></label>
   ${all.length>1?`<label>Firm<select name="firm_id"${fixed?' disabled title="Set by the firm chosen at the top of the page"':''}>${opt('','All firms',fixed||f.firm_id)}${all.map(x=>opt(x.firm_id,x.legal_name||x.firm_code,fixed||f.firm_id)).join('')}</select></label>`:''}
   <label>Service<select name="service">${opt('','All services',f.service)}${(st.read?.services||[]).map(s=>opt(s.service_code,s.service_name,f.service)).join('')}</select></label>
   <label>Financial year ending in<select name="year">${opt('','Any year',f.year)}${years.map(y=>opt(y,y,f.year)).join('')}</select></label>
   <label>Status<select name="status">${REGISTER_STATUSES.map(([v,l])=>opt(v,l,f.status)).join('')}</select></label>
   <button type="submit">Filter</button>${JSON.stringify(f)===JSON.stringify(blank())?'':'<button type="button" data-pr="clear">Clear</button>'}</form>`;
 }
 const open=(p,label)=>`<a href="#project=${esc(p.project_id)}" data-open-project="${esc(p.project_id)}"><b>${esc(label)}</b></a>`;
 const period=p=>[p.financial_year?`${isCurrentYear(p.financial_year,today())?'Current year':'Year'} to ${shortDate(p.financial_year.ends_on)}`:'Year end not set',p.has_schedule?`${p.frequency}, ${shortDate(p.starts_on)} to ${shortDate(p.ends_on)}`:'No schedule yet'];
 const people=p=>p.has_schedule?[staffName(p.assigned_to)||'No preparer',`Reviewer: ${staffName(p.reviewer_id)||'not named'}`]:[staffName(p.owner_staff_id)||'No owner','No team set yet'];
 const next=p=>[p.next.text,p.next_due?`Next due ${shortDate(p.next_due)}`:''];
 const two=([a,b])=>`${esc(a)}${b?`<small>${esc(b)}</small>`:''}`;
 const state=p=>badge(p.hold_on?'On hold':statusName(p.status));
 const nextCell=p=>`<span class="pr-next ${esc(p.next.tone)}">${two(next(p))}</span>`;
 const name=p=>`${open(p,p.company_name)}<small>${esc(p.service_name||p.service_code)} · ${esc(p.firm_code||'')}</small><small>${esc(p.project_name)}</small>`;
 const card=p=>`<article class="pr-card"><div>${name(p)}</div><div>${state(p)}</div><p>${two(period(p))}</p><p>${two(people(p))}</p><p>${nextCell(p)}</p></article>`;
 function rows(items){
  if(mode==='cards')return `<div class="pr-cards">${items.map(card).join('')}</div>`;
  if(mode==='kanban')return kanban(groupColumns(items,p=>p.hold_on?'On hold':statusName(p.status),['Draft','Active','On hold','Closed'],false),card,esc);
  return `<div class="pr-table" data-unfolded>${listTable(['Client and project','Financial year and schedule','Preparer and reviewer','Status','Next step'],items.map(p=>[name(p),two(period(p)),two(people(p)),state(p),nextCell(p)]))}</div>`;
 }
 function view(){
  if(topFirm!==firm()){topFirm=firm();st.offset=0;}
  if(seen!==snapshot()||st.key!==keyNow()){seen=snapshot();void load();}
  const r=st.read;
  if(st.error)return `${filters()}<p class="page-alert bad" role="alert">${esc(st.error)}</p><button type="button" data-pr="retry">Try again</button>`;
  if(!r?.items)return `${filters()}<p class="muted" role="status">Loading projects…</p>`;
  const from=r.total?r.offset+1:0,to=r.offset+r.items.length,at=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(r.as_at));
  return `${filters()}<div class="pr-bar"><span role="status">${r.total?`Showing <b>${from} to ${to}</b> of <b>${r.total}</b> ${r.total===1?'project':'projects'}`:'No projects match these filters.'} <span class="muted">as at ${esc(at)}</span>${st.busy?' <span class="muted">Updating…</span>':''}</span>
   <span class="items-switch" role="group" aria-label="Show projects as">${ITEM_MODES.map(([k,l])=>`<button type="button" data-pr="mode" data-id="${k}" aria-pressed="${k===mode}"${k===mode?' class="active"':''}>${esc(k==='kanban'?'By status':k==='list'?'Table':l)}</button>`).join('')}</span></div>
   ${r.items.length?rows(r.items):''}
   ${r.total>r.page_size?`<div class="actions wk-pages"><span>${from} to ${to} of ${r.total}</span>${r.offset?'<button type="button" data-pr="page" data-id="-1">Previous</button>':''}${to<r.total?'<button type="button" data-pr="page" data-id="1">Next</button>':''}</div>`:''}`;
 }
 doc?.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-pr]');if(!b||b.disabled)return;const what=b.dataset.pr;
  if(what==='clear'){st.filters=blank();st.offset=0;}
  else if(what==='page')st.offset=Math.max(0,st.offset+Number(b.dataset.id)*(st.read?.page_size||25));
  else if(what==='mode'){mode=ITEM_MODES.some(([k])=>k===b.dataset.id)?b.dataset.id:'list';saveViewMode(storage,'projects',mode);}
  else if(what==='retry')st.key='';
  render();
 });
 doc?.addEventListener('submit',e=>{const f=e.target.closest?.('[data-pr-search]');if(!f)return;e.preventDefault();const v=new FormData(f);for(const k of Object.keys(st.filters))if(v.has(k))st.filters[k]=String(v.get(k)||'').trim();st.offset=0;render();});
 return {view,reload:load};
}
