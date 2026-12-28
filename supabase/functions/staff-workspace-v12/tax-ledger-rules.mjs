// Tax & Returns, Ledger tab: each return period reconciled with the iTax ledger (28 Dec 2026). Pure rules.
// Balance in Nexus = tax due on the approved return less the payments linked to it. Difference = balance in Nexus less the iTax principal.
// The iTax figures are what a staff member read on the client's own iTax ledger. KRA's return forms are never compared here.
import {paymentRegister} from './tax-payment-rules.mjs';

// The iTax payment categories. SHIF, NSSF and NITA are not on the iTax ledger, so they are left out.
export const LEDGER_HEADS=Object.freeze([
 {head:'VAT',kinds:['VAT']},
 {head:'Income tax',kinds:['PAYE','Company','Partnership','Individual','TOT','MRI','CGT','SEPT','Fringe benefit','Deemed interest']},
 {head:'Withholding',kinds:['WHT']},
 {head:'Housing levy',kinds:['Housing levy']},
]);
export const LEDGER_KINDS=Object.freeze(LEDGER_HEADS.flatMap(h=>h.kinds));
export const headOf=kind=>LEDGER_HEADS.find(h=>h.kinds.includes(kind))?.head||null;
const cents=v=>Math.round((Number(v)||0)*100),kes=c=>Math.round(c)/100;
const iso=v=>v?String(v instanceof Date?v.toISOString():v).slice(0,10):null;
export const periodKey=x=>`${x.kind}:${iso(x.starts_on)}:${iso(x.ends_on)}`;

export const LEDGER_STATES=Object.freeze({not_approved:'Return not approved',unpaid:'Unpaid',to_reconcile:'To reconcile',waiting:'Awaiting sign-off',returned:'Returned',changed:'Figures changed',difference:'Difference',owing:'Agrees, tax unpaid',reconciled:'Reconciled'});
export function ledgerState({approved,balance,recon}){
 if(!approved||balance===null)return 'not_approved';
 if(!recon)return cents(balance)>0?'unpaid':'to_reconcile';
 if(recon.stale)return 'changed';
 if(recon.status==='Recorded')return 'waiting';
 if(recon.status==='Returned')return 'returned';
 if(cents(recon.difference)!==0)return 'difference';
 return cents(recon.nexus_balance)>0||cents(recon.itax_penalty)+cents(recon.itax_interest)>0?'owing':'reconciled';
}

// cases, links: as for the payment register. recons: every saved reconciliation of the client in the year, any order.
export function ledgerPeriods({cases,links,recons}){
 const latest=new Map(),count=new Map();
 for(const r of recons){const k=periodKey(r),was=latest.get(k);count.set(k,(count.get(k)||0)+1);if(!was||String(r.prepared_at)>String(was.prepared_at))latest.set(k,r);}
 return paymentRegister({bankRows:[],links,cases:cases.filter(c=>LEDGER_KINDS.includes(c.kind))}).returns.map(r=>{
  const key=periodKey(r),approved=['Locked','Filed'].includes(r.status)&&r.due!==null,saved=latest.get(key)||null;
  const recon=saved&&{...saved,stale:!approved||cents(saved.tax_due)!==cents(r.due)||cents(saved.paid)!==cents(r.paid)};
  const state=ledgerState({approved,balance:r.balance,recon});
  return {key,head:headOf(r.kind),kind:r.kind,case_id:r.figure_case_id,starts_on:r.starts_on,ends_on:r.ends_on,return_status:r.status,amended:r.amended,approved,
   due:r.due,paid:r.paid,balance:r.balance,prns:r.prns,recon,earlier:Math.max(0,(count.get(key)||0)-1),state,state_label:LEDGER_STATES[state]};
 });
}

// What the staff member typed, checked before the database checks it again. Returns {problem} or {values}.
export function reconProblem(period,{read_on,itax_principal,itax_penalty,itax_interest,itax_reference,explanation},today){
 if(!period)return 'This return is not on the client’s tax ledger list.';
 if(!period.approved)return 'Approve the return first. Only an approved return is reconciled with iTax.';
 if(period.recon?.status==='Recorded')return 'This period already has a reconciliation waiting for sign-off. A Manager or Partner decides on it first.';
 if(!read_on||read_on>today||read_on<=period.ends_on)return 'The day you read iTax must be after the period ended and not in the future.';
 if([itax_principal,itax_penalty,itax_interest].some(v=>v===null||!Number.isFinite(v)))return 'Enter the iTax amounts in KES with up to two decimals. Enter 0 where iTax shows nothing.';
 if(itax_penalty<0||itax_interest<0)return 'Penalty and interest cannot be negative.';
 if(!itax_reference||itax_reference.length<3)return 'Give the iTax ledger reference or say which iTax page you read (at least 3 characters).';
 const difference=kes(cents(period.balance)-cents(itax_principal));
 if((difference!==0||cents(itax_penalty)+cents(itax_interest)>0)&&(!explanation||explanation.length<10))
  return difference!==0?`iTax and Nexus differ by KES ${difference}. Explain the difference (at least 10 characters).`:'iTax shows a penalty or interest. Say what is being done about it (at least 10 characters).';
 return '';
}
