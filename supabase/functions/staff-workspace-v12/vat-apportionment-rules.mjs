// Input VAT apportionment for clients with taxable and exempt supplies. Pure functions: rows in, ratio and claims out.
// Legal basis: VAT Act (Cap. 476, revised to 1 July 2026) section 17(6). Input tax wholly for taxable supplies is deducted in full,
// input tax directly attributable to other use is not deducted, and input tax on purchases used for both is deducted as A x B / C:
//  A = input tax in the period on purchases used partly for taxable supplies and partly for other use,
//  B = value of all taxable supplies made in the period (16%, 8% and zero-rated),
//  C = value of all supplies made in Kenya in the period (B plus exempt supplies).
// Assumptions (see the plan doc and the pull request): supplies outside the scope of VAT are left out of B and C; the ratio is the
// actual ratio of the same tax period. The former s.17(7) threshold was repealed on 27 Dec 2024 (Act No. 12 of 2024, s.19(b)).
// The per-row deductible percentage (cars, entertainment and other disallowed inputs) still applies first; apportionment is on top.
import {treatmentOf} from './vat3-rules.mjs';

export const ATTRIBUTIONS=Object.freeze(['Taxable','Exempt','Mixed']);
export const ATTRIBUTION_LABELS=Object.freeze({Taxable:'Taxable supplies only (full claim)',Exempt:'Exempt supplies only (no claim)',Mixed:'Both taxable and exempt supplies (apportion)'});
export const DE_MINIMIS_REPEAL_DATE='2024-12-27';
export const VAT_2026_EFFECTIVE_DATE='2026-07-01';
const validDay=d=>/^\d{4}-\d{2}-\d{2}$/.test(String(d||''));
// A missing period never enables a repealed threshold. A period straddling commencement is not resolved by a guess.
export function vatApportionmentPeriodRule(startsOn,endsOn){
 if(!validDay(startsOn)||!validDay(endsOn)||startsOn>endsOn)return 'Current';
 if(endsOn<DE_MINIMIS_REPEAL_DATE)return 'Historical';
 if(startsOn<DE_MINIMIS_REPEAL_DATE)return 'Transitional';
 return 'Current';
}
// The declaration is stored in the existing adjustment evidence field, which is also permitted on amendments.
const STATUTORY_REVIEW=/^VAT statutory review: (NONE|STOCK17A|AGENCY|BOTH)(?:\r?\n|$)/;
export function parseVatStatutoryReview(value){
 const text=String(value||'').split(/\r?\n/).filter(line=>!line.startsWith(VAT3_REVIEW_PREFIX)).join('\n'),match=text.match(STATUTORY_REVIEW);
 return {review:match?.[1]||'',evidence:match?text.slice(match[0].length).trim():text.trim()};
}
export function vatStatutoryReviewIssues({endsOn,inputs={},sourceDocumentId=null}){
 const {review,evidence}=parseVatStatutoryReview(inputs.adjustment_basis);
 if(!validDay(endsOn)||endsOn<VAT_2026_EFFECTIVE_DATE)return [];
 const issues=[];
 if(!review)issues.push('Confirm the Finance Act 2026 statutory review: whether qualifying security-agency supplies or a section 17A unsold-stock adjustment applies.');
 if(review==='AGENCY'||review==='BOTH')issues.push('Refer the qualifying security-agency supplies under VAT Act sections 17(7)–(8) to the Tax Lead. This return cannot be submitted using the ordinary apportionment calculation.');
 if(review==='STOCK17A'||review==='BOTH'){
  const adjustment=Number(inputs.adjustments);
  if(!Number.isFinite(adjustment)||adjustment<=0)issues.push('Record a positive supported section 17A input VAT reversal in the signed tax adjustments. Refer cases with netting or other complex adjustments to the Tax Lead.');
  if(!sourceDocumentId||evidence.length<10)issues.push('Link the reviewed section 17A stock schedule and explain the original input VAT deduction, unsold units, effective exemption date, and reversal amount.');
 }
 return issues;
}
export const PURCHASE_DATASETS=Object.freeze(['Purchases','Expenditure','Non-eTIMS']);
const TAXABLE=new Set(['Standard','Reduced 8%','Zero-rated']);
const cents=v=>Math.round((Number(v)||0)*100);
const kes=c=>Math.round(c)/100;

export function attributionOf(row){const a=row?.input_attribution;return ATTRIBUTIONS.includes(a)?a:'Taxable';}

// B, C and B / C from the period's confirmed sales. salesRows: rows with dataset 'Sales', a vat_rate_key and normalized.amount.
// include(row) decides which sales count (the tax case passes its own "reviewed and current" test). Ratio is displayed to 4 decimal places; the exact fraction is applied in claims.
export function supplyRatio(salesRows,include=r=>r.decision==='Confirmed'){
 let taxable=0,exempt=0,outside=0,unclassified=0,hasExempt=false,hasDomesticActivity=false;
 for(const r of salesRows||[]){
  if(r.dataset!=='Sales'||!include(r))continue;
  const t=treatmentOf(r.vat_rate_key),amt=cents(r.normalized?.amount);
  if(TAXABLE.has(t)){taxable+=amt;hasDomesticActivity||=amt!==0;}
  else if(t==='Exempt'){exempt+=amt;hasExempt||=amt!==0;hasDomesticActivity||=amt!==0;}
  else if(t==='Outside scope')outside+=amt;else unclassified+=amt;
 }
 const total=taxable+exempt;
 const ratio=total>0&&taxable>=0&&exempt>=0?Math.round(taxable/total*10000)/10000:null;
 return {taxable_supplies:kes(taxable),exempt_supplies:kes(exempt),total_supplies:kes(total),outside_scope_supplies:kes(outside),unclassified_supplies:kes(unclassified),ratio,has_exempt:hasExempt,has_domestic_activity:hasDomesticActivity};
}

// The actual ratio applies to periods from 27 Dec 2024. For entirely earlier periods apply the then-statutory threshold.
// The crossing period is blocked for mixed purchases until its verified transitional treatment is supported.
export function appliedRatio(computed,{startsOn=null,endsOn=null,override=null,supplyAmounts=null}={}){
 const period_rule=vatApportionmentPeriodRule(startsOn,endsOn);
 let ratio=computed,thresholdRatio=computed,method='Actual ratio for the period';
 if(period_rule==='Transitional')return {ratio_applied:null,method:'Transitional period requires statutory review',de_minimis:'Transitional — not applied',period_rule};
 // A zero/negative net balance from actual invoices or credits is not a no-sales period.
 // Do not allow the nil-turnover override to replace an invalid actual ratio.
 const actualActivity=Boolean(supplyAmounts?.has_domestic_activity)||cents(supplyAmounts?.taxable_supplies)!==0||cents(supplyAmounts?.exempt_supplies)!==0;
 if(ratio==null&&actualActivity)return {ratio_applied:null,method:'Net-zero or negative turnover requires statutory review',de_minimis:period_rule==='Historical'?'Historical rule — no valid ratio':'Repealed',period_rule};
 if(ratio==null&&override&&override.ratio!=null&&override.ratio!==''){
  const r=Number(override.ratio);
  if(Number.isFinite(r)&&r>=0&&r<=100){ratio=Math.round(r*100)/10000;thresholdRatio=r/100;method='Recorded on the return (no sales in the period)';}
 }
 if(ratio==null)return {ratio_applied:null,method:'Not available',de_minimis:period_rule==='Historical'?'Historical rule — no ratio':'Repealed',period_rule};
 // Preserve the exact statutory numerator and denominator in cents, while retaining a rounded display ratio.
 // Unavailable/legacy amounts and a manually recorded ratio retain the existing numeric contract.
 const taxable=cents(supplyAmounts?.taxable_supplies),total=cents(supplyAmounts?.total_supplies);
 const exact=computed!=null&&Number.isSafeInteger(taxable)&&Number.isSafeInteger(total)&&total>0&&taxable>=0&&taxable<=total;
 const fraction=exact?{ratio_fraction:{numerator:String(taxable),denominator:String(total)}}:{};
 if(period_rule!=='Historical')return {ratio_applied:ratio,...fraction,method,de_minimis:'Repealed from 27 December 2024',period_rule};
 // Test the historical strict thresholds against unrounded period amounts,
 // not the four-decimal reporting ratio. Cross-multiplication in cents
 // prevents rounding a value just above 90% or below 10% onto the boundary.
 const above=exact?BigInt(taxable)*10n>BigInt(total)*9n:thresholdRatio>0.9;
 const below=exact?BigInt(taxable)*10n<BigInt(total):thresholdRatio<0.1;
 if(above)return {ratio_applied:1,method,de_minimis:'Historical: taxable above 90% — full claim',period_rule};
 if(below)return {ratio_applied:0,method,de_minimis:'Historical: taxable below 10% — no claim',period_rule};
 return {ratio_applied:ratio,...fraction,method,de_minimis:'Historical: ratio applies from 10% to 90%',period_rule};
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

// Convert the saved exact fraction into bounded positive integer parts. Legacy results use their saved numeric ratio.
function fractionParts(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const n=String(value.numerator??''),d=String(value.denominator??'');
 if(!/^\d{1,16}$/.test(n)||!/^\d{1,16}$/.test(d))return null;
 const numerator=BigInt(n),denominator=BigInt(d);
 return denominator>0n&&numerator<=denominator?{numerator,denominator}:null;
}
// Claimed input VAT on one row, in cents. vatCents: VAT in cents; ratio: exact {numerator,denominator}, legacy numeric fraction, or null.
// Returns null when the row is apportioned and no ratio is known yet. The VAT case, the purchase journal, stock cost and the purchase
// ledger all use this one rounding, so they agree to the cent.
export function claimCents(vatCents,deductiblePercentage,attribution,ratio){
 const vat=Number(vatCents)||0,pct=Number(deductiblePercentage??0);
 if(attribution==='Exempt')return 0;
 if(attribution==='Mixed'&&(ratio==null||ratio===''))return null;
 // The persisted deductible percentage has four decimal places (numeric(7,4)).
 // Multiply the exact sales fraction before rounding the absolute result once, away from zero.
 // Legacy and explicitly recorded no-sales ratios retain their saved four-decimal contract.
 if(!Number.isSafeInteger(vat)||!Number.isFinite(pct)||pct<0||pct>100)return NaN;
 let fraction;
 if(attribution==='Mixed'&&typeof ratio==='object'){
  fraction=fractionParts(ratio);if(!fraction)return NaN;
 }else{
  const r=attribution==='Mixed'?Number(ratio):1;
  if(!Number.isFinite(r)||r<0||r>1)return NaN;
  fraction={numerator:BigInt(Math.round(r*10000)),denominator:10000n};
 }
 const numerator=BigInt(Math.abs(vat))*BigInt(Math.round(pct*10000))*fraction.numerator;
 const denominator=1000000n*fraction.denominator;
 const rounded=(numerator+denominator/2n)/denominator;
 return vat<0&&rounded!==0n?-Number(rounded):Number(rounded);
}
// Claimed input VAT on a reviewed source row (decision, deductible_percentage, input_attribution, apportionment_ratio), in cents.
export function rowClaimCents(row,vatCents){return row?.decision==='Eligible'?claimCents(vatCents,row.deductible_percentage,attributionOf(row),row.apportionment_fraction??row.apportionment_ratio):0;}

// The apportionment block saved on the case result and shown on the VAT3 working.
export const VAT3_REVIEW_PREFIX='VAT3 reconciliation: ';
// Current template inspection: O_VAT_Due lines 16 (exempt only), 17 (common), 18 (common disallowance),
// 19 (deductible). The worksheet aggregates; the accounting records round individual signed rows.
// This estimate is a bridge, not a claim that we executed the official workbook or that a filing is ready.
export function vat3TemplateProjection(A){
 const applicable=Boolean(A.has_exempt||A.mixed_rows||Number(A.exempt_input));
 if(!applicable)return null;
 const direct=cents(A.exempt_input),mixed=cents(A.mixed_input),base=cents(A.taxable_input)+direct+mixed;
 const current=A.period_rule==='Current'&&A.method==='Actual ratio for the period'&&A.ratio_applied!=null;
 const allowed=!A.mixed_rows||current;
 // Estimate the printed O-line statutory formula using the exact period fraction.
 // This is still not execution of the external workbook, whose actual rounding must be checked separately.
 const f=fractionParts(A.ratio_fraction);
 const complement=f?{numerator:String(f.denominator-f.numerator),denominator:String(f.denominator)}:1-A.ratio_applied;
 const disallowed=allowed?(A.mixed_rows?claimCents(mixed,100,'Mixed',complement):0):null;
 const expected=disallowed==null?null:base-direct-disallowed;
 return {required:false,applicable,reference_version:'15.0.14',before_apportionment:kes(base),
  pre_apportionment_disallowed:kes(cents(A.input_vat_in_source)-base),
  line16_exempt:kes(direct),line17_common:kes(mixed),
  taxable_percent:current?Math.round(A.ratio_applied*10000)/100:null,
  line18_estimated:disallowed==null?null:kes(disallowed),line19_estimated:expected==null?null:kes(expected),
  ledger_input:A.claimed,estimated_difference:expected==null?null:kes(expected-cents(A.claimed))};
}

const worksheetMoney=v=>{
 // Reject blanks, arbitrary text, excessive precision or unsafe values; preserve signed credit notes.
 const s=String(v??'').trim();
 if(!/^-?\d+(?:\.\d{1,2})?$/.test(s))return null;
 const n=Number(s),c=Math.round(n*100);
 return Number.isSafeInteger(c)?c:null;
};
export function readVat3Review(value){
 const lines=String(value||'').split(/\r?\n/).filter(l=>l.startsWith(VAT3_REVIEW_PREFIX));
 if(lines.length!==1)return null;
 try{
  const r=JSON.parse(lines[0].slice(VAT3_REVIEW_PREFIX.length));
  if(!r||typeof r!=='object'||Array.isArray(r))return null;
  return Object.fromEntries(['version','method','document_id','line16','line17','line19','payable','carry_forward'].map(k=>[k,typeof r[k]==='string'?r[k].trim():typeof r[k]==='number'?String(r[k]):'']));
 }catch{return null;}
}
// Nexus reconciles reviewed KRA source data for accounting, not filing. The external VAT3
// comparison is optional; if supplied it must still be complete, project-linked and exact.
// This does not change statutory reviews, internal reconciliation or the maker-checker lock.
export function vat3Reconciliation(result,inputs={}){
 const projection=result.apportionment?.template_projection;
 if(!projection)return {record:null,issues:[]};
 const supplied=String(inputs.adjustment_basis||'').split(/\r?\n/).some(l=>l.startsWith(VAT3_REVIEW_PREFIX));
 if(!supplied)return {record:null,issues:[]};
 const record=readVat3Review(inputs.adjustment_basis),issues=[];
 if(!record)return {record:null,issues:['Correct or remove the incomplete optional external VAT3 comparison. Do not use estimated template values as a filing.']};
 if(!/^\d+(?:\.\d+){1,3}$/.test(record.version)||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(record.document_id))
  issues.push('Record the applicable VAT3 template version and link the reviewed worksheet in this project.');
 if(!['O_FIELDS','INVOICE_CLAIMS'].includes(record.method))issues.push('Choose exactly one VAT3 method: full eligible inputs with O lines 16 and 17, or invoice-level reduced claims with both O fields zero.');
 const match=(key,expected)=>worksheetMoney(record[key])!==null&&worksheetMoney(record[key])===worksheetMoney(expected);
 if(record.method==='O_FIELDS'&&(!match('line16',projection.line16_exempt)||!match('line17',projection.line17_common)))
  issues.push('VAT3 O lines 16 and 17 must equal the full reviewed direct-exempt and common input before apportionment.');
 if(record.method==='INVOICE_CLAIMS'&&(!match('line16',0)||!match('line17',0)))
  issues.push('For invoice-level reduced claims, O lines 16 and 17 must both be zero to prevent double apportionment.');
 if(!match('line19',result.eligible_input)||!match('payable',result.payable)||!match('carry_forward',result.carry_forward))
  issues.push('The actual VAT3 deductible input, final payable and credit carried forward must tie exactly to the reviewed case and ledger. Resolve differences with the Tax Lead; do not change source figures or invent a rounding adjustment.');
 return {record,issues};
}

export function apportionmentSummary(ratioInfo,applied,claimInfo){
 const summary={...ratioInfo,...applied,...Object.fromEntries(Object.entries(claimInfo).filter(([k])=>k!=='claims'))};
 return {...summary,template_projection:vat3TemplateProjection(summary)};
}

// Manual no-turnover ratios are exceptional and need a currently assigned, independent Manager or Partner.
// The server checks the assignment before locking; an approved case remains readable after an assignment ends.
export function apportionmentNeedsIndependentApproval(a){
 return !!a&&(a.has_exempt===true||Number(a.mixed_rows)>0||Number(a.exempt_input||0)!==0||String(a.method||'').startsWith('Recorded'));
}
export function manualVatRatioReviewAllowed({role,assigned,own}){
 return ['MANAGER','PARTNER'].includes(role)&&assigned===true&&own===false;
}

// Blockers the tax case raises. salesHaveExempt: the period's sales include exempt supplies.
export function apportionmentIssues({ratioInfo,applied,claimInfo,purchaseRows,overrideBasis}){
 const issues=[];
 if(claimInfo.missing_ratio)issues.push(applied.period_rule==='Transitional'?'The VAT period crosses the 27 December 2024 repeal of the former section 17(7). Refer mixed purchases to the Tax Lead for verified transitional treatment; do not submit this return or post the apportioned purchases.':applied.method==='Net-zero or negative turnover requires statutory review'?'The period contains taxable or exempt invoices or credits but the net turnover does not yield a valid apportionment ratio. Refer to the Tax Lead; do not replace the actual turnover with a no-sales override or post mixed purchases.':'Purchases marked as used for both taxable and exempt supplies need an apportionment ratio, but this period has no sales to work it out from. Record the ratio and its basis on the return.');
 if(applied.method.startsWith('Recorded')&&!String(overrideBasis||'').trim())issues.push('Explain the basis of the apportionment ratio recorded on the return.');
 if(ratioInfo.has_exempt){
  const open=(purchaseRows||[]).filter(r=>PURCHASE_DATASETS.includes(r.dataset)&&r.dataset!=='Non-eTIMS'&&r.decision==='Eligible'&&Number(r.normalized?.vat||0)!==0&&!ATTRIBUTIONS.includes(r.input_attribution)).length;
  if(open)issues.push(`This period has exempt sales. Confirm what each claimed purchase is used for (taxable, exempt or both) on ${open} purchase row(s) so input VAT is apportioned under section 17(6).`);
 }
 return issues;
}
