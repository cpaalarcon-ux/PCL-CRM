// One set of controls for every long list: quick views with counts, filters, order, page size, columns, saved views and the page address.
// A view only changes which records are shown. Nothing here saves, approves or sends a record.
// The server applies the filters after its own access rules, so a count, a total or an Excel file never covers more than the person may see.
const plain=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const SIZES=[25,50,100];
// views: [code, label]. `main` is how many are buttons; the rest sit under "More views".
const NEW_OLD=[['newest','Newest first'],['oldest','Oldest first']],AMOUNT=['amount','Largest amount'],CLIENT=['client','Client A to Z'];
export const LISTS=Object.freeze({
 invoices:{main:9,source:true,billing:true,basis:true,sorts:[...NEW_OLD,['due','Earliest due date'],['balance','Largest balance'],['total','Largest total'],CLIENT],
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
// counts is null while the list is being read, so a number on screen is never a guess and never a false zero.
export function quickViews(list,f,counts,esc=plain){
 // A count of null means this person may not see what the view depends on, so the view is left out.
 const {main}=LISTS[list],views=LISTS[list].views.filter(v=>!counts||counts[v[0]]!==null);if(views.length<2)return '';
 const text=([code,label])=>counts?`${label} (${number(counts[code])})`:label,rest=views.slice(main);
 return `<div class="list-views" role="group" aria-label="Quick views">${views.slice(0,main).map(v=>`<button type="button" data-suite="list-view" data-id="${v[0]}" aria-pressed="${v[0]===f.view}">${esc(text(v))}</button>`).join('')}`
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
// Choosing a view, a filter or a page draws the list again. Keyboard focus then returns to the control that was used, unless the person has moved on.
const CONTROLS='.list-views,.list-filters,.list-active,.list-pages,form.filters';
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
