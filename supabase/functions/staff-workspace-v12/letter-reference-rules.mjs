// Engagement letters held in the physical file, recorded by reference (Partner decision 29 Nov 2026).
const PIN=/^[AP][0-9]{9}[A-Z]$/,ISO=/^\d{4}-\d{2}-\d{2}$/;
export const MAX_LINES=200;
// Lines: "KRA PIN, reference, signed date (YYYY-MM-DD, optional), expiry date (optional), where it is kept (optional)".
export function readLetterLines(raw){
 const out=[],errors=[];
 const lines=String(raw??'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 if(lines.length>MAX_LINES)errors.push({line:0,issue:`Record at most ${MAX_LINES} letters at a time.`});
 const seen=new Set();
 lines.slice(0,MAX_LINES).forEach((l,i)=>{
  const n=i+1,parts=l.split(/[,\t;]/).map(x=>x.trim()),pin=(parts[0]||'').toUpperCase(),reference=parts[1]||'';
  if(!PIN.test(pin))return errors.push({line:n,issue:`${parts[0]||'(blank)'} is not a valid KRA PIN.`});
  if(reference.length<3||reference.length>200)return errors.push({line:n,issue:'Give the letter reference (at least 3 characters).'});
  const signed=parts[2]||null,expires=parts[3]||null;
  if(signed&&!ISO.test(signed))return errors.push({line:n,issue:'Write the signed date as YYYY-MM-DD.'});
  if(expires&&!ISO.test(expires))return errors.push({line:n,issue:'Write the expiry date as YYYY-MM-DD.'});
  if(signed&&expires&&expires<signed)return errors.push({line:n,issue:'The expiry date is before the signed date.'});
  const key=pin+'|'+reference.toLowerCase();if(seen.has(key))return errors.push({line:n,issue:'This PIN and reference appear twice.'});seen.add(key);
  out.push({line:n,pin,reference,signed_on:signed,expires_on:expires,physical_location:(parts.slice(4).join(', ')||'').slice(0,200)||null});
 });
 return {records:out,errors};
}
// Any Manager or Partner with the right may confirm, except the person who recorded it (the sole Partner may confirm their own).
export function canConfirm({confirmerId,recorderId,category,sole}){
 if(!['MANAGER','PARTNER'].includes(category))return {ok:false,error:'Only a Manager or Partner can confirm a letter.'};
 if(confirmerId!==recorderId||sole)return {ok:true};
 return {ok:false,error:'A different Manager or Partner confirms a letter you recorded.'};
}

// One letter entered on the engagement screen. Returns {record} or {error}.
export function readLetterFields(p){
 const reference=String(p?.reference??'').trim(),signed=String(p?.signed_on??'').trim()||null,expires=String(p?.expires_on??'').trim()||null,where=String(p?.physical_location??'').trim()||null;
 if(reference.length<3||reference.length>200)return {error:'Give the letter reference (at least 3 characters).'};
 if(signed&&!ISO.test(signed))return {error:'Write the signed date as YYYY-MM-DD.'};
 if(expires&&!ISO.test(expires))return {error:'Write the expiry date as YYYY-MM-DD.'};
 if(signed&&expires&&expires<signed)return {error:'The expiry date is before the signed date.'};
 if(where&&where.length>200)return {error:'Where it is kept can be at most 200 characters.'};
 return {record:{reference,signed_on:signed,expires_on:expires,physical_location:where}};
}
