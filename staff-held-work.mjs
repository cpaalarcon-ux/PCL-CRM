// A role change goes through, and the work the person already holds stays theirs until they finish it or it is handed over
// (decision of 1 Jan 2027). This shows who still holds such work and lets a Manager or Partner hand it over.
const count=(n,one,many)=>`${n} ${n===1?one:many}`;
export const heldWords=h=>[h.tasks&&count(h.tasks,'open task','open tasks'),h.schedules&&count(h.schedules,'work schedule','work schedules')].filter(Boolean).join(' and ');
export function heldAfterSave(held){
 if(!held)return '';
 if(held.tasks===null)return 'The role was changed. Any work this person already holds stays with them until they finish it or a Manager or Partner hands it over.';
 const words=heldWords(held);
 return words?`The role was changed. This person keeps ${words} until they finish the work or it is handed over.`:'The role was changed. This person holds no open work.';
}
export function heldCard(people,esc,nameAndNumber){
 if(!people.length)return '';
 return `<section class="card" aria-label="Work kept after a role change"><h3>Work kept after a role change</h3><p class="muted">These people are no longer Assistants and keep the work below until they finish it or it is handed over. A work schedule creates new tasks only for an active Assistant.</p>${people.map(p=>`<div class="task"><div><strong>${esc(nameAndNumber(p))}</strong><small>${esc(heldWords(p))}${p.started?` · ${count(p.started,'task','tasks')} already started`:''}</small></div><button type="button" data-held="${esc(p.staff_id)}">Hand over</button></div>`).join('')}</section>`;
}
export async function showHeldWork(box,{request,modal,form,select,esc,notice,nameAndNumber}){
 if(!box)return;
 let read;try{read=await request({action:'task_held_read'});}catch{return;}
 if(!box.isConnected||!Array.isArray(read?.people))return;
 box.innerHTML=heldCard(read.people,esc,nameAndNumber);
 box.onclick=event=>{
  const button=event.target.closest('[data-held]'),person=button&&read.people.find(p=>p.staff_id===button.dataset.held);if(!person)return;
  const waiting=person.tasks-person.started,tick=(name,label)=>`<label class="check full"><input type="checkbox" name="${name}" checked> ${esc(label)}</label>`;
  if(!person.schedules&&!waiting)return notice('All of this work has started. The person finishes it, or hands it over from each task.');
  modal(`Hand over work of ${nameAndNumber(person)}`,form(select('staff_id','Assistant who takes over *',read.assistants.map(s=>[s.staff_id,nameAndNumber(s)]))
   +(person.schedules?tick('schedules',count(person.schedules,'work schedule','work schedules')):'')+(waiting?tick('tasks',count(waiting,'task','tasks')+' not started yet'):'')
   +'<label class="full">Reason *<textarea name="reason" required minlength="10" maxlength="1000"></textarea></label><label class="check full"><input type="checkbox" name="confirm_leave"> Go on even if this Assistant is on approved leave</label><p class="info full">Work that has started stays with the person, who finishes it or hands it over from the task. Work of a firm the Assistant does not work in also stays.</p>','Hand over'),
   async f=>{
    const command={action:'task_held_move',from_staff_id:person.staff_id,staff_id:f.get('staff_id'),reason:f.get('reason'),schedules:f.get('schedules')==='on',tasks:f.get('tasks')==='on',confirm_leave:f.get('confirm_leave')==='on'},moved={tasks:0,schedules:0};
    // The server moves up to 100 at a time. A stop part way leaves the rest with the person, and the same form can be used again.
    for(let step=0;step<50;step++){
     const r=await request(command);moved.tasks+=r.moved.tasks;moved.schedules+=r.moved.schedules;
     if(!r.more)return {moved,held:r.held};
    }
    return {moved,held:null};
   },r=>{const left=r.held?heldWords(r.held):'';notice(`${heldWords(r.moved)||'Nothing'} handed over.${left?` ${left} ${r.held.tasks+r.held.schedules===1?'stays':'stay'} with the person.`:''}`);});
  const choice=box.ownerDocument.querySelector('#editForm [name=staff_id]');if(choice)choice.required=true;
 };
}
