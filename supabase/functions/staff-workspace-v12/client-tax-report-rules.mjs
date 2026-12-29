// One-page client tax report: pure rules (no database, no PDF, no clock). It replaces the Tax planning status report.
// The actions file reads posted ledger lines, reviewed weekly sales, approved stock rolls, returns and payments; this file turns them into
// the model, and the model into one layout that both the screen preview and the PDF draw. Nothing here posts a journal or changes a figure.
//
// Whole calendar months come from the posted ledger. Sales are posted once a month, dated the month end, so a week or a part month takes its
// sales from the reviewed weekly (or month-to-date) updates that fall wholly inside the dates, names the days they do not cover, and the
// report is marked Provisional. A figure that cannot be supported is shown as "Not available", never as zero.
import {profitReport} from './ledger-rules.mjs';
import {amountDue,paymentState} from './tax-payment-rules.mjs';
import {statutoryDue} from './tax-area-rules.mjs';

export const CTR_KIND='Client tax report';
export const CTR_VERSION='ctr-1';
export const CTR_REFERENCE=/^CTR-[A-Z0-9]{6,20}-[0-9]{8}-[0-9]{2,}$/;
// The two rules the firm may want to change.
export const SEND_NEEDS_CONFIRMATION=true;      // Email and WhatsApp open only after a Manager or Partner confirms.
export const COMPANY_TAX_ESTIMATE_RATE=0.30;    // Used only when no income tax is posted; the line then says it is an estimate.

export const CATEGORIES=['16%','8%','0%','Exempt'];
const CATEGORY_HEAD={'16%':'16%','8%':'8%','0%':'Zero-rated','Exempt':'Exempt'};
export const PAYROLL_KINDS=[['PAYE','PAYE','21600'],['Housing levy','Housing levy','21602'],['NITA','NITA','21604'],['NSSF','NSSF','21603'],['SHIF','SHIF','21601']];
export const REPORT_KIND={week:'Week',month:'Month',quarter:'Quarter',year:'Year end',custom:'Custom'};
export const PERIOD_WORD={week:'week',month:'month',quarter:'quarter',year:'year',custom:'period'};
const BASIS_WORD={week:'Weekly',month:'Monthly',quarter:'Quarterly',year:'Yearly',custom:'Custom'};

const cents=v=>Math.round((Number(v)||0)*100),kes=c=>Math.round(c)/100;
const iso=v=>v?String(v instanceof Date?v.toISOString():v).slice(0,10):null;
const addDays=(s,n)=>{const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const monthStart=s=>s.slice(0,7)+'-01';
export const monthEnd=s=>{const [y,m]=s.slice(0,7).split('-').map(Number);return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);};
const shiftMonth=(s,n)=>{const [y,m]=s.slice(0,7).split('-').map(Number);return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,10);};
const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000)+1;
const add=list=>list.some(v=>v===null||v===undefined)?null:kes(list.reduce((n,v)=>n+cents(v),0));
const minus=(a,b)=>a===null||b===null?null:kes(cents(a)-cents(b));

const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const showDate=v=>{const s=iso(v);return s?`${s.slice(8,10)} ${MONTHS[Number(s.slice(5,7))-1]} ${s.slice(0,4)}`:'';};
const showMonth=s=>`${MONTHS[Number(s.slice(5,7))-1]} ${s.slice(0,4)}`;

export function referenceFor({pin,clientId,asOf,seq}){
 const clean=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 let base=clean(pin).slice(0,20);if(base.length<6)base=clean(clientId).slice(0,10);
 return `CTR-${base}-${String(asOf).replace(/-/g,'')}-${String(seq).padStart(2,'0')}`;
}

// The months a window touches, each marked whole or part.
export function monthsIn(from,to){
 const out=[];
 for(let m=monthStart(from);m<=to;m=shiftMonth(m,1)){const e=monthEnd(m),a=from>m?from:m,b=to<e?to:e;out.push({month:m,from:a,to:b,whole:a===m&&b===e});}
 return out;
}
// The same length of time immediately before the window, or null when it would leave the financial year.
export function previousWindow({basis,starts_on,as_of,ytd_starts_on}){
 let s,e;
 if(basis==='year')return null;
 if(basis==='month'||basis==='quarter'){
  const n=basis==='month'?1:3;s=shiftMonth(starts_on,-n);
  e=as_of===monthEnd(as_of)?monthEnd(shiftMonth(as_of,-n)):addDays(s,days(starts_on,as_of)-1);
  if(e>=starts_on)e=addDays(starts_on,-1);
 }else{const len=basis==='week'?7:days(starts_on,as_of);s=addDays(starts_on,-len);e=addDays(s,days(starts_on,as_of)-1);}
 return s<ytd_starts_on?null:{from:s,to:e};
}

// Reviewed sales updates wholly inside the dates, without counting a day twice. A month-to-date update from the first day wins over the weeks inside it.
export function reviewedSales(imports,from,to){
 const rows=(imports||[]).map(i=>({...i,starts_on:iso(i.starts_on),ends_on:iso(i.ends_on)})).filter(i=>i.starts_on>=from&&i.ends_on<=to)
  .sort((a,b)=>a.starts_on.localeCompare(b.starts_on)||b.ends_on.localeCompare(a.ends_on));
 const net=Object.fromEntries(CATEGORIES.map(c=>[c,0])),vat={...net},gaps=[];let next=from,used=0;
 for(const i of rows){
  if(i.starts_on<next)continue;
  if(i.starts_on>next)gaps.push([next,addDays(i.starts_on,-1)]);
  for(const g of i.groups||[]){if(!(g.vat_category in net))continue;net[g.vat_category]+=cents(g.net);vat[g.vat_category]+=cents(g.vat);}
  next=addDays(i.ends_on,1);used++;
 }
 if(next<=to)gaps.push([next,to]);
 return {used,gaps,net:Object.fromEntries(CATEGORIES.map(c=>[c,kes(net[c])])),vat:kes(CATEGORIES.reduce((n,c)=>n+vat[c],0))};
}

// Approved stock rolls of one VAT category that follow on from each other and cover the dates exactly.
export function rollsCovering(rolls,category,from,to){
 const byActivity=new Map();
 for(const r of rolls||[]){const s=iso(r.starts_on),e=iso(r.ends_on);if(r.vat_category!==category||s<from||e>to)continue;const k=r.activity_id||'';(byActivity.get(k)||byActivity.set(k,[]).get(k)).push({...r,starts_on:s,ends_on:e});}
 if(!byActivity.size)return null;
 const total={opening:0,closing:0,cost:0,provisional:false};
 for(const list of byActivity.values()){
  list.sort((a,b)=>a.starts_on.localeCompare(b.starts_on)||b.ends_on.localeCompare(a.ends_on));
  let next=from,first=null,last=null;
  for(const r of list){if(r.starts_on!==next)continue;if(r.opening===null||r.closing===null||r.cost===null)return null;first??=r;last=r;total.cost+=cents(r.cost);total.provisional||=!!r.provisional;next=addDays(r.ends_on,1);}
  if(!first||next!==addDays(to,1))return null;
  total.opening+=cents(first.opening);total.closing+=cents(last.closing);
 }
 return {opening:kes(total.opening),closing:kes(total.closing),cost:kes(total.cost),provisional:total.provisional};
}

const isInventory=l=>{const c=Number(l.account_code);return c>=10190&&c<=10240;};
const sum=(lines,fn)=>kes(lines.reduce((n,l)=>n+cents(fn(l)),0));

// Stock, sales and profit for one set of dates. facts: {lines,imports,rolls,revenue:{code:category},sells,noStock}.
export function periodFigures(facts,from,to){
 const months=monthsIn(from,to),part=months.filter(m=>!m.whole),gaps=[],notes=new Set();
 const lines=facts.lines.filter(l=>l.kind!=='Opening'),within=(l,a,b)=>l.journal_date>=a&&l.journal_date<=b;
 const sales=Object.fromEntries(CATEGORIES.map(c=>[c,0]));let otherSales=0,cost=0,otherIncome=0,expenses=0,postedTax=0;
 for(const m of months){
  // A sales entry made from a monthly summary covers the whole month, so a part month never uses it.
  const inside=lines.filter(l=>within(l,m.from,m.to));
  let used=inside;
  if(!m.whole){
   const reviewed=reviewedSales(facts.imports,m.from,m.to);
   const rows=inside.filter(l=>l.base_kind==='Sales'&&!l.summary);
   used=inside.filter(l=>l.base_kind!=='Sales');
   if(reviewed.used||!rows.length){for(const c of CATEGORIES)sales[c]+=cents(reviewed.net[c]);gaps.push(...reviewed.gaps);}
   else used=[...used,...rows];
  }
  const p=profitReport(used);
  for(const l of used){const c=facts.revenue[l.account_code];if(c)sales[c]+=cents(l.credit)-cents(l.debit);}
  const mapped=sum(used.filter(l=>facts.revenue[l.account_code]),l=>Number(l.credit)-Number(l.debit));
  otherSales+=cents(p.sales)-cents(mapped);otherIncome+=cents(p.other_income);expenses+=cents(p.total_expenses);postedTax+=cents(p.income_tax);
  if(m.whole||facts.noStock)cost+=cents(p.cost_of_sales);
  else if(cost!==null){
   // Purchases in a part month are not cost of sales until stock is counted, so only approved stock rolls can support it.
   const held=facts.sells.map(c=>rollsCovering(facts.rolls,c,m.from,m.to));
   if(facts.sells.length&&held.every(Boolean))for(const r of held)cost+=cents(r.cost);else cost=null;
  }
  if(cost===null)break;
 }
 // The loop stops early once cost is unsupported; the other figures must still cover every month.
 if(cost===null)return {...periodFigures({...facts,noStock:true},from,to),...unsupportedStock(facts,from,to)};
 // A stock business needs a counted closing stock for the last whole month covered; purchases alone are not cost of sales.
 const lastWhole=months.at(-1);
 if(!facts.noStock&&lastWhole.whole&&!lines.some(l=>l.base_kind==='Stock'&&within(l,lastWhole.from,lastWhole.to)))
  return {...periodFigures({...facts,noStock:true},from,to),...unsupportedStock(facts,from,to)};
 const columns={};let split=facts.sells.length>0;
 for(const c of CATEGORIES){
  if(!facts.sells.includes(c)){columns[c]=facts.sells.length&&!sales[c]?{opening:0,purchases:0,cost:0,closing:0,sales:0,gross:0}:{opening:null,purchases:null,cost:null,closing:null,sales:kes(sales[c]),gross:null};continue;}
  const r=rollsCovering(facts.rolls,c,from,to),s=kes(sales[c]);
  if(!r){split=false;columns[c]={opening:null,purchases:null,cost:null,closing:null,sales:s,gross:null};continue;}
  if(r.provisional)notes.add('Stock includes a margin estimate that has not been verified by a count.');
  columns[c]={opening:r.opening,purchases:add([r.cost,r.closing,-r.opening]),cost:r.cost,closing:r.closing,sales:s,gross:minus(s,r.cost)};
 }
 const totalSales=kes(CATEGORIES.reduce((n,c)=>n+sales[c],0)+otherSales),totalCost=kes(cost);
 let opening,closing;
 if(part.length&&!facts.noStock){
  const held=facts.sells.map(c=>columns[c]);opening=add(held.map(c=>c.opening));closing=add(held.map(c=>c.closing));
  if(!split){const first=months[0],last=months.at(-1);
   opening=first.whole?inventoryBefore(facts,from):add(facts.sells.map(c=>rollsCovering(facts.rolls,c,first.from,first.to)?.opening??null));
   closing=last.whole?inventoryAt(facts,to):add(facts.sells.map(c=>rollsCovering(facts.rolls,c,last.from,last.to)?.closing??null));}
 }else{opening=inventoryBefore(facts,from);closing=inventoryAt(facts,to);}
 if(!facts.noStock&&!split)notes.add('Stock is not split by VAT category for these dates, so only totals are shown.');
 if(split&&Math.abs(cents(add(facts.sells.map(c=>columns[c].closing)))-cents(closing))>100)notes.add('Closing stock by VAT category does not agree with the ledger total.');
 columns.Total={opening,closing,cost:totalCost,purchases:opening===null||closing===null?null:add([totalCost,closing,-opening]),sales:totalSales,gross:minus(totalSales,totalCost)};
 return {columns,gross:columns.Total.gross,other_income:kes(otherIncome),expenses:kes(expenses),posted_tax:kes(postedTax),gaps,notes:[...notes],part:part.length>0};
}
const inventoryBefore=(f,from)=>sum(f.lines.filter(l=>isInventory(l)&&(l.kind==='Opening'||l.journal_date<from)),l=>Number(l.debit)-Number(l.credit));
const inventoryAt=(f,to)=>sum(f.lines.filter(l=>isInventory(l)&&(l.kind==='Opening'||l.journal_date<=to)),l=>Number(l.debit)-Number(l.credit));
function unsupportedStock(facts,from,to){
 const base=periodFigures({...facts,noStock:true},from,to),columns={};
 for(const c of CATEGORIES){
  const s=base.columns[c].sales,r=facts.sells.includes(c)?rollsCovering(facts.rolls,c,from,to):null;
  columns[c]=r?{opening:r.opening,purchases:add([r.cost,r.closing,-r.opening]),cost:r.cost,closing:r.closing,sales:s,gross:minus(s,r.cost)}:{opening:null,purchases:null,cost:null,closing:null,sales:s,gross:null};
 }
 columns.Total={opening:null,purchases:null,cost:null,closing:null,sales:base.columns.Total.sales,gross:null};
 return {columns,gross:null,notes:['Stock is not counted at the end of these dates, so gross profit, profit and tax are not available.']};
}

// Income tax: the posted charge where one exists this year, otherwise a labelled estimate for a company.
export function profitColumn(f,{basis}){
 const pbt=f.gross===null?null:add([f.gross,f.other_income,-f.expenses]);
 const tax=pbt===null?null:basis==='posted'?f.posted_tax:basis==='estimate'?kes(Math.max(0,cents(pbt))*COMPANY_TAX_ESTIMATE_RATE):null;
 const net=basis==='owners'?pbt:minus(pbt,tax),income=add([f.columns.Total.sales,f.other_income]);
 return {gross:f.gross,other_income:f.other_income,expenses:f.expenses,before_tax:pbt,tax,net,ratio:net===null||!cents(income)?null:cents(net)/cents(income)};
}

// The version of a return that says what is due: the latest locked or filed one, else the latest submitted one. Drafts are not used.
function figureCase(list){
 const order=[...list].sort((a,b)=>Number(a.amendment_no||0)-Number(b.amendment_no||0));
 return order.filter(c=>['Locked','Filed'].includes(c.status)).at(-1)||order.filter(c=>c.status==='Submitted').at(-1)||null;
}
// One tax for one month: what is due, what was filed and what was paid.
function obligation(facts,kind,month,due){
 const end=monthEnd(month),list=(facts.cases||[]).filter(c=>c.kind===kind&&iso(c.starts_on)===month&&iso(c.ends_on)===end),c=figureCase(list);
 const fromReturn=c?amountDue(kind,c.result):null,amount=fromReturn??due;
 const filedOn=list.map(x=>iso(x.filed_on)).filter(Boolean).sort().at(-1)||null;
 const ids=new Set(list.map(x=>x.case_id)),pays=(facts.payments||[]).filter(p=>ids.has(p.case_id));
 const paid=kes(pays.reduce((n,p)=>n+cents(p.amount),0)),paidOn=pays.map(p=>iso(p.paid_on)).filter(Boolean).sort().at(-1)||null;
 const confirmed=(facts.dues||[]).find(d=>d.filing_class===(kind==='VAT'?'VAT':'PAYE')&&iso(d.starts_on)===month&&iso(d.ends_on)===end);
 const tracked=list.length>0||cents(amount)!==0||(facts.obligations||[]).includes(kind);
 const state=paymentState(amount,paid);
 return {kind,month,amount:kes(cents(amount)),paid,balance:kes(cents(amount)-cents(paid)),filed_on:filedOn,tracked,result:c?.result||null,from_return:fromReturn!==null,
  filed:!tracked?'':filedOn?showDate(filedOn):'Not filed',filed_ok:!!filedOn,
  paid_text:!tracked?'':state==='nothing_due'?'Nothing due':['paid','overpaid'].includes(state)?(paidOn?showDate(paidOn):'Paid'):state==='part_paid'?'Part paid':'Not paid',paid_ok:['paid','overpaid','nothing_due'].includes(state),
  pay_by:tracked?iso(confirmed?.kra_due_date)||statutoryDue(kind,end):null};
}

export function vatMonths(facts,from,to){
 const lines=facts.lines,on=(code,m,kinds)=>lines.filter(l=>l.account_code===code&&l.kind!=='Opening'&&kinds.includes(l.base_kind)&&l.journal_date>=m&&l.journal_date<=monthEnd(m));
 const opening=sum(lines.filter(l=>l.kind==='Opening'&&['21000','21020','10160','10170'].includes(l.account_code)),l=>Number(l.credit)-Number(l.debit));
 let credit=Math.max(0,-cents(opening));
 return monthsIn(from,to).map(({month:m})=>{
  const posted=on('21020',m,['Sales']),reviewed=posted.length?null:reviewedSales(facts.imports,m,to<monthEnd(m)?to:monthEnd(m));
  let output=posted.length?sum(posted,l=>Number(l.credit)-Number(l.debit)):reviewed.vat;
  let input=sum(on('10160',m,['Purchases']),l=>Number(l.debit)-Number(l.credit));
  let withheld=sum(on('10170',m,['Sales','Purchases','Adjustment']).filter(l=>!l.transfer&&Number(l.debit)>0),l=>l.debit);
  let net=kes(cents(output)-cents(input)-cents(withheld)),other=0;
  const ledgerNet=net;
  const o=obligation(facts,'VAT',m,kes(Math.max(0,cents(net)-credit)));
  if(o.from_return){const R=o.result;output=Number(R.output)||0;input=Number(R.eligible_input)||0;withheld=Number(R.withholding_credit)||0;other=kes(cents(R.reverse_charge)+cents(R.adjustments));
   net=kes(cents(output)-cents(input)-cents(withheld)+cents(other));credit=cents(R.carry_forward);}
  else credit=Math.max(0,credit-cents(net));
  // Reviewed sales whose VAT is not in the ledger yet, so the ledger balance can be read together with them.
  // Filed return against the ledger, to the cent: a difference is shown, never absorbed.
  const variance=o.from_return?kes(cents(net)-cents(ledgerNet)):0;
  return {...o,unposted:posted.length?0:reviewed.vat,output:kes(cents(output)),input:kes(cents(input)),withheld:kes(cents(withheld)),net,other,ledger_net:ledgerNet,variance};
 });
}
export function payrollMonths(facts,from,to){
 return monthsIn(from,to).map(({month:m})=>PAYROLL_KINDS.map(([kind,label,account])=>{
  const posted=sum(facts.lines.filter(l=>l.account_code===account&&l.base_kind==='Payroll'&&l.kind!=='Opening'&&l.journal_date>=m&&l.journal_date<=monthEnd(m)),l=>Number(l.credit)-Number(l.debit));
  const o=obligation(facts,kind,m,posted);
  // Filed return against the posted payroll, to the cent.
  return {label,...o,posted,variance:o.from_return?kes(cents(o.amount)-cents(posted)):0};
 }));
}

// window: {basis,starts_on,ends_on,as_of,ytd_starts_on,fy_ends_on}. as_of is the last day covered (the period end, or an earlier day while it is still running).
// VAT withheld from suppliers (account 21030), by payment month: the month of the last day, the year to date and everything still owed to KRA. Null when the client withholds none.
export function withheldFromSuppliers(facts,w){
 const x=facts.whtvat;if(!x)return null;
 const month=w.as_of.slice(0,7),from=w.ytd_starts_on.slice(0,7),part=(list,key,ok)=>kes(list.filter(r=>ok(r.month)).reduce((n,r)=>n+cents(r[key]),0)),is=m=>m===month,ytd=m=>m>=from,all=()=>true;
 const both=ok=>({withheld:part(x.held,'withheld',ok),remitted:part(x.remitted,'amount',ok)}),now=both(is),year=both(ytd),total=both(all);
 return {month:{...now,balance:kes(cents(now.withheld)-cents(now.remitted))},ytd:{...year,balance:kes(cents(total.withheld)-cents(total.remitted))},open:Number(x.open||0)};
}
export function buildModel({client,firm,window:w,facts,checks=[]}){
 const now=periodFigures(facts,w.starts_on,w.as_of),ytd=periodFigures(facts,w.ytd_starts_on,w.as_of),pw=previousWindow(w),prev=pw?periodFigures(facts,pw.from,pw.to):null;
 const company=/company|limited|ltd|branch/i.test(String(client.legal_form||'')),owners=/partner|proprietor|individual/i.test(String(client.legal_form||''));
 const tax_basis=cents(ytd.posted_tax)!==0?'posted':company?'estimate':owners?'owners':'none';
 const vat=vatMonths(facts,w.ytd_starts_on,w.as_of),payroll=payrollMonths(facts,w.ytd_starts_on,w.as_of);
 const balance=(codes)=>sum(facts.lines.filter(l=>codes.includes(l.account_code)&&l.journal_date<=w.as_of),l=>Number(l.credit)-Number(l.debit));
 const open=checks.filter(c=>c&&c.ok===false).map(c=>`${c.label}: ${c.detail}`);
 const uncovered=now.gaps.map(([a,b])=>a===b?showDate(a):`${showDate(a)} to ${showDate(b)}`);
 const reasons=[];
 // A finished month whose sales are reviewed but not posted would otherwise read as a month without sales.
 const unposted=monthsIn(w.ytd_starts_on,w.as_of).filter(m=>m.whole&&reviewedSales(facts.imports,m.from,m.to).used&&!facts.lines.some(l=>l.base_kind==='Sales'&&l.kind!=='Opening'&&l.journal_date>=m.from&&l.journal_date<=m.to)).map(m=>showMonth(m.month));
 if(unposted.length)reasons.push(`Sales for ${unposted.join(', ')} are reviewed but not posted, so they are not in the profit figures.`);
 if(w.as_of<w.ends_on)reasons.push('The period has not ended.');
 if(now.part)reasons.push('It covers part of a month, so sales come from reviewed weekly updates that are not yet in the ledger.');
 if(uncovered.length)reasons.push(`No reviewed sales for ${uncovered.join(', ')}.`);
 if(facts.waiting)reasons.push(`${facts.waiting} purchase or expense invoice(s) are not posted yet, so costs and input VAT may be incomplete.`);
 const wht_vat=withheldFromSuppliers(facts,w);
 if(wht_vat?.open)reasons.push(`${wht_vat.open} withholding VAT line(s) are not matched to a purchase yet, so VAT withheld from suppliers may be incomplete.`);
 if(open.length)reasons.push('Some report checks are open.');
 if(now.gross===null||ytd.gross===null)reasons.push('Stock is not counted at the end of the dates, so gross profit, profit and tax are not available.');
 const money=n=>Number(n).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
 const differences=[...vat.filter(v=>cents(v.variance)!==0).map(v=>`VAT ${showMonth(v.month)}: filed return ${money(v.net)}, ledger ${money(v.ledger_net)}, difference ${money(v.variance)}.`),
  ...payroll.flat().filter(r=>cents(r.variance)!==0).map(r=>`${r.label} ${showMonth(r.month)}: filed return ${money(r.amount)}, posted ${money(r.posted)}, difference ${money(r.variance)}.`)];
 if(differences.length)reasons.push('Filed returns differ from the ledger. '+differences.join(' '));
 return {version:CTR_VERSION,client:{name:client.name,pin:client.pin||null,legal_form:client.legal_form||null},firm:firm||'',window:w,
  now,ytd,previous:prev,tax_basis,profit:{now:profitColumn(now,{basis:tax_basis}),previous:prev&&profitColumn(prev,{basis:tax_basis}),ytd:profitColumn(ytd,{basis:tax_basis})},
  vat,payroll,vat_ledger:kes(cents(balance(['21000','21020','10160','10170']))+vat.reduce((n,v)=>n+cents(v.unposted),0)),vat_unposted:vat.some(v=>cents(v.unposted)!==0),unposted_months:unposted,waiting:Number(facts.waiting||0),wht_held:balance(['21606']),...(wht_vat?{wht_vat}:{}),
  uncovered,open_checks:open,provisional:reasons.length>0,provisional_reasons:reasons,differences,
  notes:[...new Set([...now.notes,...ytd.notes.map(n=>now.notes.includes(n)?n:'Year to date: '+n)])]};
}
export const markOf=(m,confirmed)=>[confirmed?'':'DRAFT',m.provisional?'PROVISIONAL':''].filter(Boolean).join(' - ');

// ---- the page ----
const NA='Not available';
const num=v=>v===null||v===undefined?NA:(n=>n<0?`(${Math.abs(n).toLocaleString('en-US')})`:n.toLocaleString('en-US'))(Math.round(Number(v))||0);
const pct=v=>v===null||v===undefined?'n.a.':(v<0?`(${(-v*100).toFixed(1)}%)`:(v*100).toFixed(1)+'%');
const cell=(text,tone='')=>({text,tone});
const row=(label,cells,total=false)=>({label,total,cells:cells.map(c=>typeof c==='object'&&c?c:cell(c??''))});
const tick=(text,ok)=>text?cell(text,ok?'good':'warn'):cell('');

function stockSection(no,title,f){
 const cols=[...CATEGORIES,'Total'].map(c=>f.columns[c]),short=v=>v===null||v===undefined?'n.a.':num(v);
 return {no,title,heads:[...CATEGORIES.map(c=>CATEGORY_HEAD[c]),'Total'],rows:[
  row('Opening stock',cols.map(c=>short(c.opening))),row('Add purchases',cols.map(c=>short(c.purchases))),row('Less sales, at cost',cols.map(c=>short(c.cost))),
  row('Closing stock',cols.map(c=>short(c.closing)),true),row('Sales, excluding VAT',cols.map(c=>short(c.sales))),row('Gross profit',cols.map(c=>short(c.gross)),true),
  row('Gross profit margin',cols.map(c=>c.gross===null||!cents(c.sales)?'n.a.':pct(cents(c.gross)/cents(c.sales))),true)]};
}
// Five number columns everywhere, in the order of the approved page.
export function layout(m){
 const w=m.window,word=PERIOD_WORD[w.basis],P=m.profit,month=showMonth(w.as_of),fyTo=`FY to ${showDate(w.as_of).slice(0,6)} ${w.as_of.slice(2,4)}`;
 const line=(label,key,total)=>row(label,['',num(P.now[key]),P.previous?num(P.previous[key]):'',P.previous&&P.now[key]!==null&&P.previous[key]!==null?num(minus(P.now[key],P.previous[key])):'',num(P.ytd[key])],total);
 const taxLabel={posted:'Less income tax provision',estimate:'Less income tax, estimated at 30%',owners:'Income tax, charged on the owners',none:'Income tax, not worked out'}[m.tax_basis];
 const taxRow=['owners','none'].includes(m.tax_basis)?row(taxLabel,['','n.a.','','','n.a.']):line(taxLabel,'tax');
 const V=m.vat,v=V.at(-1),vs=k=>add(V.map(x=>x[k])),two=(label,k,total)=>row(label,[num(v[k]),num(vs(k)),'','',''],total),held=(label,k,total)=>row(label,[num(m.wht_vat.month[k]),num(m.wht_vat.ytd[k]),'','',''],total);
 const pr=m.payroll,last=pr.at(-1),paySum=(i,k)=>add(pr.map(x=>x[i][k])),all=(list,k)=>add(list.map(x=>x[k]));
 const record=V.map((x,i)=>{const list=pr[i].filter(p=>p.tracked),n=list.length,f=list.filter(p=>p.filed_ok).length,d=list.filter(p=>p.paid_ok).length;
  return row(showMonth(x.month),[tick(x.filed,x.filed_ok),tick(x.paid_text,x.paid_ok),n?tick(`${f} of ${n}`,f===n):'',n?tick(`${d} of ${n}`,d===n):'',num(add([x.balance,...pr[i].map(p=>p.balance)]))]);});
 const full=w.as_of<w.ends_on?` (part, full period ends ${showDate(w.ends_on)})`:'';
 const notes=['Sales at cost are opening stock plus purchases less closing stock. Expenditure is administration, employment, finance and depreciation costs.',
  'VAT and payroll cover whole calendar months. Amounts come from submitted or approved returns, otherwise from posted entries.',
  ...m.uncovered.length?[`Sales are not included for ${m.uncovered.join(', ')}.`]:[],
  ...m.unposted_months.length?[`Sales for ${m.unposted_months.join(', ')} are reviewed but not posted, so profit does not include them.`]:[],
  ...m.waiting?['Some purchase or expense invoices are not posted yet, so costs and input VAT may be incomplete.']:[],
  ...V.some(x=>cents(x.other))?['Net VAT includes reverse charge and adjustments shown on the return.']:[],...m.notes,
  ...m.differences.length?['Filed returns differ from the ledger: '+m.differences.join(' ')]:[],
  'Figures in parentheses are credits, losses or decreases. n.a. means not available or not applicable.'];
 return {title:m.client.name,subtitle:'Tax position report',firm:m.firm,
  facts:[['KRA PIN',m.client.pin||'Not recorded'],['Period covered',`${BASIS_WORD[w.basis]}, ${showDate(w.starts_on)} to ${showDate(w.as_of)}${full}`],['Financial year',`FY ${w.fy_ends_on.slice(0,4)}, ${showDate(w.ytd_starts_on)} to ${showDate(w.fy_ends_on)}`]],
  sections:[stockSection('01',`Stock and gross profit, selected ${word}`,m.now),stockSection('02','Stock and gross profit, year to date',m.ytd),
   {no:'03',title:'Profit and tax',heads:['',`Selected ${word}`,'Previous period','Change','Year to date'],rows:[line('Gross profit','gross'),line('Add other income','other_income'),line('Less total expenditure','expenses'),line('Profit before tax','before_tax',true),taxRow,
    line(m.tax_basis==='owners'?'Net profit':'Net profit after tax','net',true),row('Net profit ratio, on total income',['',pct(P.now.ratio),P.previous?pct(P.previous.ratio):'','',pct(P.ytd.ratio)],true)]},
   {no:'04',title:'VAT',heads:[month,fyTo,'Filed','Paid','Pay by'],rows:[two('Output VAT','output'),two('Less eligible input VAT','input'),two('Less VAT withheld by customers','withheld'),two('Net VAT','net',true),
    row('VAT to pay, after credit brought forward',[num(v.amount),num(vs('amount')),tick(v.filed,v.filed_ok),tick(v.paid_text,v.paid_ok),showDate(v.pay_by)]),two('Less VAT paid','paid'),two('VAT still to pay','balance',true),row(m.vat_unposted?'VAT balance, ledger plus reviewed sales':'VAT balance in the ledger',['',num(m.vat_ledger),'','','']),
    ...m.wht_vat?[held('VAT withheld from suppliers','withheld'),held('Less withheld VAT paid to KRA','remitted'),held('Withheld VAT still to pay','balance',true)]:[]]},
   {no:'05',title:'Payroll',heads:[month,fyTo,'Filed','Paid','Pay by'],rows:[...last.map((x,i)=>row(x.label,[num(x.amount),num(paySum(i,'amount')),tick(x.filed,x.filed_ok),tick(x.paid_text,x.paid_ok),showDate(x.pay_by)])),
    row('Total payroll',[num(all(last,'amount')),num(add(pr.map(x=>all(x,'amount')))),'','',''],true),row('Less payroll paid',[num(all(last,'paid')),num(add(pr.map(x=>all(x,'paid')))),'','','']),row('Payroll still to pay',[num(all(last,'balance')),num(add(pr.map(x=>all(x,'balance')))),'','',''],true)]},
   {no:'06',title:'Filing and payment record',heads:['VAT filed','VAT paid','Payroll filed','Payroll paid','Still to pay'],rows:[...record,
    ...cents(m.wht_held)>0?[row(`Withholding tax held at ${showDate(w.as_of)}`,['','','','',num(m.wht_held)])]:[],
    row('Total still to pay',['','','','',num(add([...V.map(x=>x.balance),...pr.flat().map(x=>x.balance),Math.max(0,m.wht_held),Math.max(0,m.wht_vat?.ytd.balance||0)]))],true)]}],
  notes};
}
