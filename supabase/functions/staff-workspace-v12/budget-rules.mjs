// Project budget lines: pure rules, no database here. The database repeats them (erp_private.project_budget_problem) before anything is approved.
import {fail,text,choice,uuid} from './validation.mjs';
export const LINE_KINDS=['Task','Contingency','Non-billable'];
export const CONTINGENCY_PERCENT=10;
const two=n=>Math.round(Number(n)*100)/100;
const figure=(v,what,max)=>{const n=Number(v===''||v===null||v===undefined?0:v);if(!Number.isFinite(n)||n<0||n>max||Math.abs(n*100-Math.round(n*100))>1e-6)fail(400,`${what} must be a number from 0 to ${max}, to two decimals.`);return two(n);};
export function budgetLines(rows){
 if(!Array.isArray(rows)||!rows.length)fail(400,'Add a line for each task.');if(rows.length>60)fail(400,'A budget holds at most 60 lines.');
 return rows.map(r=>({line_id:r?.line_id?uuid(r.line_id):crypto.randomUUID(),kind:choice(r?.kind,LINE_KINDS),label:text(r.label,200),hours:figure(r.hours,'Hours',2000),share:r.kind==='Task'?figure(r.share,'Fee share',100):0}));
}
// The position shown while the budget is being prepared.
export function budgetPosition(lines,hours,fee){
 const sum=(f,of=()=>true)=>two(lines.filter(of).reduce((t,l)=>t+(Number(l[f])||0),0));
 const total=sum('hours'),share=sum('share'),expected=Number(fee)>0?100:0;
 return {hours:total,share,hours_left:two(Number(hours||0)-total),share_left:two(expected-share),task_hours:sum('hours',l=>l.kind==='Task'),contingency:sum('hours',l=>l.kind==='Contingency'),non_billable:sum('hours',l=>l.kind==='Non-billable'),
  balanced:lines.some(l=>l.kind==='Task')&&lines.every(l=>Number(l.hours)>0&&String(l.label||'').trim().length>=3)&&total===two(hours)&&share===expected};
}
