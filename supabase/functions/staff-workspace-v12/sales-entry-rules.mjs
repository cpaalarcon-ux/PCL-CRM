import {salesVatIssue} from './import-profiles.mjs';
// Typed sales. The staff key in the sales of the month to a date. The page starts from the last figure, which is already net of credit notes, and keeps what was
// added, what was credited, which certificates were counted and what informed the figure. Pure rules: no records are read here.
export const CATEGORIES=['16%','8%','0%','Exempt'];
export const BASIS=['eTIMS sales report','Z report or POS','VAT withholding certificate','Income tax withholding certificate','Bank or M-Pesa deposits','Client’s written statement','Other'];
export const NOTE_MIN=15;
const RATE={'16%':16,'8%':8,'0%':0,Exempt:0};
const cents=v=>Math.round((Number(v)||0)*100),day=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
export const monthEnd=ym=>new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7)),0)).toISOString().slice(0,10);
export const weeksOf=ym=>[1,2,3,4].map(n=>({week_no:n,starts_on:`${ym}-${String(n*7-6).padStart(2,'0')}`,ends_on:`${ym}-${String(n*7).padStart(2,'0')}`}));
// An amount as typed: commas allowed, blank means nothing was typed.
export function amount(v){const s=String(v??'').replace(/[,\s]/g,'');if(!s)return null;const n=Number(s);return Number.isFinite(n)&&Math.abs(n)<=1e12?Math.round(n*100)/100:NaN;}
// The last figure: the reviewed summaries of the month added together. They never overlap, because a later one replaces the ones it covers.
export function lastFigure(imports,ym){
 const mine=imports.filter(i=>i.status==='Confirmed'),rows=Object.fromEntries(CATEGORIES.map(c=>[c,{net:0,vat:0,credit_net:0,credit_vat:0}]));
 for(const i of mine)for(const g of i.payload.groups||[])if((g.month||day(i.starts_on).slice(0,7))===ym&&rows[g.vat_category])for(const k of ['net','vat','credit_net','credit_vat'])rows[g.vat_category][k]+=cents(g[k]);
 const latest=[...mine].sort((a,b)=>day(b.ends_on).localeCompare(day(a.ends_on)))[0]||null;
 return {rows:Object.fromEntries(CATEGORIES.map(c=>[c,Object.fromEntries(Object.entries(rows[c]).map(([k,v])=>[k,v/100]))])),as_of:latest?day(latest.ends_on):null,import_ids:mine.map(i=>i.import_id).sort(),
  certificates:[...new Set(mine.flatMap(i=>(i.payload.certificates||[]).map(x=>x.line_id)))]};
}
// Which kind of coverage a figure from the first day of the month to this date is.
export const coverageOf=(ym,end,today)=>end!==monthEnd(ym)?'MONTH_TO_DATE':today.slice(0,7)===ym?'MONTH_FINAL':'HISTORICAL';
// given: {category:{added,credits,determined,vat}} as typed; certificates: the ticked lines [{line_id,net,vat_category,...}]; before: the lines counted in the last figure.
export function buildEntry({month,last,given,certificates=[],before=[]}){
 const issues=[],groups=[],lines=[];
 for(const c of CATEGORIES){
  const g=given?.[c]||{},l=last.rows[c],[added,credits,typed,typedVat]=[g.added,g.credits,g.determined,g.vat].map(amount);
  if([added,credits,typed,typedVat].some(Number.isNaN)){issues.push(`${c}: enter the amounts as numbers.`);continue;}
  if(added<0||credits<0){issues.push(`${c}: enter sales added and credit notes as amounts of zero or more.`);continue;}
  const sum=list=>list.filter(x=>x.vat_category===c).reduce((n,x)=>n+cents(x.net),0),fromCertificates=sum(certificates)-sum(before),worked=cents(l.net)+cents(added)+fromCertificates-cents(credits),net=typed===null?worked:cents(typed);
  if(net<0){issues.push(`${c}: the sales to date cannot be below zero.`);continue;}
  // VAT moves with the sales, so the cents of the last figure stay. Where that no longer agrees with the rate, it is worked out from the whole figure.
  const moved=(cents(l.vat)+Math.round((net-cents(l.net))*RATE[c]/100))/100,whole=Math.round(net*RATE[c]/100)/100,vat=typedVat===null?(salesVatIssue(net/100,moved,c)?whole:moved):typedVat,wrong=salesVatIssue(net/100,vat,c);
  if(wrong){issues.push(`${c}: ${wrong}`);continue;}
  const creditVat=Math.round(cents(credits)*RATE[c]/100);
  groups.push({month,vat_category:c,net:net/100,vat,gross:Math.round(net+cents(vat))/100,credit_net:(cents(l.credit_net)+cents(credits))/100,credit_vat:(cents(l.credit_vat)+creditVat)/100,file_credit_net:0,file_credit_vat:0,generic_credits:0,source_rows:1});
  lines.push({vat_category:c,last:l.net,added:added||0,certificates:fromCertificates/100,credits:credits||0,other:(net-worked)/100,determined:net/100,vat:typedVat});
 }
 return {issues,groups,lines};
}
