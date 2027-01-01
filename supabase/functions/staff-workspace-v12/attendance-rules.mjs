export function automaticBreakMinutes(attendance,presence,now=Date.now()){
 const elapsed=Math.max(0,now-Date.parse(attendance.clock_in)),open=presence?.break_started_at?Math.max(0,now-Date.parse(presence.break_started_at)):0;
 return Math.min(Math.floor(elapsed/60000),Math.floor(((Number(attendance.recorded_break_seconds||0)+Number(attendance.away_seconds||0))*1000+open)/60000));
}
// Whether a start now is late follows the hours of the person's office, or their own (20270510100000_office_hours.sql).
export const lateNow=async(tx,staffId)=>(await tx`select * from erp_private.late_now(${staffId}::uuid)`)[0]||{late:false,late_after:null,why:null};
// The working days of one person between two dates, as ISO dates: their hours, their office's closed days and public holidays.
export const workDates=async(tx,staffId,from,to)=>(await tx`select to_char(d,'YYYY-MM-DD') d from erp_private.work_dates(${staffId}::uuid,${from}::date,${to}::date) d`).map(r=>r.d);
