// Compliance alert register (Tax & Returns working area, step 7, 17 Dec 2026). Pure rules, no database and no clock.
// Alerts come from the ERP's own records: return periods and their due dates, reviews, filings, linked payments, the VAT transfer
// to the TB, KRA notices and the latest iTax check (certificate and iTax ledger balances). By the person's rule there are NO alerts
// that compare the ERP with KRA pre-filled returns or KRA CSV files. Red alerts go to the client owner and the client's tax leads.
import {amountDue} from './tax-payment-rules.mjs';

export const ALERT_TONES=Object.freeze({red:'Act now',amber:'Coming up'});
export const ALERT_KINDS=Object.freeze({
 return_overdue:'Return overdue',approved_not_filed:'Approved, not filed',due_soon:'Due soon',returned:'Returned to the preparer',
 filed_not_paid:'Filed, not fully paid',transfer_not_posted:'VAT transfer not posted to the TB',notice_deadline:'KRA notice deadline',
 tcc_expired:'Tax compliance certificate expired',tcc_expiring:'Tax compliance certificate expiring',itax_balance:'Balance on the iTax ledger',
});
const iso=v=>v?String(v instanceof Date?v.toISOString():v).slice(0,10):null;
const days=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000);
const money=v=>new Intl.NumberFormat('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v)||0);
const period=p=>p.starts_on.slice(0,7)===p.ends_on.slice(0,7)?p.starts_on.slice(0,7):`${p.starts_on} to ${p.ends_on}`;

// periods: rows from periodList (both client years in view). cases: latest Filed versions with result, due_on, paid and
// transfer_posted. notices: open KRA cases. check: latest iTax check with balances. Returns alerts, red first, then by date.
export function clientAlerts({client,periods=[],filedCases=[],notices=[],check=null,today}){
 const out=[],add=(tone,kind,key,title,detail,date)=>out.push({tone,kind,kind_label:ALERT_KINDS[kind],key:`${client.client_id}:${key}`,client_id:client.client_id,company_name:client.company_name,title,detail,date:date||null});
 const seen=new Set();
 for(const p of periods){
  if(seen.has(p.key))continue;seen.add(p.key);
  const left=p.due_on?days(today,p.due_on):null;
  if(p.overdue)add('red','return_overdue',`overdue:${p.key}`,`${p.label} ${period(p)} is overdue`,`Due ${p.due_on}. Status: ${p.state_label}.`,p.due_on);
  else if(p.state==='approved'&&left!==null&&left<=3)add('amber','approved_not_filed',`approved:${p.key}`,`${p.label} ${period(p)} is approved but not filed`,`File it on iTax by ${p.due_on} and save the acknowledgment and PRN.`,p.due_on);
  else if(['not_started','draft','submitted'].includes(p.state)&&left!==null&&left>=0&&left<=5)add('amber','due_soon',`due:${p.key}`,`${p.label} ${period(p)} is due in ${left} day${left===1?'':'s'}`,`Due ${p.due_on}. Status: ${p.state_label}.`,p.due_on);
  if(p.state==='returned'&&!p.overdue)add('amber','returned',`returned:${p.key}`,`${p.label} ${period(p)} was returned to the preparer`,'Correct it and submit it again.',p.due_on);
 }
 for(const c of filedCases){
  const due=amountDue(c.kind,c.result);
  if(due&&due>0&&c.due_on&&iso(c.due_on)<today&&Number(c.paid||0)+0.005<due)
   add('red','filed_not_paid',`unpaid:${c.case_id}`,`${c.kind} ${period({starts_on:iso(c.starts_on),ends_on:iso(c.ends_on)})} is filed but not fully paid`,`Due KES ${money(due)}, linked payments KES ${money(c.paid)}. Link the bank payment to the return, or pay and link it.`,iso(c.due_on));
  const r=c.result||{};
  if(c.kind==='VAT'&&(Number(r.eligible_input)>0||Number(r.withholding_credit)>0)&&!c.transfer_posted)
   add('amber','transfer_not_posted',`transfer:${c.case_id}`,`VAT ${period({starts_on:iso(c.starts_on),ends_on:iso(c.ends_on)})}: transfer journal not posted`,'Draft the VAT transfer from the return and have a different Manager or Partner post it, so 21020 shows the net VAT.',iso(c.ends_on));
 }
 for(const n of notices){
  const d=iso(n.deadline_date);if(!d||!['Open','Responded'].includes(n.status))continue;
  const left=days(today,d);
  if(left<=7)add('red','notice_deadline',`notice:${n.case_id}`,`KRA ${n.notice_type} ${n.notice_reference||''}`.trim()+(left<0?' deadline has passed':` is due in ${left} day${left===1?'':'s'}`),`${n.tax_head||''} deadline ${d}.`,d);
 }
 if(check){
  const exp=iso(check.tcc_expires_on);
  if(exp&&exp<today)add('red','tcc_expired','tcc',`Tax compliance certificate expired on ${exp}`,`Last iTax check ${iso(check.checked_on)}.`,exp);
  else if(exp&&days(today,exp)<=30)add('amber','tcc_expiring','tcc',`Tax compliance certificate expires on ${exp}`,`Last iTax check ${iso(check.checked_on)}.`,exp);
  for(const b of check.balances||[]){
   const owed=Number(b.main_balance||0)+Number(b.penalty_interest||0);
   if(owed>0.005)add('amber','itax_balance',`itax:${b.tax_head}`,`iTax ledger shows KES ${money(owed)} owing on ${b.tax_head}`,`From the iTax check of ${iso(check.checked_on)}${Number(b.penalty_interest)>0?`, including KES ${money(b.penalty_interest)} penalties and interest`:''}.`,iso(check.checked_on));
  }
 }
 return sortAlerts(out);
}
export function sortAlerts(list){
 return [...list].sort((a,b)=>(a.tone===b.tone?0:a.tone==='red'?-1:1)||String(a.date||'9999').localeCompare(String(b.date||'9999'))||String(a.company_name).localeCompare(String(b.company_name)));
}
export function alertTotals(list){
 return {red:list.filter(a=>a.tone==='red').length,amber:list.filter(a=>a.tone==='amber').length,clients:new Set(list.map(a=>a.client_id)).size};
}
