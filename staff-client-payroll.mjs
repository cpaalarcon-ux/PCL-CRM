// Tax & Returns, Payroll and P9 (30 Dec 2026): every client with a payroll, its twelve months, and one step to its register, statutory files and P9 cards.
// It reads statutory_file_payroll_overview. The register and the statutory files open in their own windows (staff-period-imports.mjs); P9 cards open on this page.
import {createP9UI,statusText} from './staff-p9.mjs?v=20261230-kept-v1';
import {createListKit} from './staff-list-controls.mjs?v=1';
const defaultEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
// A mark for each month, so that twelve of them fit beside the client. The words are in the key, the tooltip and the text for screen readers.
const STATE={Confirmed:['good','✓','Confirmed'],Submitted:['warn','?','Waiting for a check'],Draft:['','…','Draft'],Returned:['bad','!','Returned']};
const mark=([tone,sign,words],month='')=>`<span class="badge ${tone} cpay-mark" title="${month?month+': ':''}${words}" role="img" aria-label="${month?month+': ':''}${words}">${sign}</span>`;
// The buttons that open a client's payroll from a project. The click is handled where the payroll windows live.
export const payrollButtons=(projectId,esc=defaultEsc,{p9=true}={})=>[['register','Payroll register'],['imports','Payroll months'],['statutory-files','Statutory files'],...(p9?[['p9-files','P9 cards']]:[])].map(([v,l])=>`<button type="button" data-payroll-open="${v}" data-id="${esc(projectId)}">${l}</button>`).join('');
export function overviewHtml(x,{esc=defaultEsc,query='',today='',scoped=false,kit=null}={}){
 const now=today.slice(0,7);
 const years=[];for(let y=Number(now.slice(0,4))+(now.slice(5)==='12'?1:0);y>=Number(now.slice(0,4))-5;y--)years.push(y);if(!years.includes(x.year))years.push(x.year);
 const head=`<div class="section-head"><div><h3>Client payroll and P9 cards · ${esc(x.year)}</h3><p class="muted">Each client with a payroll, and how far each month has come. P9 cards need every month confirmed, or a reason why no payroll ran.</p></div></div>
  <div class="filters"><label>Year<select data-cpay="year">${years.map(y=>`<option ${y===x.year?'selected':''}>${y}</option>`).join('')}</select></label>${scoped?'':`<label>Search clients<input type="search" data-cpay-query maxlength="120" value="${esc(query)}"></label><button type="button" data-cpay="search">Search</button>`}</div>${kit&&!scoped?kit.views(x.views)+kit.tools():''}`;
 if(!x.rows.length)return head+`<p class="muted">${query||x.views?.all?'No client with a payroll matches this list.':scoped?'This client has no payroll in Nexus yet. Open the payroll register from the project to add its people.':'No client has a payroll in Nexus yet.'}</p>`;
 const rows=x.rows.map(r=>{
  const months=MON.map((m,i)=>{const k=`${x.year}-${String(i+1).padStart(2,'0')}`,s=STATE[r.months?.[k]],future=k>now;return `<td class="cpay-month">${s?mark(s,`${m} ${x.year}`):future?'':`<span class="cpay-none" title="${m} ${x.year}: no payroll" role="img" aria-label="${m} ${x.year}: no payroll">–</span>`}</td>`;}).join('');
  return `<tr><th scope="row">${esc(r.company_name)}<small>${esc(r.people)} on the register${r.people_without_pin?` · <b>${esc(r.people_without_pin)} with no PIN</b>`:''}${r.kra_pin?'':' · <b>no employer PIN</b>'}</small></th>${months}<td>${r.p9?`<span class="badge ${r.p9.status==='Released'?'good':r.p9.status==='In review'?'warn':''}">${esc(statusText(r.p9))}</span>`:'<span class="muted">Not prepared</span>'}</td><td class="cpay-open">${r.project_id?`<button type="button" data-cpay="p9" data-id="${esc(r.project_id)}" data-name="${esc(r.company_name)}">Open</button>`:'<span class="muted">No open project</span>'}</td></tr>`;}).join('');
 const from=x.page*x.page_size;
 return `${head}<p class="cpay-key">${Object.values(STATE).map(s=>`${mark(s)} ${s[2]}`).join(' &nbsp; ')} &nbsp; <span class="cpay-none">–</span> No payroll</p><div class="scroll"><table class="cpay"><thead><tr><th>Client</th>${MON.map(m=>`<th scope="col">${m}</th>`).join('')}<th>P9 cards</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>${kit&&!scoped?kit.pages({offset:from,total:x.total,shown:x.rows.length}):x.total>x.page_size?`<nav class="actions" aria-label="Client pages"><button type="button" data-cpay="page" data-id="${x.page-1}" ${x.page?'':'disabled'}>Previous page</button><span>${from+1}–${from+x.rows.length} of ${esc(x.total)} clients</span><button type="button" data-cpay="page" data-id="${x.page+1}" ${from+x.rows.length<x.total?'':'disabled'}>Next page</button></nav>`:''}`;
}
export function createClientPayrollUI({request,esc=defaultEsc,can=()=>true,notice=()=>{},scope=()=>null,now=()=>new Date(),kitWith=null}={}){
 const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(now());
 let el=null,year=Number(today().slice(0,4)),page=0,query='',data=null,key='',pending='',error='',p9=null,p9Name='';
 let look={view:'all',sort:'client',size:25};
 const kit=kitWith&&createListKit({list:'payroll',esc,notice,...kitWith,get:()=>look,set:change=>{look={...look,...change};page=0;void load();},move:to=>{page=Math.floor(to/look.size);void load();},exportFile:()=>request({action:'statutory_file_payroll_overview',year,query,...look,...(scope()||{}),export:true})});
 const asked=()=>scope()?{}:look;
 const p9ui=createP9UI({request,esc,can,notice});
 const scopeKey=()=>JSON.stringify(scope()||{}),keyNow=()=>JSON.stringify([year,page,query,asked(),scopeKey()]);
 function draw(){
  if(!el)return;
  if(p9){el.innerHTML=`<nav class="page-trail" aria-label="Where you are"><button type="button" class="page-crumb" data-cpay="list">Payroll and P9</button><span aria-hidden="true">/</span><span>${esc(p9Name)}</span></nav><div class="actions">${payrollButtons(p9,esc,{p9:false})}</div><div data-p9-host></div>`;p9ui.mount(el.querySelector('[data-p9-host]'),p9);return;}
  el.innerHTML=error?`<p class="error" role="alert">${esc(error)}</p>`:data?overviewHtml(data,{esc,query,today:today(),scoped:!!scope(),kit}):'<p class="muted" role="status">Loading the client payrolls…</p>';
 }
 async function load(){
  const k=keyNow();if(pending===k)return;if(key!==k)data=null;pending=k;error='';draw();
  try{const r=await request({action:'statutory_file_payroll_overview',year,page,query,...asked(),...(scope()||{})});if(pending!==k)return;data=r;key=k;}catch(e){if(pending===k)error=e?.message||'The client payrolls could not be loaded.';}
  if(pending===k){pending='';if(!p9)draw();}
 }
 async function act(b){
  const a=b.dataset.cpay;
  if(a==='p9'){p9=b.dataset.id;p9Name=b.dataset.name||'';draw();}
  else if(a==='list'){p9=null;key='';await load();}
  else if(a==='page'){page=Number(b.dataset.id);await load();}
  else if(a==='search'){query=String(el.querySelector('[data-cpay-query]')?.value||'').trim();page=0;await load();}
 }
 function mount(node){
  if(node!==el){el=node;
   node.addEventListener('click',e=>{const b=e.target.closest('button[data-cpay]');if(b)void act(b);});
   node.addEventListener('change',e=>{if(e.target.dataset.cpay==='year'){year=Number(e.target.value);page=0;void load();}});
   node.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('[data-cpay-query]')){e.preventDefault();void act(node.querySelector('[data-cpay=search]'));}});}
  draw();if(!p9&&key!==keyNow())void load();
 }
 return {mount,refresh(){key='';}};
}
