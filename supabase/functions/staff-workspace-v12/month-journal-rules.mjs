// The journals of one month, drafted by Nexus from the records staff already mapped and checked. Pure rules: the action reads the records and saves the drafts.
// Nothing here posts. Each draft still goes through submit, check and approval by a different person.
import {BANK_LEDGER_CODES} from './bank-close.mjs';
export const MAX_ROWS=2000;
const WINDOW_DAYS=3;
const cents=v=>Math.round(Number(v||0)*100);
const isoOf=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const dayNo=d=>Math.round(Date.parse(isoOf(d)+'T00:00:00Z')/864e5);
export const rowDay=r=>isoOf(r.normalized?.date||r.period_start);
export const lineCents=r=>cents(r.normalized?.credit)-cents(r.normalized?.debit);
const plural=(n,one,many=one+'s')=>`${n} ${n===1?one:many}`;
export const bankLabel=b=>`${b.bank_name}${b.account_label?' '+b.account_label:''}${b.account_last4?' ····'+b.account_last4:''}`;

// The first and last day of a month, with the days either side that an own-account transfer may use.
export function monthDays(month){
 const start=month+'-01',end=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10),shift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*864e5).toISOString().slice(0,10);
 return {start,end,from:shift(start,-WINDOW_DAYS),to:shift(end,WINDOW_DAYS)};
}

// Own-account transfers: money out of one bank and the same amount into the other, each mapped to the other's ledger account, within three days. Each line is used once
// and the nearest day wins. Returns Map(out row_id -> in row) and Map(in row_id -> out row).
export function matchTransfers(rows,glOf){
 const known=rows.filter(r=>glOf.get(r.bank_account_id)&&BANK_LEDGER_CODES.includes(String(r.account_code))&&lineCents(r)!==0);
 const outs=known.filter(r=>lineCents(r)<0).sort((x,y)=>rowDay(x).localeCompare(rowDay(y))||String(x.row_id).localeCompare(String(y.row_id))),ins=known.filter(r=>lineCents(r)>0),byOut=new Map(),byIn=new Map();
 for(const o of outs){
  const match=ins.filter(i=>!byIn.has(i.row_id)&&i.bank_account_id!==o.bank_account_id&&lineCents(i)===-lineCents(o)&&String(o.account_code)===glOf.get(i.bank_account_id)&&String(i.account_code)===glOf.get(o.bank_account_id)&&Math.abs(dayNo(rowDay(i))-dayNo(rowDay(o)))<=WINDOW_DAYS)
   .sort((x,y)=>Math.abs(dayNo(rowDay(x))-dayNo(rowDay(o)))-Math.abs(dayNo(rowDay(y))-dayNo(rowDay(o)))||String(x.row_id).localeCompare(String(y.row_id)))[0];
  if(match){byOut.set(o.row_id,match);byIn.set(match.row_id,o);}
 }
 return {byOut,byIn};
}

// One plan per bank account. rows: every unarchived statement line of the client's project from three days before the month to three days after it, with `claimed` set
// when a journal already holds the line. entered: entries other than these drafts that already move a bank's ledger account in the month, [{account_code,reference}].
// salesAccounts and purchaseAccounts are the accounts the month's sales and purchases post to, so a bank line that would count them twice is named.
export function bankPlans({rows=[],banks=[],month,entered=[],salesAccounts=[],purchaseAccounts=[],confirmed=[],kra=[]}){
 const {start,end}=monthDays(month),glOf=new Map(banks.map(b=>[b.bank_account_id,String(b.gl_code||'')])),open=rows.filter(r=>!r.claimed),inMonth=r=>rowDay(r)>=start&&rowDay(r)<=end;
 const {byOut,byIn}=matchTransfers(open,glOf),sales=new Set(salesAccounts.map(String)),bought=new Set(purchaseAccounts.map(String)),plans=[];
 const loose=open.filter(r=>inMonth(r)&&!glOf.get(r.bank_account_id));
 if(loose.length)plans.push({key:'bank:none',label:'Bank statement not tied to a bank',state:'Blocked',lines:loose.length,problems:[`${plural(loose.length,'statement line')} came from a statement that is not tied to a registered bank account. Register the bank, then import the statement against it.`],notes:[],rows:[]});
 for(const b of banks){
  const mine=rows.filter(r=>r.bank_account_id===b.bank_account_id&&inMonth(r)&&lineCents(r)!==0);if(!mine.length)continue;
  const gl=String(b.gl_code),left=mine.filter(r=>!r.claimed),problems=[],notes=[];
  // A transfer is entered once, from the bank the money left. The other bank's line is held by the same entry.
  const elsewhere=left.filter(r=>byIn.has(r.row_id)),before=elsewhere.filter(r=>rowDay(byIn.get(r.row_id))<start),use=left.filter(r=>!byIn.has(r.row_id));
  if(before.length)notes.push(`${plural(before.length,'transfer')} left the other bank in the month before, so ${before.length===1?'it is':'they are'} entered with that month's bank journal.`);
  const unmapped=use.filter(r=>!r.account_code),own=use.filter(r=>r.account_code&&String(r.account_code)===gl),unpaired=use.filter(r=>r.account_code&&String(r.account_code)!==gl&&BANK_LEDGER_CODES.includes(String(r.account_code))&&!byOut.has(r.row_id));
  const eg=list=>list.slice(0,3).map(r=>`${rowDay(r)} ${r.normalized?.reference||r.normalized?.description||'row '+r.source_row}`).join('; ');
  if(unmapped.length)problems.push(`${plural(unmapped.length,'line')} not mapped to an account yet, for example ${eg(unmapped)}.`);
  if(own.length)problems.push(`${plural(own.length,'line')} mapped to this bank's own account (${gl}).`);
  if(unpaired.length)problems.push(`${plural(unpaired.length,'transfer')} with no matching line on the other bank within three days, for example ${eg(unpaired)}. Import the other statement, or map both lines to each other's bank.`);
  const twice=use.map(r=>kra.find(k=>k.bank_row_id===r.row_id)).filter(Boolean);
  if(twice.length)problems.push(`${plural(twice.length,'line')} ${twice.length===1?'looks':'look'} like a tax payment that is already in a KRA payment journal, for example ${twice[0].paid_on} (${twice[0].reference}). Say in the client's tax area, under KRA ledger, whether it is the same payment.`);
  const others=[...new Set(entered.filter(e=>String(e.account_code)===gl).map(e=>e.reference))],needs=use.length>0&&others.length>0&&!confirmed.includes(b.bank_account_id);
  if(others.length&&use.length)(needs?problems:notes).push(`This bank already has ${plural(others.length,'other entry','other entries')} this month: ${others.slice(0,4).join(', ')}${others.length>4?' and more':''}. ${needs?'Check that they are not the same payments, or the bank would be counted twice.':'Staff confirmed they are not the same payments.'}`);
  const late=use.filter(r=>byOut.has(r.row_id)&&rowDay(byOut.get(r.row_id))>end);
  if(late.length)notes.push(`${plural(late.length,'transfer')} reached the other bank after the month end, so that bank will differ from its statement by the amount in transit.`);
  const direct=use.filter(r=>lineCents(r)>0&&sales.has(String(r.account_code)));
  if(direct.length)notes.push(`${plural(direct.length,'receipt')} mapped straight to sales income, for example ${eg(direct)}. Sales already come from the sales records, so a customer receipt normally goes to 10060 debtors.`);
  const paid=use.filter(r=>lineCents(r)<0&&bought.has(String(r.account_code)));
  if(paid.length)notes.push(`${plural(paid.length,'payment')} mapped to an account that this month's purchases also use, for example ${eg(paid)}. If the invoice is already recorded, the payment goes to 20000 creditors.`);
  const sum=(list,sign)=>list.reduce((n,r)=>n+(Math.sign(lineCents(r))===sign?Math.abs(lineCents(r)):0),0)/100;
  plans.push({key:'bank:'+b.bank_account_id,bank_account_id:b.bank_account_id,gl_code:gl,label:bankLabel(b),lines:use.length,money_in:sum(use,1),money_out:sum(use,-1),needs_confirm:needs&&problems.length===1,
   state:!use.length?(mine.some(r=>r.claimed)?'Drafted':'Nothing to draft'):problems.length?'Blocked':'Ready',problems,notes,rows:use.flatMap(r=>byOut.has(r.row_id)?[r,byOut.get(r.row_id)]:[r]).map(r=>r.row_id)});
 }
 return plans;
}

// The lines of one bank journal: one per statement line on its own account, and one total for money in and one for money out on the bank's account.
// A transfer's second line is in the sources but adds no entry, because the first line already posts both banks.
export function bankJournalLines(rows,bank,glOf){
 const gl=String(bank.gl_code),out=[];let moneyIn=0,moneyOut=0;
 for(const r of [...rows].sort((x,y)=>rowDay(x).localeCompare(rowDay(y))||Number(x.source_row||0)-Number(y.source_row||0))){
  if(r.bank_account_id!==bank.bank_account_id)continue;
  const n=lineCents(r);if(!n)continue;if(n>0)moneyIn+=n;else moneyOut-=n;
  const other=r.account_code&&[...glOf.values()].includes(String(r.account_code))?'Transfer: ':'';
  out.push({account_code:String(r.account_code),debit:Math.max(-n,0)/100,credit:Math.max(n,0)/100,source_status:'Confirmed',source_reference:r.row_id,description:`${other}${rowDay(r)} ${[r.normalized?.reference,r.normalized?.description].filter(Boolean).join(' ')}`.trim().slice(0,1000),activity_id:r.review_details?.activity_id||null});
 }
 const bankLine=(debit,credit,description)=>({account_code:gl,debit:debit/100,credit:credit/100,source_status:'Confirmed',source_reference:'Bank statement',description,activity_id:null});
 return [...(moneyIn?[bankLine(moneyIn,0,'Money in, per bank statement')]:[]),...(moneyOut?[bankLine(0,moneyOut,'Money out, per bank statement')]:[]),...out];
}

// Splits a bank's lines into journals of at most MAX_ROWS sources without separating the two lines of a transfer.
export function chunkRows(ids,rows,bankId,max=MAX_ROWS){
 const by=new Map(rows.map(r=>[r.row_id,r])),out=[[]];
 for(let i=0;i<ids.length;){const pair=i+1<ids.length&&by.get(ids[i+1])?.bank_account_id!==bankId?2:1;if(out.at(-1).length+pair>max)out.push([]);out.at(-1).push(...ids.slice(i,i+pair));i+=pair;}
 return out.filter(x=>x.length);
}

// Reasons with counts, the most common first, so staff see what to finish instead of one line per invoice.
export const groupReasons=list=>[...list.reduce((m,x)=>m.set(x,(m.get(x)||0)+1),new Map())].sort((a,b)=>b[1]-a[1]).map(([reason,n])=>({reason,n}));

// Review pack. tieOut compares a journal with the total of the records it came from, worked out a second time from the records and not from the journal's lines.
// A transfer's second line sits on the other bank and is mapped to this one, so it is left out of this bank's movement.
// net: account code -> debit less credit of the journal. Returns null when the entry was typed by staff and has no records to compare.
export function tieOut({kind,snapshot={},net={},total=0,summaryGross=null,charge=null}){
 const at=code=>Math.round(Number(net[code]||0)*100),rows=snapshot.rows||[],amount=r=>cents(r.normalized?.amount)+cents(r.normalized?.vat),result=(source,journal,what)=>({source:source/100,journal:journal/100,ok:source===journal,what});
 if(snapshot.kind==='Workbook'&&snapshot.journal==='Bank')return result(rows.reduce((n,r)=>n+(String(r.account_code)===String(snapshot.gl_code)?0:lineCents(r)),0),at(snapshot.gl_code),'Net movement on the statement');
 if(snapshot.kind==='Workbook'&&kind==='Purchases')return result(rows.reduce((n,r)=>n+amount(r),0),-at('20000'),'Invoices including VAT');
 if(snapshot.kind==='Workbook'&&kind==='Sales')return result(rows.reduce((n,r)=>n+amount(r),0),at('10060'),'Invoices including VAT');
 if(kind==='Sales'&&summaryGross!=null)return result(cents(summaryGross),at('10060'),'Sales summary including VAT');
 if(kind==='Payroll'&&snapshot.totals)return result(cents(snapshot.totals.gross)+cents(snapshot.totals.employer_cost),cents(total),'Gross pay and employer costs');
 if(kind==='Stock'&&snapshot.movement!=null)return result(Math.abs(cents(snapshot.movement)),cents(total),'Change in counted stock');
 if(kind==='Depreciation'&&charge!=null)return result(cents(charge),cents(total),'Charge in the asset register');
 if(snapshot.kind==='Adjustment plan')return result(Number(snapshot.cents),cents(total),snapshot.part==='reversal'?`Reverses ${snapshot.of}`:`Adjustment: ${snapshot.title}`);
 if(snapshot.kind==='Withholding VAT')return result((snapshot.lines||[]).reduce((n,l)=>n+cents(l.vat),0),-at('21030'),'VAT withheld on the schedule');
 return null;
}
export const CHANGE_MIN=10000,CHANGE_PERCENT=25;
// Income and expense accounts that moved a lot against the month before: at least KES 10,000 and 25%, or new, or gone. Largest first.
export function monthChanges(now,before,names={}){
 return [...new Set([...Object.keys(now),...Object.keys(before)])].filter(c=>c>='40000').map(c=>{const a=cents(now[c])/100,b=cents(before[c])/100,diff=Math.round((a-b)*100)/100;return {code:c,name:names[c]||'',now:a,before:b,diff,percent:b?Math.round(diff/Math.abs(b)*100):null};})
  .filter(x=>Math.abs(x.diff)>=CHANGE_MIN&&(x.percent===null||Math.abs(x.percent)>=CHANGE_PERCENT)).sort((x,y)=>Math.abs(y.diff)-Math.abs(x.diff));
}
