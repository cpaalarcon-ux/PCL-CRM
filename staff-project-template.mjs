// The approved template of a service on the New project form. Approving a template is done elsewhere; this only finds it and shows its tasks before saving.
const PRE='template:';
export const templateValue=id=>PRE+id;
export const templateId=value=>String(value||'').startsWith(PRE)?String(value).slice(PRE.length):'';
// A service can be on its own template and on a general one. The one written for the fewest services is the closer fit; then the newest version.
export const templatesFor=(templates,service)=>(templates||[]).filter(t=>t.services.some(s=>s.service_code===service)).sort((a,b)=>a.services.length-b.services.length||Number(b.version)-Number(a.version)||a.name.localeCompare(b.name));
export const packOptions=(templates,service)=>[...templatesFor(templates,service).map(t=>[templateValue(t.template_id),`Approved template: ${t.name}`]),['General','General'],['Tax Compilation','Tax Compilation']];
export const noTemplateText='No template is approved for this service yet, so the General task pack is used. A Partner or Manager approves templates under Projects & Tasks, More, Service templates.';
export function planHtml(plan,{esc,shortDate}){
 if(plan.problems.length)return `<p><b>Fix before saving</b></p><ul>${plan.problems.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`;
 const n=plan.create.length,row=c=>`<li>${esc(c.task_name)}${c.recurrence==='Once'?'':`, ${esc(shortDate(c.period_start))} to ${esc(shortDate(c.period_end))}`}. Due ${esc(shortDate(c.due_on))}${c.date_type&&c.date_type!=='Internal target'?`, ${esc(c.date_type.toLowerCase())}`:''}</li>`;
 return `<p><b>Preview ready: ${n} ${n===1?'task':'tasks'}</b> from ${esc(plan.template.name)}, version ${esc(plan.template.version)}. They open when the project is activated.</p><details><summary>Show the tasks</summary><ul>${plan.create.map(row).join('')}</ul></details>${plan.skipped.length?`<details><summary>${plan.skipped.length} not created, and why</summary><ul>${plan.skipped.map(s=>`<li>${esc(s.task_name)}: ${esc(s.reason)}</li>`).join('')}</ul></details>`:''}${plan.warnings.length?`<ul>${plan.warnings.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}`;
}
