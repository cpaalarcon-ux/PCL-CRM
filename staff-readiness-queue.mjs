const LABELS={
 identity:'Legal identity',registration:'Registration',ownership:'Ownership and directors',contacts:'Contacts',activities:'Business activities',
 year_end:'Financial year-end',permanent_file:'Permanent File',engagement:'Engagement and staffing',tax:'KRA PIN and tax',kyc:'KYC',
 edd:'EDD / PEP flag',aml:'POCAMLA',stock:'Stock policy and categories',vat:'VAT categories sold',chart:'Chart of accounts',
 letter:'Signed engagement letter',project:'Project and service dates',activation:'Project activation',schedule:'Schedule and team',
 lead:'Project lead',tasks:'Initial tasks',handoff:'Service handoff',opening:'Opening Trial Balance',
};
const searchText=x=>String(x??'').toLowerCase();
function table(headers,rows,esc){
 return `<div class="scroll"><table><thead><tr>${headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(cells=>`<tr>${cells.map(text=>`<td>${esc(text)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function download({base64,filename}){
 const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 const link=document.createElement('a');link.href=url;link.download=filename;link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function previewTable(rows,esc){
 return table(['Excel row','Client','Area','Value in workbook','Current Nexus value','Proposed confirmation','Evidence supplied','Evidence on file','Status'],
  rows.map(r=>[r.row,r.clientName,r.areaLabel,r.exportedValue||'—',r.oldValue||'—',r.proposed||'—',r.evidence||'—',(r.onFile||[]).join(' · ')||'—',r.status]),esc);
}

export function createReadinessQueue({$,esc,request,show,notice}){
 async function open(){
  const queue=await request({action:'client_readiness_queue'});
  const clients=queue.clients||[];
  const areas=Object.entries(LABELS).map(([code,label])=>`<option value="${code}">${esc(label)}</option>`).join('');
  show('Client readiness queue',`<div class="actions">
    <button type="button" id="readinessExport">Download Excel checklist</button>
    <button type="button" id="readinessImport">Preview Excel confirmations</button>
  </div><p class="info">${clients.length} clients visible. Held and excluded clients are for reference.</p>
  <label>Find a client <input id="readinessSearch" type="search" placeholder="Client name"></label>
  <label>Area <select id="readinessArea"><option value="">All areas</option>${areas}</select></label>
  <div id="readinessList"></div>`);
  const host=$('#editorBody'), search=host.querySelector('#readinessSearch'), area=host.querySelector('#readinessArea'), list=host.querySelector('#readinessList');
  const paint=()=>{
   const filtered=clients.filter(c=>searchText(c.name).includes(searchText(search.value).trim())&&(!area.value||c.items.some(i=>i.area===area.value)));
   list.innerHTML=table(['Client','Work status','Open setup items','Nexus client ID'],filtered.map(c=>[
    c.name,c.held?'Held or excluded':c.items.length?'Open':'No pending items',
    c.items.filter(i=>!area.value||area.value===i.area).map(i=>`${LABELS[i.area]||i.area}${i.confirmation?' ('+i.confirmation+' confirmation)':''}`).join(', ')||'—',c.id,
   ]),esc);
  };
  search.oninput=paint;area.onchange=paint;paint();
  const button=host.querySelector('#readinessExport');
  button.onclick=async()=>{button.disabled=true;try{download(await request({action:'client_readiness_export'}));}catch(e){notice(e.message,true);}finally{button.disabled=false;}};
  host.querySelector('#readinessImport').onclick=()=>importForm();
 }
 function importForm(){
  show('Preview Excel confirmations',`<p>Use the Nexus checklist or the earlier 188-client checklist. If the earlier file has no baseline, download a refreshed copy after previewing and compare the carried confirmations with the current Nexus values.</p>
   <label>Excel workbook (.xlsx) <input id="readinessWorkbook" type="file" accept=".xlsx"></label>
   <div class="actions"><button type="button" id="readinessPreview">Preview workbook</button><button type="button" id="readinessBack">Back to readiness queue</button></div>`);
  const host=$('#editorBody'), button=host.querySelector('#readinessPreview');
  host.querySelector('#readinessBack').onclick=()=>open().catch(e=>notice(e.message,true));
  button.onclick=async()=>{
   const file=host.querySelector('#readinessWorkbook').files?.[0];
   if(!file){notice('Choose an Excel workbook.',true);return;}
   await run(button,()=>preview(file));
  };
 }
 async function run(button,job){
  button.disabled=true;try{await job();}catch(e){notice(e.message,true);}finally{button.disabled=false;}
 }
 async function upload(file,mode,token=''){
  const form=new FormData();form.set('file',file);form.set('mode',mode);if(token)form.set('token',token);
  return request(form,{file:true,uploadKind:'client_readiness'});
 }
 async function preview(file){
  const p=await upload(file,'preview');
  const rows=p.rows||[], refresh=rows.some(r=>['Stale record','Refresh required'].includes(r.status));
  show('Confirmations preview',`<p class="info">${rows.length} filled rows · ${p.ready} ready for review.</p>
   <p>Only rows marked Ready can be sent. The checked and approved confirmation is kept with its evidence reference for the corresponding setup workflow.</p>
   ${p.ready&&!p.can_submit?'<p>An Assistant or Supervisor can submit this workbook for independent review.</p>':''}
   <div class="actions">
    ${refresh?'<button type="button" id="readinessRefresh">Download refreshed confirmations</button>':''}
    ${p.ready&&p.can_submit?`<button type="button" id="readinessSend">Send ${Math.min(p.ready,p.group_size)} for independent review</button>`:''}
    <button type="button" id="readinessPickAnother">Choose another workbook</button>
   </div><label>Show <select id="readinessPreviewFilter"><option value="">All rows</option><option>Ready</option><option value="attention">Needs attention</option></select></label>
   <div id="readinessPreviewRows"></div>`);
  const host=$('#editorBody'),filter=host.querySelector('#readinessPreviewFilter');
  const paint=()=>{host.querySelector('#readinessPreviewRows').innerHTML=previewTable(rows.filter(r=>!filter.value||(filter.value==='attention'?r.status!=='Ready':r.status===filter.value)),esc);};
  paint();filter.onchange=paint;
  host.querySelector('#readinessPickAnother').onclick=importForm;
  const refreshButton=host.querySelector('#readinessRefresh');
  if(refreshButton)refreshButton.onclick=()=>run(refreshButton,async()=>download(await upload(file,'refresh')));
  const send=host.querySelector('#readinessSend');
  if(send)send.onclick=()=>run(send,async()=>{
   const result=await upload(file,'submit',p.token);
   notice(`${result.saved.length} confirmations sent to Client proposals.`);
   await preview(file);
  });
 }
 return {open};
}
