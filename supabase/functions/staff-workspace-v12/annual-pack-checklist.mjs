// The disclosure checklist (ICPAK alignment, build 6). A guide for the reviewer: for each disclosure the standard asks of an entity like this one, whether the pack has it. It is advice and never holds a pack back;
// the Compliance Lead decides which gaps matter. References are to the Section of the IFRS for SMEs Accounting Standard, which is the same in each edition; paragraph numbers differ between editions
// and are not given here, so the reviewer opens the edition the pack is prepared under. The wording of each item is the ERP's own.
export const CHECKLIST_VERSION='disclosure-checklist-v1';
const FW='IFRS for SMEs Accounting Standard';
const COMPANY='Company',OTHER='Other';
// when: a note family that must be on the statements, a legal form list, or both. by: where the pack meets it, a wording section key or an approved disclosure code.
const ITEMS=[
 {code:'GENERAL_INFO',ref:'Section 8 Notes to the financial statements',text:'The entity, where it is based and its principal activity',section:'REPORTING_ENTITY',disclosure:'PRINCIPAL_ACTIVITY'},
 {code:'BASIS',ref:'Section 3 Financial statement presentation',text:'A statement of compliance with the standard and the basis of preparation',section:'BASIS_OF_PREPARATION'},
 {code:'GOING_CONCERN',ref:'Section 3 Financial statement presentation',text:'The assessment of going concern and any material uncertainty',disclosure:'GOING_CONCERN'},
 {code:'CURRENCY',ref:'Section 30 Foreign currency translation',text:'The functional and presentation currency',section:'FUNCTIONAL_CURRENCY'},
 {code:'ESTIMATES',ref:'Section 8 Notes to the financial statements',text:'The judgements and the main sources of estimation uncertainty',section:'ESTIMATES_JUDGEMENTS'},
 {code:'SCOPE',ref:'Section 1 Small and medium-sized entities',text:'The matters the statements do not cover',section:'SCOPE_STATEMENT'},
 {code:'POL_REVENUE',ref:'Section 23 Revenue',text:'The policy for recognising revenue',when:{note:'REVENUE'},section:'POLICY_REVENUE'},
 {code:'POL_PPE',ref:'Section 17 Property, plant and equipment',text:'The depreciation method and rates',when:{note:'PPE'},section:'POLICY_PPE'},
 {code:'POL_LEASES',ref:'Section 20 Leases',text:'The policy for leases',when:{note:'LEASES'},section:'POLICY_LEASES'},
 {code:'POL_INVENTORY',ref:'Section 13 Inventories',text:'The cost formula for inventories',when:{note:'INV'},section:'POLICY_INVENTORY'},
 {code:'POL_INVPROP',ref:'Section 16 Investment property',text:'How investment property is measured',when:{note:'INVPROP'},section:'POLICY_INVPROP'},
 {code:'POL_INTANG',ref:'Section 18 Intangible assets other than goodwill, and Section 19 Business combinations and goodwill',text:'The amortisation period and method for intangible assets and goodwill',when:{note:'INTANG'},section:'POLICY_INTANG'},
 {code:'POL_IMPAIRMENT',ref:'Section 27 Impairment of assets',text:'The policy for impairment of assets',when:{note:'PPE'},section:'POLICY_IMPAIRMENT'},
 {code:'POL_INVEST',ref:'Section 11 Basic financial instruments, Section 12 Other financial instrument issues and Section 14 Investments in associates',text:'How investments are measured',when:{note:'INVEST'},section:'POLICY_INVEST'},
 {code:'POL_BORROWING',ref:'Section 25 Borrowing costs',text:'The policy for borrowing costs',when:{note:'BORROW'},section:'POLICY_BORROWING_COSTS'},
 {code:'POL_PROVISIONS',ref:'Section 21 Provisions and contingencies',text:'The policy for provisions',when:{note:'PROV'},section:'POLICY_PROVISIONS'},
 {code:'POL_STAFF',ref:'Section 28 Employee benefits',text:'The policy for employee benefits',when:{note:'STAFF'},section:'POLICY_STAFF'},
 {code:'POL_TAX',ref:'Section 29 Income tax',text:'The policy for current tax',when:{note:'TAX',forms:[COMPANY,OTHER]},section:'POLICY_TAX'},
 {code:'POL_DEFTAX',ref:'Section 29 Income tax',text:'The policy for deferred tax',when:{note:'TAX',forms:[COMPANY,OTHER]},section:'POLICY_DEFERRED_TAX'},
 {code:'SHARE_CAPITAL',ref:'Section 4 Statement of financial position and Section 22 Liabilities and equity',text:'The authorised and issued shares, par value and shares issued in the year',when:{forms:[COMPANY]},disclosure:'SHARE_CAPITAL'},
 {code:'DIVIDENDS',ref:'Section 22 Liabilities and equity',text:'Dividends paid in the year and proposed after the year end',when:{forms:[COMPANY]},disclosure:'DIVIDENDS'},
 {code:'TAX_NOTE',ref:'Section 29 Income tax',text:'The components of the tax charge, the reconciliation to the profit before tax and the deferred tax',when:{note:'TAX',forms:[COMPANY,OTHER]},disclosure:'TAX_NOTE'},
 {code:'BORROWINGS',ref:'Section 11 Basic financial instruments and Section 22 Liabilities and equity',text:'The terms, security and repayment of each borrowing, and any default in the year',when:{note:'BORROW'},disclosure:'BORROWINGS_TERMS'},
 {code:'PROVISIONS',ref:'Section 21 Provisions and contingencies',text:'The movement in each provision, with the timing and uncertainty of the payments',when:{note:'PROV'},disclosure:'PROVISIONS_MOVEMENT'},
 {code:'EMPLOYEE_BENEFITS',ref:'Section 28 Employee benefits',text:'The post-employment plans and any defined benefit obligation',when:{note:'STAFF'},disclosure:'POST_EMPLOYMENT'},
 {code:'COMMITMENTS',ref:'Section 20 Leases and Section 21 Provisions and contingencies',text:'Lease and capital commitments, by period',disclosure:'COMMITMENTS'},
 {code:'CONTINGENCIES',ref:'Section 21 Provisions and contingencies',text:'Contingent liabilities and contingent assets',disclosure:'CONTINGENCIES'},
 {code:'EVENTS_AFTER',ref:'Section 32 Events after the end of the reporting period',text:'Events after the reporting period, adjusting and non-adjusting',disclosure:'EVENTS_AFTER'},
 {code:'RELATED_PARTIES',ref:'Section 33 Related party disclosures',text:'Related party transactions and balances, and key management compensation',disclosure:'RELATED_PARTIES'}
];
export const CHECKLIST_CODES=ITEMS.map(i=>i.code);
// sections: the assembled wording sections [{key,text}]; declarations: {code:{status,state}} as the pack reads them; noteRefs: the note families on the statements.
export function buildChecklist({reporting,form,noteRefs=[],sections=[],declarations={},stale=[]}){
 if(!reporting||reporting.framework!==FW)return null;
 const refs=new Set(noteRefs),have=new Set(sections.filter(s=>s.text).map(s=>s.key));
 const items=[];
 for(const i of ITEMS){
  const w=i.when||{};
  if((w.note&&!refs.has(w.note))||(w.forms&&!w.forms.includes(form))){items.push({code:i.code,reference:i.ref,text:i.text,status:'Not applicable'});continue;}
  const approved=i.disclosure&&declarations[i.disclosure]&&declarations[i.disclosure].status==='Approved'&&!stale.includes(i.disclosure);
  const inSection=i.section&&have.has(i.section);
  const met=!!(approved||inSection);
  items.push({code:i.code,reference:i.ref,text:i.text,status:met?'Met':'Not met',where:met?(inSection?'Standard wording':'Declared disclosure'):null});
 }
 const applicable=items.filter(x=>x.status!=='Not applicable'),unmet=applicable.filter(x=>x.status==='Not met');
 return {version:CHECKLIST_VERSION,framework:reporting.framework,edition:reporting.edition||null,items,applicable:applicable.length,met:applicable.length-unmet.length,unmet:unmet.length,
  note:'A guide for the reviewer. It never holds the pack back. References are to the Section of the standard; open the edition the pack is prepared under for the paragraph numbers.'};
}
