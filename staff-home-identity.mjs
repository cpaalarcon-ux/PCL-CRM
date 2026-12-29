// Home: who is signed in. Name, category (the ERP role) and staff number (the PCL number used to sign in).
// Both Home screens (the quick one after sign-in and the full dashboard) use this one card.
import {WORKSPACE_ROLES} from './staff-nav.mjs?v=20261211-people-v1&codes=1';
export function homeIdentity(me,esc){
 const item=(label,value)=>`<div><dt>${label}</dt><dd>${esc(value||'Not recorded')}</dd></div>`;
 return `<section class="card home-identity" aria-label="Signed in as"><dl>${item('Name',me.full_name)}${item('Category',WORKSPACE_ROLES[me.category_code]||me.category_code)}${item('Staff number',String(me.login_id||'').toUpperCase())}</dl></section>`;
}
