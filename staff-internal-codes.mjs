// iTax internal codes register (14 Dec 2026): Tax & Returns → Internal codes, also under Documents → Resources and as an "Internal Code"
// shortcut on every compliance task. One code per client, linked to the KRA PIN, shared by every compliance task of that client.
// Who may see or change a code is decided by the server (compliance-level access, not per project). Codes stay masked until "Show" is
// pressed, hide again after 30 seconds or when the window loses focus, and are never kept in the page after the dialog closes.
// Saving here changes the ERP record only; the real iTax password is changed on iTax.
import {windowPages} from './staff-tool-pages.mjs?v=1&tp=1';
const MASK='••••••••';
const MAX_BYTES=1024;
const defaultEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shut=d=>{if(!d.open)return;if(typeof d.close==='function')d.close();else d.removeAttribute('open');};
const stamp=v=>v?new Intl.DateTimeFormat('en-KE',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi'}).format(new Date(v))+' EAT':'';

// Same rule as the server: typed twice, the same both times, no control characters, at most 1,024 bytes.
export function internalCodeProblem(code,confirm){
 if(typeof code!=='string'||!code)return 'Enter the new internal code.';
 if(new TextEncoder().encode(code).length>MAX_BYTES)return 'The internal code is too long (1,024 bytes at most).';
 if(/[\u0000-\u001f\u007f]/.test(code))return 'The internal code cannot contain line breaks or control characters.';
 if(code!==confirm)return 'The two codes do not match. Type the same code in both boxes.';
 return '';
}
// Search by client name, trading name or KRA PIN (any part, any case).
export function matchesInternalCodeSearch(row,q){
 const needle=String(q||'').trim().toLowerCase();
 if(!needle)return true;
 return [row.company_name,row.trading_name,row.kra_pin].some(v=>String(v||'').toLowerCase().includes(needle));
}
// A task belongs to compliance work when its project is Tax Compliance, or its name is a VAT, PAYE, TOT, income tax or instalment return.
export function isComplianceTask(task,project){
 if(project?.service_code==='TAX-COMP')return true;
 return /\b(VAT|PAYE|TOT|turnover tax|income tax|instal+ment tax|withholding|WHT|corporation tax|IT ?1|IT ?2C)\b/i.test(String(task?.task_name||''));
}

export const registerShell=`<div class="internal-codes" data-internal-codes>
 <p class="muted">One internal code per client, linked to the KRA PIN. Every compliance task for the client uses the code saved here.
 Saving a code updates the ERP only; change the real password on iTax separately.</p>
 <label>Search by client name or KRA PIN<input type="search" data-code-search autocomplete="off" maxlength="100" placeholder="e.g. ABC Limited or P051234567A"></label>
 <p role="status" class="muted" data-code-status>Loading…</p>
 <div class="scroll"><table><thead><tr><th>Client name</th><th>KRA PIN</th><th>Internal code</th><th>Last changed</th><th>Action</th></tr></thead><tbody data-code-rows></tbody></table></div>
</div>`;

export function createInternalCodesUI({request,esc=defaultEsc,doc=globalThis.document,modal,page=windowPages(modal)}={}){
 const win=doc?.defaultView;
 let closeOpen=()=>{};

 // A row's code cell: masked until shown, then masked again after 30 seconds, on blur or when the page is hidden.
 function bindReveal(cell,row){
  const value=cell.querySelector('[data-code-value]'),button=cell.querySelector('[data-code-show]'),status=cell.querySelector('[data-code-note]');
  if(!button)return ()=>{};
  let attempt=0,timer;
  const hide=()=>{attempt++;win?.clearTimeout(timer);value.textContent=MASK;button.textContent='Show';button.setAttribute('aria-label','Show internal code for '+row.company_name);};
  button.onclick=async()=>{
   if(button.textContent==='Hide')return hide();
   const token=++attempt;button.disabled=true;status.textContent='';
   try{
    const {code}=await request({action:'internal_code_reveal',client_id:row.client_id});
    if(cell.isConnected&&!doc.hidden&&token===attempt){value.textContent=code;button.textContent='Hide';button.setAttribute('aria-label','Hide internal code');timer=win?.setTimeout(hide,30000);}
   }catch(e){if(token===attempt)status.textContent=e.message;}
   finally{button.disabled=false;}
  };
  return hide;
 }
 const codeCell=row=>row.has_code
  ?`<code data-code-value>${MASK}</code> <button type="button" data-code-show aria-label="Show internal code for ${esc(row.company_name)}">Show</button><small data-code-note role="status"></small>`
  :'<span class="muted">Not saved</span>';
 const changedCell=row=>row.has_code?`${esc(row.updated_by||'')}<small>${esc(stamp(row.updated_at))}</small>`:'';
 const actionCell=row=>row.can_edit?`<button type="button" data-code-change="${esc(row.client_id)}">Change Internal Code</button>`:'';

 // The pop-up: client name and PIN filled in, New and Confirm code, Cancel and Save. The typed codes are wiped when it closes.
 function openChange(row,onSaved){
  const dialog=doc.createElement('dialog');
  dialog.className='internal-code-dialog';
  dialog.setAttribute('aria-labelledby','internalCodeTitle');
  dialog.innerHTML=`<form method="dialog" class="form-grid" novalidate>
   <h2 id="internalCodeTitle" class="full">Change Internal Code</h2>
   <label>Client name<input name="client_name" readonly></label>
   <label>KRA PIN<input name="kra_pin" readonly></label>
   <label>New internal code<input name="code" type="password" autocomplete="new-password" maxlength="1024" required></label>
   <label>Confirm internal code<input name="confirm" type="password" autocomplete="new-password" maxlength="1024" required></label>
   <label class="full inline"><input type="checkbox" data-code-peek> Show what I typed</label>
   <p class="muted full">This updates the ERP record only. Change the actual iTax password on iTax.</p>
   <p class="error full" role="alert" data-code-error></p>
   <div class="actions full"><button type="button" data-code-cancel>Cancel</button><button type="submit" class="primary">Save</button></div>
  </form>`;
  const form=dialog.querySelector('form'),error=dialog.querySelector('[data-code-error]'),save=form.querySelector('[type=submit]');
  form.elements.client_name.value=row.company_name||'';
  form.elements.kra_pin.value=row.kra_pin||'Not recorded';
  const wipe=()=>{form.elements.code.value='';form.elements.confirm.value='';};
  const close=()=>{wipe();shut(dialog);dialog.remove();if(closeOpen===close)closeOpen=()=>{};};
  closeOpen();closeOpen=close;
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.querySelector('[data-code-cancel]').onclick=close;
  dialog.querySelector('[data-code-peek]').onchange=e=>{for(const n of ['code','confirm'])form.elements[n].type=e.target.checked?'text':'password';};
  if(!row.kra_pin){error.textContent='Record the client\'s KRA PIN in the client file before saving an internal code.';save.disabled=true;}
  form.onsubmit=async e=>{
   e.preventDefault();
   const code=form.elements.code.value,confirm=form.elements.confirm.value,problem=internalCodeProblem(code,confirm);
   if(problem){error.textContent=problem;return;}
   error.textContent='';save.disabled=true;save.textContent='Saving…';
   const payload={action:'internal_code_change',client_id:row.client_id,code,confirm,revision:Number(row.revision)||0};
   try{
    const saved=await request(payload);
    close();
    onSaved?.(saved);
   }catch(err){error.textContent=err.message;save.disabled=false;save.textContent='Save';}
   finally{payload.code='';payload.confirm='';}
  };
  doc.body.append(dialog);
  if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
  form.elements.code.focus();
  return dialog;
 }

 // The register, mounted into any host (the Tax & Returns window or Resources).
 function mountRegister(host){
  host.innerHTML=registerShell;
  const search=host.querySelector('[data-code-search]'),status=host.querySelector('[data-code-status]'),body=host.querySelector('[data-code-rows]');
  let rows=[],hides=[],seq=0,debounce;
  const hideAll=()=>hides.forEach(h=>h());
  const onBlur=()=>hideAll(),onVis=()=>{if(doc.hidden)hideAll();};
  win?.addEventListener('blur',onBlur);doc.addEventListener('visibilitychange',onVis);
  const watch=new win.MutationObserver(()=>{if(!host.isConnected||!host.querySelector('[data-internal-codes]')){hideAll();win.removeEventListener('blur',onBlur);doc.removeEventListener('visibilitychange',onVis);watch.disconnect();}});
  watch.observe(doc.body,{childList:true,subtree:true});
  function paint(){
   hideAll();
   const shown=rows.filter(r=>matchesInternalCodeSearch(r,search.value));
   body.innerHTML=shown.map(r=>`<tr data-client="${esc(r.client_id)}"><td>${esc(r.company_name)}${r.trading_name?`<small>${esc(r.trading_name)}</small>`:''}</td><td>${esc(r.kra_pin||'Not recorded')}</td><td data-code-cell>${codeCell(r)}</td><td>${changedCell(r)}</td><td>${actionCell(r)}</td></tr>`).join('');
   hides=shown.map(r=>bindReveal(body.querySelector(`tr[data-client="${r.client_id}"] [data-code-cell]`),r));
   for(const b of body.querySelectorAll('[data-code-change]'))b.onclick=()=>{hideAll();const r=rows.find(x=>x.client_id===b.dataset.codeChange);if(r)openChange(r,()=>{status.textContent='Internal code saved for '+r.company_name+'.';void load(true);});};
   status.textContent=shown.length?`${shown.length} client${shown.length===1?'':'s'}${search.value.trim()?' match':''}.`+(rows.length>=200?' Showing the first 200: type a name or PIN to narrow the list.':''):(search.value.trim()?'No compliance client matches that name or PIN.':'No compliance clients are open to you. Clients appear here once they have a Tax Compliance project in your firm.');
  }
  async function load(keepStatus=false){
   const mine=++seq;if(!keepStatus)status.textContent='Loading…';
   try{
    const r=await request({action:'internal_code_list',search:rows.length>=200?search.value.trim():''});
    if(mine!==seq||!host.isConnected)return;
    rows=r.clients||[];
    const note=keepStatus?status.textContent:'';
    paint();
    if(r.configured===false)status.textContent='The internal code store is not set up yet, so codes cannot be shown or saved. Ask your administrator to add the vault key.';
    else if(note)status.textContent=note;
   }catch(e){if(mine===seq)status.textContent=e.message;}
  }
  search.oninput=()=>{win.clearTimeout(debounce);debounce=win.setTimeout(()=>rows.length>=200?load():paint(),rows.length>=200?300:0);};
  void load();
  return {reload:load,search};
 }

 // The task shortcut: one client's code without leaving the task.
 async function openForClient(clientId){
  const r=await request({action:'internal_code_list',client_id:clientId});
  const row=(r.clients||[])[0];
  if(!row)throw Error('This client has no Tax Compliance project open to you.');
  const dialog=doc.createElement('dialog');
  dialog.className='internal-code-dialog';
  dialog.innerHTML=`<h2>Internal Code</h2><dl class="task-facts"><div><dt>Client</dt><dd>${esc(row.company_name)}</dd></div><div><dt>KRA PIN</dt><dd>${esc(row.kra_pin||'Not recorded')}</dd></div>
   <div><dt>Internal code</dt><dd data-code-cell>${codeCell(row)}</dd></div>${row.has_code?`<div><dt>Last changed</dt><dd>${changedCell(row)}</dd></div>`:''}</dl>
   ${r.configured===false?'<p class="info">The internal code store is not set up yet. Ask your administrator to add the vault key.</p>':''}
   <div class="actions">${actionCell(row)}<button type="button" data-code-close>Close</button></div>`;
  let hide=()=>{};
  const close=()=>{hide();shut(dialog);dialog.remove();win?.removeEventListener('blur',hide);};
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.querySelector('[data-code-close]').onclick=close;
  const change=dialog.querySelector('[data-code-change]');
  if(change)change.onclick=()=>{close();openChange(row,()=>{void openForClient(clientId);});};
  doc.body.append(dialog);
  hide=bindReveal(dialog.querySelector('[data-code-cell]'),row);
  win?.addEventListener('blur',hide);
  if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
  return dialog;
 }

 // Suite actions: the register window (sidebar, Tax & Returns page, Resources) and one client's code (task and tax review shortcut).
 async function handle(action,id){
  if(action==='internal-codes-open'){if(!await page.open('internal-codes'))return true;page.draw('internal-codes','','Internal codes (iTax)','<div id="internalCodesHost"></div>');const host=doc.getElementById('internalCodesHost');if(host)mountRegister(host);return true;}
  if(action==='internal-code'){await openForClient(id);return true;}
  return false;
 }

 return {mountRegister,openChange,openForClient,handle};
}
