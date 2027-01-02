// VAT on purchases confirmed in batches. Pure rules: which of a month's lines agree with the client's own eTIMS export closely enough for one decision, and why the
// others need a person to open them. Nothing is confirmed here. A reviewer who did not import the lines reads each batch and confirms it.
import {importWithoutPin,purchaseLineRate,purchaseReference,purchaseToleranceCents,purchaseMonthOf} from './purchase-upload.mjs';
import {bandOf,NO_VAT} from './etims-week-rules.mjs';
import {rateKeys} from './import-profiles.mjs';
export const MAX_CONFIRM=300;
const cents=v=>Math.round(Number(v||0)*100),up=v=>String(v??'').trim().toUpperCase(),refOf=v=>up(purchaseReference(v));
const monthNo=v=>{const m=purchaseMonthOf(v);return Number(m.slice(0,4))*12+Number(m.slice(5,7));};
const band=rate=>rate==='16%'||rate==='8%'?rate:NO_VAT;
const lineKey=(pin,invoice,b,date,net)=>JSON.stringify([up(pin),refOf(invoice),b,date,net]);
// Input VAT on passenger vehicles, entertainment, restaurants and accommodation is restricted, and fines and gifts are not ordinary business costs. The words only send a line to a person.
const SENSITIVE=/\b(entertain\w*|restaurant|hotel|accommodation|lodging|motor vehicles?|passenger|car hire|penalt(?:y|ies)|fines?|donations?|gifts?)\b/i;
export const exportIndex=lines=>{const m=new Map();for(const l of lines)if(!l.problem&&l.band)m.set(lineKey(l.pin,l.invoice,l.band,l.date,l.net),l);return m;};
export const incomeFor=route=>({1:'Inventory',2:'Allowable'})[route]||null;

// Empty string when the line can be confirmed with its batch, otherwise the reason it cannot.
export function whyHeld(r,index){
 const n=r.normalized||{},rate=purchaseLineRate(n),net=cents(n.amount);
 if(!r.route||!r.account_code)return 'Not mapped to an account yet.';
 if(r.dataset!=='Purchases')return 'Entered without eTIMS or as other expenditure. Review it on its own.';
 if(net<=0)return 'Credit note. Check it against its original invoice.';
 if(n.vat==null||n.vat==='')return 'The VAT amount is missing.';
 if(!rateKeys[rate]||n.vat_category==='Unconfirmed')return 'The VAT category is not confirmed.';
 if(bandOf(net,cents(n.vat))!==band(rate))return `The VAT is not ${band(rate)===NO_VAT?'zero':rate} of the net amount.`;
 const hit=index.get(lineKey(n.party_pin,n.invoice,band(rate),n.date,net));
 if(!hit&&importWithoutPin(n))return 'Import from a supplier without a KRA PIN. Check the customs entry and the proof that the VAT was paid.';
 if(!hit||Math.abs(hit.vat-cents(n.vat))>purchaseToleranceCents)return index.size?'Not in the eTIMS export with the same supplier, number, date and amounts.':'No eTIMS export covers this month yet.';
 if(cents(n.vat)&&monthNo(r.period_start)-monthNo(n.date)>6)return 'Dated more than six months before the month it is claimed in. The VAT may be out of time.';
 if(r.route===3)return 'Fixed asset. Check the asset and the VAT on its own.';
 if(SENSITIVE.test(`${r.account_name||''} ${n.description||''} ${r.narration||''}`))return 'The VAT or the cost may be restricted (vehicle, entertainment, hotel, fine or gift). Decide it on its own.';
 return '';
}
// Batches by account and VAT rate, largest VAT first, and the held lines counted by reason with a few examples.
export function vatBatches(rows,lines){
 const index=exportIndex(lines),groups=new Map(),held=new Map();
 for(const r of rows){
  const n=r.normalized||{},why=whyHeld(r,index);
  if(why){const h=held.get(why)||{reason:why,n:0,vat:0,examples:[]};h.n++;h.vat+=cents(n.vat);if(h.examples.length<5)h.examples.push({row_id:r.row_id,source_row:r.source_row,invoice:n.invoice||'',party:n.party||'',date:n.date||'',net:Number(n.amount||0),vat:n.vat==null?null:Number(n.vat)});held.set(why,h);continue;}
  const rate=purchaseLineRate(n),key=r.account_code+'|'+rate,g=groups.get(key)||{key,account_code:r.account_code,account_name:r.account_name||'',rate,vat_rate_key:rateKeys[rate],decision:rate==='Exempt'?'Excluded':'Eligible',income:incomeFor(r.route),n:0,net:0,vat:0,parties:new Map(),rows:[]};
  g.n++;g.net+=cents(n.amount);g.vat+=cents(n.vat);g.parties.set(n.party||'',(g.parties.get(n.party||'')||0)+cents(n.amount));g.rows.push(r);groups.set(key,g);
 }
 return {batches:[...groups.values()].map(({parties,...g})=>({...g,net:g.net/100,vat:g.vat/100,suppliers:parties.size,largest:[...parties].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([party,net])=>({party,net:net/100}))})).sort((a,b)=>b.vat-a.vat||b.net-a.net),
  held:[...held.values()].map(h=>({...h,vat:h.vat/100})).sort((a,b)=>b.n-a.n)};
}
