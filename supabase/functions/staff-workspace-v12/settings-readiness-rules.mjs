// Settings readiness and scheduled jobs (30 Dec 2026). Pure: the wording and the reading of figures the database gives. It approves nothing and changes no rights.
import {SECTIONS,roleLabel} from './settings-hub-rules.mjs';
import {EXTRA_SECTIONS} from './settings-owner-rules.mjs';
// Who decides each section today. It restates the rule the section itself enforces.
const APPROVER={kra_checks:'A Partner confirms',deadline_windows:'A Partner confirms',annual_due_rules:'A Partner confirms',incoming_review:'A Partner confirms',tax_defaults:'Changed only in a Nexus update',licences:'Changed only in a Nexus update',service_profiles:'Changed only in a Nexus update',
 aup_library:'A Manager or Partner confirms',kyc_rules:'A Manager or Partner confirms',approve_policies:'A Partner signs',approve_tax_rates:'A Partner, or the named Tax Lead, who did not prepare it',approve_chart:'A Partner who did not propose it',approve_statement_lines:'A Partner who did not propose it',
 approve_bank_rules:'A Manager or Partner who did not propose it',starter_confirmations:'A Partner records the Tax Lead’s confirmation',due_date_backlog:'A Manager, a Partner or the Tax Lead confirms',svc_templates:'A Partner, or a Manager given the right, who did not propose it',export_profiles:'Another Manager or Partner publishes',upload_templates:'Another Manager or Partner publishes',routing_maps:'A Partner who did not propose it',eligibility_records:'A Partner verifies'};
const GO={svc_templates:{tab:'services'},export_profiles:{open:'export-profiles-open'},upload_templates:{open:'template-library-open'},routing_maps:{open:'routing-map-open'},eligibility_records:{open:'eligibility-open'}};
const day=v=>v?new Date(v).toISOString().slice(0,10):null;
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
// hub: buildHub(); overview: buildOverview(); facts: settings_readiness_facts(); goLive: date or null
export function buildReadiness({hub,overview,owners=[],facts={},goLive=null,today}){
 const own=new Map(owners.map(o=>[o.section_key,o])),dates=facts.dates||{},hubBy=new Map(hub.sections.map(s=>[s.key,s]));
 const row=(x)=>({outstanding:'',owner:'',owner_confirmed:false,approver:'',changed:null,reviewed:null,next:null,go:null,...x});
 const ownerOf=(key,suggested)=>{const o=own.get(key);return o?{owner:roleLabel(o.owner_role),owner_tag:o.owner_staff_id?{staff_id:o.owner_staff_id,full_name:o.staff_name}:null,owner_confirmed:true}:{owner:suggested||'Nobody yet',owner_confirmed:false};};
 const next=area=>{const e=overview.expiring.find(x=>x.area===area);return e?{date:e.date,label:e.label,lapsed:e.lapsed}:null;};
 const sections=SECTIONS.map(s=>{const h=hubBy.get(s.key),d=dates[s.key]||{},n=s.key==='approve_tax_rates'?next('tax_rate'):s.key==='approve_policies'?next('policy'):null;
  const wait=h.pending>0,empty=!h.total&&s.group!=='Waiting for approval',late=!!n?.lapsed;
  return row({key:s.key,group:s.group,title:s.title,status:wait||late?'To finish':empty?'Not set':'Ready',outstanding:[wait?h.status:'',late?`${n.label} ended on ${n.date}`:''].filter(Boolean).join('. ')||(empty?'Nothing is recorded':'Nothing'),...ownerOf(s.key,roleLabel(s.role)),approver:APPROVER[s.key]||'',changed:day(d.changed),reviewed:day(d.reviewed),next:n,go:s.go,where:s.where});});
 const registers=EXTRA_SECTIONS.map(s=>{const area=overview.areas.find(a=>a.area===s.area)||{counts:{},total:0},n=next(s.area),d=dates[s.key]||{},open=(area.counts.Draft||0)+(area.counts['In Review']||0),lapsed=area.counts.Suspended||0,bad=!!n?.lapsed||lapsed>0;
  return row({key:s.key,group:s.group,title:s.title,status:open||bad?'To finish':area.total?'Ready':'Not set',outstanding:[open?plural(open,'waits for a decision','wait for a decision'):'',lapsed?plural(lapsed,'has lapsed','have lapsed'):''].filter(Boolean).join(', ')||(area.total?'Nothing':'Nothing is recorded'),...ownerOf(s.key,''),approver:APPROVER[s.key]||'',changed:day(d.changed),reviewed:day(d.reviewed),next:n,go:GO[s.key],where:s.title});});
 const firms=facts.firms||[],noName=firms.filter(f=>!f.named),noSize=firms.filter(f=>!f.size_declared),holidays=facts.holidays||[],gaps=holidays.filter(h=>!Number(h.days)||Number(h.unconfirmed));
 const firm=[
  row({key:'firm_details',title:'Handling firms',status:!firms.length?'Not set':noName.length?'To finish':'Ready',outstanding:noName.length?`Registered name or KRA PIN missing: ${noName.map(f=>f.code).join(', ')}`:firms.length?'Nothing':'No firm is recorded',approver:'A Partner',go:{tab:'firm',item:'handlingFirmsCard'}}),
  row({key:'firm_size',title:'Firm size',status:noSize.length?'To finish':'Ready',outstanding:noSize.length?`Not declared: ${noSize.map(f=>f.code).join(', ')}`:'Nothing',approver:'A Partner declares',go:{tab:'firm'}}),
  row({key:'holidays',title:'Public holidays',status:gaps.length?'To finish':'Ready',outstanding:gaps.map(h=>Number(h.days)?`${h.year}: ${plural(Number(h.unconfirmed),'day','days')} not confirmed`:`${h.year}: no days recorded`).join('. ')||'Nothing',approver:'A Partner confirms',go:{tab:'firm',item:'holidaysCard'}}),
  row({key:'go_live',title:'Go-live date',status:goLive?'Ready':'To finish',outstanding:goLive?'Nothing':'Not set, so policy review timers are paused. Set it once the other lines here are ready.',approver:'A Partner sets it',reviewed:day(goLive),go:{tab:'firm'}}),
  row({key:'second_partner',title:'A second active Partner',status:facts.no_backup_partner?'To finish':'Ready',outstanding:facts.no_backup_partner?'There is one active Partner, so what only a Partner may approve has no second approver.':'Nothing',approver:'A Partner',go:{view:'staff'}})
 ].map(r=>({...r,group:'Firm',owner:'Partner',owner_confirmed:null,where:'Settings, Firm'}));
 const rows=[...firm,...sections,...registers];
 return {today,rows,ready:rows.filter(r=>r.status==='Ready').length,total:rows.length};
}

// ---- Scheduled jobs. Times are Nairobi time; the scheduler itself runs three hours behind. -----------------------------------------------
export const JOBS=Object.freeze({
 'pcl-workspace-tasks':['Create the recurring tasks','Tasks'],'pcl-month-auto':['Prepare the new month for each active engagement','Tasks'],'pcl-weeks-close':['Close weeks that ended','Tasks'],'pcl-work-period-archive':['Move finished periods to the archive','Tasks'],
 'pcl-review-pool-refresh':['Send reviews with no available reviewer to the Manager Pool','Tasks'],'pcl-stuck-task-scan':['Alert on tasks running 4 or 8 working hours','Tasks'],'pcl-statutory-deadline':['Warn 14 days before yearly and one-off statutory deadlines','Tasks'],'pcl-escalation-late-scan':['Alert on escalations not answered in time','Tasks'],'pcl-followup-scan':['Remind about follow-ups','Tasks'],
 'pcl-waiting-digest':['Send the weekday morning message','Tasks'],'pcl-missed-attendance':['Close attendance that was not signed out','Staff'],'pcl-time-weeks':['Remind about weekly timesheets','Staff'],
 'pcl-kra-checks':['Check KRA notices','Tax'],'pcl-filing-late-scan':['Find filings that are late','Tax'],'pcl-filing-urgent-scan':['Find filings that are due now','Tax'],'pcl-fee-credits':['Share collected fees by task','Billing'],'pcl-vat-mtd-reviews':['Prepare the VAT reviews of the month','Tax'],'pcl-vat-recon-scan':['Check VAT reconciliations after filing','Tax'],'pcl-taxlead-reminder':['Remind the Tax Lead about waiting rules','Tax'],
 'pcl-onboarding-overdue':['Find client onboarding that is overdue','Clients'],'pcl-stock-method-tasks':['Create stock count tasks','Clients'],'aml-annual-report':['Prepare the annual anti-money-laundering report','Clients'],
 'pcl-letter-send-sweep':['Finish letters that were being sent','Letters'],'pcl-letter-watch':['Watch letters waiting for an answer','Letters'],
 'recurring-fee-drafts':['Draft recurring fee invoices','Billing'],'pcl-petty-cash-budgets':['Raise recurring petty cash budgets','Billing'],
 'pcl-policy-review-scan':['Check policy review dates','System'],'suite-hourly-controls':['Run the hourly controls','System'],'pcl-itax-zip-expiry':['Delete iTax ZIP files 12 hours after upload','System'],'pcl-rate-limit-cleanup':['Clear old sign-in counters','System']});
const two=n=>String(n).padStart(2,'0'),eat=h=>(Number(h)+3)%24;
export function scheduleWords(cron){
 const [m,h,dom,mon,dow]=String(cron||'').split(/\s+/),days=dow==='*'?'':' on weekdays';
 if(dom!=='*'||mon!=='*'||!['*','1-5'].includes(dow))return String(cron||'');
 if(m==='*'&&h==='*')return 'Every minute';
 let x=/^\*\/(\d+)$/.exec(m);if(x&&h==='*')return `Every ${x[1]} minutes${days}`;
 if(/^\d+$/.test(m)&&h==='*')return `Every hour${days}`;
 if(/^\d+$/.test(m)&&/^\d+$/.test(h))return `${dow==='*'?'Every day':'Weekdays'} at ${two(eat(h))}:${two(m)}`;
 x=/^(\d+)-(\d+)$/.exec(h);if(/^[\d,]+$/.test(m)&&x)return `${m.split(',').length} times an hour, ${two(eat(x[1]))}:00 to ${two(eat(x[2]))}:59${days}`;
 return String(cron);
}
// The longest quiet time before a job counts as late, in minutes. Weekday jobs may rest over a weekend.
export function quietMinutes(cron){
 const [m,h,,,dow]=String(cron||'').split(/\s+/);
 if(dow&&dow!=='*')return 4*1440;
 if(h!=='*')return 1440+120;
 if(m==='*')return 15;
 const x=/^\*\/(\d+)$/.exec(m);return x?Number(x[1])*2+15:135;
}
export function buildJobs(runs,now=Date.now()){
 const iso=v=>v?new Date(v).toISOString():null,by=new Map(runs.map(r=>[r.jobname,r]));
 const read=(name,r)=>{const [title,area]=JOBS[name]||[name,'Other'];
  if(!r)return {name,title,area,status:'Not scheduled',schedule:'',last_start:null,last_ok:null,last_failed:null,runs:0,failed:0,note:'This job is missing from the scheduler.'};
  const quiet=r.last_start?(now-new Date(r.last_start).getTime())/60000:Infinity,failed=Number(r.failed_7d||0);
  const status=!r.active?'Switched off':!r.last_start?'Not run yet':r.last_status==='failed'?'Failed':quiet>quietMinutes(r.schedule)?'Late':failed?'Running, with failures':'Running';
  return {name,title,area,status,schedule:scheduleWords(r.schedule),last_start:iso(r.last_start),last_ok:iso(r.last_ok),last_failed:iso(r.last_failed),runs:Number(r.runs_7d||0),failed,seconds:r.seconds==null?null:Number(r.seconds),note:r.failure||''};};
 const rows=[...new Set([...Object.keys(JOBS),...by.keys()])].map(n=>read(n,by.get(n)));
 const rank={Failed:0,'Not scheduled':1,'Switched off':2,Late:3,'Running, with failures':4,'Not run yet':5,Running:6};
 rows.sort((a,b)=>rank[a.status]-rank[b.status]||a.area.localeCompare(b.area)||a.title.localeCompare(b.title));
 return {available:runs.length>0,rows:runs.length?rows:[],problems:runs.length?rows.filter(r=>rank[r.status]<4).length:0,checked_at:new Date(now).toISOString()};
}
