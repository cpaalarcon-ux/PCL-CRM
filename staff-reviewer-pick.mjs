// The "Send to reviewer" list for charts and client reports: one name and the staff number, never a category.
// It lives outside staff-ledger.mjs, so a wording change here does not touch the financial-year save.
import {nameAndNumber} from './staff-numbers.mjs';
export const reviewerPick=(list,esc)=>`<label class="full">Send to reviewer<select name="requested_reviewer_id"><option value="">Any Manager or Partner</option>${(list||[]).map(x=>`<option value="${esc(x.staff_id)}">${esc(nameAndNumber(x))}</option>`).join('')}</select></label><p class="info full">Choose the Manager or Partner who knows this client or has time to review it. Leave it as "Any" and the first available one takes it. A Partner can always step in.</p>`;
