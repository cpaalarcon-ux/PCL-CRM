import {fail} from './validation.mjs';

const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function protectedSetupClients(){
 const ids=(Deno.env.get('PCL_READINESS_EXCLUDED_CLIENT_IDS')||'').split(',').map(id=>id.trim().toLowerCase());
 if(!ids.every(id=>uuidPattern.test(id)))fail(503,'Client readiness requires the workspace protection list to be configured.');
 return new Set(ids);
}
