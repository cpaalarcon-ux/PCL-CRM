// Write a service template, or change a draft before it is approved. The server checks everything again (template-editor-rules.mjs) and a different person approves it.
const e0=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STAGES=['Acceptance','Execution','Review','Issue'],TIMES=[['Once','Once'],['Monthly','Every month'],['Quarterly','Every quarter'],['Annual','Every year']],DATES=['Internal target','Statutory deadline','Client-agreed date'],
 BASIS=[['Period end','days after the period ends'],['Start','days after the period starts']],WHO=[['RESPONSIBLE','Preparer'],['REVIEWER','Reviewer']],NEEDS=['VAT','PAYE','TOT','Payroll','Income Tax'];
export const blankTask=()=>({task_key:'',task_name:'',description:'',stage:'Execution',recurrence:'Once',due_basis:'Start',due_days:10,owner_role:'RESPONSIBLE',mandatory:true,requires_document:false,requires_obligation:null,date_type:'Internal target',legal_source:null,depends_on:[]});
// A new task has no key until it is saved, so it is named here by a temporary one that other tasks can point to.
export function withKeys(tasks){const used=new Set(tasks.map(t=>t.task_key).filter(Boolean));let n=1;return tasks.map(t=>{if(t.task_key)return t;while(used.has('new_task_'+n))n++;const k='new_task_'+n;used.add(k);return {...t,task_key:k};});}
export function moveTask(tasks,i,by){const j=i+by;if(j<0||j>=tasks.length)return tasks;const out=[...tasks];[out[i],out[j]]=[out[j],out[i]];return out;}
export function dropTask(tasks,i){const k=tasks[i].task_key;return tasks.filter((_,n)=>n!==i).map(t=>({...t,depends_on:(t.depends_on||[]).filter(x=>x!==k)}));}
const opts=(list,cur,esc)=>list.map(x=>{const [v,l]=Array.isArray(x)?x:[x,x];return `<option value="${esc(v)}"${v===cur?' selected':''}>${esc(l)}</option>`;}).join('');
export function taskBlock(t,i,all,{esc=e0}={}){
 const pick=(name,label,list,cur)=>`<label>${label}<select data-te="${name}">${opts(list,cur,esc)}</select></label>`,tick=(name,label,on)=>`<label class="check"><input type="checkbox" data-te="${name}"${on?' checked':''}> ${label}</label>`;
 const others=all.filter(x=>x.task_key!==t.task_key);
 return `<fieldset class="full te-task" data-te-task="${esc(t.task_key)}"><legend>${i+1}. ${esc(t.task_name||'New task')}</legend><div class="form-grid">
  <label class="full">Task *<input data-te="task_name" value="${esc(t.task_name)}" maxlength="200"></label>
  <label class="full">What to do<textarea data-te="description" maxlength="1000">${esc(t.description||'')}</textarea></label>
  ${pick('stage','Stage',STAGES,t.stage)}${pick('owner_role','Who',WHO,t.owner_role)}${pick('recurrence','How often',TIMES,t.recurrence)}
  <label>Days<input data-te="due_days" type="number" min="0" max="366" value="${esc(t.due_days)}"></label>${pick('due_basis','Counted',BASIS,t.due_basis)}${pick('date_type','Kind of date',DATES,t.date_type)}
  <label class="full" data-te-source${t.date_type==='Statutory deadline'?'':' hidden'}>Legal source * (Act and section, or the regulator's notice)<input data-te="legal_source" value="${esc(t.legal_source||'')}" maxlength="300"></label>
  ${pick('requires_obligation','Only when the verified tax profile shows',[['','No condition'],...NEEDS],t.requires_obligation||'')}
  ${tick('mandatory','Required',t.mandatory)}${tick('requires_document','Needs a document',t.requires_document)}
  ${others.length?`<details class="full"><summary>Starts after${t.depends_on?.length?': '+esc(t.depends_on.map(k=>all.find(x=>x.task_key===k)?.task_name||k).join(', ')):' (nothing)'}</summary>${others.map(o=>`<label class="check"><input type="checkbox" data-te-after="${esc(o.task_key)}"${t.depends_on?.includes(o.task_key)?' checked':''}> ${esc(o.task_name||'New task')}</label>`).join('')}</details>`:''}</div>
  <div class="actions"><button type="button" data-te-do="up" data-i="${i}"${i?'':' disabled'}>Move up</button><button type="button" data-te-do="down" data-i="${i}"${i<all.length-1?'':' disabled'}>Move down</button><button type="button" data-te-do="add" data-i="${i}">Add a task below</button>${all.length>1?`<button type="button" data-te-do="drop" data-i="${i}">Remove</button>`:''}</div></fieldset>`;
}
export function readTasks(root){
 return [...root.querySelectorAll('[data-te-task]')].map(box=>{const v=n=>{const x=box.querySelector(`[data-te="${n}"]`);return x.type==='checkbox'?x.checked:x.value;};
  return {task_key:box.dataset.teTask,task_name:v('task_name'),description:v('description'),stage:v('stage'),owner_role:v('owner_role'),recurrence:v('recurrence'),due_days:v('due_days')===''?NaN:Number(v('due_days')),due_basis:v('due_basis'),date_type:v('date_type'),legal_source:v('date_type')==='Internal target'?null:v('legal_source')||null,
   requires_obligation:v('requires_obligation')||null,mandatory:v('mandatory'),requires_document:v('requires_document'),depends_on:[...box.querySelectorAll('[data-te-after]:checked')].map(x=>x.dataset.teAfter)};});
}
// What is sent: a task written here gets its key from its name on the server; what waits for it is pointed at the same name.
export function forServer(tasks){
 const slug=s=>(String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^[^a-z]+|_+$/g,'').slice(0,34).replace(/_+$/,''))||'task',used=new Set(tasks.map(t=>t.task_key).filter(k=>!k.startsWith('new_task_'))),map=new Map();
 for(const t of tasks)if(t.task_key.startsWith('new_task_')){const b=slug(t.task_name).length>1?slug(t.task_name):'task_1';let k=b,n=2;while(used.has(k))k=b+'_'+n++;used.add(k);map.set(t.task_key,k);}
 return tasks.map(t=>({...t,task_key:map.get(t.task_key)||t.task_key,depends_on:(t.depends_on||[]).map(k=>map.get(k)||k)}));
}
export function templateEditor(ctx){
 const {esc,field,select,form,modal,request,done}=ctx;
 function open(x,t){
  let tasks=withKeys(t?t.tasks.map(k=>({...k})):[{...blankTask(),task_name:'Agree the scope with the client',stage:'Acceptance',due_days:5},{...blankTask(),task_name:'Carry out the work',due_days:30},{...blankTask(),task_name:'Review the work',stage:'Review',owner_role:'REVIEWER',due_days:40}]);
  const keep=new Map(tasks.map(k=>[k.task_key,{requires_licence:k.requires_licence,requires_client_template:k.requires_client_template}]));
  const chosen=new Set((t?.services||[]).map(s=>s.service_code));
  const draw=()=>tasks.map((k,i)=>taskBlock(k,i,tasks,{esc})).join('');
  modal(t?`Change the draft · ${t.name}`:'New service template',form(`<p class="info full">This is a draft. Nothing uses it until a different Partner or Manager approves it${t?', and your name is kept as one of its authors':''}.</p>`+
   (t?'':field('template_code','Code *','','text','required maxlength="30" placeholder="VALUATION-ANNUAL"'))+field('name','Name *',t?.name||'','text','required minlength="3" maxlength="120"')+select('service_group','Group *',x.groups.map(g=>[g,g]),t?.service_group||'','Choose')+
   `<label class="full">Description<textarea name="description" maxlength="2000">${esc(t?.description||'')}</textarea></label>
   <details class="full"${t?'':' open'}><summary>Services it is for *</summary>${x.services.map(s=>`<label class="check"><input type="checkbox" name="svc_${esc(s.service_code)}"${chosen.has(s.service_code)?' checked':''}> ${esc(s.service_name)} <small>${esc(s.service_code)}${s.restricted?' · restricted, alone in its template':''}</small></label>`).join('')}</details>
   <div class="full" id="teTasks">${draw()}</div>`,'Save the draft'),
   f=>{tasks=readTasks(document.getElementById('teTasks')).map(k=>({...keep.get(k.task_key),...k}));
    return request({action:t?'service_template_save':'service_template_create',...(t?{template_id:t.template_id,revision:String(t.revision)}:{template_code:f.get('template_code')}),name:f.get('name'),service_group:f.get('service_group'),description:f.get('description'),services:x.services.filter(s=>f.get('svc_'+s.service_code)).map(s=>s.service_code),tasks:forServer(tasks)});},
   done,{refreshWorkspace:false,successMessage:'Draft saved. A different Partner or Manager approves it.'});
  const box=document.getElementById('teTasks');if(!box)return;
  box.addEventListener('change',ev=>{const s=ev.target.closest('[data-te="date_type"]');if(s)s.closest('[data-te-task]').querySelector('[data-te-source]').hidden=s.value!=='Statutory deadline';});
  box.addEventListener('click',ev=>{const b=ev.target.closest('[data-te-do]');if(!b)return;ev.preventDefault();const i=Number(b.dataset.i);tasks=readTasks(box);let at=i;
   if(b.dataset.teDo==='up'){tasks=moveTask(tasks,i,-1);at=i-1;}else if(b.dataset.teDo==='down'){tasks=moveTask(tasks,i,1);at=i+1;}else if(b.dataset.teDo==='drop'){tasks=dropTask(tasks,i);at=Math.min(i,tasks.length-1);}else{tasks=withKeys([...tasks.slice(0,i+1),blankTask(),...tasks.slice(i+1)]);at=i+1;}
   box.innerHTML=draw();box.children[at]?.querySelector('input')?.focus();});
 }
 return {open};
}
