// Weekly eTIMS update (27 Dec 2026). An eTIMS or iTax purchase export always holds the whole period to date, so every line is compared with what Nexus already has
// and only the lines it does not have go into the upload template. Pure rules: nothing here reads or writes the database.
// An invoice is the supplier PIN, the invoice number and the VAT rate together. The number alone is not enough: one invoice often has a taxed line and an untaxed line.
import {excelDate,money} from './workspace-rules.mjs';
import {purchaseReference,purchaseLineRate,purchaseMonthOf,purchaseToleranceCents} from './purchase-upload.mjs';
const clean=v=>String(v??'').trim(),up=v=>clean(v).toUpperCase(),cents=v=>Math.round(Number(v)*100);
const PIN=/^[A-Z]\d{9}[A-Z]$/;
export const NO_VAT='No VAT';
export const DECISIONS=['Ignore','Correct','Delete earlier','Not a duplicate'];
export const HELD=['CHANGED','SAME_NUMBER','OTHER_CLIENT'];
export const DEFAULT_DESCRIPTION='eTIMS purchases';
const expected=(net,rate)=>Math.round(net*(rate==='16%'?16:8)/100);
// The rate a VAT amount belongs to. null means it is neither 16% nor 8% of the net amount.
export function bandOf(net,vat){
 if(!vat)return NO_VAT;
 const near=['16%','8%'].map(r=>[Math.abs(vat-expected(net,r)),r]).sort((a,b)=>a[0]-b[0])[0];
 return near[0]<=purchaseToleranceCents?near[1]:null;
}
// A row of a KRA purchase section in the order of the standard purchase columns.
export const sectionValues=(v,map)=>{const g=k=>map[k]?v[map[k]-1]??'':'';return [v[0],g('party_pin'),g('party'),g('date'),g('invoice'),g('description'),'',g('amount'),g('vat'),'',g('original_invoice'),g('original_invoice_date'),'',''];};
const bandOfRate=r=>r==='16%'||r==='8%'?r:r==='0%'||r==='Exempt'?NO_VAT:null;
// values: the 14 standard purchase columns. rate: only where the file itself names it (a KRA section file).
export function readLine({sheet,source_row,values,rate=null}){
 const net=money(values[7]),blank=clean(values[8])==='';
 // A KRA section file names the rate and often leaves every VAT amount blank. The VAT is then worked out from the rate and marked, so it is never taken for KRA's own figure.
 const worked=blank&&net!==null&&['16%','8%'].includes(rate),vat=blank&&bandOfRate(rate)===NO_VAT?0:worked?expected(cents(net),rate)/100:money(values[8]);
 const line={sheet,source_row,type:/^import/i.test(clean(values[0]))?'Import':'Local',pin:up(values[1]),party:clean(values[2]).replace(/\s+/g,' '),date:excelDate(values[3]),invoice:up(purchaseReference(values[4])),
  description:clean(values[5]),net:net===null?null:cents(net),vat:vat===null?null:cents(vat),original_invoice:purchaseReference(values[10]),original_invoice_date:clean(values[11])?excelDate(values[11]):null,rate:rate||null,...(worked?{vat_calculated:true}:{}),problem:null};
 const why=typeof values[4]==='number'?'The invoice number was saved as a number, so leading zeros are lost. Download the file again and upload it without opening it in Excel.'
  :line.type==='Import'&&!line.pin?'An import from a supplier without a KRA PIN. It has no eTIMS invoice. Enter it in the purchases template with its customs entry number.'
  :!PIN.test(line.pin)?'The supplier PIN is missing or not valid.':!line.invoice?'The invoice number is missing.':!line.date?'The invoice date cannot be read.'
  :line.net===null?'The net amount cannot be read.':line.net===0?'The net amount is zero, so there is nothing to record.':line.vat===null?'The VAT amount is blank. Check the invoice on eTIMS.'
  :!line.party?'The supplier name is missing.':line.net*line.vat<0?'The net amount and the VAT have different signs.':null;
 // Only a credit note carries the original invoice. The upload refuses it on an ordinary invoice.
 if(line.net>0){line.original_invoice='';line.original_invoice_date=null;}
 if(why)return {...line,band:null,problem:why};
 line.band=line.rate?bandOfRate(line.rate):bandOf(line.net,line.vat);
 if(!line.band)line.problem='The VAT is neither 16% nor 8% of the net amount. Check the invoice on eTIMS.';
 return line;
}
const recordedBand=r=>{const known=bandOfRate(purchaseLineRate(r));if(known)return known;return r.vat==null||r.amount==null?null:bandOf(cents(r.amount),cents(r.vat));};
export const lineIdentity=l=>JSON.stringify([l.pin,l.invoice,l.band,l.date,l.net,l.vat]);
export const pairIdentity=(l,rowId)=>JSON.stringify([lineIdentity(l),rowId||'']);
const kes=c=>(c/100).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const view=r=>({row_id:r._row_id||null,supplier_pin:up(r.party_pin),party:clean(r.party),invoice:up(purchaseReference(r.invoice)),date:r.date||null,net:r.amount??null,vat:r.vat??null,rate:purchaseLineRate(r)||'Not confirmed',recorded_for:purchaseMonthOf(r._period_start)||null});
// lines: from readLine. recorded: this client's purchase and expense lines. others: Set of line positions recorded for another client.
// decisions: Map of pairIdentity to the latest decision {decision,status}. window: {start,end,month_start}.
export function classify({lines,recorded,others=new Set(),decisions=new Map(),window}){
 const byInvoice=new Map();for(const r of recorded){const k=up(purchaseReference(r.invoice));if(k)byInvoice.set(k,[...(byInvoice.get(k)||[]),r]);}
 const seen=new Map(),out=[];
 lines.forEach((l,index)=>{
  const add=(status,x={})=>out.push({...l,index,status,...x});
  if(l.problem)return add('PROBLEM',{reason:l.problem});
  const again=JSON.stringify([l.pin,l.invoice,l.band]),first=seen.get(again);
  if(first!==undefined){
   if(first===lineIdentity(l))return add('REPEATED',{reason:'The same line is in the file twice. It is counted once.'});
   return add('PROBLEM',{reason:'The file has this invoice twice at the same VAT rate with different amounts. Check it on eTIMS. If both are right, enter one line with the total.'});
  }
  seen.set(again,lineIdentity(l));
  const group=byInvoice.get(l.invoice)||[],own=group.filter(r=>up(r.party_pin)===l.pin),sameBand=own.filter(r=>{const b=recordedBand(r);return !b||b===l.band;});
  const equal=r=>r.amount!=null&&cents(r.amount)===l.net&&r.date===l.date&&(r.vat==null||Math.abs(cents(r.vat)-l.vat)<=purchaseToleranceCents);
  if(sameBand.some(equal))return add('EXISTING');
  // Same supplier and number, but not the same line: other amounts, the same amount under another rate, or a line in another VAT month.
  const otherBand=own.filter(r=>!sameBand.includes(r)),wrongRate=otherBand.find(r=>r.amount!=null&&cents(r.amount)===l.net),otherMonth=otherBand.find(r=>r._period_start&&purchaseMonthOf(r._period_start)!==purchaseMonthOf(window.start));
  const clash=sameBand[0]||wrongRate||otherMonth,stranger=clash?null:group.find(r=>up(r.party_pin)!==l.pin);
  if(clash||stranger){
   const near=clash?own:group.filter(r=>up(r.party_pin)!==l.pin),decided=near.find(r=>decisions.has(pairIdentity(l,r._row_id))),hit=decided||clash||stranger,d=decided&&decisions.get(pairIdentity(l,decided._row_id)),reason=stranger?(up(hit.party_pin)?'Another supplier of this client already has this invoice number.':'This invoice number is already recorded with no supplier PIN.')
     :sameBand[0]?`Already recorded with other details: net ${hit.amount==null?'not known':kes(cents(hit.amount))} dated ${hit.date||'not known'}; this file says net ${kes(l.net)} dated ${l.date}.`
     :wrongRate?`Already recorded with the same net amount under ${view(hit).rate}, but the file shows ${l.band===NO_VAT?'no VAT':l.band}.`:`Another line of this invoice is already recorded for ${purchaseMonthOf(hit._period_start)}. One invoice cannot be claimed in two VAT months.`;
   if(d?.decision==='Ignore'&&d.status==='Done')return add('IGNORED',{reason,recorded:view(hit)});
   if(!(d?.decision==='Not a duplicate'&&['Done','Approved'].includes(d.status)))return add(stranger?'SAME_NUMBER':'CHANGED',{reason,recorded:view(hit),decision:d||null});
  }
  if(others.has(index))return add('OTHER_CLIENT',{reason:'This supplier and invoice number are already recorded elsewhere in Nexus: for another client, or in a posting that was not reversed. Ask your Manager to check it.'});
  if(l.date>window.end)return add('LATER');
  if(l.date>=window.start)return add('NEW');
  add(l.date>=window.month_start?'LATE':'EARLIER_MONTH');
 });
 return out;
}
export const goesIn=(l,includeEarlier=false)=>l.status==='NEW'||l.status==='LATE'||includeEarlier&&l.status==='EARLIER_MONTH';
const sum=(list,k)=>list.reduce((n,l)=>n+(l[k]||0),0)/100;
// weeks: [{label,start,end,status}] of the month, in order.
export function coverage(list,weeks){
 const dates=list.map(l=>l.date).filter(Boolean).sort(),count=s=>list.filter(l=>l.status===s).length,inWeek=w=>list.filter(l=>l.date>=w.start&&l.date<=w.end&&l.status!=='REPEATED');
 const known=l=>['EXISTING','IGNORED'].includes(l.status),fresh=list.filter(l=>goesIn(l));
 return {file_from:dates[0]||null,file_to:dates.at(-1)||null,lines:list.length,
  counts:Object.fromEntries(['NEW','LATE','EARLIER_MONTH','LATER','EXISTING','IGNORED','REPEATED','CHANGED','SAME_NUMBER','OTHER_CLIENT','PROBLEM'].map(s=>[s,count(s)])),
  weeks:weeks.map(w=>{const x=inWeek(w);return {...w,in_file:x.length,recorded:x.filter(known).length,missing:x.filter(l=>!known(l)).length};}),
  to_import:{lines:fresh.length,net:sum(fresh,'net'),vat:sum(fresh,'vat'),vat_calculated:fresh.filter(l=>l.vat_calculated).length}};
}
// An untaxed line is zero-rated or exempt, and the export does not say which. Staff choose for each supplier; nothing is assumed.
export const needsChoice=l=>l.band===NO_VAT&&!l.rate;
export function suppliersToChoose(list,includeEarlier=false){
 const by=new Map();for(const l of list)if(goesIn(l,includeEarlier)&&needsChoice(l)){const s=by.get(l.pin)||{pin:l.pin,party:l.party,lines:0,net:0};s.lines++;s.net+=l.net;by.set(l.pin,s);}
 return [...by.values()].map(s=>({...s,net:s.net/100})).sort((a,b)=>b.lines-a.lines||a.party.localeCompare(b.party));
}
// Left blank in the template on purpose: the upload then works the VAT out itself and keeps it marked as calculated.
export const BLANK_VAT='VAT not in the KRA file';
export const NOTE={High:'Suggested, reviewed history',Strong:'Strong history, not reviewed',Check:'Suggested, check this line',None:'Choose the codes'};
// The lines for the template, by sheet. Refuses to guess: every supplier with untaxed lines needs a choice first.
// suggest(line,rate): {code,routing,level,reason} for the two code cells. Without it the cells stay empty.
export function templateLines(list,choices={},includeEarlier=false,suggest=null){
 const sheets={'16%':[],'8%':[],'0%':[],Exempt:[]},missing=new Set();
 for(const l of list){
  if(!goesIn(l,includeEarlier))continue;
  const rate=needsChoice(l)?['0%','Exempt'].includes(choices[l.pin])?choices[l.pin]:null:l.rate||l.band;
  if(!rate){missing.add(l.party||l.pin);continue;}
  const s=suggest?.(l,rate)||null;
  sheets[rate].push({...(s?{'ROUTING CODE':s.routing||null,'T.B CODE':s.code||null,'NEXUS NOTE':NOTE[s.level]+(l.vat_calculated?'. '+BLANK_VAT:''),_suggestion:{...s,rate,line:l}}:{}),'TYPE OF PURCHASE':l.type,'PIN OF SUPPLIER':l.pin,'NAME OF SUPPLIER':l.party,'INVOICE DATE':l.date,'INVOICE NO.':l.invoice,'DESCRIPTION OF GDS/SRVS':l.description||DEFAULT_DESCRIPTION,'TAXABLE VALUE':l.net/100,'VAT AMOUNT':l.vat_calculated?null:l.vat/100,'RELV INV NUMBER':l.original_invoice||null,'RELV INV DATE':l.original_invoice_date});
 }
 for(const rows of Object.values(sheets))rows.sort((a,b)=>a['INVOICE DATE'].localeCompare(b['INVOICE DATE'])||a['NAME OF SUPPLIER'].localeCompare(b['NAME OF SUPPLIER']));
 return {sheets,missing:[...missing],lines:Object.values(sheets).reduce((n,r)=>n+r.length,0)};
}
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const shortMonth=v=>`${MONTHS[Number(String(v).slice(5,7))-1]} ${String(v).slice(0,4)}`;
const DONE=['Filed','Locked'];
// How far one month has got, for the coverage table of a VAT or income tax task.
export const monthState=m=>DONE.includes(m.vat)?`VAT ${m.vat.toLowerCase()}`:m.vat==='Submitted'?'VAT return waiting for review':m.vat?'VAT return in progress':m.cost?'Recorded, VAT not filed':'Nothing recorded';
const listed=ms=>ms.map(m=>shortMonth(m.start)).join(', '),lines=n=>`${n} line${n===1?'':'s'}`;
// What is still open before an annual return, from the records. Each one is a warning: a return is never held here, because the filing date is set by law.
// A client that is not registered for VAT, has no employees or holds no stock is not asked for those records.
const due=(m,duty)=>(m.duties||[]).includes(duty);
export function annualWarnings(y){
 const out=[],add=(key,text)=>out.push({key,text}),gap=(key,label,test,none=key)=>{const ms=y.months.filter(m=>test(m)&&!(m.none||[]).includes(none));if(ms.length)add(key,`${label}: ${listed(ms)}.`);},total=k=>y.months.reduce((n,m)=>n+Number(m[k]||0),0);
 if(!y.profile)add('profile','The client has no verified tax profile, so VAT and payroll months were not checked.');
 gap('vat','VAT return not filed or locked in Nexus',m=>due(m,'VAT')&&!DONE.includes(m.vat),'');
 gap('sales','No sales recorded',m=>!m.sales);gap('sales_waiting','Sales waiting for approval',m=>m.sales==='Waiting','');
 gap('purchases','No purchases or expenses recorded',m=>!m.cost);
 gap('payroll','No payroll recorded',m=>due(m,'PAYE')&&!m.payroll);gap('payroll_waiting','Payroll waiting for approval',m=>due(m,'PAYE')&&m.payroll==='Waiting','');
 gap('bank','No bank statement recorded',m=>!m.bank);
 if(total('unmapped'))add('mapping',`${lines(total('unmapped'))} not mapped to an account.`);
 if(total('vat_open'))add('vat_open',`${lines(total('vat_open'))} with VAT not confirmed.`);
 if(y.matches_waiting)add('matches',`${y.matches_waiting} eTIMS match${y.matches_waiting===1?'':'es'} waiting for a reviewer.`);
 if(y.holds_stock&&!y.stock_approved)add('stock','No approved stock count at the year end.');
 if(y.assets_waiting)add('assets',`${y.assets_waiting} asset record${y.assets_waiting===1?'':'s'} not approved in the asset register.`);
 return out;
}
// Lines with VAT dated more than six months before the month they would be recorded in. The preparer checks whether the VAT can still be claimed.
export function oldVat(list,monthStart,includeEarlier=false){
 const d=new Date(String(monthStart).slice(0,7)+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-6);const limit=d.toISOString().slice(0,10);
 return list.filter(l=>goesIn(l,includeEarlier)&&l.vat>0&&l.date<limit).length;
}
