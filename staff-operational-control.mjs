// Independent read-only source cards. A failed source is unavailable, never
// zero or "clear". Open the source workspace to act and collect evidence.
import {homeFinanceRequest} from './staff-home-finance.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(n);
const number=n=>n!==null&&n!==undefined&&n!==''&&Number.isFinite(Number(n))?Number(n):null;
const age=(due,today)=>{const d=Date.parse(String(due||'').slice(0,10)),t=Date.parse(String(today||'').slice(0,10));return Number.isFinite(d)&&Number.isFinite(t)&&t>d?' · '+Math.floor((t-d)/86400000)+' days overdue':'';};
const show=n=>number(n)===null?'Unavailable':String(number(n));
const moneyValue=n=>number(n)===null?'Unavailable':money(number(n));
const areaLink=(view,label)=>'<a data-open-workspace class="link" href="#view='+esc(view)+'">'+esc(label)+'</a>';
const counts=(...pairs)=>'<div class="metric-grid">'+pairs.map(([name,n])=>'<div class="card metric"><b>'+esc(n)+'</b><span>'+esc(name)+'</span></div>').join('')+'</div>';
const rows=(items,format)=>Array.isArray(items)&&items.length?'<details><summary>First '+items.length+' exceptions</summary>'+items.map(format).join('')+'</details>':'';
const row=(title,detail,hash)=>'<div class="home-exception-row"><div><b>'+esc(title)+'</b><small>'+esc(detail)+'</small></div>'+(hash?'<a class="link" data-open-workspace href="'+esc(hash)+'">Open</a>':'')+'</div>';
export const controlAllowed=me=>['PARTNER','MANAGER'].includes(me?.category_code);
export function controlMonths(now=new Date()){
 const month=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(now).slice(0,7),d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);
 return {calendar:month,work:d.toISOString().slice(0,7)};
}
export function controlSources(me,firm,months){
 const rights=me.restricted_rights||[],can=(area,right)=>me.allowed_areas?.includes(area)&&!rights.includes(right),scope=firm||null;
 const source=(kind)=>({action:'operational_control_read',kind,firm_id:scope,...(kind==='work'?{month:months.work}:{})});
 const out=[];
 if(can('projects','taxarea.view')&&!rights.includes('taxwork.view')){
 out.push({id:'calendar',title:'Tax compliance calendar',route:'tax',request:{action:'tax_calendar_read',month:months.calendar,page:0,firm_id:scope},render:r=>counts(['Overdue recorded returns',show(r.totals?.overdue)],['Filed recorded returns',show(r.totals?.filed)],['Calendar coverage exceptions',show(r.coverage?.total)])+'<p>Confirm iTax acknowledgments before changing filing status. Coverage gaps are not returns.</p>'});
 out.push({id:'notices',title:'KRA notices',route:'tax',request:source('notices'),render:r=>counts(['Open or responded',show(r.total)],['Overdue deadline',show(r.overdue)])+rows(r.rows,x=>row(x.company_name,x.notice_type+' · '+x.status+' · '+(x.deadline_date||'No deadline')+age(x.deadline_date,r.today)+' · Owner: '+(x.owner||'Not recorded'),'#client='+x.client_id))});
 if(can('clients','clientsetup.view')&&!rights.includes('client.view'))out.push({id:'profiles',title:'Tax profile renewal',route:'tax',request:source('profiles'),render:r=>counts(['Missing verified profile',show(r.missing)],['Renewal due within 30 days',show(r.renewal)])+rows(r.rows,x=>row(x.company_name,x.reason+' · Owner: '+(x.owner||'Not recorded')+(x.expires_on?' · '+x.expires_on:''),'#client='+x.client_id))});
 }
 if(can('projects','task.view')&&!rights.includes('project.view'))out.push({id:'work',title:'Work delivery · '+months.work,route:'projects',request:source('work'),render:r=>counts(['Clients with pending tasks',show(r.pending_clients)],['Clients waiting on inputs',show(r.waiting_clients)],['Tasks awaiting review',show(r.review_tasks)],['Blocked / returned tasks',show(r.blocked_tasks)])+'<p>Counts are distinct per status, so a client can appear in both. Missing task generation is not measured.</p>'+rows(r.rows,x=>row(x.company_name+' · '+x.task_name,x.status+' · '+(x.due_at?.slice(0,10)||'No deadline')+age(x.due_at,r.today)+' · Preparer: '+(x.owner||'Unassigned')+' · Reviewer: '+(x.reviewer||'Not recorded'),'#task='+x.task_id))});
 if(can('billing_wip','invoice.view'))out.push({id:'finance',title:'Overdue fees and receivables',route:'finance',request:homeFinanceRequest(scope),render:r=>counts(['Overdue invoices',show(r.invoice_page?.summary?.overdueCount)],['Overdue receivables',moneyValue(r.invoice_page?.summary?.overdue)],['Outstanding receivables',moneyValue(r.invoice_page?.summary?.outstanding)])+'<p>Same register balance basis. Record receipts from verified evidence; do not infer payment.</p>'});
 if(can('communications','social.view'))out.push({id:'messages',title:'Client Inbox · all accessible accounts',route:'communications',request:{action:'social_badge'},render:r=>counts(['Unread messages',show(r.unread)])+'<p>Account scope, not the selected firm filter.</p>'});
 if(can('communications','officialletter.view'))out.push({id:'letters',title:'Official letters',route:'communications',request:{action:'correspondence_list',view:'overdue',page:0,query:'',firm_id:scope},render:r=>counts(['Awaiting signature',show(r.counts?.signature)],['Issued, not sent',show(r.counts?.unsent)],['Sent this month',show(r.counts?.sent)],['Failed or uncertain',show(r.counts?.failed)],['Awaiting a response',show(r.counts?.waiting)],['Overdue follow-ups',show(r.counts?.overdue)])+rows(r.rows,x=>row((x.company_name||x.recipient_name)+' · '+x.reference,'Follow-up '+String(x.followup_date||'').slice(0,10)+' · Prepared by: '+(x.owner||'Not recorded'),null))});
 if(can('documents','files.view'))out.push({id:'incoming',title:'Incoming review · authorised queue',route:'documents',request:{action:'incoming_list',archived:false},render:r=>counts(['Waiting incoming files',show(r.counts?.incoming_waiting)],['WhatsApp pending shown (max 100)',Array.isArray(r.whatsapp)?r.whatsapp.length:'Unavailable'])+'<p>Review and link evidence before filing. Queue scope follows existing document and account permissions.</p>'});
 if(can('clients','compliance.view'))out.push({id:'aml',title:'AML profile exceptions · MLRO register',route:'clients',request:{action:'aml_overview'},render:r=>counts(['Clients without AML profile',show(r.counts?.without_profile)],['Awaiting MLRO review',Array.isArray(r.queue?.waiting)?r.queue.waiting.length:'Unavailable'],['Reviews due',Array.isArray(r.queue?.review_due)?r.queue.review_due.length:'Unavailable'])+'<p>Only available to the authorised MLRO or Partner. All accessible clients, not selected firm.</p>'});
 if(me.allowed_areas?.includes('projects')&&can('settings','settings.view')&&!rights.includes('taxsetting.view'))out.push({id:'rates',title:'Tax rate renewal · shared catalogue',route:'firms',request:source('rates'),render:r=>counts(['Approved rate versions expiring within 30 days',show(r.total)])+rows(r.rows,x=>row(x.label,'Expires '+x.expires_on,null))+'<p>Renewals require verified official sources and independent approval.</p>'});
 return out;
}
export function controlPanel(sources,state,months,loaded){
 if(!loaded)return '<section class="card" id="landingControl"><h2>Operational Control Centre</h2><p>Review exceptions from the live source registers without loading the full ERP.</p><button type="button" data-landing-control-load>Open control centre</button></section>';
 return '<section id="landingControl" class="card"><div class="section-head"><h2>Operational Control Centre</h2><button type="button" data-landing-control-load>Refresh</button></div><p>Read only. Counts follow source access; unavailable is not zero. Open source records to act, review and retain evidence.</p><div class="filters"><label>Deadline month <input type="month" data-control-month="calendar" value="'+esc(months.calendar)+'"></label><label>Work month <input type="month" data-control-month="work" value="'+esc(months.work)+'"></label></div>'+sources.map(x=>{
  const v=state[x.id];return '<section class="card section-space"><div class="section-head"><h3>'+esc(x.title)+'</h3>'+areaLink(x.route,'Open source')+'</div>'+(v?.status==='ready'?x.render(v.value):v?.status==='failed'?'<p role="status">Unavailable or access not granted. Review the source register.</p>':'<p role="status">Loading…</p>')+'</section>';
 }).join('')+'</section>';
}
export async function loadControlSources(sources,request,onResult,stillCurrent=()=>true){
 let next=0;
 async function worker(){while(stillCurrent()&&next<sources.length){const x=sources[next++];try{const value=await request(x.request);if(stillCurrent())onResult(x.id,{status:'ready',value});}catch{if(stillCurrent())onResult(x.id,{status:'failed'});}}}
 await Promise.all([worker(),worker()]);
}
