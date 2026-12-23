// VAT working paper: original accounting values, restricted claim, and a read-only posted TB bridge.
// No sheet generated here is an official KRA upload. All computations use integer cents.
import {claimCents,vat3Reconciliation} from './vat-apportionment-rules.mjs';
const cents=v=>Math.round((Number(v)||0)*100),kes=c=>c/100;
const dateText=v=>String(v||'').slice(0,10);
const eligibleDatasets=new Set(['Purchases','Expenditure']);
const accountingDatasets=new Set([...eligibleDatasets,'Non-eTIMS']);
export function vatReviewedRows(rows,locked=false){
 return (rows||[]).filter(r=>r.approved_for_return===true||(locked&&r.approved_for_return===undefined&&['Confirmed','Eligible','Excluded'].includes(r.decision)));
}
export function vatAllocationRows({rows,result}){
 return (rows||[]).filter(r=>accountingDatasets.has(r.dataset)).map(r=>{
  const n=r.normalized||{},net=cents(n.amount),vat=cents(n.vat);
  const eligible=eligibleDatasets.has(r.dataset)&&r.decision==='Eligible';
  const before=eligible?claimCents(vat,r.deductible_percentage??100,'Taxable',null):0;
  // A new apportioned case must carry its actual reviewed row claim; never replace it with source VAT.
  const pendingMixed=eligible&&r.input_attribution==='Mixed'&&result?.apportionment?.missing_ratio===true;
  const computed=pendingMixed||(eligible&&r.claimed_vat==null&&result?.apportionment)?null:eligible?(r.claimed_vat==null?before:cents(r.claimed_vat)):0;
  const gross=net+vat,declaredGross=n.gross==null||n.gross===''?null:cents(n.gross);
  return {row_id:r.row_id||'',dataset:r.dataset,pin:n.party_pin||'',supplier:n.party||'',invoice:n.invoice||n.reference||'',date:dateText(n.date),
   original_invoice:n.original_invoice||n.original_invoice_number||'',original_invoice_date:dateText(n.original_invoice_date),decision:r.decision||'',attribution:r.input_attribution||'Not recorded',account_code:r.account_code||'',
   net:kes(net),source_vat:kes(vat),source_gross:declaredGross==null?kes(gross):kes(declaredGross),gross_difference:declaredGross==null?null:kes(declaredGross-gross),
   before:kes(before),claim:computed==null?null:kes(computed),not_claimed:computed==null?null:kes(vat-computed),
   allocated_cost:computed==null?null:kes(net+vat-computed),credit_note:gross<0||vat<0,
   note:computed==null?'Claim unavailable — complete apportionment':r.decision==='Excluded'?'Not claimed for VAT — verify accounting recognition':r.dataset==='Non-eTIMS'?'Accounting only — no VAT claim':'Reviewed working-paper allocation; check actual posting'};
 });
}
export function vatPreparationStatus({result,inputs,locked,linked}){
 const comparison=vat3Reconciliation(result||{},inputs||{});
 const matched=!!comparison.record&&!comparison.issues.length&&linked===true&&locked===true;
 return {method:matched?comparison.record.method:'Not externally matched',comparison:matched?'Reviewed external comparison agrees':'External comparison pending',upload_ready:false,
  note:'Internal preparation only. Use one method in the applicable official KRA return, validate separately; no KRA upload is generated.'};
}
export function vatLedgerBridge({result,accounts=[],ledgerPresent,postedCount=0,transferStatus='Not recorded'}){
 if(!ledgerPresent)return {status:'Ledger period not established',accounts:[],checks:[],transferStatus};
 if(!postedCount)return {status:'No posted ledger entries for this ledger as of the VAT period end',accounts:[],checks:[],transferStatus};
 const byCode=new Map(accounts.map(r=>[String(r.account_code||''),r]));
 const row=code=>byCode.get(code)||{},close=r=>cents(r.opening_credit)-cents(r.opening_debit)+cents(r.movement_credit)-cents(r.movement_debit);
 const codes=[['21020','VAT control / output VAT payable'],['10160','Recoverable input VAT'],['10170','Withholding VAT receivable']];
 const detail=codes.map(([code,label])=>{const r=row(code);return {code,label,opening:kes(cents(r.opening_credit)-cents(r.opening_debit)),debit:kes(cents(r.movement_debit)),credit:kes(cents(r.movement_credit)),closing:kes(close(r))};});
 const tb=accounts.reduce((a,r)=>{const net=close(r);if(net>0)a.credit+=net;else a.debit-=net;return a;},{debit:0,credit:0});
 const sales=cents(row('21020').sales_credit)-cents(row('21020').sales_debit);
 const input=cents(row('10160').purchase_debit)-cents(row('10160').purchase_credit);
 const combined=codes.reduce((n,[code])=>n+close(row(code)),0);
 const ready=[result?.output,result?.eligible_input,result?.net].every(v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v)));
 const checks=[
  {label:'Output VAT — posted sales less reviewed VAT',expected:ready?kes(cents(result.output)):null,actual:kes(sales),difference:ready?kes(sales-cents(result.output)):null},
  {label:'Claimable input VAT — posted purchases less reviewed VAT',expected:ready?kes(cents(result.eligible_input)):null,actual:kes(input),difference:ready?kes(input-cents(result.eligible_input)):null},
  {label:'Net closing VAT accounts less current return net',expected:ready?kes(cents(result.net)):null,actual:kes(combined),difference:ready?kes(combined-cents(result.net)):null},
  {label:'Trial balance — closing debits less credits',expected:kes(tb.credit),actual:kes(tb.debit),difference:kes(tb.debit-tb.credit)}
 ];
 const unmapped=byCode.get(''),unmappedActivity=!!unmapped&&['opening_credit','opening_debit','movement_credit','movement_debit'].some(k=>cents(unmapped[k])!==0);
 const variance=checks.some(x=>x.difference!==0);
 return {status:!ready?'VAT computation pending':unmappedActivity||variance?'Review required':'Posted ledger and return figures agree',accounts:detail,checks,transferStatus,
  note:'Credits less debits is the VAT control sign convention. Prior unpaid VAT, payments, unclaimed withholding, adjustments and timing can create a legitimate variance; explain it rather than altering the return or ledger. Source movements cover posted sales/purchase journals and their reversals only.'};
}
