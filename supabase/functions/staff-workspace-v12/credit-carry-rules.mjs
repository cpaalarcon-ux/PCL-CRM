// Tax credit carried from one period to the next (VAT month to month, income tax year to year). Pure rules.
// The closing credit of the client's last Locked or Filed return opens the next return by itself. The period's own figures then reduce it,
// increase it or use it all, and what is left is the credit the following period opens with. A preparer can leave it out with a reason,
// for example when a refund was claimed. No rate and no entitlement rule is held here.
const kes=v=>{const n=Math.round((Number(v)||0)*100)/100;return n===0?0:n;};
export const CARRY_KINDS=Object.freeze(['VAT','Company','Individual']);
const REGISTER_TYPE={VAT:'VAT_CARRIED_FORWARD',Company:'INCOME_TAX_CARRIED_FORWARD',Individual:'INCOME_TAX_CARRIED_FORWARD'};
export const carryRegisterType=kind=>REGISTER_TYPE[kind]||null;
const nextDay=v=>new Date(Date.parse(v+'T00:00:00Z')+86400000).toISOString().slice(0,10);

// previous: {ends_on,status,credit,same_project,project_name} of the last Locked or Filed return, or null. Dates are YYYY-MM-DD.
export function creditCarry({kind,startsOn,previous,inputs,registerClaims=0}){
 if(!CARRY_KINDS.includes(kind)||!previous)return {available:0,opening:0,carry:null,issues:[]};
 const available=kes(previous.credit),excluded=available>0&&inputs?.credit_carry_excluded===true,opening=excluded?0:available,issues=[];
 const reason=String(inputs?.credit_carry_reason||'').trim(),basis=String(inputs?.credit_carry_basis||'').trim(),vat=kind==='VAT';
 const contiguous=nextDay(previous.ends_on)===startsOn;
 if(!contiguous&&vat&&(previous.same_project||available>0))issues.push('The preceding VAT period is not contiguous. Complete the intervening period first.');
 if(!contiguous&&!vat&&available>0)issues.push(`The last completed ${kind} return ends on ${previous.ends_on}. Complete the year between before using its tax credit.`);
 if(excluded&&reason.length<10)issues.push('Explain why the credit from the previous period is left out (at least 10 characters).');
 if(!vat&&opening>0&&basis.length<3)issues.push('Record the KRA evidence for the income tax credit brought forward: the iTax ledger entry or the overpayment voucher number.');
 if(opening>0&&Number(registerClaims)>0)issues.push('The credit from the previous period is already brought forward automatically. Release the same carried-forward credit in the Tax credits list so it is not counted twice.');
 return {available,opening,issues,carry:{available,opening,excluded,reason:excluded?reason:'',from_ends_on:previous.ends_on,from_status:previous.status,from_project:previous.same_project?'':previous.project_name||''}};
}

// How this period moved the credit. net: tax due after every credit (negative = credit left over).
export function creditMovement({opening,net,carry=null}){
 const open=kes(opening),before=kes(kes(net)+open),used=kes(Math.min(open,Math.max(0,before))),added=kes(Math.max(0,-before)),closing=kes(open-used+added);
 const effect=!open&&!closing?'No credit':!open?'New credit':!closing?'Fully used':used?'Reduced':added?'Increased':'Unchanged';
 return {opening:open,used,added,closing,effect,from_ends_on:carry?.from_ends_on||null,from_status:carry?.from_status||null,from_project:carry?.from_project||'',left_out:carry?.excluded?carry.available:0,left_out_reason:carry?.reason||''};
}

// The credit of a return that is submitted but not yet locked: shown, never counted.
export function pendingCarry({kind,previous,submitted}){
 const amount=kes(submitted?.credit);
 if(!CARRY_KINDS.includes(kind)||!(amount>0)||previous&&previous.ends_on>=submitted.ends_on)return null;
 return {amount,from_ends_on:submitted.ends_on,status:'Submitted',counted:false,note:"Shown for information. It becomes this period's opening credit when the earlier return is locked or filed."};
}
