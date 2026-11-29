// KYC profiles from the Clients sheet of the client alignment workbook: pure rules, no database.
// One row is one client's screening result: risk rating, PEP status, conflict review, screening date and source, and who did the screening.
// A row with none of those filled is "not ready yet" and is left for a later load; a row that is part-filled is an error, so nothing is half-recorded.
export const MAX_PROFILE_ROWS=400;
const RISKS=['Low','Medium','High'],PEPS=['Not a PEP','PEP','Family member or close associate of a PEP'];
const s=v=>String(v??'').replace(/\s+/g,' ').trim(),low=v=>s(v).toLowerCase();
const PIN=/^[A-Z][0-9]{9}[A-Z]$/;
// Headings carry stars and hints, e.g. "Risk rating *" and "PEP: who, and the relationship". Reduce each to a plain key.
export function profileKey(h){
 const t=low(String(h??'').replace(/\([^)]*\)/g,'').replace(/\*/g,''));
 if(t==='kra pin')return 'pin';if(t==='client name')return 'name';if(t==='risk rating')return 'risk';if(t==='pep status')return 'pep';
 if(t.startsWith('pep:'))return 'pep_note';if(t.startsWith('conflict'))return 'conflict';if(t==='screening date')return 'date';
 if(t.startsWith('screening result'))return 'result';if(t==='prepared by')return 'by';if(t.startsWith('legal structure'))return 'structure';
 return null;
}
export const PROFILE_KEYS=['pin','name','risk','pep','pep_note','conflict','date','result','by','structure'];
export function readDate(v){
 if(v instanceof Date)return Number.isNaN(v.getTime())?null:v.toISOString().slice(0,10);
 const t=s(v);if(!t)return '';
 let y,m,d,x;
 if((x=/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(t)))[y,m,d]=[x[1],x[2],x[3]];
 else if((x=/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(t)))[d,m,y]=[x[1],x[2],x[3]];
 else return null;
 const iso=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`,dt=new Date(iso+'T00:00:00Z');
 return !Number.isNaN(dt.getTime())&&dt.toISOString().slice(0,10)===iso?iso:null;
}
export function addMonths(iso,n){const d=new Date(iso+'T00:00:00Z'),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return d.toISOString().slice(0,10);}
// Next review: 24 months from screening for a Low-risk client who is not a PEP, 12 months otherwise. This follows the firm’s two-year full review in the onboarding template, with a
// shorter cycle for higher risk. It is a loader default, shown for every client in the preview, and the Manager can change it on the client’s KYC file before verifying.
export const reviewDue=(screened,risk,pep)=>addMonths(screened,risk==='Low'&&pep==='Not a PEP'?24:12);
export const entityFor=structure=>({'Limited Company':'Company','Partnership':'Partnership','Individual':'Sole proprietor'})[s(structure)]||'Other';
// The workbook writes the colleague as “NAME-PCL0013” or “NAME (PLC0013)”. The number is dropped and the name alone is matched, because staff numbers have been mistyped before.
export const staffName=v=>low(String(v).replace(/\s*[-–(]?\s*P[CL]{2}\d{4}\)?\s*$/i,''));
// rows: [{row,values}] keyed by PROFILE_KEYS. ctx: {staff:[{staff_id,full_name}], today}. Returns {errors,notices,records,not_ready}.
export function checkProfileRows(rows,ctx){
 const errors=[],notices=[],records=[],seen=new Set();let notReady=0;
 const err=(row,column,issue,suggestion=null)=>errors.push({row,column:'Clients · '+column,issue,suggestion});
 if(rows.length>MAX_PROFILE_ROWS)err(1,'Rows',`The sheet has ${rows.length} client rows. Load up to ${MAX_PROFILE_ROWS} at a time.`,'Split the workbook.');
 const staffBy=new Map();for(const m of ctx.staff){const k=low(m.full_name);staffBy.set(k,[...(staffBy.get(k)||[]),m.staff_id]);}
 for(const {row,values:v} of rows.slice(0,MAX_PROFILE_ROWS)){
  const pin=s(v.pin).replace(/\s+/g,'').toUpperCase(),name=s(v.name);
  if(!pin&&!name)continue;
  if(!PIN.test(pin)){err(row,'KRA PIN',pin?`${pin} is not a valid KRA PIN.`:'The KRA PIN is blank.','A KRA PIN is a letter, nine digits and a letter.');continue;}
  if(!name){err(row,'Client name','The client name is blank.',null);continue;}
  if(!['risk','pep','pep_note','date','result','by'].some(k=>s(v[k]))){notReady++;continue;}
  const risk=RISKS.find(r=>low(r)===low(v.risk)),pep=PEPS.find(p=>low(p)===low(v.pep)),conflict=low(v.conflict);
  if(!risk)err(row,'Risk rating',s(v.risk)?`“${s(v.risk)}” is not Low, Medium or High.`:`${name}: the risk rating is blank.`,'Choose from the list.');
  if(!pep)err(row,'PEP status',s(v.pep)?`“${s(v.pep)}” is not a recognised PEP status.`:`${name}: the PEP status is blank.`,'Choose Not a PEP, PEP, or Family member or close associate of a PEP.');
  else if(pep!=='Not a PEP'&&s(v.pep_note).length<10)err(row,'PEP: who, and the relationship',`${name}: say who the PEP is and the relationship, in at least 10 characters.`,null);
  if(!['yes','no'].includes(conflict))err(row,'Conflict and independence review',s(v.conflict)?`“${s(v.conflict)}” is not Yes or No.`:`${name}: the conflict review is blank.`,'Enter Yes or No.');
  const date=readDate(v.date);
  if(date===null)err(row,'Screening date',`“${s(v.date)}” is not a date.`,'Use dd/mm/yyyy.');else if(!date)err(row,'Screening date',`${name}: the screening date is blank.`,null);else if(date>ctx.today)err(row,'Screening date','The screening date cannot be in the future.',null);
  if(!s(v.result))err(row,'Screening result and source',`${name}: the screening result and source is blank.`,'Say what was checked and where the result is filed.');
  else if(s(v.result).length>2000)err(row,'Screening result and source','The text is over 2000 characters.',null);
  let by=null;
  if(!s(v.by))err(row,'Prepared by',`${name}: say which colleague did the screening.`,'Enter the colleague’s name.');
  else{const m=staffBy.get(staffName(v.by))||[];if(!m.length)err(row,'Prepared by',`“${s(v.by)}” is not an active member of staff.`,'Type the name exactly as it appears in the staff list.');else if(m.length>1)err(row,'Prepared by',`“${s(v.by)}” matches ${m.length} staff members.`,null);else by=m[0];}
  if(seen.has(pin)){err(row,'KRA PIN',`${pin} is listed twice.`,'List each client once.');continue;}
  seen.add(pin);
  if(!risk||!pep||!['yes','no'].includes(conflict)||!date||date>ctx.today||!s(v.result)||!by||(pep!=='Not a PEP'&&s(v.pep_note).length<10))continue;
  records.push({row,pin,name,risk,pep_status:pep,pep_note:pep==='Not a PEP'?'':s(v.pep_note),conflict_checked:conflict==='yes',screening_date:date,result:s(v.result),by,by_name:s(v.by).replace(/\s*[-–(]?\s*P[CL]{2}\d{4}\)?\s*$/i,'').trim(),review_due:reviewDue(date,risk,pep),structure:s(v.structure)});
 }
 if(!rows.length)err(1,'Clients','The sheet has no client rows.','Use the Clients sheet of the client alignment workbook.');
 return {errors,notices,records,not_ready:notReady};
}
