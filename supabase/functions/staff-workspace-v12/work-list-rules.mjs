// What the work lists may be asked for: projects, tasks, review stages and escalations. Anything else is refused.
// A view is a way to look at the same records. Choosing one never changes a record.
import {choice} from './validation.mjs';
export const WORK_VIEWS=Object.freeze({
 projects:['current','all','active','draft','overdue','unassigned','hold','closed','running','paused','schedule_ended','no_schedule'],
 tasks:['all','overdue','week','not_started','in_progress','waiting','blocked','in_review'],
 stage:['all','late','overdue'],
 escalations:['all','decision','late','action','urgent'],
 clients:['all','overdue','kyc','tax','opening','no_project'],
 kra:['all','open','overdue','week','flagged','missing','responded','closed','cancelled'],
 contacts:['all','client','lead','third','review','archived'],
 leads:['all','due','week','none','hot'],
 accounts:['all','owing','overdue','credit'],
 collections:['overdue','reminder_ready','promise_missed','disputed','action_due','no_collector','all'],
 vat_cases:['mine','all','to_check','agent','evidence','approved'],
 costs:['all','waiting','approved','recharge','rejected','reversed'],
 refs:['all','unnumbered','numbered','no_code'],
 packs:['all','draft','submitted','returned','locked','filed'],
 taxcal:['all','overdue','not_started','in_progress','to_file','filed'],
 taxreg:['all','overdue','not_started','in_progress','to_file','filed'],
 taxdue:['all','overdue','unconfirmed','payment'],
 calendar:['all','late','work','statutory'],
 leave:['all','pending','approved','coming','rejected','cancelled'],attendance:['all','present','open','review','late','leave','remote','site'],credentials:['all','verify','expiring','expired','progress'],roster:['all','now','coming','ended'],
 times:['all','draft','submitted','approved','rejected','billable','non_billable','old'],
 correspondence:['all','open','waiting','due','mine','closed'],support:['all','open','mine','asked','late','resolved','closed'],
 log:['all','open','waiting','due','mine','closed'],requests:['all','open','mine','late','waiting','ready','closed','cancelled'],
 followups:['today','overdue','waiting','review','all'],library:['read','work','archived'],incoming:['all','received','needs_review','no_client','kyc','duplicate','old'],filed:['all','accepted','archived','retention'],
 payroll:['all','waiting','returned','no_pin','p9_review','p9_open'],
 documents:['all','mine','recent','none','conflict','replaced'],
 letters:['all','drafts','review','signature','to_issue','unsent','sent','waiting','overdue','failed','proof','ack','stalled','closed'],
});
export const WORK_SORTS=Object.freeze({
 projects:['client','due','overdue','newest'],tasks:['due','client','newest'],stage:['waiting','due','client'],escalations:['answer','newest','client'],clients:['name','deadline','projects','overdue'],kra:['deadline','newest','client'],
 contacts:['client','person','check'],leads:['newest','followup','client'],accounts:['owed','overdue','credit','client'],vat_cases:['deadline','amount','client'],collections:['overdue','oldest','action','client'],
 costs:['newest','oldest','amount','client'],refs:['newest','oldest','amount','client'],packs:['newest','oldest','client'],payroll:['client','people','pins'],taxcal:['client'],taxreg:['due','client'],taxdue:['day'],calendar:['day'],
 leave:['newest','oldest','staff'],attendance:['newest','oldest','staff'],credentials:['newest','expiry','staff'],roster:['newest','oldest','staff'],times:['newest','oldest','staff','hours'],
 correspondence:['newest','oldest','due','client'],support:['newest','oldest','due','priority'],log:['newest','oldest','due','client'],requests:['open','newest','due','priority','client'],
 followups:['due','client','owner','kind'],library:['category','title','newest','review'],incoming:['newest','oldest','client','sender'],filed:['newest','oldest','client','sender'],
 documents:['newest','oldest','client','name','period'],letters:['newest','oldest','due','client'],
});
export const WORK_SIZES=Object.freeze([25,50,100]),WORK_EXPORT_LIMIT=20000;
// The first sort of each list is the order it always had.
export function workList(kind,p,view=WORK_VIEWS[kind][0],size=50){
 const out=p.export===true;
 return {view:choice(p.view||view,WORK_VIEWS[kind]),sort:choice(p.sort||WORK_SORTS[kind][0],WORK_SORTS[kind]),size:out?WORK_EXPORT_LIMIT+1:choice(Number(p.size||size),WORK_SIZES),out,
  offset:out?0:Math.min(100000,Math.max(0,Number.parseInt(p.offset,10)||0))};
}
