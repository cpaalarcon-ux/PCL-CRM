// Handover checklist and receipt (30 Dec 2026). The person handing over says what is done, what is left and where the papers are;
// the person who takes the work confirms it, or says what is missing. The server and the database keep the rules (handover-actions.ts).
import {nameAndNumber} from './staff-numbers.mjs';
const FIELD=(name,label,max,min,hint)=>`<label class="full">${label}<textarea name="${name}" ${min?'required':''} minlength="${min}" maxlength="${max}" placeholder="${hint}"></textarea></label>`;
export const handoverFields=()=>FIELD('work_done','What is done? *',400,10,'For example: January sales are captured up to 20 January.')
 +FIELD('work_left','What is left to do? *',400,10,'For example: the till rolls for 20 to 31 January.')
 +FIELD('papers','Where are the working papers? *',300,3,'For example: the task documents, file “January sales”.')
 +FIELD('client_waiting','What is the client still to send or answer?',300,0,'Leave empty if nothing is waiting.')
 +'<label class="full"><input type="checkbox" name="files_uploaded" required> The working papers are uploaded to Nexus.</label><label class="full"><input type="checkbox" name="time_recorded" required> My time on this work is recorded.</label>';
export const handoverPayload=f=>({work_done:f.get('work_done'),work_left:f.get('work_left'),papers:f.get('papers'),client_waiting:f.get('client_waiting')||'',files_uploaded:f.has('files_uploaded'),time_recorded:f.has('time_recorded')});
const count=(n,one,many)=>`${n} ${Number(n)===1?one:many}`;
export function checklistView(h,esc){
 const c=h.checklist,e=h.evidence;
 if(!c)return `<span class="preserve-lines">${esc(h.narration)}</span>`;
 const rows=[['Done',c.done],['Left to do',c.left],['Working papers',c.papers],['Waiting on the client',c.client||'Nothing']];
 if(e)rows.push(['In Nexus when handed over',[count(e.tasks,'open task','open tasks'),count(e.documents,'linked document','linked documents'),`${Number(e.hours||0).toFixed(2)} hours recorded`,e.next_due?`next due ${e.next_due}`:'no due date'].join(', ')]);
 return `<div data-checklist>${rows.map(([k,v])=>`<p class="preserve-lines"><b>${esc(k)}:</b>${esc(v)}</p>`).join('')}</div>`;
}
export const receiptWords=h=>({Waiting:h.mine?'Waiting for you to confirm':'Not confirmed yet by the new person',Missing:h.mine?'You said something is missing':'The new person says something is missing',Received:'Received and confirmed',"Passed on":'Passed on before it was confirmed'})[h.receipt_status]||'';
export const receiptButtons=(h,esc)=>h.mine&&['Waiting','Missing'].includes(h.receipt_status)?`<div class="actions"><button type="button" class="primary" data-v6="handover-received" data-id="${esc(h.handover_id)}">Confirm receipt</button>${h.receipt_status==='Waiting'?`<button type="button" data-v6="handover-missing" data-id="${esc(h.handover_id)}">Something is missing</button>`:''}</div>`:'';
export const who=(tag,name)=>tag?nameAndNumber(tag):name||'';
export function receiptRow(h,{esc,stamp}){
 return `<div class="home-exception-row"><div><b>${esc(h.client_name)}</b><small>${esc(h.task_name||'All open tasks')} · ${esc(h.project_name)} · from ${esc(who(h.requester,h.requester_name))}${h.mine?'':` to ${esc(who(h.new_assignee,h.new_assignee_name))}`} · ${esc(stamp(h.decided_at))}</small><p><b>${esc(receiptWords(h))}</b>${esc(h.receipt_note||'')}</p>${h.mine?checklistView(h,esc):''}${receiptButtons(h,esc)}</div></div>`;
}
