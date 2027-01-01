// The question at sign-in, and the choice when leaving. Used by Home and by the full workspace, so it draws its own window.
// The server decides what to ask (see attendance_prompt) and repeats every rule. Nothing is asked before the staff notice is in force.
const PLACES=['Nairobi office','Bungoma office','Kisii office','Client site','Remote'];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
// A notice saved as one block is shown with each of its headings on a new line. The stored text is never changed.
const NOTICE_HEADINGS=/\s+(?=(?:What is recorded|Why|Who sees it|What is not done|How it is used|Weekly time|Payroll|If you do not record your day|How it is kept|Your rights):)/g;
export const noticeText=body=>/\n/.test(String(body||''))?String(body):String(body||'').replace(NOTICE_HEADINGS,'\n\n');
export const clock=v=>v?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(v)):'';
export const length=minutes=>{const n=Math.max(0,Math.round(Number(minutes)||0));return `${Math.floor(n/60)} h ${String(n%60).padStart(2,'0')} min`;};
// One day as the person and their Manager see it.
export function dayHtml(d){
 const unlinked=Math.max(0,Number(d.attended)-Number(d.logged)),rows=[...d.segments.map(s=>[clock(s.started_at),s.ended_at?clock(s.ended_at):'now',s.kind==='Away'?'Away':'Work'])];
 return `<p>In at <b>${clock(d.clock_in)}</b>${d.clock_out?`, finished at <b>${clock(d.clock_out)}</b>`:d.away_since?`, stepped out at <b>${clock(d.away_since)}</b>`:', still working'}. ${esc(d.location)}.</p>
  <div class="scroll"><table><tbody><tr><th scope="row">From start to end</th><td>${length(d.elapsed)}</td></tr><tr><th scope="row">Away</th><td>${length(d.away)}</td></tr>${Number(d.breaks)?`<tr><th scope="row">Breaks</th><td>${length(d.breaks)}</td></tr>`:''}<tr><th scope="row">Attendance</th><td><b>${length(d.attended)}</b></td></tr><tr><th scope="row">Entered on tasks</th><td>${length(d.logged)}</td></tr><tr><th scope="row">Not on any task</th><td>${length(unlinked)}</td></tr></tbody></table></div>
  <div class="scroll"><table><thead><tr><th>From</th><th>To</th><th></th></tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  ${d.gaps.filter(g=>g.status!=='Away'||g.review_note).map(g=>`<p class="info">${clock(g.from_at)} to ${clock(g.to_at)}, no activity. ${esc({Open:'Not explained yet.','To review':'Waiting for a Manager.',Counted:'Counts as work.',Away:'Does not count as work.'}[g.status])}${g.note?' '+esc(g.note):''}${g.review_note?` ${esc(g.reviewed_by_name||'')}: ${esc(g.review_note)}`:''}</p>`).join('')}`;
}
export function createAttendancePrompt({request,changed=()=>{},signOut}){
 let box=null,busy=false,later=0;
 const ready=()=>{
  if(box?.isConnected)return box;
  box=document.createElement('dialog');box.id='attendancePrompt';box.className='attendance-prompt';box.setAttribute('aria-labelledby','attendanceTitle');document.body.append(box);return box;
 };
 const close=()=>{if(box?.open)box.close();if(box)box.replaceChildren();};
 // must: the question has an answer for every case, so it has no close button.
 function show(title,body,buttons,{must=false}={}){
  const d=ready();
  d.innerHTML=`<form><h2 id="attendanceTitle">${esc(title)}</h2>${body}<p data-error role="alert" class="error" hidden></p><div class="actions">${buttons.map(([v,l,c])=>`<button type="${v==='close'||c==='plain'?'button':'submit'}" value="${v}" ${c==='primary'?'class="primary"':''}>${esc(l)}</button>`).join('')}</div></form>`;
  d.oncancel=e=>{if(must)e.preventDefault();};
  if(!d.open)d.showModal();
  return d;
 }
 async function run(work){
  if(busy)return;busy=true;const error=box.querySelector('[data-error]');error.hidden=true;box.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{await work();}catch(e){const again=box?.querySelector('[data-error]');if(again){again.textContent=e.message;again.hidden=false;}}
  finally{busy=false;box?.querySelectorAll('button').forEach(b=>b.disabled=false);}
 }
 // onPick gets the pressed button's value and the form's fields.
 function pick(d,onPick){
  const form=d.querySelector('form'),go=v=>v==='close'?close():run(()=>onPick(v,new FormData(form)));
  form.onsubmit=e=>{e.preventDefault();go(e.submitter?.value||form.querySelector('button.primary')?.value);};
  form.querySelectorAll('button[type=button]').forEach(b=>b.onclick=()=>go(b.value));
 }
 const notice=p=>p.notice_read?'':`<details class="settings-fold"><summary>Staff notice: what is recorded and who sees it</summary><p style="white-space:pre-line">${esc(noticeText(p.notice.body))}</p><p>Records are kept for ${Number(p.notice.retention_months)} months.</p></details>`;
 const place=()=>`<label>Where are you working? *<select name="location">${PLACES.map(x=>`<option>${x}</option>`).join('')}</select></label>`;
 const task=p=>p.paused_task?`<label>Your task timer is paused<select name="resume"><option value="">Leave it paused, I will choose a task</option><option value="yes">Continue: ${esc(p.paused_task)}</option></select></label>`:'';
 const after=()=>{close();return changed();};

 function ask(p,manual=false){
  const kind=p?.ask||(manual?p?.clock_out?'again':'start':null);if(!kind||box?.open||Date.now()<later)return false;
  const now=`<p>It is <b>${clock(Date.now())}</b> in Nairobi. Nexus records the time itself.</p>`;
  if(kind==='gap'){
   const g=p.gap,d=show('You were signed out',`<p>Nexus saw no activity from <b>${clock(g.from_at)}</b> to <b>${clock(g.to_at)}</b>. It does not assume that you were working, or that you were not.</p><label>If you were working, what did you do?<textarea name="note" maxlength="500"></textarea></label>`,[['worked','I was working','primary'],['away','I was away']],{must:true});
   pick(d,async(v,f)=>{await request({action:'presence_gap_answer',gap_id:g.gap_id,worked:v==='worked',note:f.get('note')||''});await after();});return true;
  }
  if(kind==='return'){
   const d=show('Welcome back',`<p>You stepped out at <b>${clock(p.away_since)}</b>. ${now.slice(3)}${task(p)}`,[['back','I am back','primary'],['finish','I had finished for the day']],{must:true});
   pick(d,async(v,f)=>{if(v==='finish'){await finished();return;}await request({action:'presence_start',resume_task:f.get('resume')==='yes'});await after();});return true;
  }
  const again=kind==='again';
  const d=show(again?'Are you starting work again?':'Start your day',`${again?`<p>You finished at <b>${clock(p.clock_out)}</b> today. If you start again, it is added to the same day.</p>`:now+place()}${again?'':`<label>${p.late?`Why are you starting after ${esc(p.late_after||'the start of the day')}? *`:'Note (optional)'}<textarea name="reason" maxlength="500"></textarea></label>`}${task(p)}${notice(p)}`,
   [['start',again?'Start again':'Start work','primary'],...(manual?[['close','Close','plain']]:again?[['skip:Only looking something up','No, only looking something up']]:[['skip:Not starting work','I am not starting work now'],['skip:On leave','I am on leave']])],{must:!manual});
  pick(d,async(v,f)=>{
   if(v.startsWith('skip:')){await request({action:'presence_skip',reason:v.slice(5)});await after();return;}
   if(!again&&p.late&&!String(f.get('reason')||'').trim())throw Error('Give the reason for starting late.');
   if(p.legacy)await request({action:'clock',operation:'in',location:f.get('location'),reason:f.get('reason')||''});
   else await request({action:'presence_start',location:f.get('location')||null,reason:f.get('reason')||'',resume_task:f.get('resume')==='yes'});await after();
  });
  return true;
 }
 async function finished(){
  const r=await request({action:'presence_finish'}),d=show('Your day',`${dayHtml(r.day)}<p class="muted">If something is wrong, use Ask for a correction. The first entry is kept with the correction.</p>`,[['close','Sign out','primary']],{must:true});
  // The day is closed already. This only signs out, whichever way the window is left.
  d.querySelector('button').type='submit';d.querySelector('form').onsubmit=e=>{e.preventDefault();close();signOut();};
 }
 // Leaving: for a while, or for the day.
 function leave(){
  const d=show('Are you coming back today?','<p><b>Step out</b> pauses your task timer and signs you out. Your day stays open until you sign in again.</p><p><b>Finish work</b> ends your day and signs you out. A running task timer stops, so that you can enter the real hours.</p>',[['out','Step out','primary'],['finish','Finish work'],['close','Stay signed in','plain']]);
  pick(d,async v=>{if(v==='finish'){await finished();return;}await request({action:'presence_step_out'});close();signOut();});
 }
 // Finish work from the menu: one question, then the summary of the day.
 // legacy: before the staff notice is in force, as the Clock out button did.
 function finish(legacy=false){
  const d=show('Finish work for today?',`<p>This ends your day${legacy?'':' and signs you out'}. A running task timer stops, so that you can enter the real hours. ${legacy?'The day cannot be opened again; a later change is a correction.':'If you come back today, you can start again.'}</p>`,[['finish','Finish work','primary'],['close','Keep working','plain']]);
  pick(d,async()=>{if(!legacy)return finished();await request({action:'presence_clock_out'});await after();});
 }
 // Start work from the header. Before the staff notice is in force the same form records the day the older way.
 const begin=state=>ask(state?.prompt||{ask:'start',legacy:true,notice_read:true,...state?.start},true);
 return {ask,begin,leave,finish,close,isOpen:()=>!!box?.open,snooze:ms=>{later=Date.now()+ms;}};
}
