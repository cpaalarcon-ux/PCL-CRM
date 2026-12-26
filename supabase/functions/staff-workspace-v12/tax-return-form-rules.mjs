// Return form by iTax section (Tax & Returns working area, step 2, 17 Dec 2026). Pure rules: the server passes one tax period's
// reviewed rows, its result and the issues the existing tax calculation already raises; these rules lay them out the way the
// iTax return reads (VAT3 sections B to O), with internal checks and the blockers that stop Calculate and Submit.
// Read only. Every figure comes from records already reviewed or posted through the existing intake screens; each section says
// which intake screen it comes from, so a wrong figure is corrected there, never typed over here.
// There is no comparison with KRA pre-filled returns: the ERP's reviewed records are the single source of truth.
import {vat3Schedules,SALES_SCHEDULES,PURCHASE_SCHEDULES,OUTSIDE_SCOPE_SHEET} from './vat3-rules.mjs';

const kes=v=>Math.round((Number(v)||0)*100)/100;
// Where each part of the return comes from. `screen` names the existing intake screen; the filing pack links to it.
export const COMES_FROM=Object.freeze({
 sales:{screen:'Sales register',detail:'eTIMS or Excel sales import (Import, Mapping, Review, Post) or direct entry (Draft, Post)'},
 purchases:{screen:'Purchase register',detail:'Purchase import with account mapping and review, or direct entry (Draft, Post)'},
 credits:{screen:'Credit register',detail:'Withholding certificates checked on iTax and reconciled'},
 previous:{screen:'Previous return',detail:'Credit carried forward from the last locked or filed return'},
 case:{screen:'Return adjustments',detail:'Adjustments and reverse charge entered on this return, with their evidence'},
 payroll:{screen:'Payroll register',detail:'Reviewed payroll register or confirmed payroll summary'},
 annual:{screen:'Annual computation',detail:'Posted ledger, tax adjustments and reliefs on the annual computation'},
});

// Blocker groups, in the order a preparer clears them.
export const BLOCKER_GROUPS=Object.freeze([
 ['sources','Source data not uploaded or not reviewed'],
 ['mapping','Rows not mapped or classified'],
 ['credits','Credits not reconciled'],
 ['evidence','Evidence and explanations missing'],
 ['other','Other checks'],
]);
export function blockerGroup(issue){
 const t=String(issue||'');
 if(/credit|withholding|certificate/i.test(t))return 'credits';
 if(/mapping|classification|VAT treatment|rate|classified|need mapping/i.test(t))return 'mapping';
 if(/upload|source|import|summary|eTIMS coverage|reviewer decisions|register|payroll rows/i.test(t))return 'sources';
 if(/explain|evidence|link|record the|provide|confirm/i.test(t))return 'evidence';
 return 'other';
}
export function groupBlockers(issues){
 const out=BLOCKER_GROUPS.map(([key,label])=>({key,label,items:[]}));
 for(const i of issues||[])out.find(g=>g.key===blockerGroup(i)).items.push(String(i));
 return out.filter(g=>g.items.length);
}

const SECTION_SOURCE={B:'sales',C:'sales',D1:'sales',E:'sales',F:'purchases',G:'purchases',H:'purchases',I:'purchases'};

// VAT3 by section. rows: the period's source rows (as the tax calculation reads them); result: the case result.
export function vatReturnForm({rows,result,inputs}){
 const v=vat3Schedules({rows,result,inputs});
 const R=result||{};
 const sheet=prefix=>v.sheets.find(s=>s[0].startsWith(prefix+' '));
 const section=(letter,label,isPurchase)=>{const s=sheet(letter),lines=s?s[2].slice(0,-1):[],tot=s?s[2].at(-1):[];
  return {section:letter,label,lines:lines.length,taxable:kes(tot[5]),vat:kes(tot[6]),...(isPurchase?{input:kes(tot[8]),claimed:kes(tot[11])}:{}),comes_from:COMES_FROM[SECTION_SOURCE[letter]]};};
 const sections=[...SALES_SCHEDULES.map(([l,,label])=>section(l,label,false)),...PURCHASE_SCHEDULES.map(([l,,label])=>section(l,label,true)),
  {section:'J',label:'Imported services (reverse charge)',lines:0,vat:kes(R.reverse_charge??inputs?.reverse_charge),comes_from:COMES_FROM.case},
  {section:'L',label:'VAT withheld (credit)',lines:0,vat:kes(R.withholding_credit??inputs?.withholding_credit),comes_from:COMES_FROM.credits}];
 const outside=v.sheets.find(s=>s[0]===OUTSIDE_SCOPE_SHEET)?.[2]||[];
 const summary=[['Output VAT',R.output],['Input VAT claimed',R.eligible_input],
  ...(R.apportionment?.template_projection?[['O line 16 · input for exempt supplies only',R.apportionment.template_projection.line16_exempt],['O line 17 · input for both',R.apportionment.template_projection.line17_common]]:[]),
  ...(R.apportionment?[['Input VAT not claimed under apportionment',kes(R.apportionment.exempt_input)+kes(R.apportionment.mixed_not_claimed)]]:[]),
 ['Reverse charge',R.reverse_charge??0],['Credit brought forward',R.opening_credit??0],
  ['VAT withheld credit',R.withholding_credit??0],['Adjustments',R.adjustments??0],['Net VAT',R.net],['VAT payable',R.payable],['Credit carried forward',R.carry_forward]]
  .map(([label,value])=>({label,value:value==null||value===''?null:kes(value)}));
 const checks=[
  {label:'Output VAT on the sections equals the return',ok:v.tie_out.output_difference===0,detail:v.tie_out.output_difference?`Difference KES ${v.tie_out.output_difference}`:'Agrees'},
  {label:'Input VAT on the sections equals the return',ok:v.tie_out.input_difference===0,detail:v.tie_out.input_difference?`Difference KES ${v.tie_out.input_difference}`:'Agrees'},
  {label:'Input VAT on sections F to I equals the input apportioned in section O',ok:!v.tie_out.section_difference,detail:v.tie_out.section_difference?`Difference KES ${v.tie_out.section_difference}`:'Agrees'},
  {label:'Every line has a VAT treatment',ok:v.tie_out.unclassified===0,detail:v.tie_out.unclassified?`${v.tie_out.unclassified} line(s) without a VAT rule`:'All classified'},
 ];
 // Apportionment (section 17(6)): the ratio on the return must agree to the taxable and exempt sales on sections B to E.
 const A=R.apportionment||null;
 if(A){
  const val=l=>sections.find(s=>s.section===l)?.taxable||0,taxable=kes(val('B')+val('C')+val('D1')),total=kes(taxable+val('E'));
  const fromSections=total>0?Math.round(taxable/total*10000)/10000:null,ok=fromSections===(A.ratio??null);
  checks.push({label:'Apportionment ratio agrees to sections B to E',ok,detail:ok?(A.ratio==null?'No sales in the period':`${kes(A.ratio*10000)}%`):`Sections give ${fromSections==null?'no ratio':kes(fromSections*10000)+'%'}, the return uses ${A.ratio==null?'no ratio':kes(A.ratio*10000)+'%'}`});
 }
 const totalLines=sections.reduce((t,s)=>t+s.lines,0)+outside.length;
 const nil=totalLines===0&&kes(R.output)===0&&kes(R.eligible_input)===0;
 return {form:'VAT3',sections,outside_scope_lines:outside.length,summary,checks,nil,skipped:v.counts.skipped,apportionment:A};
}

// Any other return: the computed figures in the order the calculation gives them.
export function genericReturnForm({kind,result}){
 const R=result||{},label=k=>k.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
 const lines=Object.entries(R).filter(([k,v])=>typeof v==='number'||(typeof v==='string'&&v!==''&&!isNaN(Number(v))&&k!=='testing_only')).map(([k,v])=>({label:label(k),value:kes(v)}));
 const source=kind==='PAYE'||['Housing levy','SHIF','NSSF','NITA','Fringe benefit','Deemed interest'].includes(kind)?COMES_FROM.payroll:['Company','Partnership','Individual'].includes(kind)?COMES_FROM.annual:COMES_FROM.case;
 const nil=lines.length>0&&lines.every(l=>l.value===0);
 return {form:kind,sections:[{section:'Computation',label:`${kind} computation`,comes_from:source,lines:lines.length}],summary:lines,checks:[],nil};
}

export function returnForm({kind,rows,result,inputs,issues,status}){
 const form=kind==='VAT'?vatReturnForm({rows,result,inputs}):genericReturnForm({kind,result});
 const blockers=['Draft','Returned'].includes(status)?groupBlockers(issues):[];
 return {...form,kind,status,blockers,blocker_count:blockers.reduce((t,g)=>t+g.items.length,0),
  can_submit:['Draft','Returned'].includes(status)&&!blockers.length&&form.checks.every(c=>c.ok)};
}

// Filing pack identity (step 5). The internal reference names the return the same way every time:
// RTN-<client PIN>-<tax kind>-<YYYY-MM of the period start>-A<amendment no> (A0 is the original return).
export function internalRef({pin,kind,starts_on,amendment_no=0}){
 const k=String(kind||'TAX').toUpperCase().replace(/[^A-Z0-9]+/g,'');
 return `RTN-${pin||'NOPIN'}-${k}-${String(starts_on||'').slice(0,7)}-A${Number(amendment_no)||0}`;
}
// The watermark printed across the filing pack. Only a Filed return prints without one.
export function packWatermark(status){
 if(status==='Filed')return '';
 if(status==='Locked')return 'APPROVED · NOT YET FILED ON iTax';
 return 'DRAFT · NOT FOR FILING';
}
// Statutory files (NSSF, SHIF, P10) generated for the months of the period. A later file of the same kind for the same month
// replaces the earlier one: the earlier file is kept and marked replaced, never deleted.
export function statutoryHistory(files){
 const list=[...(files||[])].sort((a,b)=>String(a.generated_at).localeCompare(String(b.generated_at)));
 const latest=new Map();for(const f of list)latest.set(`${f.file_kind}|${String(f.month).slice(0,7)}`,f.export_id);
 return list.map(f=>({...f,replaced:latest.get(`${f.file_kind}|${String(f.month).slice(0,7)}`)!==f.export_id}));
}
// The amendment chain for one period: the original return and each numbered amendment, in order, with what replaced what.
export function amendmentChain(cases){
 const list=[...(cases||[])].sort((a,b)=>Number(a.amendment_no)-Number(b.amendment_no));
 return list.map((c,i)=>({...c,label:Number(c.amendment_no)?`Amendment ${c.amendment_no}`:'Original return',
  superseded_by:list[i+1]&&list[i+1].amends_case_id===c.case_id&&['Locked','Filed'].includes(list[i+1].status)?list[i+1].amendment_no:null}));
}
