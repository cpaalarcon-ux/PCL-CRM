// VAT reconciliation after filing (27 Dec 2026): a tab of the Tax working area. It shows which months have a filed return and a later KRA file,
// lists what each difference needs, takes each one through its approvals (staff-vat-cases.mjs), records filed returns and downloads the lists. The server owns every rule.
// Nothing here files, claims or posts. A month without files says so and is never shown as clear.
import {createListKit} from './staff-list-controls.mjs?v=1';
import {downloadCsv} from './staff-statutory-files.mjs?v=20261116-choices-v1&rev=20261119-nav';
import {amendmentsHtml,badge,caseHtml,comparisonHtml,evidenceForm,queueHtml} from './staff-vat-cases.mjs?v=20270221-vatcases-v1';
const defaultEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MONTH=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const monthName=k=>k?`${MONTH[Number(String(k).slice(5,7))-1]} ${String(k).slice(0,4)}`:'';
const kes=v=>v==null?'':Number(v).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
export const OUTCOME_TONE=Object.freeze({'Amend the return':'bad','Reverse a claim':'bad','Refer to the Tax Lead':'bad','Check the evidence':'warn',Claim:'good','On hold':'warn',Expired:'bad'});
export const SALES=Object.freeze([['B','General rate sales (16%)'],['C','Other rate sales (8%)'],['D1','Zero-rated sales'],['E','Exempt sales']]);

export function firmHtml(x,{esc=defaultEsc}={}){
 const rows=x.rows.map(c=>`<tr><th scope="row"><button type="button" class="link" data-vr="client" data-id="${esc(c.client_id)}">${esc(c.company_name)}</button><small>${esc(c.kra_pin||'No PIN recorded')}</small></th><td>${esc(c.owner_name||'Not set')}</td>
  <td class="num">${esc(c.returns)} of ${esc(x.months)}</td><td class="num">${esc(c.confirmed)}</td><td class="num">${esc(c.checked)}</td><td>${esc(c.last_file||'None yet')}</td>
  <td class="num">${esc(c.open_cases||0)}${c.urgent?`<small>${esc(c.urgent)} urgent</small>`:''}${c.with_reviewer?`<small>${esc(c.with_reviewer)} with a reviewer</small>`:''}</td><td class="num">${esc(kes(c.missing_sales||0))}</td><td class="num">${esc(kes(c.unclaimed||0))}${c.next_deadline?`<small>First date ${esc(c.next_deadline)}</small>`:''}</td></tr>`).join('');
 return `<p class="muted">VAT clients you can see, ${esc(monthName(x.from))} to ${esc(monthName(x.to))}. The counts show what is on record. They do not say that a client is clear. Cases are listed once a client has been opened here.</p>
  <form class="filters" data-vr-search><label>Search clients<input type="search" name="query" maxlength="120" value="${esc(x.query||'')}"></label><button type="submit">Search</button></form>
  ${rows?`<div class="scroll"><table><thead><tr><th>Client</th><th>In charge</th><th class="num">Months with a filed return</th><th class="num">Confirmed</th><th class="num">With a KRA file after filing</th><th>Latest KRA file</th><th class="num">Open cases</th><th class="num">VAT on missing sales</th><th class="num">Input VAT not claimed</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="muted">No VAT client matches.</p>'}
  <div class="actions"><button type="button" data-vr="firm-page" data-id="${x.page-1}" ${x.page?'':'disabled'}>Previous page</button><span>${x.rows.length?x.page*x.page_size+1:0} to ${x.page*x.page_size+x.rows.length} of ${esc(x.total)}</span><button type="button" data-vr="firm-page" data-id="${x.page+1}" ${(x.page+1)*x.page_size<x.total?'':'disabled'}>Next page</button></div>`;
}
export function totalsHtml(t,{esc=defaultEsc}={}){
 const box=(label,v)=>`<div class="metric"><span>${esc(label)}</span><b>KES ${esc(kes(v))}</b></div>`;
 return `<div class="metrics">${box('Extra output VAT to review',t.output_vat)}${box('Input VAT ready to claim',t.available)}${box('Reserved, not filed',t.reserved||0)}${box('Input VAT on hold or at risk',t.at_risk)}${box('Claims to reverse',t.reversal)}</div>
  <div class="scroll"><table><caption>Unclaimed input VAT by days left to KRA's six months from the invoice date</caption><thead><tr>${Object.keys(t.buckets).map(b=>`<th class="num">${esc(b)}</th>`).join('')}</tr></thead><tbody><tr>${Object.values(t.buckets).map(b=>`<td class="num">${esc(kes(b.vat))}<small>${esc(b.lines)} ${b.lines===1?'invoice':'invoices'}</small></td>`).join('')}</tr></tbody></table></div>`;
}
export function monthsHtml(x,{esc=defaultEsc}={}){
 return `<div class="scroll"><table><thead><tr><th>Month</th><th>Filed return</th><th>KRA files</th><th class="num">To check</th></tr></thead><tbody>${x.months.map(m=>`<tr ${m.month===x.month?'aria-current="true"':''}><th scope="row"><button type="button" class="link" data-vr="month" data-id="${esc(m.month)}">${esc(monthName(m.month))}</button></th>
  <td>${m.filed?`${esc(m.filed.label)}, ${esc(m.filed.filed_on)} <span class="badge ${m.filed.confirmed?'good':'warn'}">${esc(m.filed.status)}</span>`:'<span class="badge">None on record</span>'}</td>
  <td><span class="badge ${m.covered?'':'warn'}">${esc(m.coverage)}</span>${m.last_file?`<small>Latest ${esc(m.last_file)}</small>`:''}</td><td class="num">${esc(m.findings)}</td></tr>`).join('')}</tbody></table></div>`;
}
export function findingsHtml(x,{esc=defaultEsc}={}){
 const picker=`<div class="filters"><label>Show<select data-vr-outcome><option value="">Everything to check</option>${Object.keys(x.totals.outcomes).map(o=>`<option ${o===x.outcome?'selected':''}>${esc(o)}</option>`).join('')}<option ${x.outcome==='Closed cases'?'selected':''}>Closed cases</option></select></label></div><div class="actions"><button type="button" data-vr="export">Download this list (CSV)</button><button type="button" data-vr="pack">Download the full pack (Excel)</button></div>`;
 if(!x.findings.length)return picker+'<p class="muted">Nothing is listed. This covers only the returns and KRA files on record above.</p>';
 return picker+`${x.finding_count>x.findings.length?`<p class="info">Showing the ${esc(x.findings.length)} most urgent of ${esc(x.finding_count)}. The download has them all.</p>`:''}<div class="scroll"><table><thead><tr><th>Month</th><th>Finding</th><th>Invoice</th><th class="num">Net</th><th class="num">VAT</th><th>Dates</th><th>What to do</th><th>Case</th></tr></thead><tbody>${x.findings.map(f=>`<tr><td>${esc(monthName(f.month))}</td>
  <td>${esc(f.title)}<small>${esc(f.rule)}${f.inferred?' · inferred, not proved':''}</small></td><td>${esc(f.invoice||f.party||'')}<small>${esc([f.invoice?f.party:'',f.pin,f.date,f.category].filter(Boolean).join(' · '))}</small></td>
  <td class="num">${esc(kes(f.net))}</td><td class="num">${esc(kes(f.vat))}</td><td>${f.limit?`<small>KRA six months: ${esc(f.checkpoint)}</small><small>Legal limit: ${esc(f.limit)}</small>`:''}</td>
  <td><span class="badge ${OUTCOME_TONE[f.outcome]||''}">${esc(f.outcome)}</span><p>${esc(f.action)}</p>${f.note?`<small>${esc(f.note)}</small>`:''}${f.reserved?`<small>Reserved for a claim: KES ${esc(kes(f.reserved))}</small>`:''}</td>
  <td>${f.case?`${badge(f.case.status,esc)}<small>${esc(f.case.owner||'')}</small><button type="button" data-vr="case" data-id="${esc(f.case.case_id)}">Open</button>`:''}</td></tr>`).join('')}</tbody></table></div>`;
}
export function returnsHtml(x,{esc=defaultEsc,canProve=false}={}){
 if(!x.returns.length)return '';
 return `<h4>Filed returns recorded by staff</h4><div class="scroll"><table><thead><tr><th>Month</th><th>Return</th><th class="num">Output VAT</th><th class="num">Input VAT</th><th>Status</th><th></th></tr></thead><tbody>${x.returns.map(r=>{
  const decide=r.status==='Recorded'&&x.reviewer,withdraw=r.status==='Confirmed'&&x.leader;
  return `<tr><td>${esc(monthName(r.month))}</td><td>${r.amendment_no?`Amendment ${esc(r.amendment_no)}`:'Original'}<small>${esc(r.filed_on)} · ${esc(r.itax_reference)}</small></td><td class="num">${esc(kes(r.output_vat))}</td><td class="num">${esc(kes(r.input_vat))}</td>
  <td><span class="badge ${r.status==='Confirmed'?'good':r.status==='Recorded'?'warn':''}">${esc(r.status)}</span><small>Recorded by ${esc(r.prepared_by_name||'')}${r.decided_by_name?`, decided by ${esc(r.decided_by_name)}`:''}</small>${r.withdrawn_reason||r.decision_note?`<small>${esc(r.withdrawn_reason||r.decision_note)}</small>`:''}${(r.evidence||[]).map(e=>`<small>${esc([e.kind,e.file_name,e.reference].filter(Boolean).join(': '))}</small>`).join('')}</td>
  <td>${decide||withdraw?`<form data-vr-decide="${esc(r.return_id)}"><label>${withdraw?'Reason to withdraw':'Note (needed to reject)'}<input name="note" maxlength="1000"></label>${decide&&r.mine?'<small>You recorded this. Another person confirms it, unless you are the only active staff member.</small>':''}<div class="actions">${withdraw?'<button type="submit" value="Withdrawn">Withdraw</button>':'<button type="submit" class="primary" value="Confirmed">Confirm</button><button type="submit" value="Rejected">Reject</button>'}</div></form>`:''}${canProve&&x.month&&['Recorded','Confirmed'].includes(r.status)?evidenceForm({target:'return',id:r.return_id,kinds:x.evidence_kinds||[],documents:x.documents||[],esc}):''}</td></tr>`;}).join('')}</tbody></table></div>`;
}
export function formsHtml(x,{esc=defaultEsc,canUpload=true,canRecord=true}={}){
 if(!x.month)return '<p class="muted">Open a month to add KRA files or record its filed return.</p>';
 if(!x.projects.length)return '<p class="muted">You have no open engagement for this client, so you cannot add files here.</p>';
 const project=`<label>Engagement<select name="project_id" required>${x.projects.map(p=>`<option value="${esc(p.project_id)}">${esc(p.project_name)}</option>`).join('')}</select></label>`,files=(label)=>`<label>${label}<input type="file" name="files" accept=".csv,text/csv" multiple></label>`;
 return `${canUpload?`<details><summary>Add KRA files for ${esc(monthName(x.month))}</summary><form class="form-grid" data-vr-kra><p class="info full">Use the section files KRA gives for the pre-filled VAT return, with their own names (SEC_B, SEC_F and so on). Each upload is kept as it is. When KRA splits a section into several files, choose them all together. A later file never replaces an earlier one.</p>${project}${files('KRA section files')}<label class="full">Why a newer file is added (needed when the section already has one)<input name="reason" maxlength="500"></label><button type="submit" class="primary">Add the files</button></form></details>`:''}
  ${canRecord?`<details><summary>Record the return filed for ${esc(monthName(x.month))}</summary><form class="form-grid" data-vr-return><p class="info full">Record the return exactly as it was filed. The files and lump sums must add up to the VAT on the KRA acknowledgment. A second person then confirms it, and it can never be edited. Never enter an iTax password here.</p>${project}
   <label>Return<select name="amendment_no">${[0,1,2,3,4,5].map(n=>`<option value="${n}">${n?`Amendment ${n}`:'Original return'}</option>`).join('')}</select></label><label>Filing date<input type="date" name="filed_on" required></label><label>KRA acknowledgment number<input name="itax_reference" required minlength="3" maxlength="100"></label>
   <label>Output VAT on the return<input type="number" step="0.01" name="output_vat" required></label><label>Input VAT claimed on the return<input type="number" step="0.01" name="input_vat" required></label><label>Share of input VAT claimed (%)<input type="number" step="0.001" min="0" max="100" name="claim_percentage" value="100" required></label>
   <label>Credit brought forward on the return (0 if none)<input type="number" step="0.01" min="0" name="credit_brought_forward"></label><label>VAT withheld by customers on the return (0 if none)<input type="number" step="0.01" min="0" name="vat_withheld"></label>
   ${files('Section files used for the return, without the SEC_…_WITHOUT_PIN files: those sales are the lump sum below')}<fieldset class="full"><legend>Sales typed as a lump sum, if any</legend>${SALES.map(([s,l])=>`<label>${esc(l)}, net<input type="number" step="0.01" name="net_${s}"></label>${['B','C'].includes(s)?`<label>${esc(l)}, VAT<input type="number" step="0.01" name="vat_${s}"></label>`:''}`).join('')}</fieldset>
   <label class="full">Note<input name="note" maxlength="1000"></label><button type="submit" class="primary">Record the return</button></form></details>`:''}`;
}
export function clientHtml(x,o={}){
 const esc=o.esc||defaultEsc,m=x.month&&x.months.find(r=>r.month===x.month);
 return `<div class="section-head"><div><h3>${esc(x.client.company_name)}${x.month?` · ${esc(monthName(x.month))}`:` · ${esc(x.year)}`}</h3><p class="muted">KRA PIN ${esc(x.client.kra_pin||'not recorded')}. Results are for a person to check. Nothing is filed from here.</p></div><div class="actions">${x.month?'<button type="button" data-vr="year-view">Whole year</button>':''}<button type="button" data-vr="firm">All clients</button></div></div>
  ${x.rule_approved?'':`<p class="info">The claim time limit is not approved yet, so no input VAT is shown as ready to claim. A Partner or Tax Lead approves ${esc(x.limit_key)} under Accounting & Tax Rules.</p>`}
  ${x.partial?'<p class="info">This client has engagements you cannot open. Purchases and sales recorded there are not compared here, so check with your Manager before you act on a difference.</p>':''}
  ${totalsHtml(m?m.totals:x.totals,{esc})}${x.month?`<h4>KRA files</h4><div class="scroll"><table><thead><tr><th>Section</th><th class="num">Lines</th><th>Latest file</th></tr></thead><tbody>${m.sections.map(s=>`<tr><th scope="row">${esc(s.section)} · ${esc(s.label)}</th><td class="num">${esc(s.lines??'')}</td><td>${s.versions?`${esc(s.uploaded_on)} (version ${esc(s.versions)})${s.after_filing?' <span class="badge">After filing</span>':''}`:'<span class="badge warn">Not added</span>'}</td></tr>`).join('')}</tbody></table></div>`:monthsHtml(x,{esc})}
  <h4>To check</h4>${findingsHtml(x,{esc})}${amendmentsHtml({amendments:[],amendable:[],...x},{esc,allowed:o.allowed})}${returnsHtml(x,{esc,canProve:!o.allowed||o.allowed('vat_evidence_add')})}${formsHtml(x,o)}`;
}
export function createVatReconUI({request,esc=defaultEsc,can=()=>true,download=downloadCsv,now=()=>new Date(),kitWith={}}={}){
 let el=null,caseId='',queue=false,look={view:'mine',sort:'deadline',size:50},queuePage=0,synced='',clientId='',year='',month='',outcome='',page=0,query='',data=null,loading=0,message='';
 const thisYear=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(now()).slice(0,4);
 const kit=createListKit({list:'vat_cases',esc,...kitWith,get:()=>look,set:change=>{look={...look,...change};queuePage=0;void go();},move:to=>{queuePage=Math.floor(to/look.size);void go();},exportFile:()=>request({action:'vat_case_queue',...look,export:true})});
 const picker=()=>{const y=Number(thisYear());if(caseId)return '';return !clientId?`<div class="actions"><button type="button" data-vr="clients" aria-pressed="${!queue}">Clients</button><button type="button" data-vr="queue" aria-pressed="${queue}">Work queue</button></div>`:clientId?`<div class="filters"><label>Year<select data-vr-year>${[y+1,y,y-1,y-2,y-3,y-4,y-5].filter(v=>v<=y||String(v)===year).map(v=>`<option ${String(v)===year?'selected':''}>${v}</option>`).join('')}</select></label></div>`:'';};
 function draw(){
  if(!el)return;
  const x=data;
  el.innerHTML=`${message?`<p class="${message.bad?'error':'info'}" role="${message.bad?'alert':'status'}">${esc(message.text)}</p>`:''}${picker()}${!x?'<p class="muted">Loading…</p>':x.error?`<p class="error" role="alert">${esc(x.error)}</p>`:caseId?caseHtml(x,{esc,allowed:can}):!clientId&&queue?queueHtml(x,{esc,kit}):clientId?clientHtml(x,{esc,allowed:can,canUpload:can('kra_csv_upload'),canRecord:can('vat_return_record')}):firmHtml({...x,query},{esc})}`;
  bind();
 }
 async function load(){
  const mine=++loading;data=null;draw();
  let out;try{out=await request(caseId?{action:'vat_case_read',case_id:caseId}:!clientId&&queue?{action:'vat_case_queue',...look,page:queuePage}:clientId?{action:'vat_recon_read',client_id:clientId,year:Number(year),...(month?{month}:{}),...(outcome?{outcome}:{})}:{action:'vat_recon_firm',page,query});}catch(e){out={error:e?.message||'The VAT reconciliation could not be loaded.'};}
  if(mine!==loading)return;
  // Bring the cases in line with the records once, then show the result. A failure here never hides the list.
  const at=`${clientId}:${year}`;
  if(!caseId&&clientId&&out.behind&&synced!==at&&can('vat_case_sync')){synced=at;data=out;draw();try{await request({action:'vat_case_sync',client_id:clientId,year:Number(year)});}catch(e){if(mine===loading){message={text:`The cases could not be updated: ${e?.message||'try again'}`,bad:true};draw();}return;}if(mine===loading)return load();return;}
  data=out;draw();
 }
 const go=()=>{message='';synced='';return load();};
 const save=x=>{const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(x.base64),c=>c.charCodeAt(0))],{type:x.mime_type})),link=el.ownerDocument.createElement('a');link.href=url;link.download=x.file_name;el.ownerDocument.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const told=(r,text)=>{synced='';return r.changed?r.message:text;};
 async function send(form,work){
  const buttons=[...form.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
  try{const text=await work();if(text===null){buttons.forEach(b=>b.disabled=false);form.querySelector('.error')?.remove();return;}message={text};synced='';await load();}
  catch(e){buttons.forEach(b=>b.disabled=false);let p=form.querySelector('.error');if(!p){p=form.ownerDocument.createElement('p');p.className='error full';p.setAttribute('role','alert');form.append(p);}p.textContent=e?.message||'That did not work.';}
 }
 const read=async form=>Promise.all([...form.elements.files.files].map(async f=>({file_name:f.name,csv_text:await f.text()})));
 function bind(){
  const on=(q,type,fn)=>el.querySelectorAll(q).forEach(n=>n.addEventListener(type,fn));
  on('[data-vr]','click',async e=>{const {vr,id,month:to}=e.currentTarget.dataset;
   if(vr==='case'){caseId=id;return go();}
   if(vr==='case-back'){caseId='';return go();}
   if(vr==='queue'||vr==='clients'){queue=vr==='queue';return go();}
   if(vr==='amended'){clientId=id;month=to;year=to.slice(0,4);outcome='';return go();}
   if(vr==='pack'){const b=e.currentTarget;b.disabled=true;try{const f=await request({action:'vat_recon_pack',client_id:clientId,year:Number(year),...(month?{month}:{})});save(f);message=f.stopped?{text:`${f.stopped} approved ${f.stopped===1?'claim no longer passes':'claims no longer pass'} the check. The Claims sheet marks ${f.stopped===1?'it':'them'} STOP.`,bad:true}:{text:'The pack is downloaded.'};}catch(err){message={text:err?.message||'The pack could not be made.',bad:true};}draw();return;}
   if(vr==='client'){clientId=id;year=thisYear();month='';outcome='';return go();}
   if(vr==='firm'){clientId='';month='';outcome='';return go();}
   if(vr==='month'){month=id;return go();}
   if(vr==='year-view'){month='';return go();}
   if(vr==='firm-page'){page=Number(id);return go();}
   if(vr==='export'){try{const f=await request({action:'vat_recon_export',client_id:clientId,year:Number(year),...(month?{month}:{}),...(outcome?{outcome}:{})});download(f.file_name,f.csv);}catch(err){message={text:err?.message||'The list could not be downloaded.',bad:true};draw();}}});
  on('[data-vr-year]','change',e=>{year=e.target.value;month='';void go();});
  on('[data-vr-outcome]','change',e=>{outcome=e.target.value;void go();});
  on('[data-vr-evidence]','submit',e=>{e.preventDefault();const f=e.target;void send(f,async()=>{await request({action:'vat_evidence_add',target:f.dataset.vrEvidence,id:f.dataset.id,kind:f.elements.kind.value,document_id:f.elements.document_id.value||undefined,reference:f.elements.reference.value});return 'The evidence is added.';});});
  on('[data-vr-step]','submit',e=>{e.preventDefault();const f=e.target,{vrStep:action,step}=f.dataset,decision=e.submitter?.value||'',v=n=>f.elements[n]?.value;void send(f,async()=>{
   const r=await request({action,case_id:caseId,note:v('note')||'',...(step?{step}:{decision}),...(step==='propose'?{treatment:v('treatment')}:{}),...(step==='assign'?{owner_staff_id:v('owner_staff_id')}:{})});return told(r,`The case is now: ${r.status}.`);});});
  on('[data-vr-amend]','submit',e=>{e.preventDefault();const f=e.target,v=n=>f.elements[n]?.value||undefined,step=e.submitter?.value||'';void send(f,async()=>{
   const r=await request({action:f.dataset.vrAmend,amendment_id:f.dataset.id,step,note:v('note')||'',on:v('on'),reference:v('reference'),outcome:v('outcome'),payment_status:v('payment_status'),client_authorization:v('client_authorization')});return told(r,step==='payment'?'The payment is recorded.':`The amended return is now: ${r.status}.`);});});
  on('[data-vr-prepare]','submit',e=>{e.preventDefault();const f=e.target,preview=e.submitter?.value==='preview',case_ids=[...f.querySelectorAll('[name=case]:checked')].map(n=>n.value);void send(f,async()=>{
   if(!case_ids.length)throw Error('Tick the invoices that go on the amended return.');
   const r=await request({action:'vat_amendment_prepare',client_id:clientId,month,case_ids,...(preview?{preview:true}:{project_id:f.elements.project_id.value,reason:f.elements.reason.value})});
   if(r.preview){f.querySelector('[data-vr-preview]').innerHTML=comparisonHtml(r.comparison,{esc});return null;}return told(r,'The amended return is sent for checking.');});});
  on('[data-vr-search]','submit',e=>{e.preventDefault();query=String(e.target.elements.query.value||'').trim();page=0;void go();});
  on('[data-vr-decide]','submit',e=>{e.preventDefault();const f=e.target,decision=e.submitter?.value||'';void send(f,async()=>{const r=await request({action:'vat_return_decide',return_id:f.dataset.vrDecide,decision,note:f.elements.note.value});return `The return is ${r.status.toLowerCase()}.`;});});
  on('[data-vr-kra]','submit',e=>{e.preventDefault();const f=e.target;void send(f,async()=>{
   const files=await read(f);if(!files.length)throw Error('Choose the KRA files first.');
   // One section at a time, with all its parts together, so a refused section is named and the ones already added stay added.
   const by=new Map();for(const x of files){const s=x.file_name.match(/SEC_(D1|[A-Z])_/i)?.[1].toUpperCase()||x.file_name;by.set(s,[...(by.get(s)||[]),x]);}
   const done=[];for(const list of by.values()){const x={file_name:list.map(y=>y.file_name).join(', ')};try{await request({action:'kra_csv_upload',project_id:f.elements.project_id.value,month,...(list.length===1?list[0]:{files:list}),supersede_reason:f.elements.reason.value.trim()||undefined});done.push(...list.map(y=>y.file_name));}catch(err){throw Error(`${x.file_name}: ${err?.message||'was refused.'}${done.length?` Already added: ${done.join(', ')}.`:''}`);}}
   return `${done.length} ${done.length===1?'file':'files'} added.`;});});
  on('[data-vr-return]','submit',e=>{e.preventDefault();const f=e.target,v=n=>f.elements[n]?.value??'';void send(f,async()=>{
   const r=await request({action:'vat_return_record',client_id:clientId,project_id:v('project_id'),month,amendment_no:Number(v('amendment_no')),filed_on:v('filed_on'),itax_reference:v('itax_reference'),output_vat:v('output_vat'),input_vat:v('input_vat'),claim_percentage:v('claim_percentage'),credit_brought_forward:v('credit_brought_forward'),vat_withheld:v('vat_withheld'),note:v('note'),files:await read(f),lumps:Object.fromEntries(SALES.map(([s])=>[s,{net:v('net_'+s),vat:v('vat_'+s)}]))});
   return `The return is recorded with ${r.lines} invoice ${r.lines===1?'line':'lines'}. A second person now confirms it.`;});});
 }
 return {mount(node){el=node;if(data)draw();else void load();},refresh(){data=null;loading++;},state:()=>({caseId,queue,clientId,year,month,outcome,page})};
}
