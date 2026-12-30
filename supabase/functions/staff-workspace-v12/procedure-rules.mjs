import {fail} from './validation.mjs';
export const profiles=['Supporting task','Compilation review','Service deliverable','Tax filing'];
export function nextProcedureStage(w,operation,actor,owner){
 const prep=actor.staff_id===owner||['PARTNER','MANAGER'].includes(actor.category_code),reviewer=['PARTNER','MANAGER','SUPERVISOR'].includes(actor.category_code)&&actor.staff_id!==w.prepared_by,manager=['PARTNER','MANAGER'].includes(actor.category_code)&&actor.staff_id!==w.prepared_by;
 if(w.stage==='Closed')fail(400,'Closed work is audit locked. Create a separate correction.');
 if(['query','resume','submit','client-approval','file','deliver','capture'].includes(operation)&&!prep)fail(403,'The assigned preparer or Manager must handle this step.');
 if(operation==='query'&&['Pending preparer','Pending client documents'].includes(w.stage))return 'Pending client documents';
 if(operation==='resume'&&w.stage==='Pending client documents')return 'Pending preparer';
 if(operation==='capture'&&w.profile==='Supporting task'&&['Pending preparer','Pending client documents'].includes(w.stage))return 'Closed';
 if(operation==='submit'&&w.profile!=='Supporting task'&&['Pending preparer','Pending client documents'].includes(w.stage))return 'Pending supervisor review';
 if(['approve','return'].includes(operation)&&w.stage==='Pending supervisor review'){
  if(!reviewer||w.reviewer_id&&w.reviewer_id!==actor.staff_id&&!['PARTNER','MANAGER'].includes(actor.category_code))fail(403,'An independent assigned reviewer or Manager must review this work.');
  return operation==='return'?'Pending preparer':w.profile==='Compilation review'?'Delivered - pending closure':'Awaiting client approval';
 }
 if(operation==='client-change'&&w.stage==='Awaiting client approval'&&w.profile==='Tax filing'){
  if(!['PARTNER','MANAGER'].includes(actor.category_code))fail(403,'A Manager or Partner records the change the client asked for.');return 'Pending preparer';
 }
 if(operation==='client-approval'&&w.stage==='Awaiting client approval')return w.profile==='Tax filing'?'Ready to file':'Ready to deliver';
 if(operation==='file'&&w.stage==='Ready to file'&&w.profile==='Tax filing')return 'Filed - pending payment';
 if(operation==='deliver'&&w.stage==='Ready to deliver')return 'Delivered - pending closure';
 if(operation==='close'&&['Filed - pending payment','Delivered - pending closure'].includes(w.stage)){
  if(!manager)fail(403,'An independent Manager or Partner must verify evidence and close the work.');
  if(w.details?.internal_review?.reviewer_id===actor.staff_id)fail(403,'You reviewed this work, so another Manager or Partner must close it.');return 'Closed';
 }
 fail(400,'Complete the preceding procedure step first.');
}

// How long the task's period is, and who does each step (30 Dec 2026). Annual work is checked by a Manager or Partner; the database refuses anyone else (annual_check_gate).
const span=(from,to)=>from&&to?Math.round((Date.parse(String(to).slice(0,10))-Date.parse(String(from).slice(0,10)))/86400000):null;
export function cadenceOf(from,to){const n=span(from,to);return n===null||Number.isNaN(n)?'Once-off':n<=7?'Weekly':n<=31?'Monthly':n<=95?'Quarterly':'Annual';}
export const isAnnual=(from,to)=>cadenceOf(from,to)==='Annual';
export function approvalSteps(from,to,profile){
 const cadence=cadenceOf(from,to);
 if(profile==='Supporting task')return {cadence,steps:'the preparer completes it. It needs no check, and completing it approves nothing.'};
 return {cadence,steps:`the preparer submits it, ${cadence==='Annual'?'a Manager or Partner':'a Supervisor, Manager or Partner'} who did not prepare it checks it, and a third person, a Manager or Partner, closes it.`};
}
