// Instalment tax planner (Tax & Returns working area, step 8, 17 Dec 2026). Pure rules, no database and no clock.
// Each instalment is 25% of the lower of this year's estimated tax and 110% of last year's tax, due by the 20th day of the 4th,
// 6th, 9th and 12th months of the CLIENT'S OWN financial year. Payments are the posted debits to the instalment tax account (10140)
// in the year. The planner only shows what is due and what is short; it posts nothing.
const pad=n=>String(n).padStart(2,'0');
const cents=v=>Math.round((Number(v)||0)*100),kes=c=>Math.round(c)/100;
const iso=v=>v?String(v instanceof Date?v.toISOString():v).slice(0,10):null;
export const INSTALMENT_MONTHS=Object.freeze([4,6,9,12]);

// The 20th of the nth month of the financial year that starts on fyStart (month 1 is the month the year starts in).
export function instalmentDate(fyStart,n){
 let [y,m]=fyStart.slice(0,7).split('-').map(Number);m+=n-1;while(m>12){m-=12;y+=1;}
 return `${y}-${pad(m)}-20`;
}

export function instalmentBase({estimate,priorTax}){
 const e=estimate===''||estimate==null||isNaN(Number(estimate))?null:Math.max(0,Number(estimate));
 const p=priorTax===''||priorTax==null||isNaN(Number(priorTax))?null:Math.max(0,Number(priorTax));
 const prior110=p===null?null:kes(Math.round(cents(p)*1.1));
 if(e===null&&prior110===null)return {base:null,basis:'none',estimate:null,prior_110:null};
 if(e===null)return {base:prior110,basis:'prior_110',estimate:null,prior_110:prior110};
 if(prior110===null)return {base:e,basis:'estimate',estimate:e,prior_110:null};
 return e<=prior110?{base:e,basis:'estimate',estimate:e,prior_110:prior110}:{base:prior110,basis:'prior_110',estimate:e,prior_110:prior110};
}

// payments: [{date, amount}] posted to the instalment tax account in the year.
export function instalmentPlan({fy,estimate,priorTax,payments=[],today,agricultural=false}){
 const b=instalmentBase({estimate,priorTax});
 if(b.base===null)return {...b,rows:[],problem:'Enter this year’s estimated tax, or file last year’s income tax return in the ERP, to plan the instalments.'};
 const each=Math.round(cents(b.base)/4),list=[...payments].map(p=>({date:iso(p.date),c:cents(p.amount)})).sort((x,y)=>x.date.localeCompare(y.date));
 // A farming company pays 75% by the 20th of month 9 and 25% by the 20th of month 12 (Income Tax Act, section 12).
 const parts=agricultural?[[9,Math.round(cents(b.base)*.75)],[12,cents(b.base)]]:INSTALMENT_MONTHS.map((m,i)=>[m,i===3?cents(b.base):each*(i+1)]);
 const rows=parts.map(([month,cum],i)=>{
  const due_on=instalmentDate(fy.starts_on,month),required=cum-(i?parts[i-1][1]:0);
  const paid=list.filter(p=>p.date<=due_on).reduce((n,p)=>n+p.c,0),short=Math.max(0,cum-paid);
  const state=short===0?'covered':today&&due_on<iso(today)?'late':today&&due_on===iso(today)?'due_today':'to_pay';
  return {no:i+1,month,due_on,required:kes(required),cumulative_required:kes(cum),paid_to_date:kes(paid),shortfall:kes(short),state};
 });
 const paidYear=kes(list.reduce((n,p)=>n+p.c,0));
 return {...b,per_instalment:agricultural?null:kes(each),rows,paid_in_year:paidYear,
  note:agricultural?`A farming company pays 75% by the 20th of month 9 and 25% by the 20th of month 12 of the year ${fy.starts_on} to ${fy.ends_on}.`:`Instalments are 25% of the lower of this year’s estimate and 110% of last year’s tax, due on the 20th of months 4, 6, 9 and 12 of the year ${fy.starts_on} to ${fy.ends_on}. Late instalments attract interest; the balance of tax is due with the return.`};
}
export const INSTALMENT_STATES=Object.freeze({covered:'Covered',to_pay:'To pay',due_today:'Due today',late:'Late'});
