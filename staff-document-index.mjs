// Type, months and version of documents on the Documents page (1 Jan 2027). The server suggests from the file name or the import; a person confirms.
export const DOC_TYPES=['Opening trial balance','Purchases','Sales','Payroll','Bank statement','Stock count','Fixed assets','VAT return','PAYE return','Income tax return','KRA acknowledgement','KRA notice','Withholding certificate','Financial statements','Engagement letter','Identity and registration','Contract','Correspondence','Other'];
const MONTH=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/** "Jun 2026", "Jan to Dec 2026", or the two days when the period is not made of whole months. */
export function periodLabel(from,to){
 if(!from||!to)return '';const a=String(from).slice(0,10),b=String(to).slice(0,10),whole=a.slice(8)==='01'&&new Date(Date.parse(b+'T00:00:00Z')+86400000).getUTCDate()===1,m=x=>MONTH[+x.slice(5,7)-1];
 if(!whole)return a===b?a:`${a} to ${b}`;
 return a.slice(0,7)===b.slice(0,7)?`${m(a)} ${a.slice(0,4)}`:a.slice(0,4)===b.slice(0,4)?`${m(a)} to ${m(b)} ${a.slice(0,4)}`:`${m(a)} ${a.slice(0,4)} to ${m(b)} ${b.slice(0,4)}`;
}
// A saved view or a shared address may hold a type or a month that no longer exists. Such a part is left out.
export function indexWanted(f){const type=DOC_TYPES.includes(f?.type)?f.type:null,year=/^20\d\d$/.test(f?.year||'')?f.year:null;return type||year?{type,month:year?year+(/^(0[1-9]|1[0-2])$/.test(f.month||'')?'-'+f.month:''):null,state:null}:null;}
export function indexCell(d,esc){
 if(!d.doc_type)return '';
 return `<small>${esc([d.doc_type,periodLabel(d.period_from,d.period_to),`version ${d.version_no}`].filter(Boolean).join(' · '))}${d.replaced_by?' · Replaced by a newer version':''}</small>${d.index_conflict?'<span class="badge warn">More than one version</span>':''}`;
}
export function indexFilters(f,{esc,year=new Date().getFullYear()}){
 const opt=(v,l,cur)=>`<option value="${esc(v)}"${cur===v?' selected':''}>${esc(l)}</option>`;
 return `<label>Type<select name="index_type"><option value="">All types</option>${DOC_TYPES.map(t=>opt(t,t,f.type)).join('')}</select></label><label>Year<select name="index_year"><option value="">All years</option>${Array.from({length:8},(_,i)=>String(year+1-i)).map(y=>opt(y,y,f.year)).join('')}</select></label><label>Month<select name="index_month"><option value="">Whole year</option>${MONTH.map((m,i)=>opt(String(i+1).padStart(2,'0'),m,f.month)).join('')}</select></label>`;
}
export function createDocumentIndexUI({request,modal,form,esc,notice,done,pageRows,document:doc=globalThis.document}){
 const row=(x,i)=>{const s=x.saved||x.suggestion,sug=!x.saved&&x.suggestion.why,o=`<option value="">Choose…</option>${DOC_TYPES.map(t=>`<option${s.doc_type===t?' selected':''}>${esc(t)}</option>`).join('')}`;
  return `<fieldset class="full doc-index-row"><legend><b>${esc(x.file_name)}</b> <small>${esc([x.client_name,x.client_pin].filter(Boolean).join(' · '))}</small></legend>${x.suggestion.other_pin?`<p class="error" role="alert">The file name has the PIN ${esc(x.suggestion.other_pin)}, not the PIN of this client. Check that the file is in the right place.</p>`:''}${sug?`<p class="muted">Suggested from ${esc(x.suggestion.why)}. Check it against the file.</p>`:''}
   <label>Type<select name="type_${i}">${o}</select></label><label>First day covered<input type="date" name="from_${i}" value="${esc(s.period_from||'')}"></label><label>Last day covered<input type="date" name="to_${i}" value="${esc(s.period_to||'')}"></label><label>Version<input type="number" name="version_${i}" min="1" max="99" value="${esc(String(s.version_no||1))}"></label>
   <label class="check full"><input type="checkbox" name="ok_${i}" value="1"${x.saved||s.doc_type&&!x.suggestion.other_pin?' checked':''}> I checked this file and want to save it</label></fieldset>`;};
 async function edit(ids){
  const x=await request({action:'document_index_suggest',document_ids:ids});
  modal(ids.length===1?'Type, period and version':'Type, period and version of these documents',form(x.items.map(row).join('')+'<p class="muted full">The file itself does not change. Documents that are not ticked stay as they are.</p>','Save'),f=>{
   const items=x.items.flatMap((it,i)=>f.get('ok_'+i)?[{document_id:it.document_id,doc_type:f.get('type_'+i),period_from:f.get('from_'+i)||null,period_to:f.get('to_'+i)||null,version_no:Number(f.get('version_'+i)||1),revision:it.saved?.revision??null}]:[]);
   if(!items.length)throw Error('Tick at least one document that you checked.');if(items.some(i=>!i.doc_type))throw Error('Choose the type of each ticked document.');
   return request({action:'document_index_save',items});},done,{refreshWorkspace:false});
 }
 doc?.addEventListener('click',async ev=>{const b=ev.target.closest?.('[data-doc-index]');if(!b||b.disabled)return;const act=b.dataset.docIndex,id=b.dataset.id;b.disabled=true;
  try{
   if(act==='edit')await edit([id]);
   else if(act==='page'){const ids=pageRows().filter(d=>!d.doc_type).slice(0,25).map(d=>d.document_id);if(ids.length)await edit(ids);}
   else if(act==='use')modal('Use this version',form('<p class="info full">The other files of the same client, type and period are marked as replaced by this one. They stay in the register and can still be opened.</p><label class="full">Why is this the right version? *<textarea name="reason" required maxlength="500"></textarea></label>','Use this version'),f=>request({action:'document_index_use',document_id:id,reason:f.get('reason')}),done,{refreshWorkspace:false});
  }catch(e){notice(e.message,true);}finally{b.disabled=false;}});
 return {edit};
}
