// One set of controls for every long list: quick views with counts, filters, order, page size, columns, saved views and the page address.
// A view only changes which records are shown. Nothing here saves, approves or sends a record.
// The server applies the filters after its own access rules, so a count, a total or an Excel file never covers more than the person may see.
const plain=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const SIZES=[25,50,100];
// views: [code, label]. `main` is how many are buttons; the rest sit under "More views".
const NEW_OLD=[['newest','Newest first'],['oldest','Oldest first']],AMOUNT=['amount','Largest amount'],CLIENT=['client','Client A to Z'];
export const LISTS=Object.freeze({
 invoices:{main:6,source:true,billing:true,basis:true,sorts:[...NEW_OLD,['due','Earliest due date'],['balance','Largest balance'],['total','Largest total'],CLIENT],
  views:[['all','All'],['outstanding','Outstanding'],['overdue','Overdue'],['unpaid','Unpaid'],['part_paid','Part paid'],['paid','Paid'],['draft','Draft'],['pending','Pending approval'],['recurring','Recurring'],['not_due','Not yet due'],['no_due_date','No due date'],['part_credited','Part credited'],['fully_credited','Fully credited'],['cancelled','Cancelled']]},
 credit_notes:{main:5,source:true,sorts:[...NEW_OLD,AMOUNT,CLIENT],views:[['all','All'],['draft','Draft'],['submitted','Pending approval'],['issued','Issued'],['void','Cancelled']]},
 receipts:{main:3,source:true,sorts:[...NEW_OLD,AMOUNT,CLIENT],views:[['all','All'],['received','Received'],['reversed','Reversed']]},
 advances:{main:4,sorts:[...NEW_OLD,AMOUNT,CLIENT],views:[['all','All'],['left','Credit left'],['part_used','Part used'],['used','Fully used']]},
 advance_movements:{main:3,sorts:[...NEW_OLD,AMOUNT],views:[['all','All'],['refund','Refunds'],['transfer','Transfers']]},
 recurring_fees:{main:6,sorts:[...NEW_OLD,AMOUNT,CLIENT],views:[['all','All'],['active','Active'],['due','Draft due now'],['paused','Paused'],['ended','Ended'],['cancelled','Cancelled']]},
 project_budgets:{main:1,sorts:[...NEW_OLD,AMOUNT,CLIENT],views:[['all','All']]},
});
export const PERIOD_CHOICES=['Any date','Today','This week','This month','Last month','This quarter','This year','Last year','Choose dates'];
const iso=(y,m,d)=>new Date(Date.UTC(y,m,d)).toISOString().slice(0,10);
// Calendar periods in Kenya's date. A week starts on Monday, a year is January to December.
export function periodRange(period,today){
 const [y,m,d]=today.split('-').map(Number),week=(new Date(Date.UTC(y,m-1,d)).getUTCDay()+6)%7,quarter=Math.floor((m-1)/3)*3;
 return ({Today:[today,today],'This week':[iso(y,m-1,d-week),iso(y,m-1,d-week+6)],'This month':[iso(y,m-1,1),iso(y,m,0)],'Last month':[iso(y,m-2,1),iso(y,m-1,0)],'This quarter':[iso(y,quarter,1),iso(y,quarter+3,0)],'This year':[`${y}-01-01`,`${y}-12-31`],'Last year':[`${y-1}-01-01`,`${y-1}-12-31`]})[period]||[null,null];
}
export const defaults=()=>({view:'all',sort:'newest',size:25,period:'Any date',from:'',to:'',basis:'record',billing:'',source:''});
const day=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))?v:'';
// Anything unknown, from an old link or an old saved view, falls back to the default instead of failing.
export function clean(list,raw={}){
 const c=LISTS[list],d=defaults(),has=(options,v,other)=>options.some(x=>(Array.isArray(x)?x[0]:x)===v)?v:other;
 const period=has(PERIOD_CHOICES,raw.period,d.period),own=period==='Choose dates';
 return {view:has(c.views,raw.view,d.view),sort:has(c.sorts,raw.sort,d.sort),size:has(SIZES,Number(raw.size),d.size),period,from:own?day(String(raw.from||'')):'',to:own?day(String(raw.to||'')):'',
  basis:c.basis&&raw.basis==='due'?'due':'record',billing:c.billing?has(['Recurring','One-off','Not recorded'],raw.billing,''):'',source:c.source?has(['Nexus','Previous system'],raw.source,''):''};
}
export function toRequest(f,today){
 const [from,to]=f.period==='Choose dates'?[f.from||null,f.to||null]:periodRange(f.period,today);
 return {view:f.view,sort:f.sort,size:f.size,from,to,basis:f.basis,billing:f.billing||null,source:f.source||null};
}
// Only what differs from the default goes in the address. Search words stay out, because they can hold a client's name.
export const changed=f=>Object.entries(defaults()).filter(([k,v])=>f[k]!==v).map(([k])=>k);
export const toAddress=(list,f)=>{const keys=changed(f);return keys.length?[list,...keys.map(k=>`${k}:${f[k]}`)].join('|'):'';};
export function fromAddress(list,text){
 const [name,...parts]=String(text||'').split('|');if(name!==list)return null;
 return clean(list,Object.fromEntries(parts.map(p=>[p.slice(0,p.indexOf(':')),p.slice(p.indexOf(':')+1)])));
}
// Kept in this browser, for this person. A saved view holds filters only, never records or search words.
const key=(staff,list)=>`pcl-list-${staff}-${list}`;
export function readPrefs(storage,staff,list){
 try{const p=JSON.parse(storage?.getItem(key(staff,list))||'{}');return {size:SIZES.includes(p.size)?p.size:25,hidden:Array.isArray(p.hidden)?p.hidden.map(String):[],saved:(Array.isArray(p.saved)?p.saved:[]).filter(x=>x?.name).slice(0,20).map(x=>({name:String(x.name).slice(0,60),filters:clean(list,x.filters)}))};}
 catch{return {size:25,hidden:[],saved:[]};}
}
export function writePrefs(storage,staff,list,change){
 const next={...readPrefs(storage,staff,list),...change};
 try{storage?.setItem(key(staff,list),JSON.stringify(next));}catch{/* The choice then lasts until the page closes. */}
 return next;
}
const pick=(name,label,options,value,esc)=>`<label>${esc(label)}<select data-list-filter="${name}">${options.map(x=>Array.isArray(x)?x:[x,x]).map(([v,t])=>`<option value="${esc(v)}"${String(v)===String(value)?' selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
const number=n=>Number(n||0).toLocaleString('en-KE');
// How many views are buttons. The rest sit in one "More views" choice, so the views stay on one line. One view alone is never worth a choice of its own.
export const MAIN_VIEWS=5;
const buttonCount=(views,main=MAIN_VIEWS)=>views.length-main<2?views.length:main;
// counts is null while the list is being read, so a number on screen is never a guess and never a false zero.
export function quickViews(list,f,counts,esc=plain){
 // A count of null means this person may not see what the view depends on, so the view is left out.
 const views=LISTS[list].views.filter(v=>!counts||counts[v[0]]!==null);if(views.length<2)return '';
 const text=([code,label])=>counts?`${label} (${number(counts[code])})`:label,main=buttonCount(views,LISTS[list].main),rest=views.slice(main);
 return `<div class="list-views" role="group" aria-label="Quick views">${views.slice(0,main).map(v=>`<button type="button" data-suite="list-view" data-id="${v[0]}" aria-pressed="${v[0]===f.view}"${counts?.overdue>0&&v[0]==='overdue'?' class="late"':''}>${esc(text(v))}</button>`).join('')}`
  +(rest.length?`<label><span class="sr-only">More views</span><select data-list-filter="view"${rest.some(v=>v[0]===f.view)?' class="on"':''}><option value="">More views</option>${rest.map(v=>`<option value="${v[0]}"${v[0]===f.view?' selected':''}>${esc(text(v))}</option>`).join('')}</select></label>`:'')+'</div>';
}
export function filterBar(list,f,{saved=[],columns=[],hidden=[]}={},esc=plain){
 const c=LISTS[list],own=f.period==='Choose dates',active=saved.find(s=>JSON.stringify(s.filters)===JSON.stringify(f))?.name||'';
 return `<div class="list-filters" role="group" aria-label="Filters">${pick('period','Dates',PERIOD_CHOICES,f.period,esc)}${own?`<label>From<input type="date" data-list-filter="from" value="${esc(f.from)}"></label><label>To<input type="date" data-list-filter="to" value="${esc(f.to)}"></label>`:''}`
  +(c.basis?pick('basis','Date used',[['record','Invoice date'],['due','Due date']],f.basis,esc):'')+(c.billing?pick('billing','Billing type',[['','All types'],'Recurring','One-off','Not recorded'],f.billing,esc):'')+(c.source?pick('source','Source',[['','Both systems'],'Nexus','Previous system'],f.source,esc):'')
  +pick('sort','Order',c.sorts,f.sort,esc)+(saved.length?pick('saved','My views',[['','Choose a view'],...saved.map(s=>[s.name,s.name])],active,esc):'')
  +(columns.length>2?`<details class="list-columns" data-preserve-open id="columns-${list}"><summary>Columns</summary><div>${columns.slice(1).filter(Boolean).map(h=>`<label><input type="checkbox" data-list-column="${esc(h)}"${hidden.includes(h)?'':' checked'}> ${esc(h)}</label>`).join('')}</div></details>`:'')+'</div>';
}
// What is narrowing the list, in words, with the way back.
export function activeFilters(list,f,query,esc=plain){
 const c=LISTS[list],name=(options,v)=>options.find(x=>x[0]===v)?.[1]||v,words=[];
 if(f.view!=='all')words.push(name(c.views,f.view));
 if(f.period!=='Any date')words.push(`${f.basis==='due'?'Due':'Dated'}: ${f.period==='Choose dates'?`${f.from||'start'} to ${f.to||'latest'}`:f.period.toLowerCase()}`);
 if(f.billing)words.push('Type: '+f.billing);if(f.source)words.push('Source: '+f.source);if(query)words.push(`Search: ${query}`);
 const tools=changed(f).some(k=>k!=='size')?'<button type="button" data-suite="list-save">Save this view</button>':'';
 return words.length||tools?`<div class="list-active"><span>${words.length?'Showing: '+words.map(w=>`<b>${esc(w)}</b>`).join(' · '):''}</span>${words.length?'<button type="button" data-suite="list-clear">Clear filters</button>':''}${tools}</div>`:'';
}
export const sizePicker=(f,esc=plain)=>pick('size','Rows per page',SIZES.map(n=>[n,n]),f.size,esc);
// The first column names the record and the last one opens it, so neither can be hidden.
export function showColumns(heads,rows,hidden){
 const keep=heads.map((h,i)=>i===0||!h||!hidden.includes(h));
 return {heads:heads.filter((_,i)=>keep[i]),rows:rows.map(r=>({...r,cells:r.cells.filter((_,i)=>keep[i])}))};
}

// Work lists: projects, tasks, review stages and escalations. Each keeps its own page and search form; this adds the same views, order, pages, saved views and Excel.
// `filters` are the list's own fields that a saved view and the address may hold. Search words are never kept.
const CLIENT_LAST=['client','Client A to Z'];
export const WORK_LISTS=Object.freeze({
 projects:{what:'projects',start:{view:'current',sort:'client',size:25},filters:['firm_id','work','service','year','staff_id'],
  views:[['current','Active and Draft'],['active','Active'],['draft','Draft'],['overdue','Overdue work'],['all','All'],['unassigned','Work nobody holds'],['hold','On hold'],['closed','Closed'],['running','Recurring tasks on'],['paused','Recurring tasks paused'],['schedule_ended','Schedule ended'],['no_schedule','No schedule']],
  sorts:[CLIENT_LAST,['due','Next due first'],['overdue','Most overdue tasks'],['newest','Newest project']]},
 tasks:{what:'tasks',start:{view:'all',sort:'due',size:50},filters:['firm_id','staff_id','service','period','due_before'],
  views:[['all','All open'],['overdue','Overdue'],['week','Due in 7 days'],['not_started','Not started'],['in_progress','In progress'],['waiting','Waiting on client'],['blocked','Paused or blocked'],['in_review','In review']],
  sorts:[['due','Earliest due date'],['newest','Latest due date'],CLIENT_LAST]},
 stage:{what:'tasks',start:{view:'all',sort:'waiting',size:50},filters:[],views:[['all','All'],['late','Waiting too long'],['overdue','Overdue']],sorts:[['waiting','Waiting longest'],['due','Earliest due date'],CLIENT_LAST]},
 escalations:{what:'escalations',start:{view:'all',sort:'answer',size:50},filters:[],views:[['all','All open'],['decision','Waiting for a decision'],['late','Answer is late'],['action','Action under way'],['urgent','Urgent']],sorts:[['answer','Answer needed first'],['newest','Newest first'],CLIENT_LAST]},
 clients:{what:'clients',start:{view:'all',sort:'name',size:25},filters:['service','owner','sector','kyc','tax','opening','projects','deadline','archived'],
  views:[['all','All'],['overdue','Overdue work'],['kyc','KYC outstanding'],['tax','Tax profile not verified'],['opening','Opening balance pending'],['no_project','No active project']],
  sorts:[['name','Name'],['deadline','Next deadline'],['projects','Most active projects'],['overdue','Most overdue tasks']]},
 kra:{what:'notices',start:{view:'all',sort:'deadline',size:50},filters:['tax_head'],
  views:[['all','All'],['open','Open'],['overdue','Deadline passed'],['week','Due in 7 days'],['flagged','With a flag'],['missing','Documents missing'],['responded','Responded'],['closed','Closed'],['cancelled','Cancelled']],
  sorts:[['deadline','Earliest deadline'],['newest','Newest notice'],CLIENT_LAST]},
 contacts:{what:'contacts',start:{view:'all',sort:'client',size:25},filters:[],
  views:[['all','All authorised'],['client','Client contacts'],['lead','Prospective clients'],['third','Third-party contacts'],['review','To review'],['archived','Archived']],
  sorts:[['client','Organisation A to Z'],['person','Contact A to Z'],['check','Longest since checked']]},
 leads:{what:'leads',start:{view:'all',sort:'newest',size:25},filters:['stage'],
  views:[['all','All in this stage'],['due','Follow-up due'],['week','Follow up in 7 days'],['none','No follow-up date'],['hot','Hot']],
  sorts:[['newest','Newest first'],['followup','Earliest follow-up'],['client','Company A to Z']]},
 accounts:{what:'client accounts',start:{view:'all',sort:'owed',size:25},filters:[],
  views:[['all','All'],['owing','Owing'],['overdue','Overdue'],['credit','Credit available']],
  sorts:[['owed','Most owed first'],['overdue','Most overdue first'],['credit','Most unused credit'],CLIENT_LAST]},
 collections:{what:'clients',start:{view:'overdue',sort:'overdue',size:25},filters:['collector_id'],
  views:[['overdue','Overdue'],['reminder_ready','Reminder ready'],['promise_missed','Promise missed'],['disputed','Disputed'],['action_due','Action due'],['no_collector','No collector'],['all','All open']],
  sorts:[['overdue','Most overdue first'],['oldest','Oldest debt first'],['action','Next action first'],CLIENT_LAST]},
 vat_cases:{what:'cases',start:{view:'mine',sort:'deadline',size:50},filters:[],
  views:[['mine','Mine'],['all','All open'],['to_check','To check'],['agent','For the tax agent'],['evidence','Waiting for evidence'],['approved','Approved, not filed']],
  sorts:[['deadline','Earliest KRA six months'],['amount','Largest VAT first'],CLIENT_LAST]},
 costs:{what:'costs',start:{view:'all',sort:'newest',size:25},filters:['firm_id','category','from','to'],
  views:[['all','All'],['waiting','Waiting for a Partner'],['approved','Approved'],['recharge','To recharge'],['rejected','Rejected'],['reversed','Reversed']],
  sorts:[['newest','Newest first'],['oldest','Oldest first'],['amount','Largest first'],CLIENT_LAST]},
 refs:{what:'payments',start:{view:'all',sort:'newest',size:50},filters:[],
  views:[['all','All'],['unnumbered','Not numbered'],['numbered','Numbered'],['no_code','No bank or M-Pesa code']],
  sorts:[['newest','Newest first'],['oldest','Oldest first'],['amount','Largest first'],CLIENT_LAST]},
 packs:{what:'filing packs',start:{view:'all',sort:'newest',size:25},filters:['tax'],
  views:[['all','All'],['draft','Draft'],['submitted','Waiting for review'],['returned','Returned'],['locked','Approved, not filed'],['filed','Filed']],
  sorts:[['newest','Latest period first'],['oldest','Earliest period first'],CLIENT_LAST]},
 taxcal:{what:'clients',start:{view:'all',sort:'client',size:25},filters:[],
  views:[['all','All'],['overdue','Overdue'],['not_started','Not started'],['in_progress','Being prepared'],['to_file','Approved, not filed'],['filed','Filed']],sorts:[CLIENT_LAST]},
 taxreg:{what:'returns',start:{view:'all',sort:'due',size:50},filters:['code'],
  views:[['all','All'],['overdue','Overdue'],['not_started','Not started'],['in_progress','Being prepared'],['to_file','Approved, not filed'],['filed','Filed']],sorts:[['due','Earliest due date'],CLIENT_LAST]},
 taxdue:{what:'dates',start:{view:'all',sort:'day',size:25},filters:[],views:[['all','All'],['overdue','Overdue'],['unconfirmed','Not confirmed on iTax'],['payment','Payments']],sorts:[['day','By date']]},
 calendar:{what:'dates',start:{view:'all',sort:'day',size:100},filters:['scope','service'],views:[['all','All'],['late','Overdue'],['work','Work due'],['statutory','Statutory deadlines']],sorts:[['day','By date']]},
 leave:{what:'leave requests',start:{view:'all',sort:'newest',size:25},filters:['staff_id','from','to'],
  views:[['all','All'],['pending','Waiting for a decision'],['approved','Approved'],['coming','Approved, still to come'],['rejected','Rejected'],['cancelled','Cancelled']],sorts:[['newest','Newest first'],['oldest','Oldest first'],['staff','Staff A to Z']]},
 attendance:{what:'days',start:{view:'all',sort:'newest',size:25},filters:['staff_id','from','to'],
  views:[['all','All'],['present','Present'],['open','Not finished'],['review','To review'],['late','Late'],['leave','On leave'],['remote','Remote'],['site','Client site']],sorts:[['newest','Newest first'],['oldest','Oldest first'],['staff','Staff A to Z']]},
 credentials:{what:'credentials',start:{view:'all',sort:'newest',size:25},filters:['staff_id'],
  views:[['all','All'],['verify','Waiting to be verified'],['expiring','Expires in 60 days'],['expired','Expired'],['progress','In progress']],sorts:[['newest','Newest first'],['expiry','Earliest expiry'],['staff','Staff A to Z']]},
 roster:{what:'assignments',start:{view:'all',sort:'newest',size:25},filters:['staff_id','from','to'],
  views:[['all','All'],['now','Running now'],['coming','Still to start'],['ended','Ended']],sorts:[['newest','Latest start first'],['oldest','Earliest start first'],['staff','Staff A to Z']]},
 times:{what:'time entries',start:{view:'all',sort:'newest',size:25},filters:['staff_id'],
  views:[['all','All'],['draft','Draft'],['submitted','Waiting for approval'],['approved','Approved'],['rejected','Rejected'],['billable','Billable'],['non_billable','Not billable'],['old','Older than 7 days']],sorts:[['newest','Newest first'],['oldest','Oldest first'],['hours','Most hours first'],['staff','Staff A to Z']]},
 correspondence:{what:'records',start:{view:'all',sort:'newest',size:25},filters:['channel','from','to'],
  views:[['all','All'],['open','Open'],['waiting','Waiting'],['due','Follow-up due'],['mine','Mine, not closed'],['closed','Closed']],sorts:[['newest','Newest first'],['oldest','Oldest first'],['due','Earliest follow-up'],CLIENT_LAST]},
 support:{what:'tickets',start:{view:'all',sort:'newest',size:25},filters:[],
  views:[['all','All'],['open','Not resolved'],['mine','Assigned to me'],['asked','Asked by me'],['late','Response overdue'],['resolved','Resolved'],['closed','Closed']],sorts:[['newest','Newest first'],['oldest','Oldest first'],['due','Earliest response due'],['priority','Most urgent first']]},
 log:{what:'entries',start:{view:'all',sort:'newest',size:25},filters:['channel','party_kind'],
  views:[['all','All'],['open','Open'],['waiting','Waiting'],['due','Follow-up due'],['mine','Mine, not closed'],['closed','Closed']],sorts:[['newest','Newest first'],['oldest','Oldest first'],['due','Earliest follow-up'],['client','Name A to Z']]},
 requests:{what:'client requests',start:{view:'all',sort:'open',size:50},filters:[],
  views:[['all','All'],['open','Not closed'],['mine','Assigned to me'],['late','Overdue'],['waiting','Waiting on client'],['ready','Work done, to close'],['closed','Closed'],['cancelled','Cancelled']],sorts:[['open','Not closed first'],['newest','Newest first'],['due','Earliest due date'],['priority','Most urgent first'],CLIENT_LAST]},
 followups:{what:'follow-ups',start:{view:'today',sort:'due',size:50},filters:['kind'],
  views:[['today','Due today'],['overdue','Overdue'],['waiting','Waiting on client'],['review','Awaiting review'],['all','All open']],sorts:[['due','Overdue, then earliest due'],CLIENT_LAST,['owner','Owner A to Z'],['kind','By kind']]},
 library:{what:'documents',start:{view:'read',sort:'category',size:25},filters:['category'],
  views:[['read','Published'],['work','Being prepared'],['archived','Archived']],sorts:[['category','By category'],['title','Title A to Z'],['newest','Latest effective date'],['review','Earliest review date']]},
 incoming:{what:'files',start:{view:'all',sort:'newest',size:50},filters:[],
  views:[['all','All waiting'],['received','Received'],['needs_review','Needs a closer look'],['no_client','Client not known'],['kyc','Identity or KYC'],['duplicate','Possible duplicate'],['old','Waiting more than 3 days']],sorts:[['newest','Newest first'],['oldest','Oldest first'],CLIENT_LAST,['sender','Sender A to Z']]},
 filed:{what:'files',start:{view:'all',sort:'newest',size:50},filters:[],
  views:[['all','All'],['accepted','Accepted and linked'],['archived','Archived'],['retention','Past retention']],sorts:[['newest','Newest first'],['oldest','Oldest first'],CLIENT_LAST,['sender','Sender A to Z']]},
 documents:{what:'documents',start:{view:'all',sort:'newest',size:25},filters:['kind','type','year','month'],
  views:[['all','All'],['mine','Added by me'],['recent','Added in the last 7 days'],['none','Type not recorded'],['conflict','More than one version'],['replaced','Replaced by a newer version']],
  sorts:[['newest','Newest first'],['oldest','Oldest first'],CLIENT_LAST,['name','File A to Z'],['period','Latest period first']]},
 letters:{what:'letters',start:{view:'all',sort:'newest',size:25},filters:['from','to','client_id','project_id','staff_id','confidentiality','channel'],
  views:[['all','All letters'],['drafts','Drafts'],['review','Awaiting review'],['signature','Awaiting signed PDF'],['to_issue','Signed, to be issued'],['unsent','Issued, not sent'],['sent','Sent this month'],['waiting','Awaiting a response'],['overdue','Overdue follow-ups'],['failed','Failed or uncertain'],['proof','Proof of delivery missing'],['ack','Delivery not confirmed for a week'],['stalled','Not issued after a week'],['closed','Withdrawn and replaced']],
  sorts:[['newest','Newest first'],['oldest','Oldest first'],['due','Earliest follow-up'],['client','Recipient A to Z']]},
 payroll:{what:'clients',start:{view:'all',sort:'client',size:25},filters:[],
  views:[['all','All'],['waiting','Month waiting for a check'],['returned','Month returned'],['no_pin','KRA PIN missing'],['p9_review','P9 cards to check'],['p9_open','P9 cards not released']],
  sorts:[CLIENT_LAST,['people','Most people first'],['pins','Most people with no PIN']]},
});
const option=(options,v,other)=>options.some(x=>x[0]===v)?v:other;
export function cleanWork(list,raw={}){
 const c=WORK_LISTS[list],size=Number(raw.size);
 return {view:option(c.views,raw.view,c.start.view),sort:option(c.sorts,raw.sort,c.start.sort),size:SIZES.includes(size)?size:c.start.size,...Object.fromEntries(c.filters.map(k=>[k,/^[^|<>]{0,120}$/.test(String(raw[k]||''))?String(raw[k]||''):'']))};
}
export const workAddress=(list,f)=>{const base=cleanWork(list),parts=Object.entries(cleanWork(list,f)).filter(([k,v])=>v!==base[k]).map(([k,v])=>`${k}:${v}`);return parts.length?[list,...parts].join('|'):'';};
export function workFromAddress(list,text){const [name,...parts]=String(text||'').split('|');return name===list?cleanWork(list,Object.fromEntries(parts.map(p=>[p.slice(0,p.indexOf(':')),p.slice(p.indexOf(':')+1)]))):null;}
// Runs the file the server made.
export function saveListFile(x,doc=globalThis.document){
 const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(x.base64),c=>c.charCodeAt(0))],{type:x.mime_type})),a=doc.createElement('a');a.href=url;a.download=x.file_name;doc.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
// get() gives the filters in use; set(change) applies a change from the first record and draws again; move(offset) turns the page; exportFile() asks the server for the file.
export function createListKit({list,signal,esc=plain,document:doc=globalThis.document,storage,person,modal,form,notice,get,set,move,exportFile,canExport=()=>true}){
 const c=WORK_LISTS[list],store=()=>{if(storage!==undefined)return storage;try{return globalThis.localStorage;}catch{return null;}},id=`pcl-list-`;
 const saved=()=>{try{const p=JSON.parse(store()?.getItem(id+person()+'-'+list)||'{}');return (Array.isArray(p.saved)?p.saved:[]).filter(x=>x?.name).slice(0,20).map(x=>({name:String(x.name).slice(0,60),filters:cleanWork(list,x.filters)}));}catch{return [];}};
 const keep=all=>{try{store()?.setItem(id+person()+'-'+list,JSON.stringify({saved:all}));}catch{/* The view then lasts until the page closes. */}};
 const now=()=>cleanWork(list,get()),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const views=(counts,hide=[])=>{
  const all=c.views.filter(([k])=>!hide.includes(k)),text=([k,l])=>esc(counts?`${l} (${number(counts[k])})`:l),on=get().view,main=buttonCount(all,c.main),rest=all.slice(main);
  return `<div class="list-views" role="group" aria-label="Quick views">${all.slice(0,main).map(v=>`<button type="button" data-lk="view" data-list="${list}" data-id="${v[0]}" aria-pressed="${v[0]===on}"${counts?.overdue>0&&v[0]==='overdue'?' class="late"':''}>${text(v)}</button>`).join('')}`
   +(rest.length?`<label><span class="sr-only">More views</span><select data-lk-pick="view" data-list="${list}"${rest.some(v=>v[0]===on)?' class="on"':''}><option value="">More views</option>${rest.map(v=>`<option value="${v[0]}"${v[0]===on?' selected':''}>${text(v)}</option>`).join('')}</select></label>`:'')+'</div>';
 };
 const choose=(name,label,options,value)=>`<label>${esc(label)}<select data-lk-pick="${name}" data-list="${list}">${options.map(([v,t])=>`<option value="${esc(v)}"${String(v)===String(value)?' selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
 function tools({sort=true}={}){
  const all=saved(),f=now(),on=all.find(x=>same(x.filters,f))?.name||'',start=cleanWork(list);
  return `<div class="list-filters" role="group" aria-label="Order and saved views">${sort?choose('sort','Order',c.sorts,get().sort):''}${all.length?choose('saved','My views',[['','Choose a view'],...all.map(x=>[x.name,x.name])],on):''}${same({...f,size:start.size},start)?'':`<button type="button" data-lk="save" data-list="${list}">Save this view</button>`}</div>`;
 }
 function pages({offset,total,shown}){
  const size=get().size,b=(to,label,ok)=>`<button type="button" data-lk="move" data-list="${list}" data-id="${to}"${ok?'':' disabled'}>${label}</button>`;
  return total?`<div class="actions list-pages" role="navigation" aria-label="Pages"><span>${offset+1} to ${offset+shown} of ${number(total)} ${c.what}</span>${total>shown?b(Math.max(0,offset-size),'Previous',offset>0)+b(offset+size,'Next',offset+shown<total):''}${choose('size','Rows per page',SIZES.map(n=>[n,n]),size)}${exportButton()}</div>`:'';
 }
 const exportButton=()=>canExport()?`<button type="button" data-lk="export" data-list="${list}">Export to Excel</button>`:'';
 function save(){
  const all=saved(),f=now();
  modal('Save this view',form(`<label class="full">Name of the view *<input name="name" required maxlength="60"></label><p class="info full">The view keeps your filters and order on this device. Search words are not kept. Saving with a name you already use replaces that view.</p>${all.length?`<label class="full">Remove a saved view<select name="remove"><option value="">Keep them all</option>${all.map(x=>`<option>${esc(x.name)}</option>`).join('')}</select></label>`:''}`,'Save view'),
   async v=>{const name=String(v.get('name')||'').trim();if(!name)throw Error('Enter a name for the view.');keep([...all.filter(x=>x.name!==name&&x.name!==v.get('remove')),{name,filters:f}].slice(-20));return {ok:true};},()=>set({}),{refreshWorkspace:false,successMessage:'View saved.'});
 }
 doc?.addEventListener('click',e=>{
  const b=e.target.closest?.(`[data-lk][data-list="${list}"]`);if(!b||b.disabled)return;const what=b.dataset.lk;
  if(what==='view')set({view:b.dataset.id});else if(what==='move')move(Number(b.dataset.id));else if(what==='save')save();
  else if(what==='export'){b.disabled=true;Promise.resolve(exportFile()).then(r=>{if(!r?.file?.base64)throw Error('The list could not be exported. Try again.');saveListFile(r.file,doc);notice(`${r.file.rows} row${r.file.rows===1?'':'s'} in ${r.file.file_name}.`);}).catch(x=>notice(x.message||'The list could not be exported.',true)).finally(()=>{b.disabled=false;});}
 },signal?{signal}:undefined);
 doc?.addEventListener('change',e=>{
  const s=e.target.closest?.(`[data-lk-pick][data-list="${list}"]`);if(!s)return;
  if(s.dataset.lkPick==='saved'){const v=saved().find(x=>x.name===s.value);if(v)set({...v.filters});}
  // "More views" is only a heading: choosing it changes nothing.
  else if(s.dataset.lkPick==='view'&&!s.value)return;
  else set({[s.dataset.lkPick]:s.dataset.lkPick==='size'?Number(s.value):s.value});
 },signal?{signal}:undefined);
 return {views,tools,pages,exportButton,now,start:()=>cleanWork(list),address:()=>workAddress(list,get())};
}
// Choosing a view, a filter or a page draws the list again. Keyboard focus then returns to the control that was used, unless the person has moved on.
const CONTROLS='.list-views,.list-filters,.list-active,.list-pages,form.filters,form.wk-filters';
// In a filter form, choosing from a drop-down applies it at once. Typed words and dates still wait for the button or Enter.
export function sendOnChoice(doc,form){
 doc?.addEventListener('change',e=>{if(e.target.tagName!=='SELECT')return;const f=e.target.closest(form);if(f)f.requestSubmit?f.requestSubmit():f.querySelector('button[type=submit]')?.click();});
}
const same=x=>[x.tagName,x.name||'',...Object.entries(x.dataset).filter(([,v])=>!/^\d+$/.test(v)).map(e=>e.join('=')),x.tagName==='BUTTON'?x.textContent.replace(/[\d(),]/g,'').trim():''].join('|');
export function keepFocus(doc){
 let stop=()=>{};
 const hold=el=>{
  stop();const wanted=same(el),started=Date.now();
  const back=()=>{
   if(Date.now()-started>15000)return stop();
   if(doc.activeElement&&doc.activeElement!==doc.body)return;
   [...doc.querySelectorAll(CONTROLS)].flatMap(g=>[...g.querySelectorAll('button,select,input')]).find(x=>!x.disabled&&same(x)===wanted)?.focus({preventScroll:true});
  };
  const watch=new doc.defaultView.MutationObserver(back),moved=e=>{if(same(e.target)!==wanted)stop();};
  stop=()=>{watch.disconnect();doc.removeEventListener('focusin',moved);stop=()=>{};};
  watch.observe(doc.body,{childList:true,subtree:true});doc.addEventListener('focusin',moved);
 };
 const used=e=>{const el=e.type==='submit'?doc.activeElement:e.target.closest?.('button,select,input');if(el&&el===doc.activeElement&&el.closest(CONTROLS))hold(el);};
 for(const type of ['click','change','submit'])doc.addEventListener(type,used,true);
}
if(typeof document!=='undefined'&&document.defaultView?.MutationObserver)keepFocus(document);
