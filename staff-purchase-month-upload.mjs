// One upload for a client's purchases (27 Dec 2026): the 16%, 8%, 0% and Exempt sheets of one file are checked together on one screen of totals and staged with one button.
// Each sheet still goes through the same server check and import as before, one after the other, so a dropped connection loses nothing and pressing the button again never adds a line twice.
import {purchaseCategoryFromSheet,purchasePeriod} from './staff-purchase-period.mjs?v=20261118-purchperiod-v1';
const ORDER=['16%','8%','0%','Exempt'];
// The sheets of the file that name a VAT category. Two or more of them make a month file.
export function monthSheets(r){
 if(!r?.standard_purchase||r.standard_purchase.itax)return [];
 const list=(r.sheets||[]).filter(s=>!s.unsupported).map(s=>({name:s.name,category:purchaseCategoryFromSheet(s.name)})).filter(s=>s.category);
 return new Set(list.map(s=>s.category)).size>1?list.sort((a,b)=>ORDER.indexOf(a.category)-ORDER.indexOf(b.category)):[];
}
const sum=(list,f)=>Math.round(list.reduce((n,x)=>n+Number(f(x)||0),0)*100)/100;
// One line per sheet and one total. A sheet that could not be read has an error and no figures, and it is never counted as zero.
export function monthTotals(checked){
 const read=checked.filter(x=>x.summary),t=k=>sum(read,x=>x.summary[k]),src=k=>sum(read,x=>x.summary.source_totals[k]);
 return {lines:t('source_count'),ready:t('valid_count'),errors:t('rejected_count'),pending:t('pending_count'),missing_vat:t('missing_vat_count'),mapped:t('auto_map_count'),suggested:t('suggested_count'),review:t('review_count'),
  complete:read.length===checked.length&&read.every(x=>x.summary.source_totals.complete),net:src('net'),vat:src('vat'),gross:src('gross'),unread:checked.length-read.length};
}
export const canStage=c=>!!c.summary&&(c.summary.valid_count>0||c.summary.pending_count>0);
// Stages each chosen sheet in turn. The server recognises a sheet it already has, so a second run after a failure carries on where it stopped.
export async function stageMonth(request,base,checked,onProgress=()=>{}){
 const done=[];
 for(const c of checked){
  onProgress(c,done.length,checked.length);
  try{done.push({...c,result:await request({...base,action:'workbook_commit',sheet_name:c.name,vat_category:c.category,allow_pending_credit_details:c.summary.pending_count>0&&base.allow_pending_credit_details===true})});}
  catch(e){throw Error(`${c.name}: ${e.message} ${done.length?`Already staged: ${done.map(x=>x.name).join(', ')}. `:'Nothing was staged. '}Correct it and press the button again; sheets already staged are not added twice.`);}
 }
 return done;
}
export function createPurchaseMonthUpload(ctx){
 const {$,esc,field,select,form,modal,request,today,reasons,rehearse}=ctx;
 const money=n=>Number(n||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}),count=(n,w)=>`${n} ${w}${n===1?'':'s'}`;
 const figures=s=>s.source_totals.complete?`<td>${money(s.source_totals.net)}</td><td>${money(s.source_totals.vat)}</td><td>${money(s.source_totals.gross)}</td>`:'<td colspan="3">No total: correct the amounts listed below</td>';
 const notes=c=>{const s=c.summary,line=(x,tone)=>`<li class="${tone}">Row ${Number(x.row)}${x.invoice?' · '+esc(x.invoice):''}: ${esc(x.reason)}</li>`,parts=[
   ...s.issues.map(x=>line(x,'error')),...s.pending_issues.map(x=>line(x,'missing')),...(s.credit_date_conflicts||[]).map(x=>line({...x,reason:x.reason||`credit shows ${x.recorded_date}; matching purchase shows ${(x.invoice_dates||[]).join(', ')}`},'missing'))];
  if(s.missing_vat_count)parts.push(`<li class="missing">${count(s.missing_vat_count,'line')} without a VAT amount. They stay in the review queue and claim no VAT.</li>`);
  if(s.calculated_vat_count)parts.push(`<li>${count(s.calculated_vat_count,'line')} with VAT worked out from the net amount, for review.</li>`);
  if(s.prior_credit_count)parts.push(`<li class="missing">${count(s.prior_credit_count,'credit note')} for an earlier period. They need a Supervisor check and approval.</li>`);
  if(s.generic_description_count)parts.push(`<li>${count(s.generic_description_count,'line')} described only as an eTIMS or TIMS purchase.</li>`);
  return parts.length?`<details class="full" ${s.rejected_count||s.pending_count?'open':''}><summary>${esc(c.name)}: ${s.rejected_count} to correct, ${s.pending_count} pending</summary><ul>${parts.join('')}</ul></details>`:'';};
 const table=checked=>{const t=monthTotals(checked);return `<div class="scroll full"><table id="monthTotals"><thead><tr><th>Stage</th><th>Sheet</th><th>Lines</th><th>Net KES</th><th>VAT KES</th><th>Gross KES</th><th>To correct</th><th>Pending credits</th><th>Mapped by codes</th></tr></thead><tbody>${checked.map(c=>c.error?`<tr><td></td><td><b>${esc(c.name)}</b></td><td colspan="7" class="error" role="alert">${esc(c.error)}</td></tr>`:`<tr><td>${canStage(c)?`<input type="checkbox" name="sheet" value="${esc(c.name)}" checked aria-label="${esc('Stage '+c.name)}">`:''}</td><td><b>${esc(c.name)}</b>${c.summary.source_count?'':'<small>Empty</small>'}</td><td>${c.summary.source_count}</td>${figures(c.summary)}<td>${c.summary.rejected_count}</td><td>${c.summary.pending_count}</td><td>${c.summary.auto_map_count}</td></tr>`).join('')}</tbody><tfoot><tr><th></th><th>Whole file</th><th>${t.lines}</th>${t.complete?`<th>${money(t.net)}</th><th>${money(t.vat)}</th><th>${money(t.gross)}</th>`:'<th colspan="3">Not complete</th>'}<th>${t.errors}</th><th>${t.pending}</th><th>${t.mapped}</th></tr></tfoot></table></div>
  <p class="full">Compare the whole-file totals with your file. ${t.suggested?`${count(t.suggested,'line')} carry a valid code pair that no Partner has approved yet. `:''}${t.review?`${count(t.review,'line')} have no usable codes. `:''}${t.errors?'Lines to correct are kept with the upload and are not staged. ':''}</p>${checked.filter(c=>c.summary).map(notes).join('')}${t.pending?`<label class="full"><input type="checkbox" name="allow_pending_credit_details">Keep ${count(t.pending,'credit note')} as Pending information until the original invoice details come in. They cannot be posted.</label>`:''}`;};
 return function open(r,settings,oneSheet){
  const sheets=monthSheets(r);let checked=null,chosen='';
  const base=()=>{const e=$('#editForm').elements,v=k=>e.namedItem(k)?.value||'',{vat_category:_,period_kind:__,...period}=purchasePeriod({kind:v('period_kind'),month:v('reporting_month'),weekStart:v('week_start')});return {document_id:r.document_id,upload_format:r.standard_purchase.id,header_row:1,...period};};
  modal('Upload purchases for the month',form(`<p class="full"><b>${esc(r.client_name)}</b> · PIN ${esc(r.client_pin||'Not recorded')}</p><p class="info full">This file has ${sheets.length} purchase sheets: ${esc(sheets.map(s=>s.name).join(', '))}. They are checked together and staged together. Nothing is posted.</p>`+
   select('period_kind','This upload covers *',[['Month','A month'],['Week','A week']],settings.period_kind||'Month')+`<div id="monthBox">${field('reporting_month','Client VAT reporting month *',settings.reporting_month||settings.period_start?.slice(0,7)||today().slice(0,7),'month','required')}</div><div id="weekBox" hidden>${field('week_start','First day of the week *',settings.week_start||today(),'date')}</div>`+
   `<label class="full"><input type="checkbox" name="confirm_client" required>I confirm the client and the period this file covers.</label><button type="button" id="checkMonth" class="full">Check all sheets</button><div id="monthCheck" class="full" aria-live="polite"></div><button type="button" id="oneSheet" class="full">Upload one sheet only</button>`,'Stage all sheets for review'),async f=>{
    const b=base(),names=new Set(f.getAll('sheet')),list=(checked||[]).filter(c=>names.has(c.name)&&canStage(c));
    if(!checked||chosen!==JSON.stringify(b))throw Error('Check all sheets for this period first.');
    if(!list.length)throw Error('Tick at least one sheet to stage.');
    if(list.some(c=>c.summary.pending_count)&&!f.has('allow_pending_credit_details'))throw Error('Confirm that the incomplete credit notes stay as Pending information.');
    return stageMonth(request,{...b,confirmed_client_id:f.has('confirm_client')?r.client_id:null,allow_pending_credit_details:f.has('allow_pending_credit_details')},list,(c,n,all)=>{const m=$('#editorNotice');if(m)m.textContent=`Loading ${c.name} (${n+1} of ${all})…`;});
   },done=>{
    const why=new Map();for(const x of done)for(const [k,n] of Object.entries(x.result.auto_reasons||{}))why.set(k,(why.get(k)||0)+n);const mapped=sum(done,x=>x.result.auto_mapped_count);
    modal('Purchases staged for review',`<div class="scroll"><table><thead><tr><th>Sheet</th><th>New lines</th><th>Already in Nexus</th><th>Pending credits</th><th>Errors</th><th>Mapped</th></tr></thead><tbody>${done.map(x=>`<tr><td><b>${esc(x.name)}</b>${x.result.duplicate_upload?'<small>Staged earlier</small>':''}</td><td>${x.result.new_count}</td><td>${x.result.duplicate_count}</td><td>${x.result.pending_count||0}</td><td>${x.result.rejected_count}</td><td>${x.result.auto_mapped_count||0}</td></tr>`).join('')}</tbody></table></div><p>${count(mapped,'line')} mapped by approved codes. This approves no VAT and posts nothing.</p>${why.size?`<p><b>Why some lines were not mapped:</b></p><ul>${[...why].map(([k,n])=>`<li>${n} · ${esc(reasons[k]||k)}</li>`).join('')}</ul>`:''}${done.flatMap(x=>x.result.rejections.map(e=>`<p class="error" role="alert">${esc(x.name)}, row ${Number(e.row)}: ${esc(e.reason)}</p>`)).join('')}<button data-v6="rows" data-id="${esc(r.project_id)}" class="primary">Map these purchases now</button>`);
   });
  $('#editor').classList.add('mapping-workspace');
  const e=$('#editForm').elements,submit=$('#editForm button[type=submit]'),panel=$('#monthCheck');submit.disabled=true;
  const kind=()=>{const wk=e.namedItem('period_kind').value==='Week';$('#monthBox').hidden=wk;$('#weekBox').hidden=!wk;e.namedItem('reporting_month').required=!wk;e.namedItem('week_start').required=wk;};kind();
  for(const k of ['period_kind','reporting_month','week_start'])e.namedItem(k).onchange=()=>{kind();checked=null;submit.disabled=true;panel.textContent='Check all sheets again after changing the period.';};
  $('#oneSheet').onclick=()=>oneSheet();
  $('#checkMonth').onclick=async()=>{const button=$('#checkMonth'),b=base();
   if(!b.period_start)return void(panel.textContent='Choose the period first.');
   button.disabled=true;submit.disabled=true;panel.setAttribute('aria-busy','true');const out=[];
   for(const s of sheets){panel.textContent=`Checking ${s.name} (${out.length+1} of ${sheets.length})…`;
    try{const n=await request({...b,action:'workbook_preview',sheet_name:s.name,vat_category:s.category});out.push({...s,summary:n.standard_purchase.summary});}catch(err){out.push({...s,error:err.message});}
    if($('#monthCheck')!==panel)return;}
   button.disabled=false;panel.removeAttribute('aria-busy');
   if(JSON.stringify(base())!==JSON.stringify(b))return void(panel.textContent='The period changed. Check all sheets again.');
   checked=out;chosen=JSON.stringify(b);panel.innerHTML=table(out)+(rehearse&&out.some(canStage)?'<button type="button" id="rehearseMonth" class="full">Check against Nexus</button><div id="monthRehearsal" class="full" aria-live="polite"></div>':'');
   if($('#rehearseMonth'))$('#rehearseMonth').onclick=()=>{const on=[...panel.querySelectorAll('[name=sheet]:checked')].map(x=>x.value);return rehearse({request,esc,box:$('#monthRehearsal'),button:$('#rehearseMonth'),confirmed:e.namedItem('confirm_client').checked,payload:{...b,confirmed_client_id:r.client_id,sheets:out.filter(c=>on.includes(c.name)&&canStage(c)).map(c=>({sheet_name:c.name,vat_category:c.category}))}});};
   const ready=()=>{const on=[...panel.querySelectorAll('[name=sheet]:checked')].map(x=>x.value),need=out.some(c=>on.includes(c.name)&&c.summary.pending_count);submit.disabled=!on.length||need&&!panel.querySelector('[name=allow_pending_credit_details]')?.checked;};
   panel.onchange=ready;ready();
  };
 };
}
