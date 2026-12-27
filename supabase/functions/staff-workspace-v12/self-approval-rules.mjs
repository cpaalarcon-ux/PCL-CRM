// Partner self-approval override: pure rules shared by the server and the screens (no database, no clock).
export const SELF_APPROVAL_MIN=20;
export const SELF_APPROVAL_MAX=2000;
export const SELF_APPROVAL_KINDS=Object.freeze({CLIENT_CHART:'Client chart of accounts',TAX_PROFILE:'Tax profile',OPENING_TB:'Opening TB',TAX_RETURN:'Tax return',JOURNAL:'Journal',SOURCE_SUMMARY:'Source summary',REPORT:'Report',CLIENT_TAX_REPORT:'Client tax report'});
export const SELF_APPROVAL_WARNING='You prepared this yourself. Approving it now is a Partner self-approval, not an independent review. It is recorded with your name and reason, flagged on the record and listed for quality review.';
// Returns the problem with a reason, or '' when it is acceptable.
export function selfApprovalReason(reason){
 const r=String(reason??'').replace(/\s+/g,' ').trim();
 if(r.length<SELF_APPROVAL_MIN)return `Give the reason for approving your own work (at least ${SELF_APPROVAL_MIN} characters), for example why no other Manager or Partner can review it.`;
 if(r.length>SELF_APPROVAL_MAX)return `Keep the override reason to ${SELF_APPROVAL_MAX} characters or fewer.`;
 return '';
}
