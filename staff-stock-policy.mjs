import {purchaseActivityDefault} from './staff-inventory-options.mjs';
export function stockMethodChoices() {
  return [
    ['Periodic', 'At stock counts (Periodic)'],
    ['Perpetual', 'For each receipt or issue (Perpetual)'],
  ];
}

export function stockCountChoices() {
  return ['Weekly', 'Monthly', 'Annually'];
}

export function nextStockDay(value) {
  const date = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

export function stockPolicyStartDate(activity, policies = [], blockedEnds = []) {
  if (!activity) return '';
  const activityStart = String(activity.effective_from || '').slice(0, 10);
  const related = policies.filter(policy => policy.activity_id === activity.activity_id);
  const previousStart = related.map(policy => String(policy.effective_from || '').slice(0, 10)).filter(Boolean).sort().at(-1) || '';
  const blockedEnd = blockedEnds.map(value => String(value || '').slice(0, 10)).filter(Boolean).sort().at(-1) || '';
  const limits = [activityStart, nextStockDay(previousStart), nextStockDay(blockedEnd)].filter(Boolean).sort();
  return limits.at(-1) || '';
}

export function stockEvidenceChoices() {
  return [
    ['Client inventory policy', 'Client inventory policy'],
    ['Approved accounting manual', 'Approved accounting manual'],
    ['Management or Board approval', 'Management or Board approval'],
    ['Stock-system settings or report', 'Stock-system settings or report'],
    ['Stock count or valuation working paper', 'Stock count or valuation working paper'],
    ['Other', 'Other — specify'],
  ];
}

export function stockPolicyEvidenceText(type, reference, other = '') {
  const source = String(type || '').trim();
  const ref = String(reference || '').trim();
  const detail = String(other || '').trim();
  if (!source && !ref && !detail) return '';
  if (!stockEvidenceChoices().some(([value]) => value === source)) {
    throw new Error('Choose the type of policy evidence.');
  }
  if (source === 'Other' && detail.length < 3) {
    throw new Error('Describe the other evidence type.');
  }
  return `${source === 'Other' ? `Other — ${detail}` : source}${ref ? `: ${ref}` : ''}`;
}
// Service clients (11 Dec 2026): a Consultancy activity holds no stock, so it has no stock settings. Same list as
// supabase/functions/staff-workspace-v12/no-stock-rules.mjs (a test keeps them equal); the database refuses a stock policy for one.
export const SERVICE_PACKS = ['Consultancy'];
export const stockActivities = (activities = []) => activities.filter(a => !SERVICE_PACKS.includes(a.pack_code));

// What is already saved for the chosen activity. A category saved without an activity belongs to every activity of the client.
export const stockCategoriesFor = (categories = [], activityId = '') => (categories || []).filter(x => !x.activity_id || x.activity_id === activityId);

// The use offered for new categories: the one use every saved category has, or the usual use of the activity. Empty when it is not clear, so a person chooses.
export function stockUseFor(categories, activity) {
  const uses = [...new Set(stockCategoriesFor(categories, activity?.activity_id).map(x => x.inventory_use).filter(Boolean))];
  if (uses.length) return uses.length === 1 ? uses[0] : '';
  return purchaseActivityDefault(activity)?.use || '';
}

export function stockCompareHtml(current, next, { esc, shortDate }) {
  const row = (label, a, b) => `<tr><td>${label}</td><td>${esc(a || 'Not set')}</td><td>${String(a) === String(b) ? esc(b || 'Not chosen') : `<b>${esc(b || 'Not chosen')}</b>`}</td></tr>`;
  return `<div class="scroll"><table><thead><tr><th>Setting</th><th>Now</th><th>After this change</th></tr></thead><tbody>${row('Stock method', current.inventory_method, next.inventory_method)}${row('Stock count', current.count_frequency, next.count_frequency)}${row('Review differences above (KES)', Number(current.variance_threshold ?? 100), Number(next.variance_threshold ?? 100))}${row('In force from', shortDate(current.effective_from), next.effective_from ? shortDate(next.effective_from) : '')}</tbody></table></div>`;
}
