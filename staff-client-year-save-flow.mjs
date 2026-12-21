// The server remains responsible for rights, verified year-end, chart checks and overlap protection.
// Creating a financial year is a write. Never retry it automatically or calculate a report as part of its confirmation.
export function createClientYearSaveFlow({projectId,request,onSaved}){
 return {
  options:{refreshWorkspace:false,successMessage:'Client year saved successfully.'},
  async save(form){
   const values=Object.fromEntries(form);
   const input={action:'ledger_period_create',project_id:projectId,starts_on:values.starts_on,ends_on:values.ends_on};
   const result=await request(input);
   if(typeof result?.period_id!=='string'||!result.period_id)throw Error('No new year reference was returned. Open the client accounting year list to verify the saved year before trying again.');
   return {period_id:result.period_id,project_id:projectId,starts_on:input.starts_on,ends_on:input.ends_on};
  },
  afterSave(result){onSaved(result);}
 };
}

// A date-only financial-year suggestion. Do not rely on a calendar-year
// constant or a browser timezone; dates stay editable and the server still
// validates the verified year-end, accounting eligibility and overlap.
function calendarDate(year,month,day){
 if(!Number.isInteger(year)||year<1000||year>9999||!Number.isInteger(month)||month<1||month>12||!Number.isInteger(day)||day<1||day>31)return '';
 const date=new Date(Date.UTC(year,month-1,day));
 return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day?date.toISOString().slice(0,10):'';
}
function dateOnly(value){
 const s=typeof value==='string'?value.slice(0,10):'';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';
 const [year,month,day]=s.split('-').map(Number);
 return calendarDate(year,month,day)===s?s:'';
}
function nextDay(value){
 const d=new Date(value+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);
 const s=d.toISOString().slice(0,10);
 return dateOnly(s);
}
export function suggestClientFinancialYear({yearEndMonth,yearEndDay,periods=[],latestClientEnd=null,now=new Date()}={}){
 const month=Number(yearEndMonth),day=Number(yearEndDay);
 const blank=reason=>({starts_on:'',ends_on:'',reason});
 if(!calendarDate(2000,month,day))return blank('Confirm the verified financial year-end in the client profile first.');
 const rawEnds=[...periods.map(p=>p?.ends_on),...(latestClientEnd?[latestClientEnd]:[])];
 const ends=rawEnds.map(dateOnly);
 if(ends.some(end=>!end))return blank('An existing year has an invalid date. Check the year list before creating another.');
 const latest=ends.sort().at(-1);
 if(latest){
  const start=nextDay(latest);
  if(!start)return blank('No further supported financial year can be suggested.');
  let year=Number(start.slice(0,4)),end=calendarDate(year,month,day);
  if(end&&end<start)end=calendarDate(++year,month,day);
  if(!end)return {starts_on:start,ends_on:'',reason:'The verified year-end is not a valid date in the next financial year. Confirm the client profile before saving.'};
  return {starts_on:start,ends_on:end,reason:''};
 }
 const year=Number(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric'}).format(now));
 const end=calendarDate(year,month,day),previous=calendarDate(year-1,month,day);
 if(!end||!previous)return blank('The verified year-end cannot be represented in this financial year. Confirm the client profile before saving.');
 return {starts_on:nextDay(previous),ends_on:end,reason:''};
}
