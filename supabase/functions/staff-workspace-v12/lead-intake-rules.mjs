export function intakeChecklist(lead) {
 const extra=lead.intake||{};
 const yearEnd=lead.expected_year_end
  ? (extra.year_end_day ? extra.year_end_day+'/'+lead.expected_year_end : 'Month '+lead.expected_year_end+' only')
  : '';
 return [
  ['identity','Legal identity',[lead.company_name,lead.kra_pin,lead.entity_type,lead.registration_number].filter(Boolean).join(' · ')],
  ['contacts','Business contact',[lead.contact_name,lead.email,lead.phone].filter(Boolean).join(' · ')],
  ['activities','Business activities',[lead.primary_sector,lead.activity_code,extra.secondary_activity].filter(Boolean).join(' · ')],
  ['year_end','Financial year-end',yearEnd],
  ['owners','Directors and ownership',[...(lead.directors||[]),extra.ownership_reference].filter(Boolean).join(' · ')],
  ['tax','Tax obligations',extra.tax_obligations],
  ['kyc','Permanent File evidence references',extra.kyc_references],
  ['aml','POCAMLA review reference',extra.aml_reference],
  ['scope','Service and scope',lead.engagement_scope ? lead.service_code+' · '+lead.engagement_scope : ''],
  ['fee','Fee and frequency',lead.proposed_fee==null ? '' : lead.proposed_fee+' · '+lead.fee_frequency],
 ].map(([key,label,value])=>({key,label,value:value||''}));
}

export function confirmedIntake(rows, references) {
 if (!references || typeof references!=='object' || Array.isArray(references)) return null;
 const selected=rows.filter(row=>Object.hasOwn(references,row.key)).map(row=>({
  ...row, reference:typeof references[row.key]==='string' ? references[row.key].trim() : '',
 }));
 if (selected.length!==Object.keys(references).length || selected.some(row=>!row.value||!row.reference||row.reference.length>250)) return null;
 return selected.some(row=>row.key==='scope') ? selected : null;
}

export function publicSourceUrl(value) {
 try {
  const url=new URL(value);
  if (url.protocol!=='https:' || url.username || url.password || url.port || !url.hostname.includes('.')) return null;
  url.hash='';
  for (const name of [...url.searchParams.keys()]) {
   if (/^utm_/i.test(name)) url.searchParams.delete(name);
  }
  return url.href.length<=1000 ? url.href : null;
 } catch {
  return null;
 }
}
