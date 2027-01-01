// The calendar of open work, by due day. Two kinds of date are shown and never mixed: the day the firm's work is due, and the verified statutory deadline of a tax filing.
// It only reads. A task opens on its own page, where every change is made.
import {createListKit} from './staff-list-controls.mjs?v=1';
const DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
export const shiftMonth=(month,by)=>{const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+by);return d.toISOString().slice(0,7);};
// Whole weeks from Monday, so that the first and last week of the month are complete.
export function monthDays(month){
 const first=new Date(month+'-01T00:00:00Z'),start=new Date(first);start.setUTCDate(1-(first.getUTCDay()+6)%7);
 const days=[];for(const d=new Date(start);days.length<42;d.setUTCDate(d.getUTCDate()+1)){if(days.length%7===0&&days.length&&d.toISOString().slice(0,7)>month)break;days.push(d.toISOString().slice(0,10));}
 return days;
}
export function createWorkCalendar(ctx){
 const {esc,request,render,firm=()=>'',me,staffName,today,snapshot,document:doc=globalThis.document}=ctx;
 let st={month:'',scope:'mine',service:'',view:'all',day:'',read:null,key:'',busy:false,error:''},seen=null,ticket=0;
 const lead=()=>['PARTNER','MANAGER','SUPERVISOR'].includes(me().category_code);
 const keyNow=()=>JSON.stringify([st.month,st.scope,st.service,st.view,firm()]);
 const ask=(extra={})=>({action:'work_calendar',month:st.month,scope:st.scope,service:st.service,view:st.view,firm_id:firm()||undefined,...extra});
 const kit=ctx.modal?createListKit({list:'calendar',esc,document:doc,person:()=>me().staff_id,modal:ctx.modal,form:ctx.form,notice:ctx.notice,get:()=>({...st,scope:st.scope==='team'?'team':'',size:100,sort:'day'}),set:({view=st.view,scope,service=st.service})=>{Object.assign(st,{view,service,scope:scope===undefined?st.scope:scope==='team'&&lead()?'team':'mine',day:''});render();},move:()=>{},exportFile:()=>request(ask({export:true}))}):null;
 async function load(){
  const mine=++ticket;st.key=keyNow();st.busy=true;st.error='';
  try{const r=await request(ask());if(mine!==ticket)return;st.read=r;}
  catch(e){if(mine!==ticket)return;st.read=null;st.error=e.message||'The calendar could not be loaded.';}
  st.busy=false;render();
 }
 const monthName=m=>new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01T00:00:00Z'));
 const dayName=d=>new Intl.DateTimeFormat('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));
 const btn=(act,id,label,extra='')=>`<button type="button" data-cal="${act}" data-id="${esc(id)}"${extra}>${esc(label)}</button>`;
 const item=i=>`<li class="cal-item${i.late?' late':''}${i.kind==='statutory'?' law':''}"><div><a href="#task=${esc(i.task_id)}" data-open-task="${esc(i.task_id)}"><b>${esc(i.task_name)}</b></a><small>${esc(i.client_name)} · ${esc(i.service_name)}${i.firm_code?` · ${esc(i.firm_code)}`:''}</small></div><div><span class="cal-kind">${i.kind==='statutory'?'Statutory deadline':'Work due'}</span><small>${esc(staffName(i.assigned_to)||'Nobody yet')} · ${esc(i.status==='Pending'?'Not started':i.status)}${i.late?' · <strong class="wk-late">Overdue</strong>':''}</small></div></li>`;
 function view(){
  if(!st.month)st.month=today().slice(0,7);if(st.scope==='team'&&!lead())st.scope='mine';
  if(seen!==snapshot()||st.key!==keyNow()){seen=snapshot();void load();}
  const r=st.read&&st.read.month===st.month&&st.read.scope===st.scope&&(st.read.view||'all')===st.view?st.read:null,opt=(v,l)=>`<option value="${esc(v)}"${v===st.service?' selected':''}>${esc(l)}</option>`;
  const bar=`<div class="cal-bar"><div class="cal-move">${btn('move','-1','Previous month')}<h2 aria-live="polite">${esc(monthName(st.month))}</h2>${btn('move','1','Next month')}${st.month===today().slice(0,7)?'':btn('today','','This month')}</div>
   ${lead()?`<div class="wk-switch" role="group" aria-label="Whose work">${[['mine','My work'],['team','Team']].map(([k,l])=>`<button type="button" class="chip${k===st.scope?' on':''}" aria-pressed="${k===st.scope}" data-cal="scope" data-id="${k}">${l}</button>`).join('')}</div>`:''}
   <label>Service<select data-cal-service>${opt('','All services')}${(st.read?.services||[]).map(s=>opt(s.service_code,s.service_name)).join('')}</select></label></div>${kit?kit.views(st.read?.views)+kit.tools({sort:false}):''}`;
  if(st.error)return `${bar}<p class="page-alert bad" role="alert">${esc(st.error)}</p>${btn('retry','','Try again')}`;
  if(!r)return `${bar}<p class="muted" role="status">Loading the calendar…</p>`;
  const by=new Map();for(const i of r.items)by.set(i.on_day,[...(by.get(i.on_day)||[]),i]);
  if(st.day&&!st.day.startsWith(st.month))st.day='';
  const cell=d=>{const list=by.get(d)||[],law=list.filter(i=>i.kind==='statutory').length,due=list.length-law,late=list.some(i=>i.late),out=!d.startsWith(st.month);
   const inside=`<span class="cal-n">${Number(d.slice(8))}</span>${due?`<span class="cal-due${late?' late':''}">${due} due</span>`:''}${law?`<span class="cal-law">${law} statutory</span>`:''}`;
   return `<div class="cal-cell${out?' out':''}${d===r.today?' now':''}${d===st.day?' on':''}">${list.length&&!out?`<button type="button" data-cal="day" data-id="${d}" aria-pressed="${d===st.day}" aria-label="${esc(dayName(d))}: ${due} due${law?`, ${law} statutory`:''}">${inside}</button>`:inside}</div>`;};
  const days=[...by.keys()].filter(d=>!st.day||d===st.day);
  return `${bar}<div class="cal-grid" aria-label="${esc(monthName(st.month))}">${DAYS.map(d=>`<div class="cal-head">${d}</div>`).join('')}${monthDays(st.month).map(cell).join('')}</div>
   ${st.day?`<p>${btn('day',st.day,'Show the whole month')}</p>`:''}
   ${r.items.length?days.map(d=>`<h3 class="cal-day">${esc(dayName(d))}</h3><ul class="cal-list">${by.get(d).map(item).join('')}</ul>`).join(''):`<p class="empty">${st.view==='all'?'No open work is due':'Nothing in this view'} in ${esc(monthName(st.month))}${st.service?' for this service':''}.</p>`}
   ${r.total>r.items.length?`<p class="muted">Showing the first ${r.items.length} of ${r.total} dates. Choose a service to see the rest${kit?', or export them to Excel':''}.</p>`:''}${kit&&r.items.length?`<div class="actions">${kit.exportButton()}</div>`:''}`;
 }
 doc?.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-cal]');if(!b||b.disabled)return;const act=b.dataset.cal,id=b.dataset.id;
  if(act==='move'){st.month=shiftMonth(st.month,Number(id));st.day='';}
  else if(act==='today'){st.month=today().slice(0,7);st.day='';}
  else if(act==='scope'){st.scope=id==='team'?'team':'mine';st.day='';}
  else if(act==='day')st.day=st.day===id?'':id;
  else if(act==='retry')st.key='';
  render();doc.querySelector(`[data-cal="${act}"][data-id="${id}"]`)?.focus();
 });
 doc?.addEventListener('change',e=>{const s=e.target.closest?.('[data-cal-service]');if(s){st.service=s.value;st.day='';render();doc.querySelector('[data-cal-service]')?.focus();}});
 return {view,reload:load};
}
