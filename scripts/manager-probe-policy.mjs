// Request boundary for a proposed fictional-Manager-only staging diagnostic.
// Authentication and authenticated requests still write session metadata.
export const stagingOrigin = 'https://uat-staging-candidate.pcl-crm.pages.dev';
export const apiUrl = 'https://yfjiculexbzpkvtapudk.supabase.co/functions/v1/staff-workspace-v12';
const readActions = new Set(['release_info', 'workspace_landing', 'workspace_context', 'workspace', 'communication_followup_list']);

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
  if (payload.action === 'workspace_section') {
    // Navigation to the Manager's Clients view needs this scoped read.
    if (payload.section === 'staff_firm_register' && payload.sections === undefined) return true;
    if (payload.section === 'client_status_register' && payload.sections === undefined && payload.kind === undefined && payload.page === undefined) return true;
    return payload.section === undefined && Array.isArray(payload.sections) && payload.sections.length === 1 && payload.sections[0] === 'client_status_register' && payload.kind === undefined && payload.page === undefined && payload.firm_id === undefined;
  }
  return readActions.has(payload.action);
}
