// Tax planning status report: pure rules (no database, no PDF). The actions file reads the figures and the gate; this file turns them into the report model, the printed reference and the wording.
// Nothing here posts a journal or changes a figure. The indicative income tax is a planning figure, never a return.
export const TPS_VERSION='tps-1';
export const TPS_KIND='Tax planning status';
export const REFERENCE_RE=/^TPS-[A-Z0-9]{6,20}-[0-9]{8}-[0-9]{2}$/;
const n=v=>{const x=Number(v);return Number.isFinite(x)?Math.round(x*100)/100:0;};
const FIELDS=['income','expenses','output_vat','input_vat','gross_pay','employer_nssf','employer_ahl','nita_cost','paye','shif','ahl','nssf','nita','net_wages','wht'];
export const clean=(f={})=>Object.fromEntries(FIELDS.map(k=>[k,n(f[k])]));
// The reference printed in the footer: TPS-<KRA PIN>-<yyyymmdd>-<nn>. A client without a PIN uses the start of its record id so that the reference is still unique.
export function referenceFor({pin,clientId,asOf,seq}){
 const base=String(pin||'').toUpperCase().replace(/[^A-Z0-9]/g,'')||String(clientId||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,10);
 const day=String(asOf||'').replace(/-/g,''),s=String(seq);
 return `TPS-${base}-${day}-${s.length<2?'0'+s:s}`;
}
// A column of the report from the raw figures.
export function column(raw,{company}){
 const f=clean(raw),profit=n(f.income-f.expenses),vat=n(f.output_vat-f.input_vat),payroll=n(f.paye+f.shif+f.ahl+f.nssf+f.nita);
 return {...f,profit,vat_payable:vat,payroll_remittances:payroll,
  indicative_tax:company&&profit>0?n(profit*0.30):null,
  paye_group:n(f.paye),housing_levy_total:n(f.ahl),statutory_total:n(vat+payroll+f.wht)};
}
// Status lights come from the gate checks and the facts the actions read. A blocker keeps the report a draft.
export function lights({checks=[],depreciationPosted=false,rentalIncome=false,kraAgreement=false}){
 const open=checks.filter(c=>c&&c.ok===false);
 const gate=!open.length;
 return [
  {code:'GATE',label:'Report checks',state:gate?'Pass':'Open',detail:gate?'Every check passes.':open.map(c=>`${c.label}: ${c.detail}`).join(' ')},
  {code:'DEPRECIATION',label:'Depreciation posted',state:depreciationPosted?'Pass':'Open',detail:depreciationPosted?'A depreciation expense is posted this year.':'No depreciation expense is posted yet, so profit and the indicative tax may be overstated.'},
  {code:'VAT_RENTAL',label:'VAT on rental income',state:rentalIncome?'Check':'Pass',detail:rentalIncome?'Rental income is recorded. Residential rent is exempt; commercial rent is standard rated. Confirm each tenancy.':'No rental income account is in use.'},
  {code:'KRA_AGREEMENT',label:'KRA ledger agreed',state:kraAgreement?'Pass':'Open',detail:kraAgreement?'The ERP position has been agreed with the KRA portal.':'Not recorded. Compare the VAT and PAYE positions with the KRA portal before relying on them.'}
 ];
}
export function actionsFrom(ls){return ls.filter(x=>x.state!=='Pass').map(x=>x.detail);}
export function buildModel({client,asOf,period,figures,checks,facts={}}){
 const company=/company|limited|ltd/i.test(String(client.legal_form||''));
 const month=column(figures.month,{company}),ytd=column(figures.ytd,{company}),ls=lights({checks,...facts});
 const blockers=ls.filter(x=>x.code==='GATE'&&x.state!=='Pass');
 return {version:TPS_VERSION,client:{name:client.name,pin:client.pin||null,legal_form:client.legal_form||null},as_of:asOf,period:{starts_on:period.starts_on,ends_on:period.ends_on},
  month_from:figures.month?.from||null,month,ytd,lights:ls,is_final:!blockers.length,status_word:blockers.length?'Draft':'Reviewed',
  next_actions:actionsFrom(ls),company,
  position:position({month,ytd,company}),
  explanation:EXPLANATION};
}
const kes=v=>'KES '+Math.round(v).toLocaleString('en-US');
function position({month,ytd,company}){
 const out=[];
 out.push(ytd.vat_payable>=0?`VAT: output VAT exceeds input VAT by ${kes(ytd.vat_payable)} for the year to date (${kes(month.vat_payable)} this month). It is due with the return by the 20th of the following month.`:`VAT: input VAT exceeds output VAT by ${kes(-ytd.vat_payable)} for the year to date. The excess is carried forward and is not refunded automatically.`);
 out.push(`Payroll taxes withheld: PAYE, SHIF, Housing Levy, NSSF and NITA total ${kes(ytd.payroll_remittances)} for the year to date (${kes(month.payroll_remittances)} this month). PAYE, SHIF and NSSF are due by the 9th of the following month.`);
 out.push(ytd.indicative_tax===null?(company?'Income tax: no taxable profit is recorded to date, so no indicative corporate tax arises.':'Income tax: for a partnership or sole proprietor the profit is taxed on the owners, so no entity tax is shown.'):`Income tax: profit to date is ${kes(ytd.profit)}; corporate tax at 30% is indicatively ${kes(ytd.indicative_tax)} before capital allowances, losses brought forward and instalments paid.`);
 out.push(ytd.wht>0?`Withholding tax: ${kes(ytd.wht)} is held to date and is paid to the KRA by the 20th of the following month.`:'Withholding tax: none is held to date.');
 return out;
}
const EXPLANATION=[
 'This report reads posted journals in the ledger. Opening balances are left out, so it shows what happened in the year, not what was brought forward.',
 'The month column covers the calendar month of the report date. The year-to-date column covers the whole financial year up to the report date. Month and year to date are not added together.',
 'VAT payable is output VAT less input VAT. Input VAT counts only where the purchase has valid evidence; confirm eTIMS and supplier invoices before filing.',
 'Payroll taxes are the amounts withheld or accrued: PAYE, SHIF at 2.75% of gross pay, Housing Levy at 1.5% from employee and employer, NSSF and NITA. Employer costs are in expenses already.',
 'The indicative income tax is a planning figure at 30% for companies. It does not include capital allowances, losses, instalment tax paid or withholding tax credits.',
 'A Manager or Partner who did not generate this report confirms the tax positions. The confirmation, with names and times, is kept in the register and found by the reference in the footer.'
];
