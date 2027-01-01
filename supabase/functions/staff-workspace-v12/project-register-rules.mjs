// What a project needs next, in the order a person should handle it. It describes the record; it decides nothing and changes nothing.
// p: status, hold_on, has_schedule, schedule_enabled, schedule_ended, unassigned, in_review, overdue, open, next_due · lead: a Partner or Manager, who alone activates a project.
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
export function projectNextStep(p,lead=false){
 if(p.status==='Archived')return {state:'Closed',tone:'plain',text:'Closed. Records are kept for reading.'};
 if(p.hold_on)return {state:'On hold',tone:'bad',text:'Complete the client onboarding to lift the hold.'};
 if(p.status==='Draft')return {state:'Not started',tone:'wait',text:!p.has_schedule?'Set the schedule and team.':lead?'Complete the checks and activate.':'Waiting for a Manager or Partner to activate.'};
 if(p.overdue)return {state:'Active',tone:'bad',text:`Handle ${plural(p.overdue,'overdue task','overdue tasks')}.`};
 if(p.unassigned)return {state:'Active',tone:'wait',text:`Assign ${plural(p.unassigned,'task nobody holds','tasks nobody holds')}.`};
 if(p.in_review)return {state:'Active',tone:'wait',text:`Review ${plural(p.in_review,'task','tasks')}.`};
 if(p.open)return {state:'Active',tone:'good',text:`Continue ${plural(p.open,'open task','open tasks')}.`};
 if(!p.has_schedule)return {state:'Active',tone:'wait',text:'Set the schedule, or add a task.'};
 if(p.schedule_ended)return {state:'Active',tone:'wait',text:'The schedule has ended. Renew it or close the project.'};
 if(!p.schedule_enabled)return {state:'Active',tone:'wait',text:'Recurring tasks are off. Resume them or add a task.'};
 return {state:'Active',tone:'good',text:'Nothing open. The next tasks open on schedule.'};
}
const day=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const yearEnd=(year,month,last)=>`${year}-${String(month).padStart(2,'0')}-${String(Math.min(last,new Date(Date.UTC(year,month,0)).getUTCDate())).padStart(2,'0')}`;
// The year a project belongs to, for opening its records. Null without a schedule, so the page keeps its usual default.
export const scheduledYear=(client,schedule,today)=>schedule?.starts_on?projectYear({...client,...schedule},today)?.year??null:null;
// The financial year a project is in: the client's year that holds today, kept inside the schedule. Empty when the client's year end is not set.
export function projectYear({year_end_month:m,year_end_day:d,starts_on,ends_on},today){
 if(!m||!d)return null;
 const from=day(starts_on),to=day(ends_on);let at=today;if(from&&at<from)at=from;if(to&&at>to)at=to;
 let year=Number(at.slice(0,4));if(yearEnd(year,m,d)<at)year++;
 const start=new Date(yearEnd(year-1,m,d)+'T00:00:00Z');start.setUTCDate(start.getUTCDate()+1);
 return {year,starts_on:start.toISOString().slice(0,10),ends_on:yearEnd(year,m,d)};
}
