// The invoice form: one block per line with its service, narration, project and billing type.
// The server repeats every check; this file only helps the person fill the form in.
import {serviceNarration} from './invoice-narration.mjs?v=20261107-annualpack-v3';

const STEP={Monthly:1,Quarterly:3,Annually:12};
const round=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
export const addDays=(iso,days)=>iso?new Date(Date.parse(iso+'T00:00:00Z')+days*86400000).toISOString().slice(0,10):'';
export function addMonths(iso,months){
 if(!iso)return '';
 const [y,m,d]=iso.split('-').map(Number),at=y*12+m-1+months,last=new Date(Date.UTC(Math.floor(at/12),at%12+1,0)).getUTCDate();
 return new Date(Date.UTC(Math.floor(at/12),at%12,Math.min(d,last))).toISOString().slice(0,10);
}
// The next bill follows the service period when one is given, otherwise it is one step after the invoice date.
export function nextBillingDate(frequency,{invoiceDate,serviceTo}={}){
 if(!STEP[frequency])return '';
 const after=serviceTo&&(!invoiceDate||addDays(serviceTo,1)>invoiceDate)?addDays(serviceTo,1):'';
 return after||addMonths(invoiceDate,STEP[frequency]);
}
export const ONE_LINE='An invoice must have at least one line. Cancel the invoice to remove it.';

export function createInvoiceForm({ctx,financeForm,button,val,projectOptions,clientOptions,leader,money}){
 const {$,esc,field,select,form,request,clientName,projectName,firmName,today}=ctx;
 const d=()=>ctx.data(),editForm=()=>$('#editForm'),day=v=>String(v||'').slice(0,10);
 const serviceName=code=>d().services.find(s=>s.service_code===code)?.service_name||'';
 const head=()=>{
  const f=editForm(),p=d().projects.find(x=>x.project_id===f?.elements.project_id?.value);
  return p?{project_id:p.project_id,client_id:p.client_id,firm_id:p.handling_firm_id,service_code:p.service_code}
   :{project_id:'',client_id:f?.elements.client_id?.value||'',firm_id:f?.elements.firm_id?.value||'',service_code:''};
 };
 const input=(row,name)=>row.querySelector(`[data-line="${name}"]`),rows=()=>[...document.querySelectorAll('#invoiceLines [data-invoice-line]')];
 const option=(value,label,chosen)=>`<option value="${esc(value)}"${value===chosen?' selected':''}>${esc(label)}</option>`;
 const serviceChoices=chosen=>option('','Choose a service…',chosen)+d().services.filter(s=>s.is_active!==false||s.service_code===chosen).map(s=>option(s.service_code,s.service_name,chosen)).join('');
 const projectChoices=chosen=>{const h=head();return option('',h.project_id?'Same as the invoice':'Not linked',chosen||'')+d().projects.filter(p=>p.client_id===h.client_id&&p.handling_firm_id===h.firm_id&&p.project_id!==h.project_id&&p.status!=='Archived'||p.project_id===chosen).map(p=>option(p.project_id,p.project_name,chosen)).join('');};
 const taskChoices=(pid,chosen='')=>option('','Not linked to a task',chosen)+(d().tasks||[]).filter(t=>t.project_id===pid&&t.status!=='Cancelled').map(t=>option(t.task_id,t.task_name,chosen)).join('');

 function lineInputs(line={}){
  const service=line.service_code||(line.project_id?'':head().service_code);
  return `<div data-invoice-line class="invoice-line"><label class="span-2">Service *<select data-line="service_code" required>${serviceChoices(service)}</select></label>
   <label class="span-2">Project (optional)<select data-line="project_id">${projectChoices(line.project_id)}</select></label>
   <label class="full">Narration (printed on the invoice) *<input data-line="description" required maxlength="300"></label>
   <label>Quantity<input data-line="quantity" type="number" min="0.01" step="0.01" value="1" required></label>
   <label>Amount (KES)<input data-line="unit_price" type="number" min="0" step="0.01" required></label>
   <label>Type<select data-line="line_type"><option value="Fee">Fee (VAT 16%)</option><option value="Disbursement">Disbursement (no VAT)</option></select></label>
   <label>Billing<select data-line="billing_type"><option>Once-off</option><option>Recurring</option></select></label>
   <label class="span-2" data-recurring hidden>Repeats<select data-line="recurrence_frequency">${Object.keys(STEP).map(x=>`<option>${x}</option>`).join('')}</select></label>
   <label class="span-2" data-recurring hidden>Next billing date *<input data-line="next_billing_date" type="date"></label>
   <label class="span-2">Task (optional)<select data-line="task_id">${taskChoices(line.project_id||head().project_id)}</select></label>
   <label class="span-2">Milestone (optional)<input data-line="milestone" maxlength="120"></label><input type="hidden" data-line="expense_id">
   ${line.includes_vat?'<label><input type="checkbox" data-line="includes_vat" checked> Amount includes VAT</label>':''}
   <p class="vat-readout full" data-vat-readout><b>VAT Rate: 16% (Standard)</b> · VAT KES 0.00 · Line total KES 0.00</p><p class="muted full" data-line-note hidden></p>${button('remove-invoice-line','Delete line')}</div>`;
 }
 function vatReadout(row){
  const type=input(row,'line_type')?.value==='Disbursement'?'Disbursement':'Fee',entered=round(Number(input(row,'quantity')?.value||0)*Number(input(row,'unit_price')?.value||0));
  const inclusive=type==='Fee'&&input(row,'includes_vat')?.checked,net=inclusive?round(entered/1.16):entered,vat=type==='Fee'?(inclusive?round(entered-net):round(net*.16)):0,out=row.querySelector('[data-vat-readout]');
  if(out)out.innerHTML=`<b>${type==='Fee'?'VAT Rate: 16% (Standard)':'VAT: none (disbursements are not VATable)'}</b> · VAT ${money(vat)} · Line total ${money(net+vat)}`;
  return {net,vat};
 }
 function totals(){
  let net=0,vat=0;const all=rows();
  for(const row of all){
   const r=vatReadout(row);net+=r.net;vat+=r.vat;
   const remove=row.querySelector('[data-suite="remove-invoice-line"]');if(remove){remove.disabled=all.length===1;remove.title=all.length===1?ONE_LINE:'';}
   syncBilling(row);
  }
  const out=$('#invoiceTotals');if(out)out.innerHTML=`Net ${money(net)} · VAT ${money(vat)} · <b>Invoice total ${money(net+vat)}</b>`;
 }
 function syncBilling(row){
  const type=input(row,'billing_type'),fee=input(row,'line_type').value!=='Disbursement';if(!fee)type.value='Once-off';type.disabled=!fee;
  const recurring=type.value==='Recurring',next=input(row,'next_billing_date'),f=editForm();
  for(const el of row.querySelectorAll('[data-recurring]'))el.hidden=!recurring;
  next.required=recurring;
  if(recurring&&!next.dataset.edited)next.value=nextBillingDate(input(row,'recurrence_frequency').value,{invoiceDate:f.elements.invoice_date.value,serviceTo:f.elements.service_to.value});
 }
 // Service and period make the wording; a line linked to another project names that project. Wording the person typed is never replaced.
 function narrate(){
  const f=editForm(),from=f.elements.service_from.value,to=f.elements.service_to.value;
  for(const row of rows()){
   const narration=input(row,'description');if(narration.dataset.edited)continue;
   const linked=input(row,'project_id').value;
   narration.value=serviceNarration(linked?projectName(linked):serviceName(input(row,'service_code').value),from,to);
  }
  const first=rows()[0];if(!f.elements.description.dataset.edited&&first)f.elements.description.value=input(first,'description').value;
 }
 async function suggest(row,pid){
  const note=row.querySelector('[data-line-note]'),amount=input(row,'unit_price');note.hidden=true;if(!pid)return;
  let s;try{s=await request({action:'invoice_line_suggest',project_id:pid});}catch{return;}
  if(!row.isConnected||typeof s?.agreed_fee!=='number')return;
  note.hidden=false;note.textContent=`Agreed fee ${money(s.agreed_fee)}, already invoiced ${money(s.invoiced)}.`;
  if(amount.value===''&&s.suggested>0){amount.value=String(s.suggested);note.textContent+=' The rest is filled in as the amount; change it if needed.';totals();}
 }
 function addLine(line={}){
  $('#invoiceLines').insertAdjacentHTML('beforeend',lineInputs(line));const row=rows().at(-1);
  for(const [name,value] of Object.entries(line)){const el=input(row,name);if(el&&el.type!=='checkbox'&&value!=null)el.value=value;}
  if(line.description)input(row,'description').dataset.edited='1';
  narrate();totals();return row;
 }
 function removeLine(row){if(rows().length>1){row.remove();narrate();totals();}}
 function dueDate(){
  const f=editForm(),due=f.elements.due_date;if(due.dataset.edited||!f.elements.invoice_date.value)return;
  due.value=addDays(f.elements.invoice_date.value,Number(d().firms.find(x=>x.firm_id===head().firm_id)?.invoice_due_days??14));
 }
 // A different client or project changes which projects and tasks each line may use.
 function applyHead(reset=true){
  const f=editForm(),h=head(),none=f.elements.project_id.value==='none',block=$('#noProject');
  if(block){block.hidden=!none;for(const el of block.querySelectorAll('select,input'))el.required=none;}
  const client=d().clients.find(c=>c.client_id===h.client_id);
  $('#invoiceClient').innerHTML=client?`<b>Billing:</b> ${esc(clientName(h.client_id))}${client.kra_pin?' · PIN '+esc(client.kra_pin):' · <span class="missing">no KRA PIN on file</span>'}`:'';
  if(reset)for(const row of rows()){
   const service=input(row,'service_code'),project=input(row,'project_id');
   if(!service.dataset.edited&&h.service_code)service.value=h.service_code;
   project.innerHTML=projectChoices();input(row,'task_id').innerHTML=taskChoices(h.project_id);
  }
  dueDate();narrate();totals();
 }
 function firmChoices(client,chosen=''){
  const linked=new Set((d().client_firms||[]).filter(x=>x.client_id===client).map(x=>x.firm_id));
  return option('','Choose the firm…',chosen)+d().firms.filter(x=>linked.has(x.firm_id)).map(x=>option(x.firm_id,firmName(x.firm_id),chosen)).join('');
 }
 // copy: another invoice whose client, lines and wording start a new draft. Its dates, period, billed costs and recurring set-up are not carried over.
 function open(existing=null,copy=null){
  const projects=[...projectOptions(),...(leader()?[['none','No project: give a reason']]:[])];
  financeForm(existing?'Edit draft invoice':copy?'Duplicate invoice':'New draft invoice',form(`${copy?`<p class="info full">Copied from ${esc(copy.invoice_number||'a draft')}. Set the new service period and check each narration before saving.</p>`:''}<p class="info full">Fees carry VAT at 16%; disbursements are not VATable. Posting assigns the permanent invoice number.</p>`
   +select('project_id','Project / client / handling firm *',projects)
   +(leader()?`<div class="full form-grid" id="noProject" hidden>${select('client_id','Client *',clientOptions())}${select('firm_id','Issuing firm *',[])}${field('no_project_reason','Why this invoice has no project (at least 10 characters) *','','text','minlength="10" maxlength="1000"')}</div>`:'')
   +`<p class="info full" id="invoiceClient"></p>`+field('description','Invoice title (shown in lists) *','','text','required maxlength="500"')
   +field('service_from','Service period from','','date')+field('service_to','Service period to','','date')+field('invoice_date','Invoice date *',today(),'date','required')+field('due_date','Due date *',today(),'date','required')
   +field('external_reference','Previous-system reference (optional)')+(existing?'':field('inactive_client_reason','Reason, only if the client is Inactive or Dormant (Manager or Partner)','','text','minlength="10" maxlength="1000"'))
   +`<label class="full"><input type="checkbox" name="confirm_not_duplicate"> Not a duplicate: tick only if the system warns that this period is already invoiced and this is a different charge.</label>`
   +`<div class="full"><div id="invoiceLines"></div>${button('add-line','+ Add line')+button('add-unbilled-costs','+ Add unbilled costs for this client')}<p class="info" id="invoiceTotals"></p></div>`),f=>{
    const v=val(f);if(v.project_id==='none')v.project_id='';
    return request({...v,...(existing?{action:'invoice_edit',invoice_id:existing.invoice_id,revision:existing.revision}:{action:'invoice_save'}),confirm_not_duplicate:f.has('confirm_not_duplicate'),request_id:crypto.randomUUID(),
     lines:rows().map(row=>Object.fromEntries([...row.querySelectorAll('[data-line]')].map(i=>[i.dataset.line,i.type==='checkbox'?String(i.checked):i.value])))});
   });
  const f=editForm(),project=f.elements.project_id,client=f.elements.client_id,firm=f.elements.firm_id;
  const addMissing=(sel,value,label)=>{if(value&&![...sel.options].some(o=>o.value===value))sel.insertAdjacentHTML('beforeend',option(value,label));};
  if(existing){
   if(existing.project_id)addMissing(project,existing.project_id,projectName(existing.project_id));else addMissing(project,'none','No project');
   project.value=existing.project_id||'none';project.disabled=true;
   if(!existing.project_id&&client){addMissing(client,existing.client_id,clientName(existing.client_id));client.value=existing.client_id;firm.innerHTML=firmChoices(existing.client_id,existing.firm_id);addMissing(firm,existing.firm_id,firmName(existing.firm_id));firm.value=existing.firm_id;client.disabled=firm.disabled=true;f.elements.no_project_reason.value=existing.no_project_reason||'';}
   if(existing.recurring_fee_schedule_id)for(const name of ['service_from','service_to'])f.elements[name].readOnly=true;
   for(const name of ['description','service_from','service_to','invoice_date','due_date','external_reference'])f.elements[name].value=name.endsWith('_date')||name.startsWith('service_')?day(existing[name]):existing[name]||'';
   f.elements.description.dataset.edited=f.elements.due_date.dataset.edited='1';
   for(const line of existing.lines){
    $('#invoiceLines').insertAdjacentHTML('beforeend',lineInputs(line));const row=rows().at(-1);
    if(line.task_id)addMissing(input(row,'task_id'),line.task_id,'Existing linked task');
    for(const el of row.querySelectorAll('[data-line]')){const value=line[el.dataset.line];if(el.type==='checkbox')el.checked=!!value;else if(value!=null)el.value=value;if(value!=null&&value!=='')el.dataset.edited='1';}
   }
  }else if(copy){
   if(copy.project_id)addMissing(project,copy.project_id,projectName(copy.project_id));project.value=copy.project_id||(leader()?'none':'');
   if(!copy.project_id&&client){addMissing(client,copy.client_id,clientName(copy.client_id));client.value=copy.client_id;firm.innerHTML=firmChoices(copy.client_id,copy.firm_id);f.elements.no_project_reason.value=copy.no_project_reason||'';}
   f.elements.description.value=copy.description||'';f.elements.description.dataset.edited='1';
   for(const l of copy.lines)addLine({service_code:l.service_code,project_id:l.project_id,description:l.description,quantity:l.quantity,unit_price:l.includes_vat?round(Number(l.net)/Number(l.quantity||1)):l.unit_price,line_type:l.line_type,milestone:l.milestone});
  }else $('#invoiceLines').insertAdjacentHTML('beforeend',lineInputs());
  project.onchange=()=>{applyHead();if(rows().length===1)suggest(rows()[0],head().project_id);};
  if(client)client.onchange=()=>{firm.innerHTML=firmChoices(client.value);if(firm.options.length===2)firm.selectedIndex=1;applyHead();};
  if(firm)firm.onchange=()=>applyHead();
  for(const name of ['service_from','service_to'])f.elements[name].onchange=()=>{narrate();totals();};
  f.elements.invoice_date.onchange=()=>{dueDate();totals();};f.elements.due_date.onchange=()=>{f.elements.due_date.dataset.edited='1';};
  f.elements.description.oninput=()=>{f.elements.description.dataset.edited='1';};
  $('#invoiceLines').addEventListener('input',e=>{if(['description','next_billing_date'].includes(e.target.dataset?.line))e.target.dataset.edited='1';totals();if(e.target.dataset?.line==='description')narrate();});
  $('#invoiceLines').addEventListener('change',e=>{
   const name=e.target.dataset?.line,row=e.target.closest('[data-invoice-line]');
   if(name==='service_code')e.target.dataset.edited='1';
   if(name==='project_id'){
    const p=d().projects.find(x=>x.project_id===e.target.value);if(p?.service_code&&!input(row,'service_code').dataset.edited)input(row,'service_code').value=p.service_code;
    input(row,'task_id').innerHTML=taskChoices(e.target.value||head().project_id);suggest(row,e.target.value);
   }
   if(name==='service_code'||name==='project_id')narrate();totals();
  });
  applyHead(false);
 }
 return {open,addLine,removeLine,totals,rows,head};
}
