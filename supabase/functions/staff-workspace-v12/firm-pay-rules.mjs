// The firm's own payroll and consultant fees (30 Dec 2026). Pure rules: no database and no clock. The statutory figures come from the same
// calculation as client payroll (payrollFromRules) and the approved rules of the month; nothing here holds a tax rate of its own.
import {payrollFromRules} from './tax-registry.mjs';
import {smallBenefit} from './p9-rules.mjs';
import {HOUSING_TYPES,joinPayroll,identifierIssues} from './statutory-file-rules.mjs';
import {payrollTotals,journalPlan} from './payroll-journal-rules.mjs';
export const PERMISSIONS=['View','Records','Prepare','Check','Approve','Journal','Payment'];
export const PERMISSION_HELP={View:'See every payroll page and change nothing. For a Partner',Records:'Keep employees, consultants, contracts and proposed pay',Prepare:'Prepare the month, statutory files, P9 cards and fee claims',Check:'Check independently what another person prepared',Approve:'Approve records, pay, payrolls, P9 cards and fees',Journal:'See totals and record the posting in the books',Payment:'Record payments and attach the proof'};
// What each answer says about the engagement. One answer that points to employment is enough to refer it to the Tax Lead.
export const CLASSIFICATION=[
 ['own_control','Decides how and when the work is done','Yes'],['other_clients','Is free to work for other clients','Yes'],['own_tools','Uses own tools and bears own costs','Yes'],
 ['substitute','May send another qualified person','Yes'],['fixed_pay','Is paid the same amount every month whatever is delivered','No'],['staff_benefits','Has leave, medical cover or other staff benefits from us','No']
];
export const WHT_TREATMENTS=['Withhold','Treaty rate','Exempt','Below the threshold'];
const cents=v=>Math.round(Number(v||0)*100),shillings=c=>c/100,clean=v=>String(v??'').replace(/\s+/g,' ').trim();
const day=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const number=v=>{if(v===''||v==null)return 0;const n=Number(String(v).replace(/,/g,''));return Number.isFinite(n)&&Math.abs(n)<1e10?Math.round(n*100)/100:NaN;};
export const monthEnd=ym=>new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7)),0)).toISOString().slice(0,10);
// The ninth of the following month, for PAYE, housing levy, NITA, NSSF and SHIF.
export const statutoryDue=ym=>new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7)),9)).toISOString().slice(0,10);
// Withholding tax: five working days after the payment. Weekends and the public holidays kept in Nexus do not count.
export function addWorkingDays(from,n,holidays=[]){
 const off=new Set(holidays.map(day)),d=new Date(day(from)+'T00:00:00Z');
 while(n>0){d.setUTCDate(d.getUTCDate()+1);const w=d.getUTCDay();if(w!==0&&w!==6&&!off.has(d.toISOString().slice(0,10)))n--;}
 return d.toISOString().slice(0,10);
}
export function classify(answers={}){
 const against=[],missing=[];
 for(const [k,label,good] of CLASSIFICATION){const v=answers[k];if(!['Yes','No'].includes(v))missing.push(label);else if(v!==good)against.push(label);}
 return {result:against.length||missing.length?'Refer to the Tax Lead':'Independent',against,missing};
}
export function items(list,what){
 if(list==null)return [];if(!Array.isArray(list)||list.length>12)return {error:`Add at most 12 ${what}.`};
 const out=[];for(const x of list){const name=clean(x?.name).slice(0,80),amount=number(x?.amount);if(!name&&!amount)continue;if(name.length<3||!(amount>0))return {error:`Each of the ${what} needs a name and an amount above zero.`};out.push({name,amount});}
 return out;
}
export function personIssues(x){
 const out=identifierIssues({...x,p10_employee_type:''});
 if(!clean(x.surname)||!clean(x.other_names))out.push('Enter the surname and the other names.');
 if(!/^[A-Z]\d{9}[A-Z]$/.test(clean(x.kra_pin)))out.push('Enter a valid KRA PIN.');
 if(x.disability&&!clean(x.exemption_certificate))out.push('Enter the exemption certificate number, or leave the disability box empty.');
 return out;
}
export function rateIssues(x){
 const out=[],v={};
 for(const k of ['basic','taxable_benefits','quarters','other_pension','mortgage_interest','postretirement_medical','insurance_premium']){v[k]=number(x[k]);if(!(v[k]>=0))out.push(`${k.replaceAll('_',' ')} must be a number, not below zero.`);}
 if(!(v.basic>0))out.push('Basic pay must be above zero.');
 const a=items(x.allowances,'allowances');if(a.error)out.push(a.error);v.allowances=a.error?[]:a;
 v.quarters_type=v.quarters>0?clean(x.quarters_type):null;
 if(v.quarters>v.taxable_benefits)out.push('The value of quarters is part of the taxable benefits, so it cannot be more than them.');
 if(v.quarters>0&&!HOUSING_TYPES.includes(v.quarters_type))out.push('Choose the type of housing.');
 return {issues:out,values:v};
}
// The pay in force is the latest approved amount that starts on or before the month.
export const rateFor=(rates,personId,ym)=>(rates||[]).filter(r=>r.person_id===personId&&r.status==='Approved'&&day(r.effective_from)<=ym+'-01').sort((a,b)=>day(b.effective_from).localeCompare(day(a.effective_from)))[0]||null;
export const onPayroll=(p,ym)=>day(p.started_on)<=monthEnd(ym)&&(!p.left_on||day(p.left_on)>=ym+'-01');

// What approved time, leave and attendance say about one person in the month. Each is a question for the preparer: no amount is worked out and no pay changes.
export function timePoints(t){
 const out=[],n=k=>Number(t[k])||0,h=k=>`${n(k).toFixed(2)} hours`,many=(k,one,more)=>`${n(k)} ${n(k)===1?one:more}`;
 if(n('unpaid_days'))out.push(`${many('unpaid_days','working day','working days')} of approved unpaid leave. Pay is never reduced automatically: take off the amount, or explain.`);
 if(n('overtime'))out.push(`${h('overtime')} of approved overtime on ${many('overtime_days','day','days')}. Add the amount under one-off earnings, or explain.`);
 if(n('time_off'))out.push(`${h('time_off')} of approved overtime to take as time off. Nothing to pay.`);
 if(n('overtime_waiting'))out.push(`${many('overtime_waiting','overtime request waits','overtime requests wait')} for a decision.`);
 if(n('overtime_late'))out.push(`${h('overtime_late')} of overtime of an earlier month were approved after that month’s payroll.`);
 if(n('overtime_undone'))out.push(`${h('overtime_undone')} of overtime of an earlier month were cancelled after that month’s payroll.`);
 if(n('weeks_open'))out.push(`${many('weeks_open','weekly timesheet is','weekly timesheets are')} not approved${n('weeks_reopened')?`, ${n('weeks_reopened')} of them reopened after approval`:''}.`);
 if(n('days_to_settle'))out.push(`${many('days_to_settle','attendance day waits','attendance days wait')} for a correction or a decision.`);
 if(n('days_missing'))out.push(`${many('days_missing','working day has','working days have')} no attendance and no leave. This is not a reason to reduce pay: ask the Manager first.`);
 return out;
}
// The month: one line for each person, what stops it, and what the checker must look at.
// inputs: {[person_id]:{earnings:[{name,amount}],deductions:[{name,amount}],unpaid,unpaid_reason,note}}. before: the lines of the last approved month.
export function buildRun({month,people=[],rates=[],inputs={},rules,missingRules=[],leave=[],time=[],before=null}){
 const issues=[...missingRules],warnings=[],lines=[],start=month+'-01',end=monthEnd(month),old=new Map((before||[]).map(l=>[l.person_id,l]));
 const active=people.filter(p=>onPayroll(p,month)).sort((a,b)=>(a.surname+a.other_names).localeCompare(b.surname+b.other_names));
 if(!active.length)issues.push('Nobody is on the payroll in this month.');
 let row=0;
 for(const p of active){
  const name=`${clean(p.surname)}, ${clean(p.other_names)}`,x=inputs[p.person_id]||{},rate=rateFor(rates,p.person_id,month),bad=m=>issues.push(`${name}: ${m}`),look=m=>warnings.push(`${name}: ${m}`);row++;
  if(p.state!=='Approved')bad('the employee record waits for approval.');
  if(!rate){bad('no approved pay starts on or before this month.');continue;}
  const earnings=items(x.earnings,'one-off earnings'),deductions=items(x.deductions,'deductions'),unpaid=number(x.unpaid);
  if(earnings.error){bad(earnings.error);continue;}if(deductions.error){bad(deductions.error);continue;}
  if(!(unpaid>=0)){bad('the pay taken off must be a number, not below zero.');continue;}
  if(unpaid>0&&clean(x.unpaid_reason).length<5)bad('say why pay is taken off.');
  const allowances=(rate.allowances||[]).map(a=>({name:a.name,amount:Number(a.amount)})),full=cents(rate.basic)+allowances.reduce((s,a)=>s+cents(a.amount),0),gross=full+earnings.reduce((s,a)=>s+cents(a.amount),0)-cents(unpaid);
  if(!(gross>0)){bad('gross pay must be above zero.');continue;}
  const joined=day(p.started_on)>start,left=p.left_on&&day(p.left_on)<end;
  if((joined||left)&&!unpaid)look(`${joined?'started on '+day(p.started_on):'left on '+day(p.left_on)} and is paid for the whole month. Pay is never reduced automatically: take off the days not worked, or explain.`);
  for(const l of leave.filter(l=>l.staff_id&&l.staff_id===p.staff_id&&l.leave_type!=='Unpaid'))look(`${l.leave_type} leave from ${day(l.starts_on)} to ${day(l.ends_on)}.`);
  const t=p.staff_id&&time.find(t=>t.staff_id===p.staff_id);if(t)for(const m of timePoints(t))look(m);
  if(missingRules.length)continue;
  const reliefs=[rate.other_pension,rate.mortgage_interest,rate.postretirement_medical,rate.insurance_premium].some(v=>Number(v)>0);
  const employee={source_row:row,name:`${clean(p.other_names)} ${clean(p.surname)}`,pin:p.kra_pin,employee_id:p.national_id,employment_type:p.employment_type==='Permanent'?'Permanent':'Contract',resident:p.resident===true,gross:shillings(gross),taxable_benefits:Number(rate.taxable_benefits),
   ...(Number(rate.quarters)?{quarters:Number(rate.quarters),quarters_type:rate.quarters_type}:{}),other_pension:Number(rate.other_pension),mortgage_interest:Number(rate.mortgage_interest),postretirement_medical:Number(rate.postretirement_medical),insurance_premium:Number(rate.insurance_premium),evidence_reference:reliefs?rate.evidence_reference:''};
  let c;try{c=payrollFromRules({employees:[employee]},rules).employees[0];}catch(e){bad(e.message);continue;}
  // The pension contribution is taken from pay, so it is an itemised deduction like the others.
  const taken=[...(Number(rate.other_pension)?[{name:'Pension contribution',amount:Number(rate.other_pension)}]:[]),...deductions],other=taken.reduce((s,d)=>s+cents(d.amount),0),net=gross-cents(c.paye)-cents(c.employee_nssf)-cents(c.shif)-cents(c.employee_ahl)-other;
  if(net<0){bad('the deductions are more than the pay.');continue;}
  if(net*3<gross)look('takes home less than one third of the pay. The Employment Act limits deductions to two thirds.');
  if(smallBenefit(month,rate.taxable_benefits,rate.quarters))look('has taxed non-cash benefits of KES 5,000 or less. Benefits up to that amount are normally not taxed: check whether they belong in the taxable pay.');
  if(p.disability)look('has a disability exemption certificate. The exemption is not applied automatically: ask the Tax Lead.');
  const calculated={...c,source_row:row,other_deductions:shillings(other),net_pay:shillings(net)},was=old.get(p.person_id);
  if(before&&!was)look('is new on this payroll.');else if(was&&cents(was.calculated.gross)!==gross)look(`gross pay was ${shillings(cents(was.calculated.gross)).toFixed(2)} last time and is ${shillings(gross).toFixed(2)} now.`);
  lines.push({person_id:p.person_id,staff_id:p.staff_id||null,name,net:shillings(net),employee,calculated,slip:{name:employee.name,payroll_number:p.payroll_number,job_title:p.job_title||'',kra_pin:p.kra_pin,nssf_number:p.nssf_number||'',sha_number:p.sha_number||'',
   earnings:[{name:'Basic pay',amount:Number(rate.basic)},...allowances,...earnings,...(unpaid?[{name:`Pay taken off: ${clean(x.unpaid_reason)}`,amount:-unpaid}]:[])],gross:shillings(gross),benefits:Number(rate.taxable_benefits),taxable:c.taxable,relief:shillings(cents(c.personal_relief)+cents(c.insurance_relief)),
   deductions:[{name:'PAYE',amount:c.paye},{name:'NSSF',amount:c.employee_nssf},{name:'SHIF',amount:c.shif},{name:'Affordable housing levy',amount:c.employee_ahl},...taken].filter(d=>d.amount),net:shillings(net),
   employer:[{name:'NSSF',amount:c.employer_nssf},{name:'Affordable housing levy',amount:c.employer_ahl},{name:'NITA levy',amount:c.nita}],paid_to:p.pay_method==='Bank'?`${p.pay_bank}, account ending ${String(p.pay_account).slice(-4)}`:`M-Pesa number ending ${String(p.pay_account).slice(-3)}`}});
 }
 if(before)for(const l of before)if(!active.some(p=>p.person_id===l.person_id))warnings.push(`${l.slip.name}: was on the last payroll and is not on this one.`);
 const t=payrollTotals(lines.map(l=>l.calculated)),totals=Object.fromEntries(Object.entries(t).map(([k,v])=>[k,k==='employees'?v:shillings(v)]));
 const journal=journalPlan(t).map(([code,side,c,description])=>({code,side,amount:shillings(c),description})),side=s=>journal.filter(j=>j.side===s).reduce((n,j)=>n+cents(j.amount),0);
 if(lines.length&&side('Debit')!==side('Credit'))issues.push('The journal does not balance. Nothing was saved.');
 return {month,issues,warnings,lines,totals,journal,ready:!issues.length&&lines.length>0,obligations:[['PAYE',t.paye],['Housing levy',t.employee_ahl+t.employer_ahl],['NITA',t.nita],['NSSF',t.employee_nssf+t.employer_nssf],['SHIF',t.shif]].map(([kind,c])=>({kind,amount:shillings(c),due_on:statutoryDue(month)}))};
}
// The people of a run in the shape the statutory file rules read.
export const joinedRun=(lines,people)=>joinPayroll({employees:lines.map(l=>l.employee),calculated:lines.map(l=>l.calculated),people:people.map(p=>({...p,p10_employee_type:'Primary Employee'}))});

// A fee: what is withheld and what is paid. The tax base is the fee without VAT, unless an exempt part is taken out with a reason.
export function feeFigures(x,rate){
 const issues=[],fee=number(x.fee),vat=number(x.vat),adjustment=number(x.adjustment),treatment=WHT_TREATMENTS.includes(x.wht_treatment)?x.wht_treatment:'',base=x.wht_base===''||x.wht_base==null?fee:number(x.wht_base);
 if(!(fee>0))issues.push('Enter the fee before VAT.');if(!(vat>=0)||!(adjustment>=0))issues.push('VAT and the other deduction must be numbers, not below zero.');
 if(!treatment)issues.push('Choose how withholding tax applies.');if(!(base>=0)||base>fee)issues.push('The amount subject to withholding tax cannot be more than the fee.');
 if(treatment&&treatment!=='Withhold'&&clean(x.wht_basis).length<10)issues.push('Give the basis for that treatment: the certificate, treaty article or monthly total (at least 10 characters).');
 if(base<fee&&clean(x.wht_basis).length<10)issues.push('Say why part of the fee is not subject to withholding tax (at least 10 characters).');
 if(adjustment>0&&clean(x.adjustment_reason).length<5)issues.push('Say what the other deduction is.');
 const pct=treatment==='Withhold'?Number(rate?.parameters?.rate):treatment==='Treaty rate'?number(x.treaty_rate):0;
 if(treatment==='Withhold'&&!rate)issues.push('Choose the approved withholding tax category.');
 if(treatment==='Treaty rate'&&(!(pct>0)||!rate||pct>=Number(rate.parameters.rate)))issues.push('A treaty rate is above zero and below the normal rate of the category.');
 if(issues.length)return {issues};
 const wht=Math.round(cents(base)*pct/100),net=cents(fee)+cents(vat)-wht-cents(adjustment);if(net<0)issues.push('The deductions are more than the fee.');
 return {issues,fee,vat,adjustment,wht_treatment:treatment,wht_base:base,wht_rate:pct,wht:shillings(wht),net:shillings(net),
  journal:[['Debit','Consultancy fees',cents(fee)],['Debit','VAT on the invoice (claim or expense, as the Tax Lead decides)',cents(vat)],['Credit','Withholding tax payable',wht],['Credit','Other deduction',cents(adjustment)],['Credit','Payable to the consultant',net]].filter(j=>j[2]).map(([side,description,c])=>({side,description,amount:shillings(c)}))};
}
