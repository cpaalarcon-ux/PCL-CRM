// Trial balance rules engine (build 2910). Pure: no database, no tax rates.
// It reads what the Partner-approved account map has already placed on each statement line, and says which policies and disclosures that makes necessary.
// The rules key on the line the account is mapped to, not on the account code, because each client keeps its own chart: the map is the single place that says what an account is.
// A rule is applicable when the lines it watches carry a balance this year or last year, with the accounts that caused it listed as the reason. A line with no balance in either year does not apply.
const FORM_COMPANY='Company';

// ref: the note family the rule switches on. lines: the statement lines it watches (all lines of the family when omitted). form: legal forms it is limited to; always: applies without a balance.
export const TB_RULES=[
 {id:'R-REVENUE',ref:'REVENUE',label:'Revenue'},
 {id:'R-PPE',ref:'PPE',label:'Property, plant and equipment'},
 {id:'R-LEASES',ref:'LEASES',label:'Leases'},
 {id:'R-INVPROP',ref:'INVPROP',label:'Investment property'},
 {id:'R-INTANG',ref:'INTANG',label:'Intangible assets and goodwill'},
 {id:'R-INVEST',ref:'INVEST',label:'Investments'},
 {id:'R-INV',ref:'INV',label:'Inventories'},
 {id:'R-REC',ref:'REC',label:'Receivables'},
 {id:'R-CASH',ref:'CASH',label:'Cash and cash equivalents'},
 {id:'R-PAY',ref:'PAY',label:'Payables'},
 {id:'R-BORROW',ref:'BORROW',label:'Borrowings'},
 {id:'R-PROV',ref:'PROV',label:'Provisions'},
 {id:'R-STAFF',ref:'STAFF',label:'Staff costs'},
 // Tax follows the tax charge in profit or loss and the deferred tax on the statement of financial position, not any other line that shares the family.
 {id:'R-TAX',ref:'TAX',label:'Income tax charge or deferred tax',lines:['PL.TAX','SFP.DEFTAX']},
 {id:'R-SHARE-CAPITAL',ref:'SHARE_CAPITAL',label:'Share capital',form:[FORM_COMPANY],always:true}
];

const nz=v=>v!==null&&v!==undefined&&Math.abs(Number(v))>0;
const fmt=n=>Number(n).toLocaleString('en-KE');

// notes: statements.notes.items. Returns the matrix: one entry per rule, with applies, the reason, and the accounts that carry the balance.
export function evaluateRules({notes,form}){
 const byRef=new Map();for(const n of notes||[])byRef.set(n.ref,n);
 return TB_RULES.map(r=>{
  const base={rule:r.id,ref:r.ref,label:r.label};
  if(r.form&&form&&!r.form.includes(form))return {...base,applies:false,reason:`Not for a ${String(form).toLowerCase()}.`,accounts:[]};
  if(r.always)return {...base,applies:true,reason:`Always applies to a ${String(form||'Company').toLowerCase()}.`,accounts:[]};
  const note=byRef.get(r.ref);
  if(!note)return {...base,applies:false,reason:'No account is mapped to this area on the statements.',accounts:[]};
  // A note that carries no section figures cannot be tested for a balance, so the family itself is taken as the trigger.
  if(!Array.isArray(note.sections))return {...base,applies:true,reason:'The statements carry a note for this area.',accounts:[]};
  const secs=(note.sections||[]).filter(s=>!r.lines||r.lines.includes(s.line_code));
  const hit=secs.filter(s=>nz(s.total)||nz(s.prior));
  if(!hit.length)return {...base,applies:false,reason:secs.length?'The mapped lines have no balance this year or last year.':'The statements carry none of the lines this rule watches.',accounts:[]};
  const accounts=[];for(const s of hit)for(const a of s.accounts||[])if(nz(a.amount))accounts.push({code:a.code,name:a.name,amount:a.amount,line_code:s.line_code});
  const parts=hit.map(s=>`${s.label} ${fmt(s.total)}${nz(s.prior)?` (last year ${fmt(s.prior)})`:''}`);
  return {...base,applies:true,reason:`${parts.join('; ')}.`,accounts};
 });
}
// The note families that need policies and disclosures: what the pack's wording is built from.
export const triggeredRefs=(matrix)=>matrix.filter(m=>m.applies).map(m=>m.ref);
export function rulesFor(st){
 const notes=st?.statements?.notes?.items||[],form=st?.client?.legal_form,matrix=evaluateRules({notes,form});
 return {matrix,refs:triggeredRefs(matrix).filter(r=>r!=='SHARE_CAPITAL')};
}
