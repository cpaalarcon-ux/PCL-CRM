// Months ready for approval (31 Dec 2026): one row for each client and month, with the state of purchases, sales and payroll. It reads only; approving stays on the pages it opens.
// Work is done on the month before, so January opens on the year just ended.
export const openingYear=(now=Date.now())=>{const d=new Date(now+3*3600e3);return d.getUTCMonth()===0?d.getUTCFullYear()-1:d.getUTCFullYear();};
const monthName=ym=>new Intl.DateTimeFormat('en-KE',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(ym+'-01T00:00:00Z'));
const SHOW=[['all','All'],['ready','Ready'],['waiting','Waiting for approval'],['held','Not ready'],['missing','Source missing'],['gaps','Monthly work not open'],['filed','Filed']];
const fits=(r,k)=>k==='all'||k==='ready'&&r.ready==='Yes'||k==='waiting'&&r.ready==='Waiting for approval'||k==='held'&&r.ready==='No'||k==='filed'&&r.ready==='Filed'||k==='gaps'&&r.gap||k==='missing'&&r.ready!=='Filed'&&(r.purchases.missing||r.sales.missing||r.payroll.missing);
export function matrixView(d,{esc,show='all',client='',month=''}){
 const rows=d.rows.filter(r=>fits(r,show)&&(!client||r.client_id===client)&&(!month||r.month===month));
 if(!rows.length)return '<p class="muted" id="monthMatrix">No month fits this choice.</p>';
 const cell=(r,x,attr)=>`<td><button type="button" ${attr} data-id="${esc(r.project_id)}">${esc(x.state)}</button></td>`;
 return `<div class="scroll"><table id="monthMatrix"><thead><tr><th>Client</th><th>Month</th><th>Purchases</th><th>Sales</th><th>Payroll</th><th>Returns</th><th>Tasks</th><th>Ready for approval?</th></tr></thead><tbody>${rows.map(r=>`<tr><td><b>${esc(r.client_name)}</b><small>${esc(r.firm_name)}${r.project_status==='Draft'?' · draft project':''}</small></td><td>${esc(monthName(r.month))}</td>${cell(r,r.purchases,'data-import-control="register"')}${cell(r,r.sales,`data-period-import="${esc(r.project_id)}"`)}${cell(r,r.payroll,`data-period-import="${esc(r.project_id)}"`)}<td>${Object.entries(r.returns||{}).map(([k,s])=>`${esc(k)}: ${esc(s)}`).join('<br>')||'<span class="muted">Not prepared</span>'}</td><td>${r.gap?`<button type="button" data-month-work="${esc(r.project_id)}">Monthly work not open</button>`:`${r.tasks_open} open${r.tasks_late?`<small>${r.tasks_late} late</small>`:''}`}</td><td><span class="badge ${r.ready==='Yes'||r.ready==='Filed'?'good':r.ready==='No'?'':'warn'}">${esc(r.ready)}</span>${r.why.length&&r.ready!=='Filed'?`<small>${r.why.map(esc).join('<br>')}</small>`:''}</td></tr>`).join('')}</tbody></table></div>`;
}
export function createMonthMatrixUI(ctx){
 const {$,esc,modal,request,notice,firm=()=>''}=ctx;let d=null,st={show:'all',client:'',month:'',drafts:false};
 async function load(year){d=await request({action:'work_month_matrix',year,drafts:st.drafts,firm_id:firm()||null});paint();}
 function paint(){
  const now=new Date(Date.now()+3*3600e3).getUTCFullYear(),clients=[...new Map(d.rows.map(r=>[r.client_id,r.client_name])).entries()],months=[...new Set(d.rows.map(r=>r.month))].sort(),opt=(list,v)=>list.map(([k,l])=>`<option value="${esc(k)}"${String(k)===String(v)?' selected':''}>${esc(l)}</option>`).join('');
  if($('#editor').open)$('#editor').close();
  modal('Months ready for approval',`<p class="muted">Each state comes from the records. "No source" means that nothing was brought in; it is not a nil month. Ready means that a reviewer who did not prepare the work can look at it. Nothing is approved on this page.</p>
   <div class="actions"><label>Year<select data-matrix-pick="year">${opt([now-1,now,now+1].map(y=>[y,y]),d.year)}</select></label><label>Client<select data-matrix-pick="client"><option value="">All</option>${opt(clients,st.client)}</select></label><label>Month<select data-matrix-pick="month"><option value="">All</option>${opt(months.map(m=>[m,monthName(m)]),st.month)}</select></label><label><input type="checkbox" data-matrix-pick="drafts"${d.drafts?' checked':''}> Draft projects too</label></div>
   <div class="actions" role="group" aria-label="Show">${SHOW.map(([k,l])=>`<button type="button" data-matrix="show" data-value="${k}" aria-pressed="${st.show===k}">${l} (${d.counts[k]})</button>`).join('')}</div>${matrixView(d,{esc,...st})}`,null,null,{refreshWorkspace:false});
  $('#editor').classList.add('mapping-workspace');
  document.querySelectorAll('[data-matrix-pick]').forEach(s=>s.onchange=()=>{const k=s.dataset.matrixPick;if(k==='year'||k==='drafts'){if(k==='drafts')st.drafts=s.checked;st={...st,client:'',month:''};void load(k==='year'?Number(s.value):d.year).catch(e=>notice(e.message,true));}else{st={...st,[k]:s.value};paint();}});
 }
 document.addEventListener('click',async ev=>{const b=ev.target.closest?.('[data-matrix]');if(!b)return;b.disabled=true;
  try{if(b.dataset.matrix==='open'){st={show:'all',client:'',month:'',drafts:false};await load(openingYear());}else{st.show=b.dataset.value;paint();}}catch(e){notice(e.message,true);}finally{b.disabled=false;}});
}
