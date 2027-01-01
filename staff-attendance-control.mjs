// The one attendance button in the header: what it says and what it offers, for every state of the day. Pure, so it can be tested without a page.
// It looks the same before and after the staff notice. Stepping out and starting again the same day need the notice, so they are offered only then.
const clock=v=>v?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(v)):'';
const A={start:['in','Start work'],resume:['resume','Resume work'],break:['break','Take break'],meeting:['meeting','In meeting'],step:['step','Step out'],finish:['finish','Finish work'],back:['in','Resume work'],again:['in','Start again'],today:['day','View today']};
export function attendanceControl(state,{leader=false}={}){
 const a=state?.attendance||null,p=state?.presence||{},guided=!!state?.prompt,fix=state?.needs_correction||null;let key,label,main=null,menu=[];
 if(a?.status==='On leave'&&!a.clock_in){key='leave';label='On leave today';}
 else if(!a?.clock_in){key='none';label='Not started';main='start';}
 else if(a.clock_out){key='finished';label=a.review_required?'Attendance needs review':'Finished today';if(guided)menu=['again'];}
 else if(a.away_since){key='away';label=`Stepped out at ${clock(a.away_since)}`;main='back';menu=['finish'];}
 else if(p.manual_status==='Break'){key='break';label=p.break_started_at?`On break since ${clock(p.break_started_at)}`:'On break';main='resume';menu=['finish'];}
 else if(p.manual_status==='Meeting'){key='meeting';label='In meeting';main='resume';menu=[...(guided?['step']:[]),'finish'];}
 else{key='working';label=`Working since ${clock(a.clock_in)}`;menu=['break','meeting',...(guided?['step']:[]),'finish'];}
 const list=menu.map(k=>A[k]);if(a?.clock_in)list.push(A.today);
 if(fix)list.unshift(['fix',`Correct ${new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short'}).format(new Date(String(fix).slice(0,10)+'T00:00:00Z'))}`]);
 return {key,label,needs:!!fix||key==='finished'&&!!a.review_required,main:main?A[main]:null,menu:[...list,['history','My attendance'],['ask','Ask for a correction'],...(leader?[['team','Team presence']]:[]),['report','Attendance vs time'],['notice','Staff notice']]};
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]),when=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',day:'2-digit',month:'short',year:'numeric'});
export const nairobiInput=v=>clock(v);
const times=x=>x?`${clock(x.clock_in)} to ${clock(x.clock_out)||'open'}, ${Number(x.break_minutes)||0} min away. ${esc(x.location||'')}${x.estimated?' <b>(estimated)</b>':''}`:'No record';
// Corrections waiting and decided: the first entry beside the corrected one.
export function correctionsView(rows,{team=false,button}){
 const waiting=rows.filter(r=>r.status==='Waiting').length;
 if(!rows.length)return team?'':'<p class="muted">No corrections asked. Use “Ask for a correction” if a day is wrong or missing.</p>';
 return `<details class="settings-fold" ${waiting?'open':''}><summary>Corrections: ${waiting} waiting, ${rows.length-waiting} decided</summary><div class="scroll"><table><thead><tr><th>${team?'Staff / day':'Day'}</th><th>First entry</th><th>Corrected</th><th>Why</th><th>State</th><th>Action</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${team?`${esc(r.staff)}<small>`:''}${when.format(new Date(String(r.work_date).slice(0,10)+'T09:00:00Z'))}${team?'</small>':''}</td><td>${times(r.old)}</td><td>${times(r.new)}</td><td>${esc(r.reason)}${r.evidence?`<small>${esc(r.evidence)}</small>`:''}</td><td><span class="badge ${r.status==='Approved'?'ok':r.status==='Waiting'?'warn':''}">${esc(r.status)}</span>${r.decided_by?`<small>${esc(r.decided_by)}${r.decision_note?': '+esc(r.decision_note):''}</small>`:''}</td><td>${r.status!=='Waiting'?'':team?button('correction-decide','Decide',r.correction_id):button('correction-withdraw','Withdraw',r.correction_id)}</td></tr>`).join('')}</tbody></table></div></details>`;
}
// The header control itself. attr: the attribute the page listens to.
export function attendanceHub(state,{leader=false,attr='data-presence',time='',note=''}={}){
 const c=attendanceControl(state,{leader}),press=([a,l],extra='')=>`<button type="button" ${attr}="${a}"${extra}>${esc(l)}</button>`;
 return `${c.main?press(c.main,' class="primary"'):''}<details class="page-more presence-more"><summary data-attendance="${c.key}"><span class="presence-dot${['working','break','meeting'].includes(c.key)?' on':''}" aria-hidden="true"></span>${esc(c.label)}${c.needs?'<span class="badge warn" aria-hidden="true">!</span><span class="sr-only">. A day needs a correction.</span>':''}</summary><div class="page-more-body">${time?`<output data-system-clock>${esc(time)}</output>`:''}${c.menu.map(x=>press(x)).join('')}${note?`<p class="muted">${esc(note)}</p>`:''}</div></details>`;
}
