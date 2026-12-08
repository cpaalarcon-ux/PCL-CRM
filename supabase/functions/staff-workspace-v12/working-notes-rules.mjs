// Client working notes and portal access status. Optional, never a gate. No password is ever stored. Separate from the approved Understanding the Client.
export const SECTIONS=[
 ['business','What the business does and how it earns'],
 ['people','Who decides and who we deal with'],
 ['records','Where the records come from (eTIMS, bank, M-Pesa, payroll)'],
 ['risks','Known risks and past issues (KRA notices, late filing, cash-heavy)'],
 ['other','Anything unusual to remember'],
];
export const PORTALS=['KRA iTax','KRA eTIMS','Other portal'];
export const STATUSES=['Working','Not checked','Reset needed','Locked','Client holds it','Not applicable'];
export const HELD_BY=['Firm','Client','Both','Not known'];
export const SECTION_MAX=2000,REVIEW_MONTHS=12;
const SECRET=/(password|passcode|pwd|pin code|otp)\s*[:=]/i;
const ISO=/^\d{4}-\d{2}-\d{2}$/;
const isoDay=v=>v instanceof Date?v.toISOString().slice(0,10):String(v??'').slice(0,10);
const clean=v=>String(v??'').replace(/\r\n/g,'\n').trim();

// Returns {sections} (only the five known keys, empty ones dropped) or {error}.
export function readSections(raw){
 const out={};
 for(const [k] of SECTIONS){
  const v=clean(raw?.[k]);
  if(v.length>SECTION_MAX)return {error:`Keep each section to ${SECTION_MAX} characters.`};
  if(SECRET.test(v))return {error:'This looks like a password or code. Passwords are never kept here. Say where the login is held instead.'};
  if(v)out[k]=v;
 }
 if(!Object.keys(out).length)return {error:'Write something in at least one section.'};
 return {sections:out};
}
export const sameSections=(a,b)=>JSON.stringify(SECTIONS.map(([k])=>clean(a?.[k])))===JSON.stringify(SECTIONS.map(([k])=>clean(b?.[k])));

// Returns {record} or {error}.
export function readAccess(p){
 const portal=clean(p?.portal),status=clean(p?.status),held=clean(p?.held_by)||'Not known',note=clean(p?.note)||null,checked=clean(p?.checked_on)||null,next=clean(p?.next_check_on)||null;
 if(!PORTALS.includes(portal))return {error:'Choose the portal.'};
 if(!STATUSES.includes(status))return {error:'Choose the status.'};
 if(!HELD_BY.includes(held))return {error:'Say who holds the login.'};
 if(note&&note.length>300)return {error:'Keep the note to 300 characters.'};
 if(note&&SECRET.test(note))return {error:'This looks like a password or code. Passwords are never kept here. Say where the login is held instead.'};
 for(const d of [checked,next])if(d&&!ISO.test(d))return {error:'Write dates as YYYY-MM-DD.'};
 if(checked&&next&&next<checked)return {error:'The next check is before the last check.'};
 if(status==='Working'&&!checked)return {error:'Working means someone tried it. Give the date it was checked.'};
 return {record:{portal,status,held_by:held,note,checked_on:checked,next_check_on:next}};
}

// Older than REVIEW_MONTHS since the last version: a nudge, never a block.
export function reviewState(recordedAt,today){
 if(!recordedAt)return {state:'none'};
 const d=new Date(isoDay(recordedAt)+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+REVIEW_MONTHS);
 return {state:d.toISOString().slice(0,10)<=today?'due':'current',review_by:d.toISOString().slice(0,10)};
}
// A portal needs attention when it is not working, or its next check date has passed.
export function accessAttention(row,today){
 if(!row)return 'No status recorded';
 if(['Reset needed','Locked'].includes(row.status))return row.status;
 if(row.next_check_on&&isoDay(row.next_check_on)<=today)return 'Check is due';
 if(row.status==='Not checked')return 'Not checked yet';
 return '';
}
