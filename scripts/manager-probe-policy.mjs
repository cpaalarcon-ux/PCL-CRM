// Request boundary for a proposed fictional-Manager-only staging diagnostic.
// Authentication and authenticated requests still write session metadata.
export const stagingOrigin = 'https://uat-staging-candidate.pcl-crm.pages.dev';
export const apiUrl = 'https://yfjiculexbzpkvtapudk.supabase.co/functions/v1/staff-workspace-v12';
const readActions = new Set(['release_info', 'workspace_landing', 'workspace_context', 'workspace', 'discussion_badge', 'session_activity']);

export function permittedRequest({url, method, body}) {
  let parsed;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.origin === stagingOrigin && ['GET', 'HEAD'].includes(method)) return true;
  if (parsed.origin + parsed.pathname !== apiUrl) return false;
  if (method === 'OPTIONS') return true;
  if (method !== 'POST') return false;
  let payload;
  try { payload = JSON.parse(body); } catch { return false; }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  if (payload.action === 'login') return typeof payload.login_id === 'string' && payload.login_id.toLowerCase() === 'ep002';
  if (payload.action === 'workspace_section') return payload.section === 'staff_firm_register' && payload.sections === undefined;
  return readActions.has(payload.action);
}
