// Post-filing VAT reconciliation, part 2: what may be done about a difference, what an amended return changes, and what a later month feels of it.
// Pure rules. A case is one invoice (or one category total) of one month. The rule number can change as evidence arrives; the case stays the same one.
import {SALES_SECTIONS,SECTION_LABELS,SECTION_OF_SALES} from './kra-csv-rules.mjs';
import {nextMonth,returnDue} from './vat-recon-rules.mjs';
const cents=v=>Math.round(Number(v||0)*100),kes=c=>c/100;
export const TREATMENTS=Object.freeze(['Claim','Amend the return','Reverse in the open return','Declared in the lump sum','No action','Close as expired']);
export const CLOSED=Object.freeze(['Verified closed','No action','Expired']);
export const OPEN=Object.freeze(['New','Assigned','Under review','Awaiting evidence','Reopened']);
export const EVIDENCE=Object.freeze(['KRA acknowledgment','KRA assessment','Client authorization','Lump-sum working','Invoice or credit note','Letter or email','Payment slip','Other']);
export const caseKey=f=>`${f.side}:${f.month}:${f.total?f.rule+':':''}${f.key}`;
// Facts: the figures. A closed case reopens when they change. State adds the position in time, which matters only until a case is closed.
export const factsOf=f=>[f.category,f.net,f.vat,f.filed_net,f.filed_vat,f.filed_category,f.reversal].map(v=>v??'').join('|');
export const stateOf=f=>[factsOf(f),f.rule,f.outcome,f.available,f.at_risk,f.target_month,f.limit].map(v=>v??'').join('|');
export const amountOf=f=>kes(Math.max(cents(f.available)+cents(f.at_risk),Math.abs(cents(f.output_vat)),cents(f.reversal)));
export const canAmend=f=>!f.total&&(['S01','S02','S05','S06','S07'].includes(f.rule)||['P02','P07'].includes(f.rule)&&f.reversal>0);
// What a preparer can propose. A claim past the ordinary legal limit, on hold or already made is never offered, whoever asks.
export function treatmentsFor(f){
 const out=[];
 if(f.rule==='P06'&&f.outcome==='Expired')return ['Close as expired'];
 if(f.outcome==='Claim'&&f.available>0||f.outcome==='Refer to the Tax Lead'&&f.at_risk>0)out.push('Claim');
 if(f.rule==='P07'&&f.reversal>0)out.push('Reverse in the open return');
 if(f.rule==='S01'&&f.lump)out.push('Declared in the lump sum');
 return [...out,'No action'];
}
// The Partner or Tax Lead also approves a late claim, giving up expired input VAT, and leaving a missing sale or a double claim as it is.
export const needsAgent=(f,t)=>t==='Claim'?f.outcome!=='Claim':t==='Close as expired'||t==='No action'&&(['S02','P02'].includes(f.rule)||f.rule==='S05'&&f.output_vat>0);
export function proposalFor(f,treatment){
 if(!treatmentsFor(f).includes(treatment))return null;
 const claim=treatment==='Claim',lump=treatment==='Declared in the lump sum';
 return {treatment,needs_agent:needsAgent(f,treatment),amount:claim?f.available||f.at_risk:treatment==='Reverse in the open return'?f.reversal:null,target_month:claim&&f.target_month?f.target_month+'-01':null,section:lump?f.lump.section:null,allocation_net:lump?f.net:null,allocation_vat:lump?f.vat:null};
}
// One row for each case. findings come sorted with the most urgent first, so of two about the same invoice the urgent one is kept.
export function caseRows(findings,{held=new Set()}={}){
 const seen=new Set(),out=[];
 for(const f of findings){const key=caseKey(f);if(seen.has(key))continue;seen.add(key);const {days_left:_d,...finding}=f;
  out.push({key,side:f.side,period_month:(canAmend(f)&&f.amend_month||f.month)+'-01',rule:f.rule,title:f.title,outcome:f.outcome,severity:f.severity,finding,facts:factsOf(f),state:stateOf(f),amount:amountOf(f),target_month:f.target_month?f.target_month+'-01':null,checkpoint_on:f.checkpoint,limit_on:f.limit,hold:held.has(f.key)});}
 return out;
}
// Puts the cases on the findings: closed ones leave the list, reserved input VAT is no longer ready to claim, and an invoice reserved under another month is a double claim.
export function withCases(findings,cases,reservations){
 const by=new Map(cases.map(c=>[c.case_key,c])),held=new Map(reservations.map(r=>[r.invoice_key,r])),open=[],closed=[];
 for(const f of findings){
  const c=by.get(caseKey(f)),r=held.get(f.key);let x={...f,case:c?{case_id:c.case_id,status:c.status,owner:c.owner_name||null,treatment:c.treatment,amendment_id:c.amendment_id}:null};
  if(r&&f.side==='Purchases'){if(c&&r.case_id===c.case_id)x={...x,available:0,at_risk:0,reserved:Number(r.amount)};
   else if(f.available||f.at_risk)x={...x,rule:'P02',title:'Reserved for a claim in another case',outcome:'Check the evidence',severity:'High',at_risk:kes(cents(f.available)+cents(f.at_risk)),available:0,action:'The same invoice is already reserved for a claim. Do not claim it here.'};}
  // A closed case whose figures changed counts as open again, even before the update that reopens it.
  (c&&CLOSED.includes(c.status)&&c.facts===factsOf(f)&&c.status!=='Verified closed'?closed:open).push(x);}
 return {open,closed};
}

export function returnTotals(r){
 const s=r.sections||{},output=r.output_vat!=null?cents(r.output_vat):SALES_SECTIONS.reduce((n,k)=>n+cents(s[k]?.vat),0),input=r.input_vat!=null?cents(r.input_vat):(r.purchases||[]).reduce((n,l)=>n+cents(l.claimed??l.vat),0);
 const known=r.credit_brought_forward!=null&&r.vat_withheld!=null,bf=known?cents(r.credit_brought_forward):null,wh=known?cents(r.vat_withheld):null;
 return position(output,input,bf,wh);
}
function position(output,input,bf,wh){
 const known=bf!=null&&wh!=null,net=known?output-input-bf-wh:null;
 return {output,input,bf,wh,known,net,payable:known?Math.max(0,net):null,carry:known?Math.max(0,-net):null};
}
const out=p=>({output_vat:kes(p.output),input_vat:kes(p.input),brought_forward:p.known?kes(p.bf):null,withheld:p.known?kes(p.wh):null,payable:p.known?kes(p.payable):null,carried_forward:p.known?kes(p.carry):null});
// The filed return against the proposed one, and each later filed return that carried the credit on. effective: Map of month to the return that counts.
export function amendmentComparison({month,effective,findings}){
 const r=effective.get(month);if(!r)return null;
 const delta={},add=(cat,net,vat)=>{const s=SECTION_OF_SALES[cat];delta[s]??={net:0,vat:0};delta[s].net+=net;delta[s].vat+=vat;};let input=0;
 for(const f of findings){
  if(f.side==='Purchases'){input-=cents(f.reversal);continue;}
  // A missed credit note lowers the sales, whichever sign the KRA file gives it.
  const amount=v=>f.rule==='S06'?-Math.abs(cents(v)):cents(v);
  add(f.category,amount(f.net),amount(f.vat));if(f.filed_net!=null)add(f.filed_category||f.category,-cents(f.filed_net),-cents(f.filed_vat));}
 const extra=Object.values(delta).reduce((n,d)=>n+d.vat,0),before=returnTotals(r),after=position(before.output+extra,before.input+input,before.bf,before.wh),notes=[],later=[];
 if(!before.known)notes.push('The credit brought forward and the VAT withheld are not on this return\'s record, so the VAT to pay and the later months are not worked out. The extra VAT below is before any credit.');
 let move=before.known?after.carry-before.carry:0;
 for(let m=nextMonth(month);move;m=nextMonth(m)){
  const x=effective.get(m);if(!x)break;const b=returnTotals(x);
  if(!b.known){later.push({month:m,known:false});notes.push(`The credit on the ${m} return is not on record, so ${m} and later months need a check by hand.`);break;}
  if(b.bf+move<0)notes.push(`${m} brought forward less than the credit that now falls away. Check that return by hand.`);
  const a=position(b.output,b.input,Math.max(0,b.bf+move),b.wh);
  later.push({month:m,known:true,label:x.label,before:out(b),after:out(a),extra_payable:kes(a.payable-b.payable)});move=a.carry-b.carry;}
 if(later.length)notes.push('Each later return listed here also needs a review, because its credit brought forward changes.');
 return {month,return_label:r.label,itax_reference:r.itax_reference,original_due:returnDue(month),sections:SALES_SECTIONS.filter(s=>delta[s]).map(s=>({section:s,label:SECTION_LABELS[s],filed_net:kes(cents(r.sections?.[s]?.net)),filed_vat:kes(cents(r.sections?.[s]?.vat)),new_net:kes(cents(r.sections?.[s]?.net)+delta[s].net),new_vat:kes(cents(r.sections?.[s]?.vat)+delta[s].vat)})),
  before:out(before),after:out(after),extra_vat:kes(extra-input),extra_payable:before.known?kes(after.payable-before.payable):null,later,notes,
  charges:'Interest and penalties are not worked out here. KRA counts them from the original due date.',
  invoices:findings.map(f=>({rule:f.rule,invoice:f.invoice,party:f.party,pin:f.pin,date:f.date,category:f.category,net:f.net,vat:f.vat,filed_vat:f.filed_vat??null,reversal:f.reversal||0}))};
}
