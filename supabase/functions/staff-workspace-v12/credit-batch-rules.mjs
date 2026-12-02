// Tax credits brought forward from a workbook: pure rules, no database.
// One row is one credit entry for the tax credit register: KRA PIN, client name, credit type, the period it arises in, the certificate or payment reference and the amount in the ERP.
// An entry loaded here is exactly what the one-at-a-time form creates: PENDING, entered by the uploader. A different person still checks it against iTax and a Manager or Partner still approves it.
export const MAX_CREDIT_ROWS=400;
const PIN=/^[A-Z][0-9]{9}[A-Z]$/;
const s=v=>String(v??'').replace(/\s+/g,' ').trim(),low=v=>s(v).toLowerCase();
export const TYPE_NAMES={'vat carried forward':'VAT_CARRIED_FORWARD','vat credit carried forward':'VAT_CARRIED_FORWARD','withholding vat':'WHT_VAT','wht vat':'WHT_VAT','withholding income tax':'WHT_INCOME_TAX','wht income tax':'WHT_INCOME_TAX','instalment tax':'INSTALMENT_TAX','installment tax':'INSTALMENT_TAX','income tax carried forward':'INCOME_TAX_CARRIED_FORWARD','income tax credit carried forward':'INCOME_TAX_CARRIED_FORWARD'};
export function creditKey(h){
 const t=low(String(h??'').replace(/\([^)]*\)/g,'').replace(/\*/g,''));
 if(t==='kra pin')return 'pin';if(t==='client name')return 'name';if(t==='credit type'||t==='type')return 'type';
 if(t==='period start'||t==='from')return 'start';if(t==='period end'||t==='to')return 'end';
 if(t==='reference'||t==='source reference'||t==='certificate or payment reference')return 'reference';if(t==='amount'||t==='amount in the erp'||t==='erp amount')return 'amount';
 return null;
}
export const CREDIT_KEYS=['pin','name','type','start','end','reference','amount'];
export function readDay(v){
 if(v instanceof Date)return Number.isNaN(v.getTime())?null:v.toISOString().slice(0,10);
 const t=s(v);let y,m,d,x;if(!t)return null;
 if((x=/^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t)))[y,m,d]=[x[1],x[2],x[3]];else if((x=/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(t)))[d,m,y]=[x[1],x[2],x[3]];else return null;
 const iso=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`,dt=new Date(iso+'T00:00:00Z');
 return !Number.isNaN(dt.getTime())&&dt.toISOString().slice(0,10)===iso?iso:null;
}
export function readAmount(v){
 if(typeof v==='number')return Number.isFinite(v)&&v>=0&&v<=1e12?Math.round(v*100)/100:null;
 const t=s(v).replace(/^KES\s*/i,'').replace(/,/g,'');if(!/^\d+(\.\d{1,2})?$/.test(t))return null;const n=Number(t);return n<=1e12?n:null;
}
export function checkCreditRows(rows){
 const errors=[],records=[],seen=new Map();let blank=0;
 for(const {row,values:v} of rows){
  if(CREDIT_KEYS.every(k=>!s(v[k]))){blank++;continue;}
  const at=(column,issue,suggestion=null)=>errors.push({row,column:'Credits · '+column,issue,suggestion});
  const pin=s(v.pin).replace(/\s+/g,'').toUpperCase();
  if(!PIN.test(pin)){at('KRA PIN','The KRA PIN is missing or not in the PIN format.','For example A123456789B.');continue;}
  if(!s(v.name)){at('Client name','The client name is missing.','It is the second check that the PIN is the right client.');continue;}
  const type=TYPE_NAMES[low(v.type)]||(Object.values(TYPE_NAMES).includes(s(v.type).toUpperCase())?s(v.type).toUpperCase():null);
  if(!type){at('Credit type','Choose one of: VAT carried forward, Withholding VAT, Withholding income tax, Instalment tax, Income tax carried forward.');continue;}
  const start=readDay(v.start),end=readDay(v.end);
  if(!start||!end||end<start){at('Period','Give the period the credit arises in as dates (for example 2026-01-01 to 2026-01-31), end on or after start.');continue;}
  const reference=s(v.reference);if(reference.length<3||reference.length>200){at('Reference','Give the certificate, receipt or payment reference (3 to 200 characters).');continue;}
  const amount=readAmount(v.amount);if(amount===null){at('Amount','Write the amount as a number of zero or more, for example 41120.50.');continue;}
  const key=`${pin}|${type}|${reference.toLowerCase()}`;
  if(seen.has(key)){at('Reference',`This certificate or payment is also on row ${seen.get(key)}. Enter it once.`);continue;}
  seen.set(key,row);records.push({row,pin,name:s(v.name),credit_type:type,period_start:start,period_end:end,source_reference:reference,erp_amount:amount});
 }
 if(records.length+errors.length>MAX_CREDIT_ROWS)errors.unshift({row:0,column:'Credits',issue:`The sheet has more than ${MAX_CREDIT_ROWS} rows. Split it into files of ${MAX_CREDIT_ROWS} or fewer.`,suggestion:null});
 return {records,errors,blank};
}
