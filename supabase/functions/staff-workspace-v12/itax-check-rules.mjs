// iTax check rules (client file step 5b, 11 Dec 2026). Pure functions shared by the server and the browser.
// The KRA account card turns amber when the last check is older than STALE_AFTER_DAYS; the TCC card warns TCC_ALERT_DAYS before expiry.
export const ITAX_TAX_HEADS=Object.freeze(['Income Tax Company','Income Tax Resident Individual','Income Tax Partnership','PAYE','VAT',
 'Rent Income (MRI)','Turnover Tax','Excise Duty','Withholding Tax','Other']);
export const TCC_STATUSES=Object.freeze(['Valid','Expired','None held','Application in process','Not checked']);
export const STALE_AFTER_DAYS=30;
export const TCC_ALERT_DAYS=30;

const DAY=86400000;
const dayNumber=iso=>Math.floor(Date.parse(String(iso).slice(0,10)+'T00:00:00Z')/DAY);

// Amounts are entered as KES with up to two decimals; commas are allowed. A blank amount is zero for a tax head and "not shown" for the
// other balances. Negative amounts are allowed (credits) but not beyond 1,000,000,000,000.
export function parseAmount(v,{blank=0}={}){
 if(v===null||v===undefined||String(v).trim()==='')return blank;
 const s=String(v).replace(/,/g,'').trim();
 if(!/^-?\d{1,13}(\.\d{1,2})?$/.test(s))return NaN;
 return Number(s);
}

// What the cards show about the latest check. today is an ISO date in Nairobi time.
export function itaxCheckState(check,today){
 if(!check)return {checked:false,stale:true,age_days:null,tcc:{status:'Not checked',days_left:null,alert:false}};
 const age=dayNumber(today)-dayNumber(check.checked_on);
 let tcc={status:check.tcc_status,days_left:null,alert:false};
 if(check.tcc_expires_on&&['Valid','Expired'].includes(check.tcc_status)){
  const left=dayNumber(check.tcc_expires_on)-dayNumber(today);
  tcc={status:left<0?'Expired':check.tcc_status,days_left:left,alert:left<=TCC_ALERT_DAYS};
 }else if(check.tcc_status==='None held')tcc.alert=true;
 return {checked:true,stale:age>STALE_AFTER_DAYS,age_days:age,tcc};
}

// Totals across tax heads, as numbers. Used for the KRA account card summary.
export function balanceTotals(rows){
 const t={main_balance:0,penalty_interest:0,advance_payment:0};
 for(const r of rows||[])for(const k of Object.keys(t))t[k]+=Number(r[k]||0);
 for(const k of Object.keys(t))t[k]=Math.round(t[k]*100)/100;
 return t;
}
