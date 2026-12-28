// Tax Leads (Staff & Access) and annual due-date rules (Settings). The rules live in the database (20270126100000_sole_practice_and_tax_leads.sql); this file draws the screen.
// A Partner names Partners or Managers as Tax Leads, each with their taxes and dates. Managers can read.
// Nothing on this screen approves a tax rule; approval stays on the tax rules screen, where the database checks this role again.
import {settingsCard} from './staff-settings-cards.mjs?v=20261112-resources-v1&groups=1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const day=v=>v?String(v).slice(0,10):'';
export const ROLE_NOTE='Any Partner can approve a tax rule. A Manager can approve one only while a Partner has named them here as a Tax Lead for all clients, for the taxes and dates shown. Nobody approves a rule they prepared themselves. A lead named for a single client looks after that client but does not approve tax rules, because a rule applies to every client.';
export const RULES_NOTE='Annual KRA due dates are suggested from these rules: the months after the period end and the day of the month (blank means the last day of the month; a fixed day is capped at the last day if the month is shorter). The Tax Team still confirms each annual period\'s date by hand. A rule shows "Suggested" until a Partner records its confirmation.';
const KIND_LABEL={Individual:'Individual (resident)',Company:'Company',Partnership:'Partnership'};
export const leadState=(x,today)=>x.starts_on>today?`Starts ${x.starts_on}`:x.ends_on&&x.ends_on<today?`Ended ${x.ends_on}`:'In force';
export const ruleStatus=r=>r.rule_status==='Confirmed'?`Confirmed${r.confirmed_at?' on '+day(r.confirmed_at):''}`:'Suggested - not yet confirmed';

export function roleView({data,partner,button}){
 const live=(data.assignments||[]).filter(x=>!x.ended_at),past=(data.assignments||[]).filter(x=>x.ended_at).slice(0,10);
 const rows=live.map(x=>`<tr><td>${esc(x.staff_name)}<br><small>${x.category_code==='PARTNER'?'Partner':'Manager'}</small></td><td>${x.project_id?esc(x.company_name)+'<br><small>'+esc(x.project_name)+'</small>':'<b>All clients</b>'}</td><td>${x.tax_types?.length?esc(x.tax_types.join(', ')):'All taxes'}</td><td>${esc(day(x.starts_on))} to ${x.ends_on?esc(day(x.ends_on)):'no end date'}<br><small>${esc(leadState(x,data.today||''))}</small></td><td>${partner?button('taxrole-end','End',x.assignment_id):''}</td></tr>`).join('');
 return `<p class="info full">${esc(ROLE_NOTE)}</p>
 <div class="section-head"><h3>Tax Leads</h3>${partner?button('taxrole-assign','+ Name a Tax Lead'):''}</div>
 ${live.length?`<div class="scroll"><table id="taxManagerTable"><thead><tr><th>Tax Lead</th><th>Clients</th><th>Taxes</th><th>Dates</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="muted">No Tax Lead has been named yet, so only Partners approve tax rules.</p>'}
 ${past.length?`<p class="muted">Ended: ${past.map(x=>esc(x.staff_name)+' · '+esc(x.project_id?x.company_name:'all clients')).join('; ')}</p>`:''}
 <p class="muted ${data.i_can_approve_tax_rules?'ok':''}">${data.i_can_approve_tax_rules?'You can approve tax rules.':'You cannot approve tax rules.'}</p>`;
}
export function rulesView({data,partner,button}){
 const rows=(data.rules||[]).map(r=>`<tr><td><b>${esc(KIND_LABEL[r.tax_kind]||r.tax_kind)}</b>${r.applies_from_period_end?'<br><small>periods ending on or after '+esc(day(r.applies_from_period_end))+'</small>':''}</td><td>${esc(r.due_month_offset)} months after the period end, ${r.external_deadline_day==null?'on the last day of that month':'day '+esc(r.external_deadline_day)}</td><td>${esc(r.internal_month_offset)} months after, day ${esc(r.internal_deadline_day)}</td><td><small class="${r.rule_status==='Confirmed'?'ok':'warn'}">${esc(ruleStatus(r))}</small><br><small>${esc(r.source_note||'')}</small>${partner?'<br>'+button('taxrole-rule-set','Change',r.rule_id)+(r.rule_status==='Confirmed'?'':' '+button('taxrole-rule-confirm','Record confirmation',r.rule_id)):''}</td></tr>`).join('');
 return `<p class="info full">${esc(RULES_NOTE)}</p><div class="scroll full"><table id="annualRulesTable"><thead><tr><th>Tax</th><th>KRA due date</th><th>Firm internal date</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function createTaxRolesUI(ctx){
 const {field,form,modal,request,button,area,select}=ctx,d=()=>ctx.data();
 let cur=null;
 const leaderRole=me=>['PARTNER','MANAGER'].includes(me?.category_code);
 const lead=()=>leaderRole(d().me);
 const leadsCard=()=>lead()?settingsCard({id:'taxLeadsCard',title:'Tax Leads',purpose:'Who may approve tax rules, for which taxes and dates.',audience:'Managers and Partners (only a Partner names a Tax Lead)',actions:button('taxrole-open','Open')}):'';
 const rulesCard=(state='')=>lead()?settingsCard({id:'annualDueCard',title:'Annual due-date rules',purpose:'How the KRA due date of each annual return is suggested.',audience:'',state,actions:button('taxrole-rules','Open')}):'';
 async function read(){cur=await request({action:'tax_manager_read'});return {data:cur,partner:d().me?.category_code==='PARTNER',button};}
 async function open(){modal('Tax Leads',roleView(await read()));}
 async function openRules(){modal('Annual due-date rules',rulesView(await read()));}
 async function handle(action,id){
  if(!action.startsWith('taxrole-'))return false;
  if(action==='taxrole-open'){await open();return true;}
  if(action==='taxrole-rules'){await openRules();return true;}
  if(action==='taxrole-assign'){
   const projects=ctx.filtered().projects.map(p=>[p.project_id,`${(d().clients.find(c=>c.client_id===p.client_id)||{}).company_name||''} · ${p.project_name}`]),people=(cur?.candidates||[]).map(m=>[m.staff_id,`${m.full_name} (${m.category_code==='PARTNER'?'Partner':'Manager'})`]);
   const taxes=(cur?.tax_types||[]).map(t=>`<label class="check"><input type="checkbox" name="tax_types" value="${esc(t)}"> ${esc(t)}</label>`).join(' ');
   modal('Name a Tax Lead',form(select('staff_id','Partner or Manager *',people)+select('project_id','Clients *',[['ALL','All clients (can approve tax rules)'],...projects],'ALL')+`<fieldset class="full"><legend>Taxes (leave all blank for every tax)</legend>${taxes}</fieldset>`+field('starts_on','From *',cur?.today||'','date','required')+field('ends_on','To (blank = no end date)','','date')+area('reason','Why this person is the Tax Lead *','',true),'Save'),
    f=>request({action:'tax_manager_assign',project_id:f.get('project_id'),staff_id:f.get('staff_id'),tax_types:f.getAll('tax_types'),starts_on:f.get('starts_on'),ends_on:f.get('ends_on')||null,reason:f.get('reason')}),open);
   return true;
  }
  if(action==='taxrole-end'){
   modal('End this Tax Lead entry',form(area('reason','Why it ends *','',true),'End'),f=>request({action:'tax_manager_end',assignment_id:id,reason:f.get('reason')}),open);
   return true;
  }
  if(action==='taxrole-rule-set'){
   const r=(cur?.rules||[]).find(x=>x.rule_id===id);if(!r)return true;
   modal('Change the rule · '+(KIND_LABEL[r.tax_kind]||r.tax_kind),form(field('due_month_offset','KRA due date: months after the period end *',String(r.due_month_offset),'number','required min="1" max="12"')+field('external_deadline_day','KRA due date: day of the month (blank = the last day of the month)',r.external_deadline_day==null?'':String(r.external_deadline_day),'number','min="1" max="31"')+field('internal_month_offset','Internal date: months after the period end *',String(r.internal_month_offset),'number','required min="0" max="12"')+field('internal_deadline_day','Internal date: day of the month *',String(r.internal_deadline_day),'number','required min="1" max="31"')+'<p class="info full">Changing a rule withdraws its confirmation. A Partner then records the confirmation with its written source.</p>','Save'),
    f=>request({action:'annual_due_rule_set',rule_id:id,revision:r.revision,due_month_offset:f.get('due_month_offset'),external_deadline_day:f.get('external_deadline_day'),internal_month_offset:f.get('internal_month_offset'),internal_deadline_day:f.get('internal_deadline_day')}),openRules);
   return true;
  }
  if(action==='taxrole-rule-confirm'){
   const r=(cur?.rules||[]).find(x=>x.rule_id===id);if(!r)return true;
   modal('Record confirmation · '+(KIND_LABEL[r.tax_kind]||r.tax_kind),form(area('source_note','Who confirmed this rule, and where it is written (for example the Tax Lead\'s memo and its date) *','',true),'Record confirmation'),
    f=>request({action:'annual_due_rule_confirm',rule_id:id,revision:r.revision,source_note:f.get('source_note')}),openRules);
   return true;
  }
  return false;
 }
 return {leadsCard,rulesCard,handle,open};
}
