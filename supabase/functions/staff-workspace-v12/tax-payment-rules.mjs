// Tax payments linked to returns (Tax & Returns working area, step 3, 17 Dec 2026). Pure rules.
// A tax payment is a bank statement line mapped to a tax account and already posted through the bank close. Linking it to a return
// records which return it pays (with the KRA PRN); it never posts anything, so a payment is never counted twice in the ledger.
// The reconciliation compares each return's amount due with the payments linked to it. There is no comparison with KRA pre-filled data.

// Tax accounts a payment can be mapped to, by return kind (client chart codes from the firm's account catalogue).
export const PAYMENT_ACCOUNTS=Object.freeze({
 'VAT':['21000','21020'],'PAYE':['21600'],'Housing levy':['21602'],'SHIF':['21601'],'NSSF':['21603'],'NITA':['21604'],
 'Fringe benefit':['21612'],'Deemed interest':['21612'],'WHT':['21606'],'Company':['21605','21613','21614','10140','10150'],
 'Partnership':['21605','21614','10140'],'Individual':['21605','21614','10140'],'TOT':['21605','21609','21616'],'MRI':['21605','21609','21617'],'CGT':['21605','21609'],'SEPT':['21605','21609'],
});
// 21030 is VAT the client withheld from its suppliers. Its payments settle months of the withholding VAT schedule (wht_vat_remittances), never the client's own VAT return or its withholding income tax return.
export const WHTVAT_ACCOUNT='21030';
export const TAX_ACCOUNTS=Object.freeze([...new Set(Object.values(PAYMENT_ACCOUNTS).flat()),WHTVAT_ACCOUNT,'21607','21608','21618','21619']);
// KRA penalties and interest (18 Dec 2026). Bank lines paying them are tax payments for the reports, but they never pay a return's tax.
export const PENALTY_ACCOUNTS=Object.freeze(['21618','21619']);
export const ACCOUNT_HEAD=Object.freeze({'21000':'VAT','21020':'VAT','21030':'VAT withholding','21600':'PAYE','21601':'SHIF','21602':'Housing levy','21603':'NSSF','21604':'NITA',
 '21605':'Income tax','21606':'Withholding tax','21607':'Excise duty','21608':'Catering / tourism levy','21609':'Other statutory levies','21612':'Fringe benefit tax',
 '21613':'Advance tax','21614':'Instalment tax','10140':'Instalment tax','10150':'Advance tax',
 '21616':'Turnover tax','21617':'Monthly rental income tax','21618':'KRA penalties','21619':'KRA interest'});
export const isTaxAccount=code=>TAX_ACCOUNTS.includes(String(code||''));

const cents=v=>Math.round((Number(v)||0)*100),kes=c=>Math.round(c)/100;
const iso=v=>v?String(v instanceof Date?v.toISOString():v).slice(0,10):null;

// What a return says is due to KRA for the period (null when the return has no calculated figure yet).
export function amountDue(kind,result){
 const R=result||{};
 for(const k of ['payable','paye','tax','amount','tax_due'])if(R[k]!==undefined&&R[k]!==null&&R[k]!==''&&!isNaN(Number(R[k])))return kes(cents(R[k]));
 return null;
}

export const PAYMENT_STATES=Object.freeze({no_figure:'No figure yet',nothing_due:'Nothing to pay',paid:'Paid',part_paid:'Part paid',unpaid:'Not paid',overpaid:'Paid more than due'});
export function paymentState(due,paid){
 if(due===null)return paid>0?'paid':'no_figure';
 const d=cents(due),p=cents(paid);
 if(d===0)return p>0?'overpaid':'nothing_due';
 if(p===0)return 'unpaid';
 if(p<d)return 'part_paid';
 return p===d?'paid':'overpaid';
}

// bankRows: [{row_id,date,description,reference,account_code,debit}] links: active [{link_id,case_id,bank_row_id,amount,prn,linked_at}]
// cases: [{case_id,kind,starts_on,ends_on,status,amendment_no,result}] (one row per return version).
export function paymentRegister({bankRows,links,cases}){
 const byRow=new Map(),byCase=new Map();
 for(const l of links){(byRow.get(l.bank_row_id)||byRow.set(l.bank_row_id,[]).get(l.bank_row_id)).push(l);(byCase.get(l.case_id)||byCase.set(l.case_id,[]).get(l.case_id)).push(l);}
 const caseLabel=c=>`${c.kind} ${iso(c.starts_on)} to ${iso(c.ends_on)}${Number(c.amendment_no)?` (amendment ${c.amendment_no})`:''}`;
 const payments=bankRows.map(r=>{const mine=byRow.get(r.row_id)||[],paid=kes(cents(r.debit)),linked=kes(mine.reduce((t,l)=>t+cents(l.amount),0));
  return {row_id:r.row_id,date:iso(r.date),description:r.description||'',reference:r.reference||'',account_code:r.account_code,head:ACCOUNT_HEAD[r.account_code]||'Tax',paid,linked,
   unlinked:kes(cents(paid)-cents(linked)),links:mine.map(l=>{const c=cases.find(x=>x.case_id===l.case_id);return {link_id:l.link_id,case_id:l.case_id,amount:kes(cents(l.amount)),prn:l.prn||null,label:l.month?`Withholding VAT ${l.month}`:c?caseLabel(c):'Return',...(l.month?{schedule:true}:{})};})};})
  .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
 // A return and its amendments share one period: the latest version says what is due; payments linked to any version count.
 const periods=new Map();
 for(const c of cases){const k=`${c.kind}|${iso(c.starts_on)}|${iso(c.ends_on)}`;(periods.get(k)||periods.set(k,[]).get(k)).push(c);}
 const returns=[...periods.values()].map(list=>{
  list.sort((a,b)=>Number(a.amendment_no||0)-Number(b.amendment_no||0));
  const latest=list.at(-1),done=[...list].reverse().find(c=>['Locked','Filed'].includes(c.status))||latest;
  const due=amountDue(done.kind,done.result),mine=list.flatMap(c=>byCase.get(c.case_id)||[]),paid=kes(mine.reduce((t,l)=>t+cents(l.amount),0));
  const state=paymentState(due,paid);
  return {case_id:latest.case_id,figure_case_id:done.case_id,kind:latest.kind,starts_on:iso(latest.starts_on),ends_on:iso(latest.ends_on),status:done.status,amended:list.length>1,
   due,paid,balance:due===null?null:kes(cents(due)-cents(paid)),state,state_label:PAYMENT_STATES[state],prns:[...new Set(mine.map(l=>l.prn).filter(Boolean))]};
 }).sort((a,b)=>b.ends_on.localeCompare(a.ends_on)||a.kind.localeCompare(b.kind));
 const totals={paid:kes(payments.reduce((t,p)=>t+cents(p.paid),0)),unlinked:kes(payments.reduce((t,p)=>t+cents(p.unlinked),0)),
  unpaid_returns:returns.filter(r=>['unpaid','part_paid'].includes(r.state)).length,balance_due:kes(returns.reduce((t,r)=>t+Math.max(0,cents(r.balance||0)),0))};
 return {payments,returns,totals};
}

// Server-side checks for a new link, before the database guard: the account fits the return, and the amount fits the line.
export function linkProblem({kind,accountCode,amount,unlinked,prn}){
 const a=Number(amount);
 if(!(a>0))return 'Enter the amount of this payment that goes to the return.';
 if(cents(a)>cents(unlinked))return `Only KES ${kes(cents(unlinked))} of this bank line is not yet linked.`;
 if(PENALTY_ACCOUNTS.includes(String(accountCode)))return 'This bank line pays a KRA penalty or interest, not the tax on a return. It is cleared against the penalty journal on the ledger.';
 if(String(accountCode)===WHTVAT_ACCOUNT)return 'This bank line pays VAT withheld from suppliers. Link it to its month in the withholding VAT schedule.';
 if(!(PAYMENT_ACCOUNTS[kind]||[]).includes(String(accountCode)))return `This bank line is mapped to ${ACCOUNT_HEAD[accountCode]||accountCode}, which does not pay a ${kind} return. Correct the bank mapping first.`;
 if(prn!=null&&prn!==''&&!/^[A-Za-z0-9-]{3,60}$/.test(String(prn).trim()))return 'The PRN should be the KRA payment reference number (letters and digits only).';
 return '';
}
