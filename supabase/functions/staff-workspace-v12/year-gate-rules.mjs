// The six gates a financial year passes before it is closed (1 Jan 2027). Pure rules: the facts are read by year-closure-actions.ts.
// A check is done, na (not needed), approve (waits for a person), work (started or wrong) or none (nothing recorded). Missing work is never read as nil:
// only a check with nothing recorded, of a kind that may truly not apply, can be marked as not applicable, with a reason, and then a Partner approves the closing.
const n=(k,one,many=one+'s')=>`${k} ${k===1?one:many}`;
export const GATES=[['foundation','Client foundation'],['opening','Opening balances'],['coverage','Transactions of every month'],['reconciled','Reconciliations'],['reporting','Reports and returns'],['lock','Ready to lock']];
export const CLAIMABLE=['sales','purchases','payroll','bank','annual'];
export const MIN_REASON=20;
const check=(key,label,kind,detail)=>({key,label,kind,detail});
const bool=(key,label,ok,good,bad,kind='none')=>check(key,label,ok?'done':kind,ok?good:bad);
const cell=(key,label,c)=>check(key,label,c.kind,[c.state,c.note].filter(Boolean).join(': '));
const startsWith=(issues,...p)=>issues.filter(i=>p.some(x=>i.startsWith(x)||i.includes(x)));
/** f: {identity:{pin,entity,evidence,year_end}, activities, tax_profile, letter, cells (completionRow cells), issues (ledger report), ppe:{relevant,ok,problems}, report (status of the year-end report), ended, unposted, close_needed, close_posted, balanced, reasons:{key:text}} */
export function yearGates(f){
 const missing=[!f.identity.pin&&'KRA PIN',!f.identity.entity&&'legal entity',!f.identity.evidence&&'entity evidence',!f.identity.year_end&&'financial year-end'].filter(Boolean);
 const bank=startsWith(f.issues,'Bank close'),supplier=startsWith(f.issues,'Supplier ledger'),assets=[...(f.ppe.relevant&&!f.ppe.ok?f.ppe.problems:[]),...startsWith(f.issues,'Asset classifications','PPE source(s)')];
 const source=startsWith(f.issues,'not mapped to an account','without confirmed VAT','imported row(s) are not posted','still await independent posting','Pending information');
 const annual=f.cells.annual.state==='Reviewed, not filed'?{kind:'done',state:'Reviewed',note:'not filed yet'}:f.cells.annual;
 const list={
  foundation:[check('identity','Identity and year-end',missing.length?'work':'done',missing.length?'Missing: '+missing.join(', '):'Recorded'),bool('activity','Business activity',f.activities>0,n(f.activities,'activity','activities'),'No activity covers this year'),
   bool('tax','Tax profile of the year',f.tax_profile,'Verified','No verified tax profile covers this year'),bool('letter','Engagement letter',f.letter,'Signed and verified','No verified letter covers this year')],
  opening:[cell('opening','Opening balances',f.cells.year)],
  coverage:[...['sales','purchases','payroll','bank','journals'].map(k=>cell(k,{sales:'Sales',purchases:'Purchases',payroll:'Payroll',bank:'Bank',journals:'Journals'}[k],f.cells[k])),check('sources','Imported lines posted',source.length?'work':'done',source.length?source.join(' '):'Nothing waits')],
  reconciled:[check('bank_close','Bank and mobile money',bank.length?'work':f.cells.bank.kind==='na'||f.reasons?.bank?'na':'done',bank.length?bank.map(x=>x.replace(/^Bank close – /,'')).join(' '):'Agrees to the statements'),
   check('suppliers','Supplier ledger',supplier.length?'work':'done',supplier.length?supplier.map(x=>x.replace(/^Supplier ledger – /,'')).join(' '):'Agrees to the trial balance'),cell('stock','Year-end stock',f.cells.stock),
   check('ppe','Property, plant and equipment',assets.length?'work':f.ppe.relevant?'done':'na',assets.length?assets.join(' '):f.ppe.relevant?'The register agrees to the trial balance':'No assets this year')],
  reporting:[check('report','Year-end report',f.report==='Approved'?'done':f.report==='Submitted'?'approve':f.report?'work':'none',f.report||'Not submitted'),cell('returns','VAT and PAYE returns',f.cells.returns),cell('annual','Income tax return',annual)],
  lock:[bool('ended','The year has ended',f.ended,'Ended','The year has not ended yet','work'),check('unposted','Journals waiting',f.unposted?'work':'done',f.unposted?n(f.unposted,'journal')+' not posted':'None'),
   f.close_needed?bool('close_journal','Year close journal',f.close_posted,'Posted','Prepare and post the year close journal'):check('close_journal','Year close journal','na','A Partner decides how profit is shared for this entity'),
   bool('balanced','Trial balance',f.balanced,'Balanced','The trial balance does not balance','work')]};
 const gates=GATES.map(([key,label],i)=>{
  const checks=list[key].map(c=>{const reason=String(f.reasons?.[c.key]||'').trim(),can=CLAIMABLE.includes(c.key)&&c.kind==='none';
   return can&&reason.length>=MIN_REASON?{...c,kind:'na',claimed:true,reason,detail:'Not applicable: '+reason}:{...c,can_claim:can};});
  return {no:i+1,key,label,checks,met:checks.every(c=>c.kind==='done'||c.kind==='na')};
 });
 const open=gates.flatMap(g=>g.checks.filter(c=>c.kind!=='done'&&c.kind!=='na'));
 return {gates,open:open.length,met:!open.length,needs_partner:gates.some(g=>g.checks.some(c=>c.claimed))};
}
// Opening balances of the next year against the approved closing. Amounts in cents by account, debit positive. Returns the lines that bring the opening into agreement.
export function openingDifference(balances,retained,loaded){
 const want=new Map(),have=new Map();
 for(const [code,v] of Object.entries(balances||{})){const k=code>='40000'?retained:code;want.set(k,(want.get(k)||0)+Number(v));}
 for(const l of loaded||[])have.set(l.account_code,(have.get(l.account_code)||0)+Math.round(Number(l.debit||0)*100)-Math.round(Number(l.credit||0)*100));
 return [...new Set([...want.keys(),...have.keys()])].sort().map(code=>({account_code:code,closing:(want.get(code)||0)/100,opening:(have.get(code)||0)/100,cents:(want.get(code)||0)-(have.get(code)||0)})).filter(x=>x.cents)
  .map(({cents,...x})=>({...x,difference:cents/100,debit:cents>0?cents/100:0,credit:cents<0?-cents/100:0}));
}
