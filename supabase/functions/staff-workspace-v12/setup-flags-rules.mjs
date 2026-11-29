// Data flags and year-end confirmation (29 Nov 2026). Pure rules, no database.
export const FLAG_TYPES=['PENDING_PEP_SCREENER','PENDING_SCOPE','PENDING_OWNERSHIP_REVIEW','PENDING_ITAX_CHECK','PENDING_REVIEW','PENDING_COMPLIANCE_CONFIRMATION'];
export const YEAR_END_SOURCES=['BRS','KRA','CLIENT'];
const one=v=>String(v??'').replace(/\s+/g,' ').trim();
const PIN=/^[A-Z][0-9]{9}[A-Z]$/;

// A flag about a client needs a client; only a firm-level compliance question may have none.
export function cleanFlag(p){
 const type=one(p.flag_type).toUpperCase();if(!FLAG_TYPES.includes(type))return {ok:false,error:'Choose which kind of pending item this is.'};
 const description=one(p.description);if(description.length<3||description.length>1000)return {ok:false,error:'Describe the pending item (3 to 1,000 characters).'};
 return {ok:true,value:{flag_type:type,description}};
}
// A list of KRA PINs pasted or typed: one per line, comma or space. Returns the clean PINs and the ones that are not PINs.
export function readPins(raw){
 const parts=String(raw??'').toUpperCase().split(/[\s,;]+/).filter(Boolean),pins=[],bad=[];
 for(const x of parts){if(PIN.test(x)){if(!pins.includes(x))pins.push(x);}else bad.push(x);}
 return {pins,bad};
}
// A year end is confirmed by a Manager or Partner against a named source; a source with no reference is refused.
export function cleanYearEnd(p,me){
 if(!me||!['PARTNER','MANAGER'].includes(me.category_code))return {ok:false,error:'Only a Manager or Partner can confirm a year end.'};
 const m=Number(one(p.year_end_month));if(!Number.isInteger(m)||m<1||m>12)return {ok:false,error:'Choose the year-end month.'};
 const source=one(p.source).toUpperCase();if(!YEAR_END_SOURCES.includes(source))return {ok:false,error:'Say where the year end was confirmed: BRS, KRA or the client.'};
 const reference=one(p.source_reference);if(reference.length<5||reference.length>300)return {ok:false,error:'Give the reference for that source (for example the document or iTax profile date); a year end is not confirmed without one.'};
 return {ok:true,value:{year_end_month:m,source,source_reference:reference}};
}
// The last day of a year-end month in a given year (February follows the leap year).
export const yearEndDay=(month,year)=>new Date(Date.UTC(year,month,0)).getUTCDate();
