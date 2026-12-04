// Where each statement line sits in the IFRS for SMEs Accounting Standard, by Section. A reviewer's aid shown beside the statements, not printed on their face.
// Section numbers are the same in the Second Edition (2015, amended 2022) and the Third Edition (2025); only the titles of Sections 19 and 23 and some paragraph
// numbers inside the sections changed. So a reference here is a Section, never a paragraph: paragraph numbers differ by edition, and none is given until the
// Compliance Lead supplies a checked list for the edition in use.
export const SECTION_TITLES={4:'Statement of Financial Position',5:'Statement of Comprehensive Income and Income Statement',6:'Statement of Changes in Equity and Statement of Income and Retained Earnings',7:'Statement of Cash Flows',
 11:'Basic Financial Instruments',13:'Inventories',14:'Investments in Associates',16:'Investment Property',17:'Property, Plant and Equipment',18:'Intangible Assets other than Goodwill',19:'Business Combinations and Goodwill',
 20:'Leases',21:'Provisions and Contingencies',22:'Liabilities and Equity',23:'Revenue',24:'Government Grants',25:'Borrowing Costs',27:'Impairment of Assets',28:'Employee Benefits',29:'Income Tax',33:'Related Party Disclosures',34:'Specialised Activities'};
export const LINE_SECTIONS={
 'PL.REVENUE':[23],'PL.COST_SALES':[13],'PL.DEPREC':[17,18],'PL.FIN_COSTS':[11,25],'PL.FIN_INCOME':[11],'PL.GRANTS':[24],'PL.IMPAIR':[27],'PL.OTHER_INCOME':[5],'PL.OTHER_OPEX':[5],'PL.PROGRAMME':[5],'PL.STAFF':[28],'PL.TAX':[29],
 'SFP.ACCRUALS':[11],'SFP.BIO_C':[34],'SFP.BIO_NC':[34],'SFP.BORROW_C':[11],'SFP.BORROW_NC':[11],'SFP.CASH':[7,11],'SFP.CONTRACT_ASSET':[23],'SFP.DEFTAX':[29],'SFP.DEPOSITS':[23],'SFP.DIVIDENDS_PAY':[22],
 'SFP.DRAWINGS':[22],'SFP.FUND_ACCUM':[22],'SFP.FUND_DESIG':[22],'SFP.FUND_RESTR':[22],'SFP.GRANTS_ADV':[24],'SFP.GRANTS_REFUND':[24],'SFP.HEAD_OFFICE':[22],'SFP.INCOME_TAX':[29],'SFP.INTANG':[18,19],'SFP.INV':[13],
 'SFP.INVEST':[11,14],'SFP.INVPROP':[16],'SFP.LEASE_C':[20],'SFP.LEASE_NC':[20],'SFP.OTHER_REC':[11],'SFP.OTHER_STATUTORY':[11],'SFP.OVERDRAFT':[11],'SFP.OWNER_CAP':[22],'SFP.OWNER_CUR':[22],'SFP.PAYROLL_PAY':[28],
 'SFP.PPE':[17],'SFP.PROVISIONS':[21],'SFP.RELATED_PAY':[11,33],'SFP.RELATED_REC':[11,33],'SFP.RESERVES':[22],'SFP.RETAINED':[22],'SFP.REVAL':[17],'SFP.ROU':[20],'SFP.SHARE_CAP':[22],'SFP.SHARE_PREM':[22],
 'SFP.TAX_REC':[11],'SFP.TRADE_PAY':[11],'SFP.TRADE_REC':[11],'SFP.VAT':[11],'SFP.CURRENT_PROFIT':[22],'OCI.PROFIT':[5],'OCI.REVAL':[17]
};
export const STATEMENT_SECTIONS={profit_or_loss:[5],other_comprehensive_income:[5],financial_position:[4],changes_in_equity:[6],cash_flow:[7]};
export const sectionLabel=n=>`Section ${n} ${SECTION_TITLES[n]||''}`.trim();
export const refText=code=>(LINE_SECTIONS[code]||[]).map(n=>'Section '+n).join(' and ');
// The references for the lines a statement shows: [{statement,code,label,ref}] in statement order.
export function lineReferences(statements){
 const out=[];
 for(const key of ['profit_or_loss','other_comprehensive_income','financial_position']){
  const st=statements&&statements[key];if(!st)continue;
  for(const r of st.rows||[])if(r.kind==='line'&&r.code&&LINE_SECTIONS[r.code])out.push({statement:key,code:r.code,label:r.label,ref:refText(r.code),sections:LINE_SECTIONS[r.code].map(sectionLabel)});
 }
 return out;
}
