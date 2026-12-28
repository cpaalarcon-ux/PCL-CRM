// State badges for the lines in Settings: how many values are still a default, and how many changes wait for approval.
// Read only: the counts come from the settings hub on the server. Managers and Partners only.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const stateBadge=s=>!s||!s.total&&!s.pending?'':`<span class="badge ${s.pending?'warn':'ok'}">${esc(s.pending?s.status:'Up to date')}</span>`;
export function createSettingsHubUI(ctx){
 const {request}=ctx;
 let hub=null,loading=false,failed='';
 async function load(){
  if(loading)return;loading=true;
  try{const r=await request({action:'settings_hub_read'});if(!r||!Array.isArray(r.sections))throw Error('The settings states were not in the expected form.');hub=r;failed='';}catch(e){failed=e.message||'The settings states could not be loaded.';}
  finally{loading=false;ctx.render();}
 }
 function state(key){
  if(!key||!['PARTNER','MANAGER'].includes(ctx.data().me?.category_code))return '';
  if(!hub&&!failed){if(!loading)queueMicrotask(load);return '';}
  return hub?stateBadge(hub.sections.find(s=>s.key===key)):'';
 }
 return {state,failure:()=>failed,refresh:()=>{hub=null;failed='';}};
}
