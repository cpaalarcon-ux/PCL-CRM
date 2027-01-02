// Rules for writing a service template by hand: a new one, or the draft before it is approved. Pure: no database, no clock. The database repeats the ones that matter for approval.
export const STAGES=['Acceptance','Execution','Review','Issue'];
export const RECURRENCES=['Once','Monthly','Quarterly','Annual'];
export const DUE_BASIS=['Start','Period end'];
export const OWNERS=['RESPONSIBLE','REVIEWER'];
export const DATE_TYPES=['Internal target','Statutory deadline','Client-agreed date'];
export const OBLIGATIONS=['VAT','PAYE','TOT','Payroll','Income Tax'];
export const MAX_TEMPLATE_TASKS=60;
const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
const KEY=/^[a-z][a-z0-9_]{1,39}$/;
export const keyFrom=(name,taken=new Set())=>{
 const base=(clean(name).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^[^a-z]+|_+$/g,'').slice(0,34).replace(/_+$/,''))||'task';
 let k=base.length>1?base:base+'_1',n=2;while(taken.has(k))k=base+'_'+n++;return k;
};
// groups: the template groups; services: [{service_code,restricted}] that may be chosen. Returns {problem} or {values}.
export function templateFields(p,{groups,services,isNew=false}){
 const name=clean(p?.name),description=clean(p?.description),code=clean(p?.template_code).toUpperCase(),service_group=clean(p?.service_group);
 if(isNew&&!/^[A-Z][A-Z0-9-]{2,29}$/.test(code))return {problem:'The template code has 3 to 30 capital letters, numbers or dashes and starts with a letter, like VALUATION-ANNUAL.'};
 if(name.length<3||name.length>120)return {problem:'Give the template a name of 3 to 120 characters.'};
 if(description.length>2000)return {problem:'The description runs to 2,000 characters.'};
 if(!groups.includes(service_group))return {problem:'Choose the service group.'};
 const codes=[...new Set((Array.isArray(p?.services)?p.services:[]).map(clean).filter(Boolean))],known=new Map(services.map(s=>[s.service_code,s]));
 if(!codes.length)return {problem:'Choose at least one service.'};
 for(const c of codes)if(!known.has(c))return {problem:`The service ${c} is not in the catalogue or is not active.`};
 if(codes.length>1&&codes.some(c=>known.get(c).restricted))return {problem:'A restricted service has a template of its own.'};
 const given=Array.isArray(p?.tasks)?p.tasks:[];
 if(!given.length)return {problem:'A template needs at least one task.'};
 if(given.length>MAX_TEMPLATE_TASKS)return {problem:`A template has up to ${MAX_TEMPLATE_TASKS} tasks.`};
 const tasks=[],keys=new Set(given.map(t=>clean(t?.task_key)).filter(Boolean)),seen=new Set();
 for(const [i,t] of given.entries()){
  const task_name=clean(t?.task_name),at=`Task ${i+1}${task_name?' ("'+task_name+'")':''}: `;
  if(task_name.length<3||task_name.length>200)return {problem:at+'give it a name of 3 to 200 characters.'};
  let key=clean(t.task_key);if(!key){key=keyFrom(task_name,keys);keys.add(key);}
  if(!KEY.test(key))return {problem:at+'its key is not valid.'};
  if(seen.has(key))return {problem:at+'its key is used twice.'};seen.add(key);
  const out={task_key:key,task_name,description:clean(t.description),stage:clean(t.stage),recurrence:clean(t.recurrence)||'Once',due_basis:clean(t.due_basis)||'Period end',due_days:Number(t.due_days),owner_role:clean(t.owner_role)||'RESPONSIBLE',
   mandatory:t.mandatory!==false,requires_document:t.requires_document===true,requires_obligation:clean(t.requires_obligation)||null,requires_licence:clean(t.requires_licence)||null,requires_client_template:Array.isArray(t.requires_client_template)&&t.requires_client_template.length?t.requires_client_template.map(clean):null,
   date_type:clean(t.date_type)||'Internal target',legal_source:clean(t.legal_source)||null,depends_on:[...new Set((Array.isArray(t.depends_on)?t.depends_on:[]).map(clean).filter(Boolean))],sort_order:(i+1)*10};
  if(out.description.length>1000)return {problem:at+'the description runs to 1,000 characters.'};
  for(const [v,list,what] of [[out.stage,STAGES,'stage'],[out.recurrence,RECURRENCES,'frequency'],[out.due_basis,DUE_BASIS,'start of the count'],[out.owner_role,OWNERS,'person'],[out.date_type,DATE_TYPES,'kind of date']])if(!list.includes(v))return {problem:at+'choose the '+what+'.'};
  if(out.requires_obligation&&!OBLIGATIONS.includes(out.requires_obligation))return {problem:at+'choose the tax registration from the list.'};
  if(!Number.isInteger(out.due_days)||out.due_days<0||out.due_days>366)return {problem:at+'the due days run from 0 to 366.'};
  if(out.date_type==='Statutory deadline'&&(out.legal_source||'').length<5)return {problem:at+'a statutory deadline names its legal source, such as the Act and section.'};
  if((out.legal_source||'').length>300)return {problem:at+'the source runs to 300 characters.'};
  tasks.push(out);
 }
 const by=new Map(tasks.map(t=>[t.task_key,t]));
 for(const t of tasks)for(const k of t.depends_on){if(k===t.task_key)return {problem:`"${t.task_name}" cannot wait for itself.`};if(!by.has(k))return {problem:`"${t.task_name}" waits for a task that is not in the template.`};}
 const state=new Map();
 const loops=k=>{if(state.get(k)==='open')return true;if(state.get(k))return false;state.set(k,'open');const hit=by.get(k).depends_on.some(loops);state.set(k,'done');return hit;};
 for(const t of tasks)if(loops(t.task_key))return {problem:`The tasks wait for each other in a circle, starting at "${t.task_name}".`};
 if(!tasks.some(t=>t.stage==='Review'&&t.owner_role==='REVIEWER'&&t.mandatory))return {problem:'A template needs a required review step that belongs to the reviewer.'};
 return {values:{template_code:code,name,description,service_group,services:codes,tasks}};
}
