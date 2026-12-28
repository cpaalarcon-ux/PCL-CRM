// The evidence register of automatic mapping: every run with its lines and amounts reconciled, and why each line was mapped or left. It changes nothing.
const REASONS={MAPPED_STANDARD_PAIR:'Mapped: standard pair from the charts',MAPPED_APPROVED_PAIR:'Mapped: approved pair',VALUATION_PENDING:'Mapped, valuation pending',SUGGESTED_AWAITING_APPROVAL:'Pair waits for approval',PRIOR_YEAR_WAITING:'Credit note from before the opening balances, waiting for a decision',ROUTING_CODE_MISSPELT:'Routing code misspelt',
 STOCK_METHOD_DIFFERS:'Stock method does not fit the account',STOCK_ADJUSTMENT_CODE:'Stock adjustment account used for a purchase',NO_CODES:'No routing code and no TB code',ROUTING_BLANK:'No routing code',TB_BLANK:'No TB code',CODES_INVALID:'Codes do not belong together',NO_APPROVED_CHART:'No approved client chart on the date',NOT_IN_CHART:'Account is not in the client chart',
 TB_CODE_UNKNOWN:'TB code is not in the master chart',TB_CODE_LEGACY:'TB code is an old account',TB_CODE_INACTIVE:'TB code is not active',ROUTE_DIFFERS:'Route differs from the master chart',CATEGORY_DIFFERS:'Routing code differs from the master chart',
 SUPPLIER_BLOCKED:'Supplier rule stops it',ACTIVITY_REQUIRED:'Business activity must be chosen',VAT_CATEGORY_NOT_SOLD:'VAT category is not one the client sells',MAPPING_REFUSED:'More details are needed',CHANGED_MEANWHILE:'Changed by someone else during the run'};
const e0=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const reasonLabel=code=>!code?'Not checked before':REASONS[code]||String(code).toLowerCase().replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
const money=n=>Number(n||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}),count=n=>Number(n||0).toLocaleString('en-KE');
const when=v=>v?new Date(v).toLocaleString('en-GB',{timeZone:'Africa/Nairobi',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
export function runState(r){
 if(!r.finished_at)return {ok:false,text:'Not finished. Run the mapping again to finish it.'};
 const lines=Number(r.line_difference),amount=Math.round(Number(r.amount_difference)*100)/100;
 return lines||amount?{ok:false,text:`Differs by ${count(Math.abs(lines))} line(s), KES ${money(Math.abs(amount))}: other work changed these lines while the run was open`}:{ok:true,text:'Lines and amounts agree'};
}
export function mappingRunsView(runs,{esc=e0}={}){
 if(!runs?.length)return '<p class="muted">No mapping run is recorded for this project yet.</p>';
 return runs.map(r=>{const s=runState(r),row=(label,n,a)=>`<tr><td>${label}</td><td>${n==null?'':count(n)}</td><td>${a==null?'':money(a)}</td></tr>`;
  return `<section class="info section-space"><h3>${esc(when(r.started_at))} · ${esc(r.source==='Upload'?'On upload':'Run again')}</h3><p class="muted">${esc(r.started_by)} · Rule: ${esc(r.rule_version)}</p>
   <div class="scroll"><table><thead><tr><th></th><th>Lines</th><th>Net KES</th></tr></thead><tbody>${row('Unmapped at the start',r.opening_lines,r.opening_amount)}${row('New in this upload',r.new_lines,r.new_amount)}${row('Mapped',r.mapped_lines,r.mapped_amount)}${row('Unmapped at the end',r.closing_lines,r.closing_amount)}</tbody></table></div>
   <p class="${s.ok?'muted':'page-alert wait'}">${esc(s.text)}</p>
   <details><summary>Reasons before and after</summary><div class="scroll"><table><thead><tr><th>Before</th><th>After</th><th>Lines</th><th>Net KES</th></tr></thead><tbody>${(r.reasons||[]).map(x=>`<tr><td>${esc(reasonLabel(x.before))}</td><td>${esc(reasonLabel(x.after))}</td><td>${count(x.lines)}</td><td>${money(x.amount)}</td></tr>`).join('')}</tbody></table></div></details></section>`;}).join('');
}
