// 2027 tax planning: pure rules for the monthly tax plan of one client. An estimate for planning, never a return: nothing here posts, files, claims or sends anything.
// The year is the client's own financial year. Instalments follow the planner already in Nexus: 25% of the lower of this year's estimate and 110% of last year's tax.
import {graduatedTax} from './suite-rules.mjs';
import {instalmentPlan} from './tax-instalment-rules.mjs';
import {settled} from './prefiling-rules.mjs';
import {annualWarnings} from './etims-week-rules.mjs';
export const PLAN_START='2027-01';
export const LOSS_YEARS=5;                 // Income Tax Act, section 15(4) as changed by the Finance Act 2025: the next five years of income
export const LOSS_RULE_AFTER='2025-06-30'; // the limit is for years that began after this day. For earlier years it is disputed: a Tax Appeals Tribunal ruling of 28 November 2025 kept those losses
export const INTEREST_SHARE=.3;            // interest on loans from non-residents above 30% of EBITDA is not deducted in the year (section 16)
export const SMALL_INDIVIDUAL=40000;       // KRA: an individual pays instalments when more than KES 40,000 is payable for the year
export const FINAL_REGIMES=['TOT','MRI'];
const c=v=>Math.round(Number(v||0)*100),k=v=>Math.round(v)/100,day=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10),pad=n=>String(n).padStart(2,'0');
const kes=v=>'KES '+Number(v||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}),many=(n,one,more=one+'s')=>`${n} ${n===1?one:more}`;
const NAMES=['January','February','March','April','May','June','July','August','September','October','November','December'],mon=m=>`${NAMES[Number(String(m).slice(5,7))-1]} ${String(m).slice(0,4)}`,on=d=>/^\d{4}-/.test(d)?`${Number(String(d).slice(8,10))} ${NAMES[Number(String(d).slice(5,7))-1].slice(0,3)} ${String(d).slice(0,4)}`:d;
export const lastOf=m=>`${m}-${pad(new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5,7)),0)).getUTCDate())}`;
export const monthBefore=m=>{const d=new Date(m+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,7);};
/** The month the page opens on: the last finished month, and never before January 2027. */
export const defaultMonth=today=>{const m=monthBefore(today.slice(0,7));return m<PLAN_START?PLAN_START:m;};
export const yearsLater=(d,n)=>{const [y,m,x]=day(d).split('-').map(Number),last=new Date(Date.UTC(y+n,m,0)).getUTCDate();return `${y+n}-${pad(m)}-${pad(x===new Date(Date.UTC(y,m,0)).getUTCDate()?last:Math.min(x,last))}`;};
/** The day a payroll month's deductions are due: the 9th of the next month. */
export const payrollDue9=m=>{const d=new Date(m+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);return d.toISOString().slice(0,8)+'09';};
/** The latest record of each loss, with the last year it can be used. */
export function lossRows(rows,ends){
 const seen=new Set(),out=[];
 for(const r of [...rows].sort((a,b)=>String(b.prepared_at).localeCompare(String(a.prepared_at)))){const key=day(r.arose_on)+'|'+r.source_of_income;if(seen.has(key))continue;if(r.status!=='Refused')seen.add(key);
  const last=yearsLater(r.arose_on,LOSS_YEARS),old=yearsLater(r.arose_on,-1)<LOSS_RULE_AFTER;
  out.push({...r,arose_on:day(r.arose_on),amount:Number(r.amount),last_year:last,old,expired:!old&&last<ends,expiring:!old&&last===ends,usable:r.status==='Approved'&&Number(r.amount)>0&&(old||last>=ends)});}
 return out.sort((a,b)=>a.arose_on.localeCompare(b.arose_on));
}
/**
 * The estimate of the year. f: {kind,regime,months_done,months_total,profit,input,addback,allowances,losses,rate}. profit is the ledger profit report to the end of the month.
 * The profit is taken before depreciation, because depreciation is not deducted for tax; the allowances of the asset register are deducted instead.
 */
export function estimate(f){
 const i=f.input||{},p=f.profit,lines=[],add=(label,amount,note='')=>{lines.push({label,amount:k(amount),note});return amount;};
 const final=FINAL_REGIMES.includes(f.regime);
 if(final)return {tax:null,lines:[],basis:'final',problem:`${f.regime==='TOT'?'Turnover tax':'Rental income tax'} is the final tax on this income, so there is no estimate and no instalment.`};
 if(!p&&i.annual_profit==null)return {tax:null,lines:[],basis:'none',problem:'No posted ledger covers this year. Post the year, or enter the expected profit under Figures and losses.'};
 const ytd=p?c(p.profit_before_tax)+c(p.depreciation):0,annual=i.annual_profit!=null?c(i.annual_profit):Math.round(ytd/f.months_done*f.months_total);
 let total=add('Profit for the year before depreciation',annual,i.annual_profit!=null?'Entered by staff with a reason.':`Profit of ${many(f.months_done,'month')} (${kes(k(ytd))}) spread over ${f.months_total}. Seasonal clients need an expected profit entered by staff.`);
 if(f.addback)total+=add('Expenses without eTIMS support, added back',c(f.addback),'Recorded so far this year.');
 if(c(i.adjustments))total+=add('Other tax adjustments',c(i.adjustments),i.reason||'');
 const interestYear=p?Math.round(c(p.finance)/f.months_done*f.months_total):0,ebitda=Math.max(0,annual+Math.max(interestYear,c(i.nonresident_interest))),limit=Math.round(ebitda*INTEREST_SHARE),over=i.interest_exempt?0:Math.max(0,c(i.nonresident_interest)-limit);
 if(over)total+=add('Interest on non-resident loans above 30% of EBITDA',over,`The limit is ${kes(k(limit))}. Interest over it can be carried forward for up to three years.`);
 if(f.allowances)total+=add('Capital allowances from the asset register',-c(f.allowances));
 const before=Math.max(0,total),available=(f.losses||[]).filter(l=>l.usable).reduce((n,l)=>n+c(l.amount),0),used=Math.min(before,available);
 if(used)add('Approved losses of earlier years',-used,available>used?`${kes(k(available-used))} is left for later years.`:'');
 const taxable=before-used,out={lines,annual_profit:k(annual),taxable:k(taxable),loss_used:k(used),loss_left:k(available-used),ebitda:k(ebitda),interest_limit:k(limit),interest_over:k(over),basis:i.annual_profit!=null?'entered':'spread'};
 if(f.kind==='Partnership')return {...out,tax:0,partners:true,problem:''};
 if(!['Company','Individual'].includes(f.kind))return {...out,tax:null,problem:'The estimate is made for companies, sole proprietors and partnerships. Confirm the client’s tax type in its tax profile.'};
 if(!f.rate)return {...out,tax:null,problem:f.rate_problem||'No approved income tax rate covers this whole year.'};
 const tax=f.kind==='Company'?Math.round(taxable*Number(f.rate.rate)/100):Math.max(0,c(graduatedTax(k(taxable),f.rate))-c(f.rate.personal_relief));
 return {...out,tax:k(tax),rate:f.kind==='Company'?Number(f.rate.rate):null,problem:''};
}
/** Cost lines up to the end of the month: how much has eTIMS support or an approved ground. by: the suppliers to ask, largest first. */
export function etimsCover(rows,addback,asOf){
 const costs=rows.filter(r=>['Purchases','Expenditure','Non-eTIMS'].includes(r.dataset)&&c(r.normalized?.amount)>0&&day(r.normalized?.date)<=asOf),total=costs.reduce((n,r)=>n+c(r.normalized.amount),0);
 const lines=addback.lines.filter(l=>l.date<=asOf),missing=lines.reduce((n,l)=>n+c(l.amount),0),by=new Map();
 for(const l of lines){const key=l.party||'No supplier name',x=by.get(key)||{party:key,lines:0,amount:0};x.lines++;x.amount+=c(l.amount);by.set(key,x);}
 return {total:k(total),missing:k(missing),percent:total?Math.floor((total-missing)/total*1000)/10:null,lines:lines.length,by:[...by.values()].sort((a,b)=>b.amount-a.amount).map(x=>({...x,amount:k(x.amount)}))};
}
/** Months in a row, counted back from the latest VAT return, that ended with a credit. */
export function creditMonths(returns){let n=0;for(const r of [...returns].sort((a,b)=>b.month.localeCompare(a.month))){if(!(Number(r.carry_forward)>0))break;n++;}return n;}
// These must be complete before a month is called compliant. An estimate, a credit or a loss never makes a month non-compliant.
// An instalment counts when its date has passed unpaid, not while it is only coming up.
export const HARD=['months','etims','payroll'];
/** The plan of one month: {items,estimate,instalments,compliant}. Each item has {key,title,state,text,items}; state is done, todo, warn or none, as on Before filing. */
export function taxPlan(f){
 const s=(key,title,state,text,items=[])=>({key,title,state,text,items}),i=f.input||{},e=estimate(f),months=f.year.months.filter(m=>m.start.slice(0,7)<=f.month),warnings=annualWarnings({...f.year,months,holds_stock:false,assets_waiting:0}),say=(...keys)=>warnings.filter(w=>keys.includes(w.key)).map(w=>w.text);
 const gaps=say('profile','sales','sales_waiting','purchases','payroll','payroll_waiting','bank','mapping'),vatGaps=say('vat','vat_open');
 const pay=f.payments.filter(r=>r.month<=f.month),open=pay.filter(r=>!settled(r)),late=open.filter(r=>payrollDue9(r.month)<f.today),soon=open.filter(r=>payrollDue9(r.month)>=f.today),due=pay.reduce((n,r)=>n+c(r.due),0),paid=pay.reduce((n,r)=>n+Math.min(c(r.due),c(r.paid)),0),plans=pay.filter(r=>r.plan&&r.shortfall>0&&r.state==='Shortfall approved');
 const liable=e.tax!=null&&!e.partners,prior=i.prior_tax!=null?Number(i.prior_tax):f.prior_tax,small=f.kind==='Individual'&&liable&&e.tax<=SMALL_INDIVIDUAL;
 const inst=liable&&!small?instalmentPlan({fy:f.fy,estimate:e.tax,priorTax:prior,payments:f.instalments,today:f.today,agricultural:i.agricultural===true}):null,missed=(inst?.rows||[]).filter(r=>r.state==='late'),next=(inst?.rows||[]).find(r=>r.due_on>=f.today)||null,left=next?Math.round((Date.parse(next.due_on)-Date.parse(f.today))/864e5):null;
 const change=(a,b)=>b?` ${a>=b?'Up':'Down'} ${Math.abs(Math.round((a-b)/Math.abs(b)*1000)/10)}% on the same months of last year (${kes(b)}).`:'',cover=f.cover,credit=f.credits,vat=f.vat,unusedLosses=f.losses.filter(l=>l.status==='Waiting'),n=creditMonths(vat.returns);
 const items=[
  s('months','Months recorded',gaps.length?'todo':'done',gaps.length?'Some records of this year are missing or not approved.':`Every month to ${mon(f.month)} is recorded, or declared as no transactions.`,gaps),
  s('profit','Profit to date',f.profit?'done':'none',f.profit?`${kes(f.profit.profit_before_tax)} before tax, from posted entries.${f.prior_profit?change(f.profit.profit_before_tax,f.prior_profit.profit_before_tax):' Last year is not posted in Nexus, so there is no comparison.'}`:'No posted ledger covers this year yet.',f.profit&&f.stock_open?['The stock is not counted each month, so the profit can change after the year-end count.']:[]),
  s('tax','Income tax for the year',e.tax==null?(e.basis==='final'?'none':'todo'):'done',e.problem||(e.partners?`The partnership’s estimated taxable profit is ${kes(e.taxable)}. Each partner pays the tax on their share.`:`About ${kes(e.tax)} on a taxable profit of ${kes(e.taxable)}${e.rate!=null?`, at ${e.rate}%`:''}. This is an estimate, not a return.`),e.basis==='spread'&&e.tax!=null?[...(f.months_done<3?['Fewer than three months are posted, so the estimate is rough. Enter the expected profit if you know it.']:[]),...(f.posted_to&&f.posted_to<f.month?[`The ledger is posted only to ${mon(f.posted_to)}, so the estimate uses those months.`]:[])]:[]),
  s('instalments','Instalment tax',!liable||small?'none':inst.problem||missed.length?'todo':next&&next.shortfall>0?(left<=30?'todo':'warn'):'done',
   e.partners?'A partnership pays no instalments. Plan them for each partner.':!liable?'Worked out once there is an estimate.':small?`An individual pays instalments when more than ${kes(SMALL_INDIVIDUAL)} is payable for the year.`:inst.problem||(missed.length?`${kes(missed.at(-1).shortfall)} is late since ${on(missed[0].due_on)}. Interest runs on late instalments.`:next?next.shortfall>0?`Pay ${kes(next.shortfall)} by ${on(next.due_on)}.`:`Nothing to pay by ${on(next.due_on)}.`:'All instalments of the year are paid.'),
   inst&&!inst.problem?[...(missed.length&&next&&next.shortfall>missed.at(-1).shortfall?[`With the next instalment, ${kes(next.shortfall)} is needed by ${on(next.due_on)}.`]:[]),`Based on ${inst.basis==='estimate'?'this year’s estimate':'110% of last year’s tax'}: ${kes(inst.base)}. Paid so far: ${kes(inst.paid_in_year)}.`,...(prior==null?['Last year’s tax is not in Nexus. If it is lower, enter it below, and the instalments can be lower.']:[])]:[]),
  s('etims','Expenses with eTIMS support',cover.missing?'todo':cover.percent===null?'none':f.unchecked.length?'warn':'done',cover.percent===null?'No expenses are recorded yet.':`${cover.percent}% of the expenses have eTIMS support or an approved ground.${cover.missing?` ${kes(cover.missing)} on ${many(cover.lines,'line')} has none and is not deducted${e.rate!=null?`. That is about ${kes(k(c(cover.missing)*e.rate/100))} of extra tax`:''}.`:''}`,[...(f.unchecked.length?[`Not compared with the client’s eTIMS export yet: ${f.unchecked.map(mon).join(', ')}.`]:[]),...(cover.by.length?[`Ask ${cover.by.slice(0,5).map(x=>`${x.party} (${kes(x.amount)})`).join(', ')}${cover.by.length>5?` and ${many(cover.by.length-5,'more supplier')}`:''} for eTIMS invoices.`]:[])]),
  s('payroll','Payroll deductions paid',late.length?'todo':soon.length||plans.length?'warn':pay.length?'done':'none',!pay.length?'No confirmed payroll in this year yet.':`${due?Math.floor(paid/due*1000)/10:100}% paid: ${kes(k(paid))} of ${kes(k(due))}.${late.length?` ${many(late.length,'deduction')} past the 9th ${late.length===1?'has':'have'} no payment or no approved plan.`:''}`,[...late.slice(0,12).map(r=>`${mon(r.month)} ${r.label}: ${r.state.toLowerCase()}, ${kes(r.shortfall)} owed.`),...plans.map(r=>`${mon(r.month)} ${r.label}: ${kes(r.shortfall)} left under the payment plan. Next date ${r.plan.lines.find(l=>day(l.due_on)>=f.today)?.due_on?on(r.plan.lines.find(l=>day(l.due_on)>=f.today).due_on):'passed'}.`)]),
  s('vat','VAT position',!vat.registered?'none':vatGaps.length||n>2?'warn':'done',!vat.registered?'VAT is not on the client’s verified tax profile.':vat.balance>0?`${kes(vat.balance)} of VAT is owed in the ledger.`:vat.balance<0?`${kes(-vat.balance)} of VAT credit is in the ledger.`:'The VAT accounts are at zero.',[...(n>2?[`The last ${n} VAT returns ended with a credit. Check whether the client can apply for a refund.`]:[]),...vatGaps]),
  s('credits','Withholding tax credits',credit.waiting?'todo':credit.ready?'warn':'none',credit.ready?`${kes(credit.ready)} agrees with iTax and is not used yet.`:credit.waiting?'No credit agrees with iTax yet.':'No unused income tax credit is recorded.',credit.waiting?[`${kes(credit.waiting)} is not agreed with iTax, so it is not counted.`]:[]),
  s('allowances','Capital allowances',f.assets.issues||f.assets.not_in_register?'todo':f.assets.count?'done':'none',f.assets.count?`${kes(f.allowances)} of allowances for the year, from ${many(f.assets.count,'asset')}. Bought this year: ${kes(f.assets.additions)}.`:'No approved asset is in the register.',[...(f.assets.not_in_register?[`${many(f.assets.not_in_register,'purchase')} of assets ${f.assets.not_in_register===1?'is':'are'} not in the asset register, so no allowance is counted.`]:[]),...(f.assets.issues?[`${many(f.assets.issues,'point')} to correct in the asset register.`]:[])]),
  s('losses','Losses of earlier years',unusedLosses.length?'todo':f.losses.some(l=>l.expiring||l.old&&l.usable)?'warn':f.losses.length?'done':'none',f.losses.length?`${kes(e.loss_used||0)} is used in the estimate.`:'No loss is recorded.',[...(unusedLosses.length?[`${many(unusedLosses.length,'loss','losses')} ${unusedLosses.length===1?'waits':'wait'} for a different Manager or Partner and ${unusedLosses.length===1?'is':'are'} not counted yet.`]:[]),...f.losses.filter(l=>l.expiring&&l.usable).map(l=>`The loss of the year to ${on(l.arose_on)} can be used for the last time this year.`),...f.losses.filter(l=>l.expired).map(l=>`The loss of the year to ${on(l.arose_on)} can no longer be used.`),...(f.losses.some(l=>l.old&&l.usable)?['The five-year limit is disputed for losses of years that began before July 2025. A Tax Lead confirms them.']:[])]),
  s('interest','Interest on loans from non-residents',e.interest_over?'warn':'none',!c(i.nonresident_interest)?'None is recorded. Only these loans fall under the 30% limit.':i.interest_exempt?'Recorded as outside the limit. Keep the reason on file.':e.interest_over?`${kes(e.interest_over)} is over 30% of EBITDA and is not deducted this year.`:`${kes(i.nonresident_interest)} is inside the limit of ${kes(e.interest_limit)}.`),
  s('related','Dealings with related non-residents',c(i.related_party)?'warn':'none',c(i.related_party)?`${kes(i.related_party)} is recorded. Keep transfer pricing documents ready for KRA.`:'None is recorded.')
 ];
 return {items,estimate:e,instalments:inst,next_instalment:next,missed:missed.at(-1)||null,compliant:!f.running&&!missed.length&&HARD.every(key=>items.find(x=>x.key===key).state!=='todo'),open:items.filter(x=>x.state==='todo').length};
}
/** A plain message for the client. Staff read it, change it and send it themselves. */
export function clientMessage(f,plan,client){
 const get=key=>plan.items.find(x=>x.key===key),parts=[],inst=plan.missed||(plan.next_instalment?.shortfall>0?plan.next_instalment:null);
 if(inst)parts.push(plan.missed?`Instalment tax: ${kes(inst.shortfall)} was due by ${on(inst.due_on)}. Please pay it now, because interest runs on late payment.`:`Instalment tax: please pay ${kes(inst.shortfall)} by ${on(inst.due_on)}.`);
 if(f.cover.missing)parts.push(`Expenses without eTIMS invoices: ${kes(f.cover.missing)}. They are not deducted for tax. Please ask these suppliers for eTIMS invoices: ${f.cover.by.slice(0,10).map(x=>x.party).join(', ')}.`);
 const late=f.payments.filter(r=>r.month<=f.month&&!settled(r)&&payrollDue9(r.month)<f.today);
 if(late.length)parts.push(`Payroll deductions: we have no full payment on record for ${late.slice(0,15).map(r=>`${r.label} ${mon(r.month)}`).join(', ')}. Please send us the payment slips, or pay what is owed.`);
 if(get('months').state==='todo')parts.push('Records: some months are not complete. Please send us the missing sales, purchase, payroll and bank records.');
 return `Dear ${client},\n\nThis is your tax position for ${mon(f.month)}, year ending ${on(f.fy.ends_on)}.\n\n${plan.estimate.tax!=null&&!plan.estimate.partners?`Estimated income tax for the year: ${kes(plan.estimate.tax)}. This is an estimate and it will change as the year goes on.\n\n`:''}${parts.length?parts.map(p=>'- '+p).join('\n'):'Nothing is needed from you this month.'}\n\nPlease call us if anything is not clear.`;
}
