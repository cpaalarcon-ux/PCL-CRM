// Rules of the exception register that need no database.
export const STEPS=['New','Assigned','Evidence requested','Correction proposed','Reviewed','Rejected','Deferred'];
const cents=v=>v==null||v===''?null:Math.round(Number(v)*100),clean=v=>String(v||'').trim().replace(/^\|+/,'').toUpperCase();
// Which steps a person may record next. The database checks the same again.
export function nextSteps(item,me){
 const lead=['SUPERVISOR','MANAGER','PARTNER'].includes(me?.category_code);
 if(item.status!=='Open'||!lead&&item.owner_id!==me?.staff_id)return [];
 return ['Evidence requested','Correction proposed',...(lead&&item.step==='Correction proposed'?['Reviewed','Rejected']:[]),...(lead?['Deferred']:[])].filter(s=>s==='Evidence requested'||s!==item.step);
}
// Only the same supplier, dated on or before the credit note, with enough left on it. An equal net amount comes first. One equal invoice is a likely match; everything else is only a list to look through.
export function rankInvoices(credit,invoices,limit=3){
 const pin=clean(credit?.party_pin),net=-cents(credit?.amount),day=String(credit?.date||'').slice(0,10);
 if(!pin||!(net>0)||!day)return {strength:'none',candidates:[],more:0};
 const fits=(invoices||[]).filter(i=>clean(i.pin)===pin&&i.date&&i.date<=day&&clean(i.invoice)!==clean(credit.invoice)).map(i=>({invoice:i.invoice,date:i.date,net:Number(i.net),vat:i.vat==null?null:Number(i.vat),remaining:(cents(i.net)-(cents(i.credited)||0))/100,same_net:Math.abs(cents(i.net)-net)<=1,same_vat:(i.vat_categories||[]).includes(credit.vat_category)})).filter(i=>cents(i.remaining)>=net-1)
  .sort((a,b)=>b.same_net-a.same_net||b.same_vat-a.same_vat||String(b.date).localeCompare(String(a.date))||String(a.invoice).localeCompare(String(b.invoice)));
 const equal=fits.filter(i=>i.same_net).length;
 return {strength:equal===1?'likely':equal?'several':fits.length?'possible':'none',candidates:fits.slice(0,limit),more:Math.max(0,fits.length-limit)};
}
