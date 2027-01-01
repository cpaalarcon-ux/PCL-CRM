// Settings, Firm: staff names, categories and staff numbers in one list (30 Dec 2026). The pages themselves show only the staff number of the person signed in.
// It reads the same people as Staff & Access, so the server decides who is in it: a Partner gets everyone, a Manager the staff of the firms they work in.
// Every Partner opens it. A Manager opens it unless a Partner has switched off Settings or Staff & access for them with Edit access.
import {WORKSPACE_ROLES,AREA_NAMES} from './staff-nav.mjs?v=20261211-people-v1&codes=1&tp=1';
export const canSeeStaffNames=me=>me?.category_code==='PARTNER'||me?.category_code==='MANAGER'&&['settings','staff_access'].every(a=>(me.allowed_areas||[]).includes(a));
const opens=s=>s.category_code==='PARTNER'||s.category_code==='MANAGER'&&!(s.restricted_areas||[]).some(a=>a==='settings'||a==='staff_access');
const ORDER=Object.keys(WORKSPACE_ROLES);
export function staffNamesView({me,staff,esc}){
 const boss=me.category_code==='PARTNER',rows=[...staff].sort((a,b)=>ORDER.indexOf(a.category_code)-ORDER.indexOf(b.category_code)||String(a.full_name).localeCompare(String(b.full_name)));
 const may=s=>!['PARTNER','MANAGER'].includes(s.category_code)?'No':opens(s)?'Yes':'Switched off';
 return `<section class="card"><div class="section-head"><h2>Staff names and categories</h2><button type="button" data-view="staff">Open ${esc(AREA_NAMES.staff)}</button></div>
 <p class="muted">${boss?'Every Partner sees this list. To stop a Manager seeing it, press Edit access beside their name and switch off Staff &amp; access.':'You see the staff of the firms you work in. A Partner decides which Managers may open this list.'}</p>
 <div class="scroll"><table><thead><tr><th>Staff number</th><th>Name</th><th>Category</th><th>Account</th>${boss?'<th>Can open this list</th>':''}</tr></thead><tbody>${rows.map(s=>`<tr><td>${esc(String(s.login_id||'').toUpperCase()||'Not recorded')}</td><td>${esc(s.full_name)}</td><td>${esc(WORKSPACE_ROLES[s.category_code]||s.category_code)}</td><td>${esc(s.access_status||'')}</td>${boss?`<td>${may(s)}${s.category_code==='MANAGER'?` <button type="button" class="link" data-rights="${esc(s.staff_id)}" aria-label="Edit access for ${esc(s.full_name)}">Edit access</button>`:''}</td>`:''}</tr>`).join('')}</tbody></table></div></section>`;
}
