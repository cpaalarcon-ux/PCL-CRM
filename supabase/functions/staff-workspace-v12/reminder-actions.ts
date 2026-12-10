import {fail} from './validation.mjs';
// Reminder outbox (4 Dec 2026): each staff member chooses email and/or WhatsApp for their own in-app notices. The notices are queued only; nothing is sent until a provider is connected.
const ACTIONS=['reminder_prefs','reminder_prefs_save','reminder_outbox'];
export async function reminderAction(tx:any,a:any,p:any){
 if(!ACTIONS.includes(p.action))return undefined;
 if(p.action==='reminder_prefs'){const r=(await tx`select * from erp_private.reminder_prefs_get()`)[0];return {prefs:r||{email:null,whatsapp:null,email_on:false,whatsapp_on:false},sending:false};}
 if(p.action==='reminder_prefs_save'){
  const s=(v:any,n:number)=>v==null||v===''?null:String(v).slice(0,n);
  const email=s(p.email,200),wa=s(p.whatsapp,30),eo=p.email_on===true,wo=p.whatsapp_on===true;
  if(email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))fail(400,'Enter a valid email address.');
  if(wa&&!/^\+[1-9][0-9]{7,14}$/.test(wa.replace(/\s/g,'')))fail(400,'Enter the WhatsApp number with its country code, for example +254700000000.');
  if(eo&&!email?.trim())fail(400,'Add an email address to turn email reminders on.');
  if(wo&&!wa?.trim())fail(400,'Add a WhatsApp number to turn WhatsApp reminders on.');
  await tx`select erp_private.reminder_prefs_save(${email},${wa},${eo},${wo})`;return {ok:true};
 }
 if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'Only a Partner or Manager sees the reminder queue.');
 return {rows:await tx`select * from erp_private.reminder_outbox_summary()`,sending:false};
}
