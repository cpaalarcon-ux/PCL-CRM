// Input VAT apportionment for clients with taxable and exempt supplies. Pure functions: rows in, ratio and claims out.
// Legal basis: VAT Act (Cap. 476, revised to 1 July 2026) section 17(6). Input tax wholly for taxable supplies is deducted in full,
// input tax directly attributable to other use is not deducted, and input tax on purchases used for both is deducted as A x B / C:
//  A = input tax in the period on purchases used partly for taxable supplies and partly for other use,
//  B = value of all taxable supplies made in the period (16%, 8% and zero-rated),
//  C = value of all supplies made in Kenya in the period (B plus exempt supplies).
// Assumptions (see the plan doc and the pull request): supplies outside the scope of VAT are left out of B and C; the ratio is the
// actual ratio of the same tax period; the 90% / 10% de minimis rule is a firm setting, off until the Tax Lead confirms it.
// The per-row deductible percentage (cars, entertainment and other disallowed inputs) still applies first; apportionment is on top.
import {treatmentOf} from './vat3-rules.mjs';

export const ATTRIBUTIONS=Object.freeze(['Taxable','Exempt','Mixed']);
export const ATTRIBUTION_LABELS=Object.freeze({Taxable:'Taxable supplies only (full claim)',Exempt:'Exempt supplies only (no claim)',Mixed:'Both taxable and exempt supplies (apportion)'});
export const DE_MINIMIS_SETTING='VAT_APPORTIONMENT_DE_MINIMIS';
export const PURCHASE_DATASETS=Object.freeze(['Purchases','Expenditure','Non-eTIMS']);
const TAXABLE=new Set(['Standard','Reduced 8%','Zero-rated']);
const cents=v=>Math.round((Number(v)||0)*100);
const kes=c=>Math.round(c)/100;

export function attributionOf(row){const a=row?.input_attribution;return ATTRIBUTIONS.includes(a)?a:'Taxable';}

// B, C and B / C from the period's confirmed sales. salesRows: rows with dataset 'Sales', a vat_rate_key and normalized.amount.
// include(row) decides which sales count (the tax case passes its own "reviewed and current" test). Ratio is held to 4 decimal places.
export function supplyRatio(salesRows,include=r=>r.decision==='Confirmed'){
 let taxable=0,exempt=0,outside=0,unclassified=0;
 for(const r of salesRows||[]){
  if(r.dataset!=='Sales'||!include(r))continue;
  const t=treatmentOf(r.vat_rate_key),amt=cents(r.normalized?.amount);
  if(TAXABLE.has(t))taxable+=amt;else if(t==='Exempt')exempt+=amt;else if(t==='Outside scope')outside+=amt;else unclassified+=amt;
 }
 const total=taxable+exempt;
 const ratio=total>0&&taxable>=0&&exempt>=0?Math.round(taxable/total*10000)/10000:null;
 return {taxable_supplies:kes(taxable),exempt_supplies:kes(exempt),total_supplies:kes(total),outside_scope_supplies:kes(outside),unclassified_supplies:kes(unclassified),ratio,has_exempt:exempt!==0};
}

// The ratio that is used. De minimis (when the firm has turned it on): above 90% taxable, all mixed input is claimed; below 10%, none.
// override: {ratio, basis} recorded on the case, used only when the period has no sales to work the ratio out from.
export function appliedRatio(computed,{deMinimis=false,override=null}={}){
 let ratio=computed,method='Actual ratio for the period';
 if(ratio==null&&override&&override.ratio!=null&&override.ratio!==''){
  const r=Number(override.ratio);
  if(Number.isFinite(r)&&r>=0&&r<=100){ratio=Math.round(r*100)/10000;method='Recorded on the return (no sales in the period)';}
 }
 if(ratio==null)return {ratio_applied:null,method:'Not available',de_minimis:'Off'};
 if(!deMinimis)return {ratio_applied:ratio,method,de_minimis:'Off'};
 if(ratio>0.9)return {ratio_applied:1,method,de_minimis:'Taxable above 90%: full claim'};
 if(ratio<0.1)return {ratio_applied:0,method,de_minimis:'Taxable below 10%: no claim'};
 return {ratio_applied:ratio,method,de_minimis:'Between 10% and 90%: ratio applies'};
}

// Claims per purchase row. rows: [{key, vat, deductible_percentage, input_attribution}], only the rows that are claimed (reviewed Eligible).
// Taxable rows claim VAT x deductible %. Exempt rows claim nothing. Mixed rows claim VAT x deductible % x ratio. Each row is rounded to
// the cent on its own, exactly as the purchase journal and the purchase ledger round it, so the return, the ledger and the TB agree.
export function apportionClaims(rows,ratio){
 const claims=new Map();let taxableInput=0,exemptInput=0,mixedInput=0,mixedClaim=0,source=0,mixedRows=0;
 for(const r of rows||[]){
  const vat=cents(r.vat),pct=Number(r.deductible_percentage??100),base=claimCents(vat,pct,'Taxable',null),a=attributionOf(r);source+=vat;
  if(a==='Exempt'){claims.set(r.key,0);exemptInput+=base;}
  else if(a==='Mixed'){const c=claimCents(vat,pct,'Mixed',ratio)??0;claims.set(r.key,c);mixedInput+=base;mixedClaim+=c;mixedRows++;}
  else {claims.set(r.key,base);taxableInput+=base;}
 }
 const claimed=taxableInput+mixedClaim;
 return {claims:new Map([...claims].map(([k,v])=>[k,kes(v)])),missing_ratio:mixedRows>0&&ratio==null,mixed_rows:mixedRows,
  input_vat_in_source:kes(source),taxable_input:kes(taxableInput),exempt_input:kes(exemptInput),mixed_input:kes(mixedInput),
  mixed_claimed:kes(mixedClaim),mixed_not_claimed:kes(mixedInput-mixedClaim),claimed:kes(claimed),not_claimed:kes(source-claimed)};
}

// Claimed input VAT on one row, in cents. vatCents: the row's VAT in cents; ratio: the period's applied ratio (a fraction) or null.
// Returns null when the row is apportioned and no ratio is known yet. The VAT case, the purchase journal, stock cost and the purchase
// ledger all use this one rounding, so they agree to the cent.
export function claimCents(vatCents,deductiblePercentage,attribution,ratio){
 const vat=Number(vatCents)||0,pct=Number(deductiblePercentage??0);
 if(attribution==='Exempt')return 0;
 if(attribution==='Mixed')return ratio==null||ratio===''?null:Math.round(vat*pct/100*Number(ratio));
 return Math.round(vat*pct/100);
}
// Claimed input VAT on a reviewed source row (decision, deductible_percentage, input_attribution, apportionment_ratio), in cents.
export function rowClaimCents(row,vatCents){return row?.decision==='Eligible'?claimCents(vatCents,row.deductible_percentage,attributionOf(row),row.apportionment_ratio):0;}

// The apportionment block saved on the case result and shown on the VAT3 working.
export function apportionmentSummary(ratioInfo,applied,claimInfo){
 return {...ratioInfo,...applied,...Object.fromEntries(Object.entries(claimInfo).filter(([k])=>k!=='claims'))};
}

// Blockers the tax case raises. salesHaveExempt: the period's sales include exempt supplies.
export function apportionmentIssues({ratioInfo,applied,claimInfo,purchaseRows,overrideBasis}){
 const issues=[];
 if(claimInfo.missing_ratio)issues.push('Purchases marked as used for both taxable and exempt supplies need an apportionment ratio, but this period has no sales to work it out from. Record the ratio and its basis on the return.');
 if(applied.method.startsWith('Recorded')&&!String(overrideBasis||'').trim())issues.push('Explain the basis of the apportionment ratio recorded on the return.');
 if(ratioInfo.has_exempt){
  const open=(purchaseRows||[]).filter(r=>PURCHASE_DATASETS.includes(r.dataset)&&r.dataset!=='Non-eTIMS'&&r.decision==='Eligible'&&Number(r.normalized?.vat||0)!==0&&!ATTRIBUTIONS.includes(r.input_attribution)).length;
  if(open)issues.push(`This period has exempt sales. Confirm what each claimed purchase is used for (taxable, exempt or both) on ${open} purchase row(s) so input VAT is apportioned under section 17(6).`);
 }
 return issues;
}
