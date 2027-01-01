// Journals and VAT of one client month (screen). Journals: what Nexus can draft from the records, what is still missing, every journal of the month with its tie-out, and
// what changed since last month; the preparer submits and the reviewer decides from the same page. VAT: the month's purchases in batches that agree with the eTIMS export.
// Adjustments and Corrections, the other two tabs, are in staff-month-adjust.mjs. The server holds every rule.
import {pageFrame} from './staff-page-frame.mjs?v=20261227-r3';
import {createMonthAdjustUI,risksSection} from './staff-month-adjust.mjs?v=20270223-v1';
import {packPane} from './staff-month-pack.mjs?v=20270228-v1';
import {monthName,dayName} from './staff-month-work.mjs?v=20270410-month-v13&pf=1';
const money=n=>n==null?'':Number(n).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const count=(n,w,many=w+'s')=>`${n} ${n===1?w:many}`;
const TONE={Ready:'ok',Blocked:'bad',Drafted:'none','Nothing to draft':'none'};
const HELP={title:'How the month is prepared and approved',steps:['The Pack tab shows the 14 sections of the month as ready, not ready or not applicable, with the reason. The Supervisor checks the pack and a Manager or Partner who did not prepare it approves it once, as the month-end close. If the records change afterwards, the approval ends.',
 'Confirm the VAT first. Lines that agree with the eTIMS export in supplier, number, date and amounts are confirmed in batches by someone who did not import them. The others are opened one by one.',
 'Press Draft the journals. Nexus prepares sales, purchases, payroll, stock, depreciation and one bank journal for each bank account from the mapped and reviewed records. It says what is missing, and a second press adds only what is new.',
 'Under Adjustments, type accruals, prepayments, loan interest and similar entries once. They are drafted every month, and accruals are reversed on the 1st of the next month. Under Corrections, one wrong line is corrected with a reason and another person’s approval.',
 'The preparer reads the drafts and submits them. A Supervisor, Manager or Partner checks the entries an Assistant prepared.',
 'A different Manager or Partner compares each entry with its records and the changes since last month, then approves the ticked entries together or returns single ones.'],note:'Nothing is posted until it is approved. High-risk items need a written reason from a Manager or Partner before the month-end close is approved.'};
export function createMonthJournalsUI(ctx){
 const {esc,modal,request,notice,openJournal,openMonth=null}=ctx;
 let st={};const more=createMonthAdjustUI({esc,request,notice});
 const base=()=>({project_id:st.projectId,month:st.month});
 const list=(items,cls='')=>items.length?`<ul${cls?` class="${cls}"`:''}>${items.map(x=>`<li>${x}</li>`).join('')}</ul>`:'';
 const amounts=g=>g.key.startsWith('bank:')&&g.lines?`${count(g.lines,'line')}: in ${money(g.money_in)}, out ${money(g.money_out)}`:g.n?count(g.n,g.key==='sales'&&/summary/.test(g.label)||g.key==='payroll'?'summary':g.key==='depreciation'?'asset':g.key==='stock'?'stock count':'line',g.key==='payroll'||/summary/.test(g.label)?'summaries':undefined):'';
 const groupRow=g=>`<tr><td><b>${esc(g.label)}</b><small>${esc(amounts(g))}</small></td><td><span class="mw-state ${TONE[g.state]||'none'}">${esc(g.state)}</span></td><td>${list([...g.problems.map(esc),...g.left.map(x=>`${esc(x.n)} not ready: ${esc(x.reason)}`)],'mj-missing')}${list(g.notes.map(esc),'mj-notes')}${g.needs_confirm?`<label>They are not the same payments, because<input data-mj-bank="${esc(g.bank_account_id)}" maxlength="500" minlength="10" value="${esc(st.why?.[g.bank_account_id]||'')}"></label>`:''}</td></tr>`;
 const tie=t=>!t?'<small>Typed by staff: compare with the evidence</small>':t.ok?`<span aria-hidden="true">✓</span> ${money(t.source)}<small>${esc(t.what)}</small>`:`<strong>Differs: records ${money(t.source)}, journal ${money(t.journal)}</strong><small>${esc(t.what)}</small>`;
 const usable=j=>j.can_submit||j.can.length>0;
 // Ticked to begin with only when the entry agrees with its records and is up to date, so a difference or an entry typed by staff has to be
 // opened and ticked by hand.
 const clean=j=>!j.stale&&(j.tie?j.tie.ok:j.can_submit);
 const journalRow=j=>`<tr><td>${usable(j)?`<input type="checkbox" data-mj-pick="${esc(j.journal_id)}" aria-label="Choose ${esc(j.reference)}"${st.picked.has(j.journal_id)?' checked':''}>`:''}</td><td><b>${esc(j.kind)}</b><small>${esc(j.reference)}</small></td><td>${money(j.total)}</td><td>${tie(j.tie)}</td><td>${esc(j.reversed?'Reversed':j.stage)}${j.stale?'<small>The records changed after this was drafted. Press Draft the journals to bring it up to date.</small>':''}</td><td><button type="button" data-mj-open="${esc(j.journal_id)}">Open</button></td></tr>`;
 const journalsPane=r=>{
  if(!r.open)return `<p class="page-alert wait" role="status">${esc(r.why)}</p>`;
  const can=k=>r.journals.some(j=>j.can.includes(k)),submit=r.journals.some(j=>j.can_submit),decide=['check','return','approve'].filter(can),ready=r.groups.some(g=>g.state==='Ready')||r.journals.some(j=>j.stale&&j.can_submit)||r.groups.some(g=>g.needs_confirm),waiting=r.groups.filter(g=>g.waiting||g.state==='Blocked');
  return `${risksSection(r,esc)}<section><h3>What the records give</h3>${r.groups.length?`<div class="scroll mw-weeks"><table><thead><tr><th>Journal</th><th>Status</th><th>What is missing or worth checking</th></tr></thead><tbody>${r.groups.map(groupRow).join('')}</tbody></table></div>`:'<p class="muted">No sales, purchases, payroll, stock, assets or bank lines are recorded for this month yet.</p>'}
   ${ready?'<div class="actions"><button type="button" class="primary" data-mj-draft>Draft the journals</button></div>':''}${st.skipped?.length?`<div class="page-alert bad" role="alert">Not done:${list(st.skipped.map(x=>`${esc(x.label)}: ${esc(x.reason)}`))}</div>`:''}</section>
  <section><h3>Journals of the month</h3>${r.journals.length?`<div class="scroll mw-weeks"><table><thead><tr><th></th><th>Entry</th><th>Total KES</th><th>Agrees with the records</th><th>Status</th><th></th></tr></thead><tbody>${r.journals.map(journalRow).join('')}</tbody></table></div>`:'<p class="muted">None yet.</p>'}
   ${submit?'<div class="actions"><button type="button" class="primary" data-mj-submit>Submit the ticked drafts</button></div>':''}
   ${decide.length?`<form class="mj-decide" data-mj-decide>${waiting.length?`<p class="page-alert wait" role="status">Still open this month: ${esc(waiting.map(g=>g.label).join('; '))}. Entries approved now do not include them.</p>`:''}<label>Your note<textarea name="note" rows="2" minlength="${esc(r.min_note)}" maxlength="5000" required></textarea></label>${can('approve')?'<label class="check"><input type="checkbox" name="reviewed"> I compared the ticked entries with their records. Approving posts them.</label>':''}<div class="actions">${can('approve')?'<button type="submit" class="primary" value="approve">Approve and post the ticked entries</button>':''}${can('check')?`<button type="submit"${can('approve')?'':' class="primary"'} value="check">Mark the ticked entries as checked</button>`:''}${can('return')?'<button type="submit" value="return">Return the ticked entries</button>':''}</div></form>`:''}</section>
  <section><h3>Changed since last month</h3>${r.changes.length?`<div class="scroll mw-weeks"><table><thead><tr><th>Account</th><th>This month</th><th>Last month</th><th>Change</th></tr></thead><tbody>${r.changes.map(c=>`<tr><td>${esc(c.code)} ${esc(c.name)}</td><td>${money(c.code<'50000'?-c.now:c.now)}</td><td>${money(c.code<'50000'?-c.before:c.before)}</td><td>${c.percent==null?'New this month':c.now===0?'Nothing this month':`${(c.code<'50000'?-c.diff:c.diff)>0?'Up':'Down'} ${Math.abs(c.percent)}%`}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">Nothing large.</p>'}<p class="muted">Income and expense accounts that moved by at least KES ${Number(r.change_rule.min).toLocaleString('en-KE')} and ${esc(r.change_rule.percent)}%, drafts included.</p></section>`;
 };
 const batchRow=(b,v)=>`<tr><td>${v.can_confirm&&!b.mine?`<input type="checkbox" data-mj-batch="${esc(b.key)}" aria-label="Choose ${esc(b.account_name)} at ${esc(b.rate)}"${st.batches.has(b.key)?' checked':''}>`:''}</td><td>${esc(b.account_code)} ${esc(b.account_name)}${b.mine?'<small>You imported some of these lines, so another person confirms them</small>':''}</td><td>${esc(b.rate)}</td><td>${b.n}</td><td>${money(b.net)}</td><td>${money(b.vat)}<small>${b.decision==='Excluded'?'No VAT to claim':v.mixed?'Claimed by your choice below':'Claimed in full'}, ${b.income==='Inventory'?'stock':'allowable cost'}</small></td><td>${esc(count(b.suppliers,'supplier'))}<small>${b.largest.map(x=>`${esc(x.party)} ${money(x.net)}`).join('; ')}</small></td></tr>`;
 const vatPane=v=>{
  if(!v)return '<p class="muted" role="status">Loading…</p>';
  if(!v.lines)return '<p>All purchases of this month are confirmed.</p>';
  return `${v.warning?`<p class="page-alert wait" role="status">${esc(v.warning)}</p>`:`<p>Compared with ${esc(v.export.file_name)}, which covers ${esc(dayName(v.export.from))} to ${esc(dayName(v.export.to))}.</p>`}
   <p><strong>${esc(v.matched)} of ${esc(count(v.lines,'line'))}</strong> agree with the export and can be confirmed in batches.</p>
   ${v.batches.length?`<div class="scroll mw-weeks"><table><thead><tr><th></th><th>Account</th><th>VAT rate</th><th>Lines</th><th>Net KES</th><th>VAT KES</th><th>Largest suppliers</th></tr></thead><tbody>${v.batches.map(b=>batchRow(b,v)).join('')}</tbody></table></div>`:''}
   ${v.can_confirm&&v.batches.some(b=>!b.mine)?`<form class="mj-decide" data-mj-confirm>${v.mixed?'<label>This client also makes exempt sales. What are these purchases used for?<select name="used" required><option value="">Choose…</option><option value="Taxable">Taxable sales only (full claim)</option><option value="Mixed">Both taxable and exempt sales (share the VAT)</option><option value="Exempt">Exempt sales only (no claim)</option></select></label>':''}<label>What you checked<textarea name="note" rows="2" minlength="10" maxlength="1000" required></textarea></label><label class="check"><input type="checkbox" name="reviewed" required> I read the ticked batches and the VAT can be claimed as shown.</label><div class="actions"><button type="submit" class="primary">Confirm the ticked batches</button></div></form>`:v.batches.length&&!v.can_confirm?'<p class="muted">A Supervisor, Manager or Partner who did not import these lines confirms them.</p>':''}
   ${v.held.length?`<h3>Lines that need a separate look</h3><div class="scroll mw-weeks"><table><thead><tr><th>Why</th><th>Lines</th><th>VAT KES</th><th>Examples</th></tr></thead><tbody>${v.held.map(h=>`<tr><td>${esc(h.reason)}</td><td>${h.n}</td><td>${money(h.vat)}</td><td>${h.examples.map(x=>`${esc(x.invoice)} ${esc(x.party)}, net ${money(x.net)}`).join('<br>')}</td></tr>`).join('')}</tbody></table></div><p class="muted">Correct or map these in the client's purchases, or review them in the VAT return of the month.</p>`:''}`;
 };
 function paint(){
  modal(`${st.read.client_name}: ${monthName(st.month+'-01')}`,pageFrame({title:'Monthly pack: journals and VAT',help:HELP,alerts:[],esc,primary:null,tabs:{active:st.tab,attribute:'data-mj-tab',panel:'mjPane',tabs:[{code:'pack',label:'Pack',count:0},{code:'journals',label:'Journals and approval',count:0},{code:'vat',label:'Purchase VAT',count:0},{code:'adjust',label:'Adjustments',count:0},{code:'correct',label:'Corrections',count:0}]}})+`<div id="mjPane" role="tabpanel">${st.tab==='pack'?packPane(st.pack,esc):st.tab==='vat'?vatPane(st.vat):st.tab==='adjust'?more.adjustPane(st):st.tab==='correct'?more.correctPane(st):journalsPane(st.read)}${openMonth?'<div class="actions"><button type="button" data-mj-back>Back to Monthly work</button></div>':''}</div>`,null,null,{refreshWorkspace:false});wire();
 }
 // After every read the entries this person can act on are ticked, except those that differ from their records or have none.
 function take(r){st.read=r;st.pack=null;st.skipped=r.skipped||[];st.picked=new Set((r.journals||[]).filter(j=>usable(j)&&clean(j)).map(j=>j.journal_id));}
 async function loadVat(){st.vat=null;const mine=st;paint();const v=await request({action:'month_vat_read',...base()});if(st!==mine)return;st.vat=v;st.batches=new Set(v.batches.filter(b=>!b.mine).map(b=>b.key));if(st.tab==='vat')paint();}
 async function loadPack(){const mine=st;st.pack=null;if(st.tab==='pack')paint();const r=await request({action:'month_pack_read',...base()});if(st!==mine)return;st.pack=r;if(st.tab==='pack')paint();}
 // The two other tabs are read when they are opened.
 async function loadMore(tab){const mine=st;paint();await more[tab==='adjust'?'loadAdjust':'loadCorrect'](st,base());if(st===mine&&st.tab===tab)paint();}
 const reload=async()=>{const mine=st,r=await request({action:'month_journals_read',...base()});if(st===mine)take(r);};
 async function load(){const mine=st,r=await request({action:'month_journals_read',...base()});if(st!==mine)return;take(r);paint();}
 // One request at a time, and an answer for a screen that was left is dropped.
 async function busy(button,label,fn){
  if(st.busy)return;st.busy=true;const text=button?.textContent,mine=st;if(button){button.disabled=true;button.textContent=label;}
  try{await fn();}catch(e){if(st===mine)notice(e.message||'That could not be done.',true);}
  finally{mine.busy=false;if(button?.isConnected){button.disabled=false;button.textContent=text;}}
 }
 const chosen=f=>st.read.journals.filter(j=>st.picked.has(j.journal_id)&&f(j));
 async function decide(decision,note,reviewed){
  const picked=chosen(j=>j.can.includes(decision)),cap=st.read.caps[decision];
  if(!picked.length)throw Error('Tick at least one entry that you can '+({approve:'approve',check:'check',return:'return'})[decision]+'.');
  if(decision==='approve'&&!reviewed)throw Error('Tick the box to confirm that you compared the entries with their records.');
  let done=0;
  // Each group of entries is all or nothing on the server, so a refusal names the entry and leaves the rest of its group unchanged.
  try{for(let i=0;i<picked.length;i+=cap){const part=picked.slice(i,i+cap);await request({action:'work_queue_decide',decision,journal_ids:part.map(j=>j.journal_id),revisions:part.map(j=>({journal_id:j.journal_id,revision:j.revision})),note,confirm_reviewed:reviewed});done+=part.length;}}
  catch(e){if(done)await load();throw Error(done?`${count(done,'entry','entries')} done. ${e.message}`:e.message);}
  notice(`${count(done,'entry','entries')} ${({approve:'approved and posted',check:'checked',return:'returned to the preparer'})[decision]}.`);await load();
 }
 function wire(){
  const el=document.querySelector('#editorBody');if(!el)return;
  const on=(sel,fn)=>el.querySelectorAll(sel).forEach(fn);
  on('[data-mj-tab]',b=>b.onclick=()=>{st.tab=b.dataset.mjTab;const say=e=>notice(e.message,true);if(st.tab==='pack'&&!st.pack)void loadPack().catch(say);else if(st.tab==='vat'&&!st.vat)void loadVat().catch(say);else if(st.tab==='adjust'&&!st.adjust||st.tab==='correct'&&!st.correct)void loadMore(st.tab).catch(say);else paint();});
  on('[data-mj-back]',b=>b.onclick=()=>void openMonth(st.projectId));
  more.wire(el,{st,base,paint,busy,reload});
  on('[data-mj-open]',b=>b.onclick=()=>void openJournal(st.projectId,st.read.period_id,b.dataset.mjOpen));
  on('[data-mj-pick]',c=>c.onchange=()=>{st.picked[c.checked?'add':'delete'](c.dataset.mjPick);});on('[data-mj-batch]',c=>c.onchange=()=>{st.batches[c.checked?'add':'delete'](c.dataset.mjBatch);});
  on('[data-mj-bank]',i=>i.oninput=()=>{st.why={...st.why,[i.dataset.mjBank]:i.value};});
  on('[data-mj-draft]',b=>b.onclick=()=>void busy(b,'Drafting…',async()=>{const r=await request({action:'month_journals_draft',...base(),confirm_banks:Object.entries(st.why||{}).filter(([,v])=>v.trim()).map(([bank_account_id,reason])=>({bank_account_id,reason}))});take(r);paint();notice(`${count(r.made,'journal')} drafted${r.refreshed?`, ${r.refreshed} brought up to date`:''}.`);}));
  on('[data-mj-submit]',b=>b.onclick=()=>void busy(b,'Submitting…',async()=>{const js=chosen(j=>j.can_submit);if(!js.length)throw Error('Tick at least one draft.');const r=await request({action:'month_journals_submit',...base(),journals:js.map(j=>({journal_id:j.journal_id,revision:j.revision}))});take(r);paint();notice(`${count(r.sent,'journal')} submitted.`);}));
  on('[data-mj-decide]',f=>f.onsubmit=e=>{e.preventDefault();const d=e.submitter?.value,v=new FormData(f);if(d)void busy(e.submitter,'Saving…',()=>decide(d,v.get('note'),v.has('reviewed')));});
  on('[data-mj-pack]',f=>f.onsubmit=e=>{e.preventDefault();const yes=e.submitter?.value==='yes',note=String(new FormData(f).get('note')||'').trim(),c=st.pack.close;void busy(e.submitter,'Saving…',async()=>{
   if(!yes&&note.length<10)throw Error('Say what must be corrected (at least 10 characters).');if(yes&&c.needs_reason&&note.length<20)throw Error('Give the reason (at least 20 characters).');
   await request({action:'month_work_close_decide',task_id:c.task_id,approve:yes,note});notice(!yes?'The pack was returned to the preparer.':c.can==='check'?'The pack is checked.':'The pack is approved.');await loadPack();});});
  on('[data-mj-confirm]',f=>f.onsubmit=e=>{e.preventDefault();const v=new FormData(f),b=f.querySelector('button');void busy(b,'Confirming…',async()=>{
   let done=0,left=1;
   while(left){const now=st.vat.batches.filter(x=>st.batches.has(x.key));if(!now.length)throw Error('Tick at least one batch.');
    const r=await request({action:'month_vat_confirm',...base(),batches:now.map(x=>x.key),seen:Object.fromEntries(now.map(x=>[x.key,{n:x.n,vat:x.vat}])),note:v.get('note'),input_attribution:v.get('used')||null,confirm_reviewed:v.has('reviewed')});done+=r.confirmed;left=r.left;
    if(left){const keys=new Set(st.batches);st.vat=await request({action:'month_vat_read',...base()});st.batches=new Set(st.vat.batches.filter(x=>keys.has(x.key)).map(x=>x.key));}}
   notice(`${count(done,'line')} confirmed.`);st.vat=null;await Promise.all([loadVat(),request({action:'month_journals_read',...base()}).then(take)]);});});
 }
 return {open:(projectId,month,tab='pack')=>{st={projectId,month:String(month).slice(0,7),tab,picked:new Set(),batches:new Set(),why:{},vat:null};return load().then(()=>tab==='vat'?loadVat():tab==='pack'?loadPack():undefined);},_test:{journalsPane,vatPane,more,set:x=>{st={picked:new Set(),batches:new Set(),why:{},...x};}}};
}
