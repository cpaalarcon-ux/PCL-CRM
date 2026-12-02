// Client at a glance (29 Nov 2026). Pure rules, no database. The activation minimum from the Partner's decision:
// legal identity, owners and KYC, services and activities, year end, and a reachable client contact.
// A state is Done (recorded and, where a second person must check it, checked), Proposed (stated by the lead or the client, not yet confirmed) or Missing.
export const MINIMUM=[['identity','Legal identity'],['owners_kyc','Owners and KYC'],['activities','Services and activities'],['year_end','Year end'],['contacts','Client contact details']];
const SOLE=/sole|individual/i;
const has=v=>String(v??'').trim().length>0;

// A Permanent File reference can establish identity after the KYC reviewer verifies the evidence.
export function minimumState(f){
 const out={};
 const needReg=!SOLE.test(String(f.entity||''));
 const hasReg=has(f.registration_number);
 const verifiedReference=f.kyc_verified&&f.registration_reference_verified===true;
 const identityConfirmed=!needReg||verifiedReference||(hasReg&&f.registration_source!=='Client statement');
 out.identity=has(f.company_name)&&has(f.kra_pin)?(identityConfirmed?'Done':hasReg?'Proposed':'Missing'):'Missing';
 const ownersOk=!needReg||Number(f.owners||0)>0;
 out.owners_kyc=f.kyc_verified&&has(f.pep_status)&&ownersOk?'Done':(has(f.pep_status)||Number(f.owners||0)>0?'Proposed':'Missing');
 out.activities=Number(f.activities||0)>0?'Done':has(f.lead_activity_code)?'Proposed':'Missing';
 out.year_end=f.year_end_confirmed?'Done':f.year_end_known?'Proposed':'Missing';
 out.contacts=f.usable_contact?'Done':'Missing';
 return out;
}
const WHAT={
 identity:{Missing:'Record the legal name and KRA PIN, and either record the supported registration number or verify the registration evidence by Permanent File reference.',Proposed:'Verify registration against a supporting document, an online register check, or the Permanent File.'},
 owners_kyc:{Missing:'Record the PEP status, the owners and directors, and complete the KYC file.',Proposed:'Finish the KYC file and have a different Manager or Partner verify it.'},
 activities:{Missing:'Record what the client does (activity code and income streams).',Proposed:'Record the activity from the lead as a dated client activity.'},
 year_end:{Missing:'Ask the client for the year end and have a Manager confirm it against BRS, KRA or the client.',Proposed:'A Manager confirms the year end against BRS, KRA or the client, with a reference.'},
 contacts:{Missing:'Record a named client contact with a valid email address or Kenyan telephone number.'}
};
// The things staff do next, most blocking first: the activation minimum, then open flags. Nothing is invented: every line comes from a state or a flag.
export function nextActions(states,flags=[]){
 const list=[];
 for(const [key,label] of MINIMUM){if(states[key]!=='Done')list.push({kind:'activation',key,label,state:states[key],text:WHAT[key][states[key]]});}
 for(const f of flags)list.push({kind:'flag',key:f.flag_id,label:f.flag_type,state:'Open',text:f.description});
 return list;
}
export const readyForActivation=states=>MINIMUM.every(([k])=>states[k]==='Done');
// A year end is stored as a month; the day is the last day of that month for the given year.
export const yearEndLabel=(month,year)=>month?`${String(new Date(Date.UTC(year,month,0)).getUTCDate()).padStart(2,'0')}/${String(month).padStart(2,'0')}`:'';
