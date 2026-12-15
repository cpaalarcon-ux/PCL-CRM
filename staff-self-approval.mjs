// Partner self-approval override (screens). The server rules are in supabase/functions/staff-workspace-v12/self-approval-rules.mjs;
// the words here match them. A Partner who prepared a client chart, tax profile or opening TB may approve it as themselves with a reason.
export const SELF_APPROVAL_MIN=20;
export const SELF_APPROVAL_WARNING='You prepared this yourself. Approving it now is a Partner self-approval, not an independent review. It is recorded with your name and reason, flagged on the record and listed for quality review.';
export const SELF_APPROVAL_CONFIRM='I understand this is recorded as a Partner self-approval, not an independent review.';
