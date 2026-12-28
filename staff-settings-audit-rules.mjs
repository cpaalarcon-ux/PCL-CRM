// Audit file rules (Settings, Policies): the firm-wide audit policy, drawn and changed with the audit screen's own table and form.
// The audit code is loaded only when this page is opened. The server decides who may change a rule.
export function createAuditRulesUI(ctx){
 const {request,esc}=ctx;
 let snapshot=null,ui=null,loading=false,failed='';
 async function load(){
  if(loading)return;loading=true;
  try{
   const [{createSasraUI},r]=await Promise.all([import('./staff-audit-sasra.mjs?v=20261110-taxrole-v3'),request({action:'audit_workspace'})]);
   snapshot=r?.sasra||{};failed='';
   ui??=createSasraUI({...ctx,snapshot:()=>null,sasra:()=>snapshot,regulatoryRefs:()=>[],refresh:load});
  }catch(e){failed=e.message||'The audit file rules could not be loaded.';}
  finally{loading=false;ctx.render();}
 }
 const wrap=inner=>`<section class="card" id="settingsAuditRules">${inner}</section>`;
 function view(){
  if(failed)return wrap(`<p class="error" role="alert">${esc(failed)}</p><button type="button" data-audit-rules-retry>Retry</button>`);
  if(!ui){queueMicrotask(load);return wrap('<p role="status">Loading…</p>');}
  return wrap(ui.policy(snapshot)+'<p class="muted">A rule marked as a default has not been confirmed by a Partner. SACCO ratios and figure definitions stay under Audit & Assurance.</p>');
 }
 document.addEventListener('click',e=>{
  const b=e.target.closest?.('#settingsAuditRules button');if(!b)return;
  if(b.matches('[data-audit-rules-retry]')){failed='';void load();}else if(ui&&b.dataset.sasraPolicy)void ui.handle(b,null);
 });
 return {view};
}
