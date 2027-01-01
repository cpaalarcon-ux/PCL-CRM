// Role guides (#412): a short working guide for each staff category, shown in Resources. Plain text only; the rules themselves are enforced by the server, so these guides explain and never grant.
// Each guide is the same shape: where the day starts, the routine jobs in order, who checks your work, and when to stop and ask.
export const GUIDE_ORDER=['ASSISTANT','SUPERVISOR','MANAGER','PARTNER','INTERN','ADMIN'];
export const ROLE_GUIDES={
 ASSISTANT:{title:'Audit Assistant',start:'Open Home. Your assigned tasks, anything returned to you and the deadlines nearest to you come first. Press Start work at the top of the page.',
  routine:[
   ['Open the task','Projects & Tasks, My work, then the task. To take work nobody has, open Unassigned and ask for it; a Supervisor, Manager or Partner approves. Read the client icon and the instructions icon on the card before you start.'],
   ['Get the source files in','Documents, Import sources. Use the template for sales, purchases, payroll or bank (Resources, Upload templates). Upload once; do not re-upload a corrected file without saying why in the task.'],
   ['Prepare, do not approve','Map, classify and enter the figures. What you prepare goes to a reviewer as a draft or a submission; you cannot check, post or approve your own work.'],
   ['Note what is missing','If evidence or a figure is missing, say so in the task and in the project chat. Do not estimate.'],
   ['Follow the month','Each client has its own month with weekly tasks. An ended month is due on the 15th of the next month and payroll on the 9th, while the new month runs beside it. You can add a task or data until the return is filed.'],
   ['Submit for review','Submit the task. The reviewer is a different person. If it is returned, read the reason, fix it and resubmit.'],
   ['Record your time','Record time against the task the same day.']],
  check:'A Supervisor, Manager or Partner who did not prepare the work reviews it.',
  stop:['A figure does not agree to the source and you do not know why.','The client asks for something outside the task.','You are not on the project team of the project you need. Ask the Manager to add you.']},
 SUPERVISOR:{title:'Audit Supervisor',start:'Open Home. Work waiting for your check, your team\'s tasks and overdue items show first.',
  routine:[
   ['Check the queue','Open each submission waiting for you. Compare the schedule to the source file and read the preparer\'s note.'],
   ['Return or pass','Pass what agrees. Return what does not, with the reason written so the preparer can act on it without asking.'],
   ['Check before approval','A month, summary or journal needs your check before a Manager or Partner approves it. You cannot check what you prepared.'],
   ['Keep tasks moving','Projects & Tasks, Team shows who has what and what is overdue. Reassign work with a reason when someone is away, and answer requests for unassigned work under Approvals.'],
   ['Review the team\'s time','Read submitted timesheets for your team before the month ends.'],
   ['Use the project chat','Raise a question where the whole project team can see the answer.']],
  check:'You check the preparer\'s work; a Manager or Partner approves where the workflow requires it. You cannot check work you prepared.',
  stop:['A difference is material or looks like an error in the client\'s records.','A deadline will be missed.','The project is missing one of the four roles (Assistant, Supervisor, Manager, Partner) in its team.']},
 MANAGER:{title:'Manager',start:'Open Home. Reviews waiting for you, deadlines this week and projects without a full team show first.',
  routine:[
   ['Set up the work','Create the engagement and project, then complete the Project team: at least one Assistant, Supervisor, Manager and Partner. A project cannot be activated until all four are there.'],
   ['Allocate','Assign tasks to Assistants, or leave a task unassigned so someone can ask for it. Check workload under Team before adding more, and answer requests under Approvals.'],
   ['Review and approve','Approve or return submissions that need a Manager. The person who prepared the work cannot approve it.'],
   ['Close the month','In the Control Centre, see what each client month still needs, confirm the ten close steps and close it. A final report waits for the close and, for a client with stock, the count. A statutory return never waits for a report.'],
   ['Tax and filing','Check each return\'s reconciliations and review status before it is approved for filing. Do not approve while a material issue is open.'],
   ['Billing','Review draft invoices for your clients before they are posted.'],
   ['People','Approve leave and timesheets for staff you manage; add or remove people on a project team (a person with open tasks must be reassigned first).']],
  check:'A different Manager or a Partner approves your own work; the system refuses self-approval.',
  stop:['A decision belongs to a Partner (restricted approvals, chart account activation, final audit file).','The only Partner is the preparer and an independent check is needed.']},
 PARTNER:{title:'Engagement Partner',start:'Open Home. Pending Partner decisions, firm-wide deadlines and risk items show first.',
  routine:[
   ['Decide what only a Partner can','Restricted approvals, chart account activation, final audit file sign-off and access changes.'],
   ['Oversee','Read the status of each engagement: team complete, deadlines, review status and open issues.'],
   ['Access','Grant, limit or end staff access in Staff & access. Give a reason; every change is recorded.'],
   ['Firm type and Tax Leads','Declare how many practitioners each firm has: this decides whether self-approval is possible. Name the Managers who may approve tax rules as Tax Leads.'],
   ['Sign-offs','Sign off wording, policies and bases when asked. Nobody signs on your behalf.'],
   ['Records','Documents are kept seven years; a Partner reviews before anything past retention is removed.']],
  check:'Where you prepared the work, a different Manager or Partner must approve it. With one Partner, a Manager is the independent reviewer.',
  stop:['A request would bypass the independence rule.','A client or regulator matter needs legal advice.']},
 INTERN:{title:'Intern',start:'Open Home. Only the tasks assigned to you show.',
  routine:[
   ['Do the assigned step','Open the task and complete only the step given to you.'],
   ['Attach support','Upload supporting evidence to the task where allowed.'],
   ['Ask in the task','Put questions in the task, not in a side message, so your supervisor can answer once.'],
   ['Record your time','Record time against the task.']],
  check:'Your supervisor reviews what you do.',
  stop:['You are asked to open client ledgers or documents outside your task.']},
 ADMIN:{title:'System Administrator',start:'Open Staff & access.',
  routine:[
   ['Accounts','Create, disable and reset staff logins on request. Each person has their own login; never share one.'],
   ['Chat groups','Create and maintain chat groups.'],
   ['System settings','Maintain sectors, private reference documents and read the go-live readiness list.']],
  check:'Account changes are recorded in the audit log.',
  stop:['Anyone asks you to look at client records. This role has none.']}
};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function guideHtml(role){
 const g=ROLE_GUIDES[role];if(!g)return '';
 return `<div class="role-guide"><h3>${esc(g.title)}</h3><p><b>Start of the day.</b> ${esc(g.start)}</p><ol>${g.routine.map(([h,t])=>`<li><b>${esc(h)}.</b> ${esc(t)}</li>`).join('')}</ol><p><b>Who checks your work.</b> ${esc(g.check)}</p><p><b>Stop and ask when:</b></p><ul>${g.stop.map(s=>`<li>${esc(s)}</li>`).join('')}</ul></div>`;
}
// The viewer's own guide opens first; the others are there to read so people know what their colleagues do.
export function roleGuidesCard(role){
 const mine=ROLE_GUIDES[role]?role:'ASSISTANT',others=GUIDE_ORDER.filter(r=>r!==mine);
 return `<section class="card settings-card" id="roleGuidesCard"><div class="section-head"><div class="settings-card-text"><h2>Guide for your role</h2><p class="muted">How the work normally runs. The system enforces the rules; this guide only explains them.</p></div></div>${guideHtml(mine)}<details><summary>Guides for the other roles</summary>${others.map(guideHtml).join('')}</details></section>`;
}
