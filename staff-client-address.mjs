// Client file Overview (11 Dec 2026): the Section A address from the iTax profile, shown on the iTax identity card.
// The address is recorded on Set-up (the iTax-style client set-up grid, Build 2854) as client-master facts; this file only shows them.
export const ADDRESS_GROUPS=[
 ['Principal physical address',[['lr_number','LR Number'],['building','Building'],['street_road','Street / Road'],['city_town','City / Town'],['county','County'],['district','Constituency (sub-county)'],['locality','Tax Area / Locality'],['descriptive_address','Descriptive Address']]],
 ['Principal postal address',[['po_box','P.O. Box'],['postal_code','Postal Code'],['postal_town','Town']]]
];
export const ADDRESS_KEYS=ADDRESS_GROUPS.flatMap(([,rows])=>rows.map(([k])=>k));
// Required on iTax for every non-individual taxpayer; the rest are "if applicable" and are left out when blank.
const REQUIRED=new Set(['street_road','city_town','county','postal_code','po_box']);
export function addressHtml(facts,esc){
 const by=new Map((facts||[]).filter(f=>ADDRESS_KEYS.includes(f.field_key)&&String(f.value??'').trim()).map(f=>[f.field_key,f]));
 const cell=f=>`${esc(f.value)}${f.status==='Verified'?' <span class="badge good">Verified</span>':''}`;
 const groups=ADDRESS_GROUPS.map(([title,rows])=>{
  const shown=rows.filter(([k])=>by.has(k)||REQUIRED.has(k));
  return `<h4>${esc(title)}</h4><div class="scroll"><table><tbody>${shown.map(([k,l])=>`<tr><th scope="row">${esc(l)}</th><td>${by.has(k)?cell(by.get(k)):'<span class="muted">Not recorded</span>'}</td></tr>`).join('')}</tbody></table></div>`;
 }).join('');
 return `${groups}${by.size?'':'<p class="muted">No address recorded yet. It is entered on Set-up, laid out like the iTax profile.</p>'}`;
}
