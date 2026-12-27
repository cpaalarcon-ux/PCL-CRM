// VAT3 schedules from a locked VAT case. Pure functions: rows in, schedule sheets and a tie-out to the case result out.
// Column order references the KRA VAT annex for internal reconciliations only. Nexus does not
// generate a filing-ready KRA workbook or execute, validate or submit an official return.
import {claimCents} from './vat-apportionment-rules.mjs';
const cents=v=>Math.round((Number(v)||0)*100),kes=c=>Math.round(c)/100;
const dateText=v=>String(v||'').slice(0,10);
const PURCHASE=['Purchases','Expenditure','Non-eTIMS'];
export function treatmentOf(key){
 const k=String(key||'').toUpperCase();
 if(!k)return 'Unclassified';
 if(k.includes('ZERO'))return 'Zero-rated';
 if(k.includes('EXEMPT'))return 'Exempt';
 if(k.includes('OUTSIDE'))return 'Outside scope';
 // Petroleum products (and any other 8% rule) go to the reduced-rate sections C and G, not with the 16% sales.
 if(k.includes('PETROLEUM')||/(^|_)8($|_)/.test(k))return 'Reduced 8%';
 if(k.includes('STANDARD'))return 'Standard';
 return 'Unclassified';
}
// Sections follow the KRA VAT3 return (and its CSV templates): sales B 16%, C 8%, D1 zero-rated, E exempt; purchases F 16%, G 8%,
// H zero-rated, I exempt. Supplies outside the scope of VAT have no VAT3 section, so they are listed on their own sheet for reference.
export const SALES_SCHEDULES=[['B','Standard','Sales at 16%'],['C','Reduced 8%','Sales at 8%'],['D1','Zero-rated','Zero-rated sales'],['E','Exempt','Exempt sales']];
export const PURCHASE_SCHEDULES=[['F','Standard','Purchases at 16%'],['G','Reduced 8%','Purchases at 8%'],['H','Zero-rated','Zero-rated purchases'],['I','Exempt','Exempt purchases']];
export const OUTSIDE_SCOPE_SHEET='Outside scope (not on VAT3)';
const salesHead=['PIN of purchaser','Name of purchaser','Invoice date','Invoice number','Description','Taxable value (KES)','Amount of VAT (KES)','VAT rule'];
const purchaseHead=['PIN of supplier','Name of supplier','Invoice date','Invoice number','Description','Taxable value (KES)','Input VAT in source (KES)','Deductible %','Input VAT for VAT3 (KES)','VAT rule','Used for','Claimed after apportionment (KES)'];
// Column 8 is what goes in the KRA VAT3 purchase sections: VAT x deductible %, before apportionment, because the official workbook
// works out section F VAT from the taxable value and apportions in section O (lines 16 and 17). Column 11 is the row's claim in the ledger.
const USED_FOR={Taxable:'Taxable supplies',Exempt:'Exempt supplies',Mixed:'Both (apportioned)'};
export const APPORTIONMENT_SHEET='Input VAT apportionment';
export function vat3Schedules({rows,result,inputs}){
 const sales=[],purchases=[],skipped={sales:0,purchases:0};
 for(const r of rows||[]){
  const n=r.normalized||{},treat=treatmentOf(r.vat_rate_key);
  if(r.dataset==='Sales'){
   if(r.decision!=='Confirmed'){skipped.sales++;continue;}
   sales.push({treat,line:[n.party_pin||'',n.party||'',dateText(n.date),n.invoice||'',n.description||'',kes(cents(n.amount)),kes(cents(n.vat)),r.vat_rate_key||'']});
  }else if(PURCHASE.includes(r.dataset)){
   if(r.decision!=='Eligible'){skipped.purchases++;continue;}
   // full: VAT x deductible %, before apportionment, rounded as the ledger rounds. The tax case works out each row's claim after
   // apportionment (section 17(6)) and passes it as claimed_vat. Rows from returns locked before apportionment existed have none,
   // and claim the full amount, as they did.
   const pct=Number(r.deductible_percentage??100),full=kes(claimCents(cents(n.vat),pct,'Taxable',null)),claim=r.claimed_vat!=null?kes(cents(r.claimed_vat)):full;
   purchases.push({treat,full,claim,attribution:r.input_attribution||null,line:[n.party_pin||'',n.party||'',dateText(n.date),n.invoice||n.reference||'',n.description||'',kes(cents(n.amount)),kes(cents(n.vat)),pct,full,r.vat_rate_key||'',USED_FOR[r.input_attribution]||(r.claimed_vat!=null?'Taxable supplies (not confirmed)':''),claim]});
  }
 }
 const sheets=[],sum=(list,i)=>kes(list.reduce((s,x)=>s+cents(x.line[i]),0));
 const total=(list,head,vatIdx)=>['','TOTAL','','','',sum(list,5),sum(list,vatIdx),...(head===purchaseHead?['',sum(list,8)]:[]),'',...(head===purchaseHead?['',sum(list,11)]:[])];
 for(const [letter,treat,label] of SALES_SCHEDULES){const mine=sales.filter(x=>x.treat===treat);sheets.push([`${letter} ${label}`.slice(0,31),salesHead,[...mine.map(x=>x.line),total(mine,salesHead,6)]]);}
 for(const [letter,treat,label] of PURCHASE_SCHEDULES){const mine=purchases.filter(x=>x.treat===treat);sheets.push([`${letter} ${label}`.slice(0,31),purchaseHead,[...mine.map(x=>x.line),total(mine,purchaseHead,6)]]);}
 const outS=sales.filter(x=>x.treat==='Outside scope'),outP=purchases.filter(x=>x.treat==='Outside scope');
 sheets.push([OUTSIDE_SCOPE_SHEET,['Side',...purchaseHead],[...outS.map(x=>['Sales',...x.line.slice(0,7),'','',x.line[7],'','']),...outP.map(x=>['Purchases',...x.line])]]);
 const rc=Number(inputs?.reverse_charge||0),wh=Number(inputs?.withholding_credit||0);
 sheets.push(['J Imported services',['Description','VAT on imported services under reverse charge (KES)'],[[rc?'Reverse charge declared on the case':'None declared',kes(cents(rc))]]]);
 sheets.push(['K Payments',['Note'],[['Payments of VAT made in the period are recorded in the KRA payment workflow (PRN), not in this ERP schedule.']]]);
 sheets.push(['L VAT withheld',['Description','VAT withheld credit (KES)'],[[wh?'Withholding credit declared on the case':'None declared',kes(cents(wh))]]]);
 const known=x=>x.treat!=='Unclassified',standardSales=sales.filter(known).reduce((s,x)=>s+cents(x.line[6]),0),purchaseClaim=purchases.filter(known).reduce((s,x)=>s+cents(x.claim),0),purchaseFull=purchases.filter(known).reduce((s,x)=>s+cents(x.full),0);
 const unclassified=[...sales.filter(x=>x.treat==='Unclassified'),...purchases.filter(x=>x.treat==='Unclassified')].length;
 const outputDiff=kes(standardSales-cents(result?.output)),inputDiff=kes(purchaseClaim-cents(result?.eligible_input));
 const R=result||{},A=R.apportionment,T=A?.template_projection||null;
 // With apportionment, sections F to I carry input before apportionment, which must equal the input the case apportioned
 // (taxable-only, exempt-only and common). O lines 16 and 17 then carry the exempt-only and common parts.
 const sectionDiff=T?kes(purchaseFull-cents(T.before_apportionment)):0;
 if(A){
  const mixed=purchases.filter(x=>x.attribution==='Mixed');
  sheets.push([APPORTIONMENT_SHEET,['Line','Value'],[
   ['Legal basis','VAT Act section 17(6): input tax on purchases used for both taxable and exempt supplies is deducted as A x B / C'],
   ['B  Taxable supplies (sections B, C and D1), KES',A.taxable_supplies],['Exempt supplies (section E), KES',A.exempt_supplies],['C  Total supplies (B plus exempt), KES',A.total_supplies],
   ['Outside the scope of VAT (left out of B and C), KES',A.outside_scope_supplies??0],
   ['B / C',A.ratio==null?'Not available':`${kes(A.ratio*10000)}%`],['How the ratio was set',A.method],['Statutory period rule',A.de_minimis],
   ['Ratio applied',A.ratio_applied==null?'Not available':`${kes(A.ratio_applied*10000)}%`],
   ['Input VAT on purchases for taxable supplies only, KES',A.taxable_input],['Input VAT on purchases for exempt supplies only (not claimed), KES',A.exempt_input],
   ['A  Input VAT on purchases used for both, KES',A.mixed_input],['Claimed on purchases used for both (A x ratio), KES',A.mixed_claimed],['Not claimed on purchases used for both, KES',A.mixed_not_claimed],
   ['Purchase lines apportioned',mixed.length],
   ['Note','A, taxable and exempt input are after each line’s deductible share (restricted items). These are internal schedules, not upload-ready KRA sheets. Sections F to I show input before apportionment; section O lines 16 and 17 identify the exempt-only and common portions. Never change source invoice values to hide a difference or apply apportionment twice. Official validation and filing remain outside Nexus.']]]);
  const E=A.template_review;
  if(T)sheets.push(['VAT3 template reconciliation',['Worksheet / control','KES or reference'],[
   ['Reference inspected','KRA VAT3 v'+T.reference_version+' (December 2026); confirm the version applicable to the period'],
   ['Input before apportionment (after other restrictions)',T.before_apportionment],['Other input restrictions',T.pre_apportionment_disallowed],
   ['O line 16 · directly exempt input',T.line16_exempt],['O line 17 · common input',T.line17_common],
   ['Current taxable percentage',T.taxable_percent??'Refer for period-specific treatment'],['O line 18 · estimated common disallowance',T.line18_estimated??'Not estimated'],
   ['O line 19 · estimated deductible input',T.line19_estimated??'Not estimated'],['Reviewed row-level deductible input / ledger',T.ledger_input],
   ['Estimated aggregate less ledger difference',T.estimated_difference??'Review required'],
   ['Actual reviewed worksheet version',E?.version||'Not recorded'],['Reconciliation method',E?.method||'Not recorded'],
   ['Actual O line 16',E?.line16??'Not recorded'],['Actual O line 17',E?.line17??'Not recorded'],['Actual O line 19',E?.line19??'Not recorded'],
   ['Actual final payable',E?.payable??'Not recorded'],['Actual credit carried forward',E?.carry_forward??'Not recorded'],
   ['Control','Internal source-to-case and ledger reconciliation and independent review remain required. An external VAT3 comparison is optional; if recorded, it must agree exactly. This estimate is not a validated or filing-ready return.']]]);
 }
 sheets.push(['M-O Summary',['Line','KES'],[
  ['Output VAT (sections B to E)',kes(standardSales)],['Output VAT per tax case',R.output??''],['Difference',outputDiff],
  ['Input VAT entered in sections F to I',kes(purchaseFull)],
  ...(T?[['Input VAT the case apportioned (before apportionment)',T.before_apportionment],['Difference',sectionDiff],
   ['O line 16 · input for exempt supplies only',T.line16_exempt],['O line 17 · input for both taxable and exempt supplies',T.line17_common]]:[]),
  ...(A?[['Input VAT not claimed under apportionment (section 17(6))',kes(cents(A.exempt_input)+cents(A.mixed_not_claimed))]]:[]),
  ['Input VAT claimed after apportionment (ledger rows)',kes(purchaseClaim)],['Eligible input VAT per tax case',R.eligible_input??''],['Difference',inputDiff],
  ['Reverse charge (J)',R.reverse_charge??0],['Opening credit brought forward',R.opening_credit??0],['VAT withheld credit (L)',R.withholding_credit??0],['Adjustments',R.adjustments??0],
  ['Net VAT',R.net??''],['VAT payable',R.payable??''],['Credit carried forward',R.carry_forward??'']]]);
 const issues=[];
 if(unclassified)issues.push(`${unclassified} line(s) have no recognised VAT rule and are not on any schedule.`);
 if(outputDiff!==0)issues.push(`Output VAT on the schedules differs from the tax case by KES ${outputDiff}.`);
 if(sectionDiff!==0)issues.push(`Input VAT in sections F to I differs from the input the case apportioned by KES ${sectionDiff}.`);
 if(inputDiff!==0)issues.push(`Input VAT on the schedules differs from the tax case by KES ${inputDiff}.`);
 return {sheets,issues,tie_out:{output_difference:outputDiff,input_difference:inputDiff,section_difference:sectionDiff,unclassified},counts:{sales:sales.length,purchases:purchases.length,skipped}};
}

// Enforce the internal source-to-case schedule tie-out at the actual submission
// and independent lock. Stale/unreviewed rows already block in taxSummary; do
// not count them or non-eTIMS expense rows as recoverable VAT here.
export function vatAccountingReconciliationIssues({rows,result,inputs}){
 const reviewed=(rows||[]).filter(r=>r.approved_for_return===true&&['Sales','Purchases','Expenditure'].includes(r.dataset));
 return vat3Schedules({rows:reviewed,result,inputs}).issues.map(issue=>'Internal VAT reconciliation: '+issue);
}

// A Submitted return's carry-forward, shown as pending only while no Locked or Filed return exists to supply the opening credit. It never enters the calculation.
export function pendingVatCredit(previousLockedOrFiled,submitted,dateText){
 if(previousLockedOrFiled||!submitted)return null;
 const amt=Math.round(Number(submitted.result?.carry_forward||0)*100)/100;
 if(!(amt>0))return null;
 return {amount:amt,from_ends_on:dateText(submitted.ends_on),status:'Submitted',counted:false,note:"Shown for information. It becomes this period's opening credit when the earlier return is locked or filed."};
}
