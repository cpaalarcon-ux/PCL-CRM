// Finance & Billing > Petty cash: the floats against what is expected in the next 7 days, the recurring budget, costs and top-ups, and cash counts.
// Expected payments and budgets are plans only. Money moves when a cost is recorded and a Partner approves it. The server repeats every rule.
import {createPettyBoxUI} from './staff-petty-box.mjs?v=1';
import {createListKit} from './staff-list-controls.mjs?v=1';
const TABS=['Next 7 days','Recurring budget','Costs and top-ups','Cash counts','Between firms'];
const EVERY={Monthly:'Every month',Quarterly:'Every 3 months',Annually:'Every year'},ONCE='No, one time only';
const monthName=m=>new Date(m+'-01T00:00:00Z').toLocaleDateString('en-GB',{month:'short',year:'numeric',timeZone:'UTC'});
const plus=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
export function createPettyCashUI({ctx,button,money,clientOptions}){
 const {$,esc,field,select,form,modal,request,shortDate,badge,empty}=ctx;
 let data=null,tab=TABS[0];
 // ---- Every cost, page by page --------------------------------------------------------------------------------------------------
 let look={view:'all',sort:'newest',size:25,firm_id:'',category:'',from:'',to:''},query='',offset=0,found=null,costError='',costTurn=0;
 const costAsk=(extra={})=>({action:'petty_cash_costs',...look,query,offset,...extra});
 const kit=createListKit({list:'costs',esc,person:()=>data?.me||'',modal:(...a)=>ctx.modal(...a),form:(...a)=>ctx.form(...a),notice:(...a)=>ctx.notice?.(...a),get:()=>look,set:change=>{look={...look,...change};offset=0;void readCosts();},move:to=>{offset=to;void readCosts();},exportFile:()=>request(costAsk({export:true}))});
 async function readCosts(){
  const turn=++costTurn,show=()=>{const box=$('#pettyCosts');if(box)box.innerHTML=costHtml();};show();
  try{const r=await request(costAsk());if(turn!==costTurn)return;found=r;costError='';}catch(e){if(turn!==costTurn)return;costError=e.message;}
  show();
 }
 const costActs=e=>e.voucher_id?small('Paid from the box. Approve or reverse it under Payouts.'):e.status==='Submitted'&&data.can_decide?`${button('petty-expense-decide','Approve',e.expense_id,'data-decision="Approve"')} ${button('petty-expense-decide','Reject',e.expense_id,'data-decision="Reject"')}${e.prepared_by===data.me?'<small>your own: a Partner needs a reason</small>':''}`:e.status==='Approved'&&!e.topup_id&&data.can_manage?button('petty-expense-reverse','Reverse',e.expense_id):'';
 const pick=(name,label,options,all)=>`<label>${label}<select name="${name}"><option value="">${all}</option>${options.map(([v,t])=>`<option value="${esc(v)}"${v===look[name]?' selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
 function costHtml(){
  const firms=data.firms||[],rows=(found?.rows||[]).map(e=>[esc(shortDate(e.expense_date)),`${esc(e.category)}${small(e.description+(e.payee?' · '+e.payee:''))}`,`${e.client_name?esc(e.client_name):'Firm'}${e.billable?small(e.billed?'recharged on an invoice':'recharge to client'):''}`,`${esc(e.payment_method)}${small([e.firm_code,e.float_name].filter(Boolean).join(' · '))}`,money(e.amount),`${badge(e.status)}${small((e.prepared||'')+(e.decided?' → '+e.decided:''))}`,costActs(e)]);
  return `${kit.views(found?.views)}<form class="filters" data-petty-costs><label>Search costs<input type="search" name="query" maxlength="120" value="${esc(query)}" placeholder="Description, payee, reference or client"></label>${firms.length>1?pick('firm_id','Firm',firms.map(x=>[x.firm_id,x.firm_code]),'All firms'):''}${pick('category','Cost',data.categories.map(c=>[c,c]),'All costs')}<label>From<input type="date" name="from" value="${esc(look.from)}"></label><label>To<input type="date" name="to" value="${esc(look.to)}"></label><button type="submit">Search</button></form>${kit.tools()}
   ${costError?`<p class="error" role="alert">${esc(costError)}</p>`:found?(rows.length?`<p class="muted">Total of this list: <b>${money(found.amount)}</b></p>${table(['Date','Cost','Client','Paid from','Amount','Status',''],rows)}${kit.pages({offset:found.offset,total:found.total,shown:rows.length})}`:empty(found.views?.all?'No cost matches this list.':query||look.category||look.from||look.to||look.firm_id?'No cost matches this list.':'No costs recorded yet.')):'<p role="status">Loading the costs…</p>'}`;
 }
 globalThis.document?.addEventListener?.('submit',e=>{const f=e.target.closest?.('[data-petty-costs]');if(!f)return;e.preventDefault();const v=Object.fromEntries(new FormData(f));query=String(v.query||'').trim();look={...look,firm_id:v.firm_id||'',category:v.category||'',from:v.from||'',to:v.to||''};offset=0;void readCosts();});
 const tone=(text,kind)=>`<span class="badge ${kind}">${esc(text)}</span>`,small=t=>t?`<small>${esc(t)}</small>`:'';
 const table=(heads,rows)=>`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const area=(name,label,required=true)=>`<label class="full">${esc(label)}<textarea name="${name}" ${required?'required minlength="10"':''} maxlength="500"></textarea></label>`;
 const active=()=>data.floats.filter(f=>f.status==='Active'),floatOf=id=>data.floats.find(f=>f.float_id===id);
 const single=()=>data.floats.filter(f=>!f.box_id);
 const waitingCosts=()=>data.expenses.filter(e=>e.status==='Submitted'&&!e.voucher_id).length+box.waiting()+data.topups.filter(t=>t.status==='Requested').length;

 // ---- Page ------------------------------------------------------------------------------------------------------------------------
 const cover=f=>{
  if(f.status!=='Active')return badge(f.status);
  if(f.state==='Covered')return tone('Covered','good');
  if(f.state==='Near')return tone('Nearly used','warn')+small(`${money(f.left)} left after the next 7 days`);
  // A top-up brings the float back to its fixed amount and no further.
  const why=Number(f.over_float)>0?`More than the whole float by ${money(f.over_float)}. Pay the largest item by bank, or top up more than once.`:f.open_topup_id?'A top-up is waiting for a Partner.':Number(f.unreplenished)>0?'Request the top-up now.':'Costs waiting for a Partner come first, then the top-up.';
  return tone('Top-up needed: '+money(f.shortfall),'bad')+small(why);
 };
 const floats=()=>table(['Float','Amount','Balance','Waiting for approval','Next 7 days','Is it enough?',''],single().map(f=>[`${esc(f.name)}${small(`${f.firm_code} · ${f.custodian_name||''}`)}`,money(f.float_amount),`<b>${money(f.balance)}</b>${Number(f.unreplenished)>0?small(`top-up due ${money(f.unreplenished)}`):''}`,money(f.waiting),money(f.planned),cover(f),
  f.status==='Active'?`${button('petty-expense-new','Record cost',f.float_id)} ${f.open_topup_id?'<small>Top-up waiting</small>':Number(f.unreplenished)>0?button('petty-topup','Request top-up',f.float_id):''} ${button('petty-count','Cash count',f.float_id)} ${data.can_manage?button('petty-float-close','Close',f.float_id):''}`:'']));
 const what=x=>`${esc(x.category)}${small(x.description+(x.payee?' · '+x.payee:''))}${x.client_name?small('For '+x.client_name):''}`;
 function week(){
  const open=data.plans.filter(p=>p.status==='Planned'),done=data.plans.filter(p=>p.status!=='Planned').slice(0,30);
  return `<p class="muted">What the float is expected to pay up to ${esc(shortDate(data.week_end))}. This is a plan: the balance changes only when a cost is recorded and approved.</p>`
   +(open.length?table(['Expected','Float','What for','Amount','Repeats',''],open.map(p=>[`${esc(shortDate(p.due_date))}${p.due_date<data.today?' '+tone('Overdue','bad'):''}`,`${esc(floatOf(p.float_id)?.name||'')}${small(floatOf(p.float_id)?.firm_code)}`,what(p)+(p.change_reason?small('Changed: '+p.change_reason):''),money(p.amount),p.series_id?esc(EVERY[p.frequency]||''):'No',
     `${button('petty-plan-pay','Record payment',p.plan_id)} ${button('petty-plan-change','Change',p.plan_id)} ${button('petty-plan-skip','Skip',p.plan_id)}`])):empty('Nothing expected in the next 7 days.'))
   +(done.length?`<details class="settings-fold section-space"><summary>Dealt with (${done.length})</summary>${table(['Expected','What for','Planned','Result','By'],done.map(p=>[esc(shortDate(p.due_date)),what(p),money(p.amount),p.status==='Skipped'?badge('Skipped')+small(p.skip_reason):`${badge(p.expense_status)}${small(money(p.expense_amount))}`,esc(p.handled_by_name||'')]))}</details>`:'');
 }
 function budget(){
  const waiting=data.budgets.filter(b=>b.status==='Waiting'),live=data.budgets.filter(b=>['Active','Paused'].includes(b.status)),old=data.budgets.filter(b=>['Rejected','Ended'].includes(b.status));
  const where=b=>`${esc(floatOf(b.float_id)?.name||'')}${small(floatOf(b.float_id)?.firm_code)}`;
  return `<p class="muted">Costs that come back every month, quarter or year. A Partner approves each budget once. Its payments then appear in Next 7 days by themselves when they fall due.</p>`
   +(waiting.length?`<h3>Waiting for a Partner</h3>${table(['Float','What for','Amount','How often','First payment','Prepared by',''],waiting.map(b=>[where(b),what(b)+(b.change_reason?small('Change: '+b.change_reason):''),money(b.amount)+(b.old_amount&&Number(b.old_amount)!==Number(b.amount)?small('now '+money(b.old_amount)):''),esc(EVERY[b.frequency])+(b.old_frequency&&b.old_frequency!==b.frequency?small('now '+EVERY[b.old_frequency].toLowerCase()):''),esc(shortDate(b.first_due)),esc(b.prepared_by_name||''),
     `${data.can_decide?`${button('petty-budget-decide','Approve',b.budget_id,'data-decision="Approve"')} ${b.prepared_by===data.me?'':button('petty-budget-decide','Reject',b.budget_id,'data-decision="Reject"')} `:''}${button('petty-budget-state','Withdraw',b.budget_id,'data-step="Withdraw"')}`]))}`:'')
   +`<h3>Approved budgets</h3>${live.length?table(['Float','What for','Amount','How often','Next payment','Status',''],live.map(b=>[where(b),what(b),money(b.amount),esc(EVERY[b.frequency])+(b.ends_on?small('until '+shortDate(b.ends_on)):''),b.status==='Paused'?'':b.next_due?esc(shortDate(b.next_due)):'None left',badge(b.status)+(b.status==='Paused'?small(b.state_reason):''),
     `${button('petty-budget-change','Change',b.budget_id)} ${b.status==='Paused'?button('petty-budget-state','Resume',b.budget_id,'data-step="Resume"'):button('petty-budget-state','Pause',b.budget_id,'data-step="Pause"')} ${button('petty-budget-state','End',b.budget_id,'data-step="End"')}`])):empty('No approved budget yet.')}`
   +coming(live.filter(b=>b.status==='Active'))
   +(old.length?`<details class="settings-fold section-space"><summary>Ended or rejected (${old.length})</summary>${table(['Float','What for','Amount','How often','Status'],old.map(b=>[where(b),what(b),money(b.amount),esc(EVERY[b.frequency]),badge(b.status)+small(b.status==='Rejected'?b.decision_note:b.state_reason)]))}</details>`:'');
 }
 // Six months side by side and the year in total, one line for each firm and category.
 function coming(list){
  if(!list.length)return '';
  const lines=new Map();for(const b of list){const f=floatOf(b.float_id),key=`${f?.firm_code||''}|${b.category}`,line=lines.get(key)||{firm:f?.firm_code||'',category:b.category,months:data.months.map(()=>0),paid:0};b.months.forEach((n,i)=>{line.months[i]+=n;});line.paid+=Number(b.paid_this_month);lines.set(key,line);}
  const rows=[...lines.values()].sort((a,b)=>a.firm.localeCompare(b.firm)||a.category.localeCompare(b.category)),sum=a=>a.reduce((x,y)=>x+y,0),cells=(months,paid)=>[money(months[0])+small('paid '+money(paid)),...months.slice(1,6).map(money),`<b>${money(sum(months))}</b>`];
  return `<h3>Budget for the coming months</h3>${table(['Firm','Category',...data.months.slice(0,6).map(monthName),'12 months'],[...rows.map(l=>[esc(l.firm),esc(l.category),...cells(l.months,l.paid)]),...(rows.length>1?[['<b>Total</b>','',...cells(data.months.map((_,i)=>sum(rows.map(l=>l.months[i]))),sum(rows.map(l=>l.paid)))]]:[])])}`;
 }
 function costs(){
  const tops=data.topups.slice(0,20).map(t=>[esc(shortDate(t.requested_at))+small(floatOf(t.float_id)?.firm_code),money(t.amount),`${badge(t.status)}${small((t.requested_by_name||'')+(t.decided_by_name?' → '+t.decided_by_name:''))}`,t.status==='Requested'&&data.can_decide?`${button('petty-topup-decide','Approve',t.topup_id,'data-decision="Approve"')} ${button('petty-topup-decide','Reject',t.topup_id,'data-decision="Reject"')}`:esc(t.funding_reference||'')]);
  return `<p class="muted">Costs wait for approval and move the balance only when approved. A top-up restores exactly the approved costs not yet covered. Costs paid directly by the client never touch a float. Unbilled costs to recharge: <b>${money(data.unbilled_total)}</b> (${data.unbilled_count}).</p>${box.any()?box.payouts():''}<h3>All costs</h3><div id="pettyCosts" aria-live="polite">${costHtml()}</div><h3>Top-ups</h3>${tops.length?table(['Requested','Amount','Status',''],tops):empty('No top-ups yet.')}`;
 }
 const counts=()=>box.counts()+(box.any()&&!data.counts.length?'':floatCounts());
 const floatCounts=()=>data.counts.length?table(['Date','Float','Counted','Book balance','Difference','Counted by'],data.counts.map(c=>[esc(shortDate(c.counted_on)),esc(floatOf(c.float_id)?.name||''),money(c.counted_amount),money(c.book_balance),money(c.variance)+small(c.note),esc(c.counted_by_name||'')])):empty('No cash count yet. Use Cash count beside a float.');

 function draw(message=''){
  const page=$('#pettyCash');if(!page)return;
  const n=data.budgets.filter(b=>b.status==='Waiting').length,count={'Recurring budget':n,'Costs and top-ups':waitingCosts()},short=active().filter(f=>f.state==='Short'),alerts=box.alerts(),tabs=TABS.filter(t=>t!==TABS[4]||data.can_manage&&(box.any()||data.between?.length));if(!tabs.includes(tab))tab=TABS[0];
  page.dataset.state='ready';
  page.innerHTML=`${message?`<p class="notice" role="status">${esc(message)}</p>`:''}${short.length?`<p class="info error" role="alert">${short.map(f=>`<b>${esc(f.name)} (${esc(f.firm_code)})</b> is short by ${money(f.shortfall)} for the next 7 days.`).join('<br>')}</p>`:''}
   ${alerts.length?`<p class="info error" role="alert">${alerts.join('<br>')}</p>`:''}${box.panel()}
   <div class="actions section-space">${active().length?button('petty-plan-new','+ Add expected cost','',box.open().length?'':'class="primary"')+' ':''}${data.can_manage||single().length?button('petty-expense-new',box.any()&&!single().length?'Record a cost not paid from the box':'Record a cost'):''}${data.can_decide?' '+button('petty-box-open',box.open().length?'Open a box for another office':'Open the cash box','',box.any()?'':'class="primary"'):''}</div>
   ${single().length?`<h3>Floats</h3>${floats()}`:box.open().length?'':empty('No cash box is open. A Partner opens it once the cash is counted and the firms agree their shares.')}
   <div class="actions subnav" aria-label="Petty cash pages">${tabs.map(t=>button('petty-tab',t+(count[t]?` (${count[t]} waiting)`:''),t,`class="${t===tab?'primary':''}" aria-pressed="${t===tab}"`)).join('')}</div>
   ${tab===TABS[1]?budget():tab===TABS[2]?costs():tab===TABS[3]?counts():tab===TABS[4]?box.between():week()}`;
  if(tab===TABS[2])void readCosts();
 }
 async function paint(message=''){
  const page=$('#pettyCash');if(!page){await ctx.navigate('finance','Petty cash');return;}
  page.dataset.state='loading';data=await request({action:'petty_cash_overview'});draw(message);
 }

 // ---- Forms -----------------------------------------------------------------------------------------------------------------------
 const done=(message,next)=>()=>{if(next)tab=next;setTimeout(()=>paint(message),20);};
 const box=createPettyBoxUI({ctx,button,money,clientOptions,data:()=>data,done});
 const details=(x={})=>select('category','What for *',data.categories.map(c=>[c,c]),x.category)+field('description','Description *',x.description||'','text','required minlength="3" maxlength="200"')+field('amount','Expected amount (KES) *',x.amount||'','number','required min="0.01" step="0.01"')+field('payee','Who will be paid',x.payee||'','text','maxlength="80"');
 const dates=(from,to)=>`required min="${from}" max="${to}"`,often=(value,once)=>[...(once?[['',ONCE]]:[]),...data.frequencies.map(f=>[f,EVERY[f]])];
 function add(){
  const list=active(),max=plus(data.today,7);
  modal('Add an expected cost',form(`<p class="info full">Say what petty cash will need to pay. No money moves until you record the payment.</p>`+select('float_id','Firm and float *',list.map(f=>[f.float_id,`${f.firm_code} · ${f.name} (${money(f.balance)})`]),list[0]?.float_id)+details()+field('due_date','Expected date *',data.today,'date',dates(data.today,max))+select('frequency','Does it repeat? *',often('',true),'')+`<div id="pettyRepeat" class="full" hidden><p class="muted">A Partner approves the budget once. The first payment can be any date in the next year.</p>${field('ends_on','Last date (leave empty if it has no end)','','date',`min="${data.today}"`)}</div>`+select('client_id','Client (if for a client)',[['','None — firm cost'],...clientOptions()]),'Save'),
   f=>request({...Object.fromEntries(f),action:'petty_cash_plan_add',request_id:crypto.randomUUID()}),r=>done(r.budget_id?(r.plan_id?'Added to the next 7 days. The budget is waiting for a Partner.':'Budget saved. It is waiting for a Partner.'):'Added to the next 7 days.',r.plan_id?TABS[0]:TABS[1])());
  const repeat=$('#editForm [name="frequency"]');if(repeat)repeat.onchange=()=>{$('#pettyRepeat').hidden=!repeat.value;$('#editForm [name="due_date"]').max=repeat.value?plus(data.today,366):max;};
 }
 async function handle(action,id,b){
  if(box.handles(action)){if(!data)data=await request({action:'petty_cash_overview'});return box.handle(action,id,b);}
  if(!['petty-tab','petty-plan-new','petty-plan-pay','petty-plan-change','petty-plan-skip','petty-budget-change','petty-budget-state','petty-budget-decide'].includes(action))return false;
  if(!data)data=await request({action:'petty_cash_overview'});
  if(action==='petty-tab'){tab=TABS.includes(id)?id:TABS[0];draw();return true;}
  if(action==='petty-plan-new'){add();return true;}
  const plan=data.plans.find(p=>p.plan_id===id),bud=data.budgets.find(x=>x.budget_id===id);
  if(action.startsWith('petty-plan')?!plan:!bud){await paint();return true;}
  const line=x=>`<p class="info full"><b>${esc(x.category)}</b>: ${esc(x.description)}${x.payee?' · '+esc(x.payee):''}<br>${money(x.amount)}`;
  if(action==='petty-plan-pay')modal('Record the payment',form(`${line(plan)}, expected ${esc(shortDate(plan.due_date))}. Balance now: ${money(floatOf(plan.float_id)?.balance)}. The cost then waits for a Partner.</p>`+field('amount','Amount paid (KES) *',plan.amount,'number','required min="0.01" step="0.01"')+field('expense_date','Date paid *',data.today,'date',`required max="${data.today}"`)+(floatOf(plan.float_id)?.box_id?field('payment_reference','Receipt or voucher number *','','text','required minlength="2" maxlength="60"'):'')+(plan.client_id?'<label class="full"><input type="checkbox" name="billable"> Recharge this cost to the client invoice</label>':''),'Record payment'),
   f=>request({action:'petty_cash_plan_pay',plan_id:id,request_id:crypto.randomUUID(),amount:f.get('amount'),expense_date:f.get('expense_date'),payment_reference:f.get('payment_reference')||'',billable:f.get('billable')==='on'}),done('Payment recorded. It is waiting for a Partner.'));
  if(action==='petty-plan-change')modal('Change this item',form(details(plan)+field('due_date','Expected date *',plan.due_date<data.today?data.today:plan.due_date,'date',dates(data.today,plus(data.today,7)))+(plan.series_id?'<p class="muted full">Only this payment changes. To change all later ones, use Recurring budget.</p>':'')+area('reason','Why is it changing? *'),'Save change'),
   f=>request({...Object.fromEntries(f),action:'petty_cash_plan_change',plan_id:id,request_id:crypto.randomUUID()}),done('Item changed.'));
  if(action==='petty-plan-skip')modal('Skip this item',form(`${line(plan)}</p>`+area('reason','Why is it not needed? *'),'Skip'),f=>request({action:'petty_cash_plan_skip',plan_id:id,reason:f.get('reason')}),done('Item skipped.'));
  if(action==='petty-budget-change')modal('Change the budget',form('<p class="info full">The present budget continues until a Partner approves this change.</p>'+details(bud)+select('frequency','How often *',often(),bud.frequency)+field('next_due','Next payment *',bud.next_due||data.today,'date',dates(data.today,plus(data.today,366)))+field('ends_on','Last date (leave empty if it has no end)',bud.ends_on||'','date',`min="${data.today}"`)+area('reason','Why is it changing? *'),'Send for approval'),
   f=>request({...Object.fromEntries(f),action:'petty_cash_budget_change',budget_id:id,request_id:crypto.randomUUID()}),done('Change sent to a Partner.'));
  if(action==='petty-budget-state'){const step=b.dataset.step,text={Pause:'No new payment is listed while the budget is paused. Items already in Next 7 days stay there.',Resume:'Payments are listed again from today. Those that fell due during the pause are not added.',End:'The budget stops for good. Items already in Next 7 days stay there.',Withdraw:'The budget is taken back before a Partner decides.'}[step];
   modal(`${step} the budget`,form(`${line(bud)}, ${esc(EVERY[bud.frequency].toLowerCase())}</p><p class="muted full">${text}</p>`+area('reason','Reason *'),step),f=>request({action:'petty_cash_budget_state',budget_id:id,step,reason:f.get('reason')}),done(`Budget ${{Pause:'paused',Resume:'resumed',End:'ended',Withdraw:'withdrawn'}[step]}.`));}
  if(action==='petty-budget-decide'){const approve=b.dataset.decision==='Approve',own=bud.prepared_by===data.me;
   modal(`${approve?'Approve':'Reject'} the budget`,form(`${line(bud)}, ${esc(EVERY[bud.frequency].toLowerCase())} from ${esc(shortDate(bud.first_due))}</p>`+(approve?area('note','Note (optional)',false):area('note','Reason *'))+(own?'<p class="muted full">You prepared this budget. You may approve it only where the firm is a sole practice, with a reason that is kept on record.</p>'+area('override_reason','Why are you approving your own budget? *'):''),approve?'Approve':'Reject'),
    f=>request({action:'petty_cash_budget_decide',budget_id:id,decision:b.dataset.decision,note:f.get('note'),override_reason:f.get('override_reason')||''}),done(approve?'Budget approved.':'Budget rejected.'));}
  return true;
 }
 return {paint,handle,data:()=>data};
}
