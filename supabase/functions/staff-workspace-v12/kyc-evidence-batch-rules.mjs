// KYC evidence from the "KYC Evidence" sheet of the client alignment workbook: pure rules, no database.
// One row is one document a colleague has seen (physical) or one register check (online). Uploads need the file itself, so they are not loaded here.
// Every row is checked; nothing is ignored silently, and one error stops the whole file.
export const MAX_EVIDENCE_ROWS=1200;
const FORMS=['physical','online'],COPIES={'original':'Original','certified copy':'Certified copy','certified':'Certified copy'};
const s=v=>String(v??'').replace(/\s+/g,' ').trim();
const low=v=>s(v).toLowerCase();
const PIN=/^[A-Z][0-9]{9}[A-Z]$/;
// Header text in the workbook carries stars and hints, e.g. "Document reference (number on the document) *". Reduce it to the plain name.
export const headKey=h=>low(String(h??'').replace(/\([^)]*\)/g,'').replace(/\*/g,'')).replace(/ /g,'_');
export const COLUMNS=['client_name','kra_pin','document_type','form','document_reference','date_on_document','expiry_date','physical_location','copy_type','sighted_by','sighted_on','online_source','online_reference','checked_by','checked_on','notes'];
// A date is read as dd/mm/yyyy, yyyy-mm-dd or a real Excel date. A two-digit year, or a day and month that do not exist, is refused.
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
// rows: [{row,values}] keyed by COLUMNS. ctx: {rules:[{rule_code,label,accepted_forms}], staff:[{staff_id,full_name}], today:'YYYY-MM-DD'}.
// Returns {errors,notices,records}. A record is what the database step needs; the client is matched there.
export function checkEvidenceRows(rows,ctx){
 const errors=[],notices=[],records=[],seen=new Set();
 const err=(row,column,issue,suggestion=null)=>errors.push({row,column:'KYC Evidence · '+column,issue,suggestion});
 if(rows.length>MAX_EVIDENCE_ROWS)err(1,'Rows',`The sheet has ${rows.length} rows. Load up to ${MAX_EVIDENCE_ROWS} at a time.`,'Split the workbook.');
 const rules=new Map(ctx.rules.map(r=>[r.rule_code,r])),byLabel=new Map(ctx.rules.map(r=>[low(r.label),r]));
 const staffBy=new Map();for(const m of ctx.staff){const k=low(m.full_name);staffBy.set(k,[...(staffBy.get(k)||[]),m.staff_id]);}
 // The workbook writes the colleague as “NAME-PCL0013” or “NAME (PCL0013)”. The staff number is dropped and the name alone is matched, because staff numbers have been mistyped before.
 const person=(row,column,name)=>{const k=low(String(name).replace(/\s*[-–(]?\s*P[CL]{2}\d{4}\)?\s*$/i,'')),m=staffBy.get(k)||[];
  if(!m.length){err(row,column,`“${s(name)}” is not an active member of staff.`,'Type the name exactly as it appears in the staff list.');return null;}
  if(m.length>1){err(row,column,`“${s(name)}” matches ${m.length} staff members.`,'Ask for the names to be made distinct before loading.');return null;}
  return m[0];};
 for(const {row,values:v} of rows.slice(0,MAX_EVIDENCE_ROWS)){
  const client=s(v.client_name);
  if(client.toLowerCase().startsWith('(example)'))continue;
  if(!client){err(row,'Client name','The client name is blank.','Choose the client from the list.');continue;}
  const pin=s(v.kra_pin).replace(/\s+/g,'').toUpperCase();if(pin&&!PIN.test(pin))err(row,'KRA PIN',`${pin} is not a valid KRA PIN.`,'A KRA PIN is a letter, nine digits and a letter. Leave it blank if unsure.');
  const typeRaw=s(v.document_type),rule=rules.get(typeRaw.toUpperCase())||byLabel.get(low(typeRaw));
  if(!rule){err(row,'Document type',typeRaw?`“${typeRaw}” is not a KYC document type.`:'The document type is blank.','Choose the type from the list.');continue;}
  const form=low(v.form);
  if(form==='upload'){err(row,'Form','An uploaded file cannot be loaded from Excel.','Attach the scanned file on the client’s KYC file, or record it here as physical or online.');continue;}
  if(!FORMS.includes(form)){err(row,'Form',form?`“${s(v.form)}” is not physical or online.`:'The form is blank.','Choose physical or online.');continue;}
  if(!rule.accepted_forms.includes(form)){err(row,'Form',`${rule.label} cannot be evidenced by a ${form} record under the current KYC rule.`,null);continue;}
  const on=readDate(v.date_on_document),exp=readDate(v.expiry_date);
  if(on===null)err(row,'Date on document',`“${s(v.date_on_document)}” is not a date.`,'Use dd/mm/yyyy, or leave it blank.');else if(on&&on>ctx.today)err(row,'Date on document','The date cannot be in the future.',null);
  if(exp===null)err(row,'Expiry date',`“${s(v.expiry_date)}” is not a date.`,'Use dd/mm/yyyy or leave blank.');else if(exp&&on&&exp<on)err(row,'Expiry date','The expiry date is before the date on the document.',null);
  const rec={row,client_name:client,pin,document_type:rule.rule_code,label:rule.label,evidence_form:form,evidence_date:on||null,expires_on:exp||null,notes:s(v.notes)};
  const need=(col,val,label,hint)=>{if(!s(val)){err(row,label,`${label} is blank.`,hint);return false;}return true;};
  if(form==='physical'){
   const a=need('document_reference',v.document_reference,'Document reference','Enter the number or reference on the document.'),
    b=need('physical_location',v.physical_location,'Physical location','Say which cabinet or file holds it.'),
    c=COPIES[low(v.copy_type)];if(!c)err(row,'Copy type',s(v.copy_type)?`“${s(v.copy_type)}” is not Original or Certified copy.`:'The copy type is blank.','Choose Original or Certified copy.');
   const who=need('sighted_by',v.sighted_by,'Sighted by','Enter the colleague who saw the document.')?person(row,'Sighted by',v.sighted_by):null;
   const when=readDate(v.sighted_on);if(when===null)err(row,'Sighted on',`“${s(v.sighted_on)}” is not a date.`,'Use dd/mm/yyyy.');else if(!when)err(row,'Sighted on','The date sighted is blank.',null);else if(when>ctx.today)err(row,'Sighted on','The date sighted cannot be in the future.',null);else if(on&&when<on)err(row,'Sighted on','The document was sighted before the date it carries.','Check both dates.');
   Object.assign(rec,{document_reference:s(v.document_reference),physical_location:s(v.physical_location),copy_type:c||null,by:who,on:when||null});
   if(!(a&&b&&c&&who&&when))continue;
  }else{
   const a=need('online_source',v.online_source,'Online source','For example iTax or the BRS register.'),b=need('online_reference',v.online_reference,'Online reference','Enter the reference or search result number.');
   const who=need('checked_by',v.checked_by,'Checked by','Enter the colleague who made the check.')?person(row,'Checked by',v.checked_by):null;
   const when=readDate(v.checked_on);if(when===null)err(row,'Checked on',`“${s(v.checked_on)}” is not a date.`,'Use dd/mm/yyyy.');else if(!when)err(row,'Checked on','The date checked is blank.',null);else if(when>ctx.today)err(row,'Checked on','The date checked cannot be in the future.',null);
   Object.assign(rec,{online_source:s(v.online_source),online_reference:s(v.online_reference),by:who,on:when||null});
   if(!(a&&b&&who&&when))continue;
  }
  if(!rec.evidence_date)rec.evidence_date=rec.on;
  if(rec.expires_on&&rec.evidence_date&&rec.expires_on<rec.evidence_date){err(row,'Expiry date','The expiry date is before the date the document was seen.',null);continue;}
  const k=[low(client),rec.document_type,form,low(rec.document_reference||rec.online_reference)].join('|');
  if(seen.has(k)){err(row,'Document reference',`${client}: ${rule.label} with this reference is listed twice.`,'List each document once.');continue;}
  seen.add(k);records.push(rec);
 }
 if(!rows.length)err(1,'KYC Evidence','The sheet has no evidence rows.','Fill the sheet from the physical files, one row per document.');
 return {errors,notices,records};
}
