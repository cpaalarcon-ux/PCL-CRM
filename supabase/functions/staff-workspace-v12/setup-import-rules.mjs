// Bulk Import Setup Data: Client Name | KRA PIN | Activity Code | Year End Month | Confirmation Source (Partner decision 30 Nov 2026).
export const COLUMNS=['client_name','kra_pin','activity_code','year_end_month','confirmation_source'];
export const MAX_ROWS=400;
const PIN=/^[AP][0-9]{9}[A-Z]$/;
const MONTHS=['january','february','march','april','may','june','july','august','september','october','november','december'];
const SOURCES={BRS:'BRS',KRA:'KRA',ITAX:'KRA',CLIENT:'CLIENT'};
export const headKey=h=>String(h??'').replace(/\([^)]*\)/g,'').replace(/\*/g,'').trim().toLowerCase().replace(/[\s-]+/g,'_');
export function readMonth(v){
 if(v==null||String(v).trim()==='')return null;
 if(v instanceof Date)return v.getUTCMonth()+1;
 const s=String(v).trim().toLowerCase();
 if(/^\d{1,2}$/.test(s)){const n=Number(s);return n>=1&&n<=12?n:NaN;}
 const i=MONTHS.findIndex(m=>m===s||m.slice(0,3)===s);return i<0?NaN:i+1;
}
// rows: [{row,values}], codes: Set of valid activity codes. Returns {records,errors}. One error stops the whole file.
export function checkSetupRows(rows,codes){
 const records=[],errors=[],seen=new Map();
 if(rows.length>MAX_ROWS)errors.push({row:0,issue:`The file has more than ${MAX_ROWS} rows. Split it.`});
 for(const {row,values:v} of rows){
  const bad=(column,issue)=>errors.push({row,column,issue});
  const pin=String(v.kra_pin??'').trim().toUpperCase(),name=String(v.client_name??'').trim();
  if(!PIN.test(pin)){bad('KRA PIN',pin?`${pin} is not a valid KRA PIN.`:'The KRA PIN is required: clients are matched by PIN.');continue;}
  if(seen.has(pin)){bad('KRA PIN',`${pin} is already on row ${seen.get(pin)}. One row for each client.`);continue;}
  seen.set(pin,row);
  const code=String(v.activity_code??'').trim().toUpperCase()||null;
  if(code&&!codes.has(code)){bad('Activity Code',`${code} is not one of the firm’s activity codes.`);continue;}
  const month=readMonth(v.year_end_month);
  if(Number.isNaN(month)){bad('Year End Month','Use a month number 1 to 12 or a month name.');continue;}
  const raw=String(v.confirmation_source??'').trim().toUpperCase(),source=raw?SOURCES[raw]:null;
  if(raw&&!source){bad('Confirmation Source','Use BRS, KRA or Client.');continue;}
  if(month&&!source){bad('Confirmation Source','Say where the year end was confirmed: BRS, KRA or Client.');continue;}
  if(!code&&!month){bad('Activity Code','Give an activity code, a year end, or both.');continue;}
  records.push({row,pin,name,activity_code:code,year_end_month:month,confirmation_source:month?source:null});
 }
 return {records,errors};
}
// The person confirming must not be the person who uploaded, except the sole Partner of the firm.
export function confirmerAllowed({confirmerId,uploaderId,confirmerCategory,activePartners}){
 if(!['MANAGER','PARTNER'].includes(confirmerCategory))return {ok:false,error:'Only a Manager or Partner can confirm.'};
 if(confirmerId!==uploaderId)return {ok:true};
 if(confirmerCategory==='PARTNER'&&activePartners===1)return {ok:true,sole:true};
 return {ok:false,error:'A different Manager or Partner must confirm what you uploaded.'};
}
