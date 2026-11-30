// Lead scoping fields (29 Nov 2026). Pure rules, no database. Every field is optional on a lead; what is given is checked.
// Nothing here is a confirmed fact: the year end is only the lead's expectation (a Manager confirms it against a source later).
export const FEE_FREQUENCIES=['MONTHLY','QUARTERLY','ANNUAL'];
const one=v=>String(v??'').replace(/\s+/g,' ').trim();

// raw: the request fields. codes: the active activity codes (strings). Returns {ok:true,value} or {ok:false,error}.
export function cleanScoping(raw,codes){
 const out={};
 const ye=one(raw.expected_year_end);
 if(ye){const n=Number(ye);if(!Number.isInteger(n)||n<1||n>12)return {ok:false,error:'The expected year end is a month from 1 to 12.'};out.expected_year_end=n;}else out.expected_year_end=null;
 const et=one(raw.entity_type);if(et&&(et.length<2||et.length>80))return {ok:false,error:'Check the entity type.'};out.entity_type=et||null;
 const rn=one(raw.registration_number).toUpperCase();if(rn&&(rn.length<3||rn.length>60))return {ok:false,error:'Check the registration number.'};out.registration_number=rn||null;
 const list=Array.isArray(raw.directors)?raw.directors:String(raw.directors??'').split(/[\n;]+/);
 const dirs=[...new Set(list.map(one).filter(Boolean))];
 if(dirs.length>20)return {ok:false,error:'List at most 20 directors.'};if(dirs.some(d=>d.length>160))return {ok:false,error:'A director name is too long.'};out.directors=dirs;
 const ac=one(raw.activity_code).toUpperCase();if(ac&&!codes.includes(ac))return {ok:false,error:`“${ac}” is not one of the firm’s activity codes.`};out.activity_code=ac||null;
 const scope=String(raw.engagement_scope??'').trim();if(scope.length>8000)return {ok:false,error:'The engagement scope is too long (8,000 characters at most).'};out.engagement_scope=scope;
 const feeRaw=one(raw.proposed_fee).replace(/,/g,'');
 if(feeRaw){if(!/^\d{1,13}(\.\d{1,2})?$/.test(feeRaw))return {ok:false,error:'The proposed fee is an amount such as 45000 or 45000.50.'};out.proposed_fee=feeRaw;}else out.proposed_fee=null;
 const fr=one(raw.fee_frequency).toUpperCase();if(fr&&!FEE_FREQUENCIES.includes(fr))return {ok:false,error:'Choose monthly, quarterly or annual for the fee.'};
 if(out.proposed_fee!==null&&!fr)return {ok:false,error:'Say whether the proposed fee is monthly, quarterly or annual.'};
 out.fee_frequency=fr||null;
 return {ok:true,value:out};
}

// What conversion records on the new client. Only "Client statement" facts, which cannot be verified without a documented source,
// so these stay proposals. The year end, directors, activity code, scope and fee are not written to the client here: the year end needs a
// Manager's confirmation against a source, and the others stay on the lead (linked to the client) for the set-up sections to use.
export function leadFacts(lead){
 const facts=[];
 if(lead.registration_number)facts.push({field_key:'registration_number',value:String(lead.registration_number)});
 return facts;
}
