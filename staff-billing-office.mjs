// Finance & Billing: Dashboard, Debt collection, Reports and Previous system. Billing settings is drawn here too and opens from Settings.
// Every figure comes from the server, from the same balances as the client accounts. This file shows them and helps the person act on them.
import {createListKit} from './staff-list-controls.mjs?v=1';
import {listFrame} from './staff-section-front.mjs?v=20261229-refs&tp=1';
import {METHODS,EVIDENCE,EVIDENCE_FOR,netLabel} from './staff-client-accounts.mjs?v=20261229-refs&tp=1';
export const OFFICE_TABS=['Dashboard','Debt collection','Reports','Previous system'];
// Which filters each report uses. A filter that would change nothing is not shown.
const INVOICE_FILTERS=['firm_id','client_id','dates','staff_id','service_code','source','settlement','bucket','overdue','as_at'];
export const REPORT_LIST=[['invoices','All client invoices',INVOICE_FILTERS],['outstanding','Outstanding invoices',INVOICE_FILTERS],['ageing','Debtors ageing',['firm_id','client_id','staff_id','as_at']],['balances','Balances by client',['firm_id','client_id','staff_id','as_at']],
 ['receipts','Receipts',['firm_id','client_id','dates','staff_id','source']],['credit_notes','Credit notes',['firm_id','client_id','dates','staff_id','source']],['firm_service','Billing by firm and service',['firm_id','client_id','dates','staff_id','service_code']],['collections','Collections by month',['firm_id','client_id','dates','staff_id','source']],
 ['unused_credit','Unused payments and credits',['firm_id','client_id','staff_id','as_at']],['withholding','Tax withheld',['firm_id','client_id','dates','staff_id']],['recurring','Recurring invoices due',['firm_id','client_id','staff_id']],['unbilled','Work not yet invoiced',['firm_id','client_id','dates','staff_id']]];
export const BUCKET_LABELS=[['Current','Not yet due'],['1-30','1-30 days'],['31-60','31-60 days'],['61-90','61-90 days'],['91+','91 days or more']];
const SETTLED=['Unpaid','Part paid','Part credited','Part paid and credited','Paid','Fully credited'];
export const PERIODS=['Any date','This month','Last month','This year','Last year','Choose dates'];
// Year = January to December.
export function periodDates(period,today){
 const y=Number(today.slice(0,4)),m=Number(today.slice(5,7)),two=n=>String(n).padStart(2,'0'),end=(a,b)=>new Date(Date.UTC(a,b,0)).getUTCDate();
 if(period==='This month')return {from:`${y}-${two(m)}-01`,to:today};
 if(period==='Last month'){const a=m===1?y-1:y,b=m===1?12:m-1;return {from:`${a}-${two(b)}-01`,to:`${a}-${two(b)}-${two(end(a,b))}`};}
 if(period==='This year')return {from:`${y}-01-01`,to:today};
 if(period==='Last year')return {from:`${y-1}-01-01`,to:`${y-1}-12-31`};
 return {from:'',to:''};
}
// The Excel file has every column. On screen the identity columns stay out so the amounts fit.
const OFF_SCREEN=['client_code','kra_pin','posting','responsible','service'];
export function createBillingOfficeUI({ctx,financeForm,button,val,money,table,area,check,badge,fact,recordHead,workflow,clientOptions,financeWrite,leader,partner,can,saveFile,upload,alone,reason,openStatement,openTab,sendTools}){
 const {$,esc,field,select,form,modal,request,notice,shortDate,today,firmName,empty}=ctx,d=()=>ctx.data();
 const tell=message=>setTimeout(()=>notice(message),0),plural=(n,one,many=one+'s')=>`${n} ${n===1?one:many}`;
 const staffName=id=>d().staff?.find(x=>x.staff_id===id)?.full_name||'',collectors=()=>(d().staff||[]).filter(x=>['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(x.category_code)&&(!x.access_status||x.access_status==='Active')).map(x=>[x.staff_id,x.full_name]);

 // ---- Loading: one state per tab, read once, and read again after a save ------------------------------------------------------
 const states={};let asked={report:'invoices',period:'Any date'},follow={view:'overdue',sort:'overdue',size:25,query:'',collector_id:''},prior={show:'All',query:''};
 const params={Dashboard:st=>({action:'billing_dashboard',firm_id:st.firm}),
  'Debt collection':st=>({action:'billing_collections',firm_id:st.firm,page:st.page,...follow}),
  Reports:st=>({action:'billing_report',page:st.page,...reportParams(st.firm)}),
  'Previous system':st=>({action:'billing_prior_accounts',firm_id:st.firm,page:st.page,...prior}),
  'Billing settings':()=>({action:'billing_settings'})};
 function stateOf(tab){const snapshot=d(),firm=ctx.firm()||null;if(states[tab]?.snapshot!==snapshot||states[tab].firm!==firm)states[tab]={snapshot,firm,page:0,result:null,pending:false,error:''};return states[tab];}
 function invalidate(){for(const k of Object.keys(states))states[k]={...states[k],result:null,pending:false,error:''};}
 const refresh=(tab,page=0)=>{const st=stateOf(tab);states[tab]={...st,page,result:null,pending:false,error:''};ctx.render();};
 const kit=createListKit({list:'collections',esc,person:()=>d().me.staff_id,modal,form,notice,get:()=>follow,set:change=>{follow={...follow,...change};refresh('Debt collection');},move:to=>refresh('Debt collection',Math.floor(to/follow.size)),exportFile:()=>request({action:'billing_collections',firm_id:ctx.firm()||null,...follow,export:true})});
 const pages=(tab,r)=>`<div class="actions" aria-label="${esc(tab)} pages"><span>${r.rows.length?`${r.page*r.page_size+1}–${r.page*r.page_size+r.rows.length}`:0} of ${r.total}</span>${button('bill-page','Previous page',r.page-1,`data-tab="${tab}" ${r.page===0?'disabled':''}`)}${button('bill-page','Next page',r.page+1,`data-tab="${tab}" ${r.has_more?'':'disabled'}`)}</div>`;
 const open=(title,html)=>`<details class="settings-fold section-space" open><summary>${title}</summary>${html}</details>`;
 function reportParams(firm){const spec=REPORT_LIST.find(x=>x[0]===asked.report)[2],on=k=>spec.includes(k),dates=asked.period==='Choose dates'?{from:asked.from||'',to:asked.to||''}:periodDates(asked.period,today());
  return {report:asked.report,query:asked.query||'',firm_id:on('firm_id')?firm:null,...Object.fromEntries(['client_id','staff_id','service_code','source','settlement','bucket','as_at'].filter(on).map(k=>[k,asked[k]||''])),overdue:on('overdue')&&asked.overdue===true,...(on('dates')?dates:{})};}

 function html(tab,header,title='Finance & Billing'){
  const st=stateOf(tab),r=st.result,body={Dashboard:dashboard,'Debt collection':collection,Reports:reports,'Previous system':previous,'Billing settings':settings}[tab];
  return `<section class="card finance-area" data-billing-office="${esc(tab)}">${tab==='Billing settings'?`<div class="section-head"><h2>${esc(title)}</h2></div>`:listFrame('finance',tab,{esc,summary:`KES · ${st.firm?firmName(st.firm):'All firms you can see'}`})}${header}${tab==='Debt collection'?collectionFilters(r):tab==='Reports'?reportFilters():tab==='Previous system'?priorFilters():''}
   ${st.error?`<p role="alert">${esc(st.error)}</p>${button('bill-retry','Retry',tab)}`:r?body(r):'<p role="status">Loading…</p>'}</section>`;
 }
 // The same screen, opened from Settings > Billing & rates.
 const settingsPage=()=>html('Billing settings','','Invoices, payment details and accounts');
 async function paint(){
  const host=$('[data-billing-office]');if(!host)return;const tab=host.dataset.billingOffice,st=stateOf(tab);wire(tab);
  if(st.pending||st.result||st.error)return;st.pending=true;
  try{const r=await request(params[tab](st));if(states[tab]===st)st.result=r;}catch(error){if(states[tab]===st)st.error=error.message;}
  finally{st.pending=false;if(states[tab]===st&&$('[data-billing-office]')?.dataset.billingOffice===tab)ctx.render();}
 }
 function wire(tab){
  const f=$('[data-office-search]');if(!f)return;const read=()=>Object.fromEntries(new FormData(f));
  f.onsubmit=e=>{e.preventDefault();const v=read();
   if(tab==='Reports')asked={...asked,...v,overdue:v.overdue==='on'};else if(tab==='Debt collection')follow={...follow,query:v.query,collector_id:v.collector_id||''};else prior={show:v.show,query:v.query};
   refresh(tab);};
  if(tab==='Reports'){f.elements.report.onchange=()=>{const v=read();asked={...asked,...v,overdue:v.overdue==='on'};refresh('Reports');};if(f.elements.period)f.elements.period.onchange=()=>{for(const x of f.querySelectorAll('[data-own-dates]'))x.hidden=f.elements.period.value!=='Choose dates';};}
 }
 const pick=(name,label,list,value,blank)=>`<label>${esc(label)}<select name="${name}">${blank===undefined?'':`<option value="">${esc(blank)}</option>`}${list.map(x=>Array.isArray(x)?x:[x,x]).map(([v,t])=>`<option value="${esc(v)}"${String(v)===String(value??'')?' selected':''}>${esc(t)}</option>`).join('')}</select></label>`;

 // ---- Dashboard: each figure opens the list behind it ---------------------------------------------------------------------------
 const tile=(label,value,small,report,more='',danger=false)=>`<button type="button" class="figure-tile" data-suite="bill-report" data-id="${report}" ${more}><small>${esc(label)}</small><strong${danger?' class="overdue-text"':''}>${value}</strong><small>${esc(small)}</small></button>`;
 function dashboard(r){
  const month='data-period="This month"',nexus='data-source="Nexus"';
  return `<h3 class="section-space">This month</h3><div class="figure-tiles">${tile('Billed',money(r.billed),plural(r.billed_count,'invoice'),'invoices',month+' '+nexus)}${tile('Received',money(r.received),plural(r.received_count,'entry','entries'),'receipts',month)}${tile('Credit notes',money(r.credited),plural(r.credited_count,'credit note'),'credit_notes',month+' '+nexus)}</div>
   <h3>What clients owe today</h3><div class="figure-tiles">${tile('Open invoices',money(r.open),plural(r.open_count,'invoice'),'outstanding')}${tile('Overdue',money(r.overdue),plural(r.overdue_count,'invoice'),'outstanding','data-overdue="true"',r.overdue>0)}${tile('Unused credit',money(r.unused_credit),plural(r.unused_count,'receipt'),'unused_credit')}${tile(netLabel(r.net_due),money(Math.abs(r.net_due)),'Open invoices less unused credit','balances')}</div>
   ${open('How late the money is',table(['Days past the due date','Invoices','Amount','Share',''],r.ageing.map(x=>{const share=r.open>0?Math.round(x.amount/r.open*100):0;return [esc(BUCKET_LABELS.find(b=>b[0]===x.bucket)[1]),x.count,`<b>${money(x.amount)}</b>`,`<progress class="share-bar" max="100" value="${share}" aria-hidden="true"></progress> ${share}%`,x.count?button('bill-report','Open list','outstanding',`data-bucket="${x.bucket}"`):''];})))}
   ${r.firms.length>1?open('By firm',table(['Firm','Open invoices','Overdue'],r.firms.map(x=>[esc(x.firm_code),money(x.open),x.overdue>0?`<span class="overdue-text">${money(x.overdue)}</span>`:money(0)]))):''}
   ${r.missed_count||r.work_count?`<h3>Billing that may be missing</h3><div class="figure-tiles">${r.missed_count?tile('Recurring invoices not drafted',money(r.missed_amount),plural(r.missed_count,'period'),'recurring','',true):''}${r.work_count?tile('Completed work not invoiced',r.work_count,'Tasks finished in the last 90 days','unbilled'):''}</div>`:'<p class="info">No recurring invoice is missing and no completed work is waiting to be invoiced.</p>'}`;
 }

 // ---- Reports ------------------------------------------------------------------------------------------------------------------
 function reportFilters(){
  const spec=REPORT_LIST.find(x=>x[0]===asked.report)[2],on=k=>spec.includes(k),own=asked.period==='Choose dates'?'':' hidden';
  return `<form class="filters" data-office-search>${pick('report','Report',REPORT_LIST.map(x=>[x[0],x[1]]),asked.report)}<label>Search<input type="search" name="query" value="${esc(asked.query||'')}" maxlength="150"></label>${on('client_id')?pick('client_id','Client',clientOptions(),asked.client_id,'All clients'):''}
   ${on('dates')?pick('period','Dates',PERIODS,asked.period)+`<label data-own-dates${own}>From<input type="date" name="from" value="${esc(asked.from||'')}"></label><label data-own-dates${own}>To<input type="date" name="to" value="${esc(asked.to||'')}"></label>`:''}${on('service_code')?pick('service_code','Service',(d().services||[]).map(x=>[x.service_code,x.service_name]),asked.service_code,'All services'):''}${on('staff_id')?pick('staff_id','Responsible staff',(d().staff||[]).map(x=>[x.staff_id,x.full_name]),asked.staff_id,'Everyone'):''}
   ${on('source')?pick('source','Source',['Nexus','Previous system'],asked.source,'Both systems'):''}${on('settlement')?pick('settlement','Settlement',SETTLED,asked.settlement,'Any'):''}${on('bucket')?pick('bucket','Days past due',BUCKET_LABELS,asked.bucket,'Any'):''}${on('as_at')?`<label>Balances as at<input type="date" name="as_at" value="${esc(asked.as_at||'')}" max="${today()}"></label>`:''}${on('overdue')?`<label class="check-line"><input type="checkbox" name="overdue"${asked.overdue?' checked':''}> Overdue only</label>`:''}<button type="submit" class="primary">Show</button>${button('bill-report-clear','Clear filters')}</form>`;
 }
 const settle=r=>`${badge(r.settlement)}${r.days_overdue>0?`<small class="overdue-text">${plural(r.days_overdue,'day')} overdue</small>`:''}`;
 function cell(c,r){const v=r[c.key];if(c.key==='settlement')return settle(r);if(c.key==='reference'&&r.source)return `<b>${esc(v)}</b>${r.source==='Previous system'?'<small>Previous system</small>':''}`;
  if(v===null||v===undefined||v==='')return '';return c.type==='money'?money(v):c.type==='date'?shortDate(v):esc(v);}
 const opener=r=>r.kind==='invoice'?button('invoice-view','Open',r.id):r.kind==='previous'?button('acct-previous','Open',r.id,`data-client="${esc(r.client_id)}" data-name="${esc(r.company_name)}"`):r.client_id&&r.firm_id?button('acct-open','Client account',r.client_id,`data-firm="${esc(r.firm_id)}"`):'';
 function reports(r){
  const shown=r.columns.filter(c=>!(['invoices','outstanding'].includes(r.report)&&(OFF_SCREEN.includes(c.key)||c.key==='days_overdue'))&&!(c.key==='source'&&r.columns.some(x=>x.key==='reference'))),acts=r.rows.some(x=>opener(x));
  const totals=shown.map((c,i)=>i===0?'<b>Total, all pages</b>':r.totals[c.key]===undefined?'':`<b>${c.type==='money'?money(r.totals[c.key]):r.totals[c.key]}</b>`);
  return `<p class="muted">${r.filters.map(esc).join(' · ')}</p><div class="actions">${button('bill-export','Export filtered results','',`class="primary"${r.total?'':' disabled'}`)}${button('bill-export-all','Export all client invoices')}</div>${shown.length<r.columns.length?'<p class="muted">The Excel file also has the client code, KRA PIN, service and responsible staff.</p>':''}
   ${r.rows.length?open(`${esc(r.title)} (${r.total})`,table([...shown.map(c=>c.label),...(acts?['']:[])],[...r.rows.map(x=>[...shown.map(c=>cell(c,x)),...(acts?[opener(x)]:[])]),[...totals,...(acts?['']:[])]]))+pages('Reports',r):empty('Nothing matches these filters.')}`;
 }

 // ---- Debt collection -----------------------------------------------------------------------------------------------------------
 const collectionFilters=r=>`<form class="filters" data-office-search><label>Search client<input type="search" name="query" value="${esc(follow.query)}" maxlength="150"></label>${pick('collector_id','Followed up by',collectors(),follow.collector_id,'Everyone')}<button type="submit">Search</button></form>${kit.views(r?.counts)}${kit.tools()}`;
 const who=r=>`data-client="${esc(r.client_id)}" data-firm="${esc(r.firm_id)}" data-label="${esc(r.company_name)}"`;
 const promise=x=>x.promise_date?`${money(x.promise_amount)} by ${shortDate(x.promise_date)}`:'';
 function collection(r){
  return r.rows.length?open(`Clients to follow up (${r.total}) · ${money(r.overdue_total)} overdue`,table(['Client / firm','Overdue','Net amount due','Followed up by','Last contact','Promise','Next action',''],r.rows.map(x=>[`<b>${esc(x.company_name)}</b><small>${esc(x.firm_code)}</small>${x.disputed?badge('Disputed'):''}`,`<span class="overdue-text">${money(x.overdue)}</span><small>${x.oldest_days?'Oldest '+plural(x.oldest_days,'day'):'Nothing overdue'}</small>`,x.net_due<0?`${money(-x.net_due)}<small>Credit available</small>`:money(x.net_due),
    esc(x.collector_name||'Nobody yet'),`${x.last_contact_on?shortDate(x.last_contact_on):'None'}${x.last_reminder_on?`<small>Reminder ${shortDate(x.last_reminder_on)}</small>`:''}`,x.promise_date?`${promise(x)}${x.promise_missed?'<small class="overdue-text">Not kept</small>':''}`:'',`${esc(x.next_action||'')}${x.next_action_on?`<small>${shortDate(x.next_action_on)}</small>`:''}`,button('bill-follow','Open',x.client_id,who(x)+(x.reminder_ready?' class="primary"':''))])))+kit.pages({offset:r.page*r.page_size,total:r.total,shown:r.rows.length})
   :empty(follow.view==='overdue'&&!follow.query?'No client is overdue.':'No client matches this list.');
 }
 async function openFollow(client_id,firm_id,name){
  const r=await request({action:'billing_follow_ups',client_id,firm_id}),s=r.state||{},key={client_id,firm_id,company_name:name},write=financeWrite()&&can('billing_follow_up_add');
  modal(`Follow up · ${name}`,recordHead(esc(firmName(firm_id)),s.disputed?'Disputed':'')
   +`<div class="record-facts">${fact('Followed up by',esc(s.collector_name||'Nobody yet'))}${fact('Last contact',s.last_contact_on?shortDate(s.last_contact_on):'None')}${fact('Last reminder',s.last_reminder_on?shortDate(s.last_reminder_on):'None')}${fact('Promise',s.promise_date?promise(s):'None')}${fact('Next action',s.next_action||s.next_action_on?`${esc(s.next_action||'')}${s.next_action_on?`<small>${shortDate(s.next_action_on)}</small>`:''}`:'None')}</div>`
   +workflow((write?button('bill-remind','Send reminder',client_id,who(key)+' class="primary"')+button('bill-contact','Record contact',client_id,who(key))+(leader()?button('bill-assign','Choose who follows up',client_id,who(key)):''):'')+button('acct-open','Client account',client_id,`data-firm="${esc(firm_id)}"`)+(leader()?button('bill-statement','Statement of account',client_id,who(key)):''))
   +`<h3 class="section-space">History</h3>${r.entries.length?table(['Date','What','Details','Owed then','By'],r.entries.map(x=>[shortDate(x.on_date),`<b>${esc(x.kind==='Assignment'?'Follow-up given to':x.kind)}</b><small>${esc([x.channel,x.contact_name].filter(Boolean).join(', '))}</small>`,
     `${esc(x.kind==='Assignment'?x.collector_name||'':x.response||'')}${x.dispute?`<small>Dispute: ${esc(x.dispute.toLowerCase())}</small>`:''}${x.promise_date?`<small>Promised ${promise(x)}</small>`:''}${x.next_action||x.next_action_on?`<small>Next: ${esc(x.next_action||'')} ${x.next_action_on?shortDate(x.next_action_on):''}</small>`:''}${x.message?`<details><summary>Message sent</summary><p class="keep-lines">${esc(x.message)}</p></details>`:''}`,money(x.balance),esc(x.created_by_name||'')])):'<p class="muted">Nothing recorded yet.</p>'}`);
 }
 function contact(client_id,firm_id,name){
  const request_id=crypto.randomUUID();
  financeForm(`Record contact · ${name}`,form(field('on_date','Date *',today(),'date',`required max="${today()}"`)+select('channel','How *',['Phone','Email','WhatsApp','Meeting','Letter','Other'],'Phone')+field('contact_name','Who you spoke to','','text','maxlength="200"')+select('dispute','Dispute',[['','No change'],['Open','The client disputes the bill'],['Resolved','The dispute is settled']],'')+area('response','What the client said *','',true)
   +field('promise_amount','Amount promised (KES)','','number','min="0.01" step="0.01"')+field('promise_date','Promised date','','date',`min="${today()}"`)+field('next_action','Next action','','text','maxlength="500"')+field('next_action_on','Next action date','','date'),'Save contact'),
   f=>request({action:'billing_follow_up_add',kind:'Contact',request_id,client_id,firm_id,...val(f)}),()=>{invalidate();ctx.render();tell('The contact is recorded.');void openFollow(client_id,firm_id,name);});
 }
 function assign(client_id,firm_id,name){
  const request_id=crypto.randomUUID();
  financeForm(`Who follows up ${name}`,form(select('collector_id','Staff member *',collectors())+field('next_action','Next action','','text','maxlength="500"')+field('next_action_on','Next action date','','date'),'Save'),f=>request({action:'billing_follow_up_add',kind:'Assignment',request_id,client_id,firm_id,...val(f)}),()=>{invalidate();ctx.render();tell('Saved.');void openFollow(client_id,firm_id,name);});
 }
 // The ERP prepares the reminder. The person checks who gets it and what it says, then sends it from their own email or WhatsApp.
 async function remind(client_id,firm_id){
  const r=await request({action:'billing_reminder_prepare',client_id,firm_id}),people=r.contacts,request_id=crypto.randomUUID();
  const label=c=>`${c.full_name}${c.role_in_decision?' · '+c.role_in_decision:''}`,first=people.find(c=>c.email_address)||people[0],greet=c=>`Dear ${c?.full_name||r.company_name},\n\n${r.body}\n\nKind regards,\n${d().me.full_name||staffName(d().me.staff_id)}\n${r.firm_name}`;
  const warn=[r.disputed?'The client disputes this bill. Settle the dispute before you send a reminder.':'',r.promise_date&&r.promise_date>=today()?`The client promised to pay by ${shortDate(r.promise_date)}.`:'',r.last_reminder_on?`The last reminder went on ${shortDate(r.last_reminder_on)}.`:''].filter(Boolean);
  financeForm(`Reminder · ${r.company_name}`,form(warn.map(x=>`<p class="info full">${esc(x)}</p>`).join('')
   +`<div class="full"><h3>Overdue invoices (${r.invoices.length})</h3>${table(['Invoice','Due','Balance'],[...r.invoices.map(x=>[esc(x.reference),`${shortDate(x.due_date)}<small class="overdue-text">${plural(x.days_overdue,'day')} overdue</small>`,money(x.balance)]),[`<b>${netLabel(r.position.net_due)}</b><small>All open invoices less unused credit</small>`,'',`<b>${money(r.position.net_due)}</b>`]])}</div>`
   +select('channel','Send by *',['Email','WhatsApp'],first&&!first.email_address?'WhatsApp':'Email')+select('contact_id','Client contact',people.map(c=>[c.contact_id,label(c)]),first?.contact_id,people.length?undefined:'No contact saved for this client')
   +field('to','Send to *','','text','required maxlength="200"')+field('subject','Subject *',r.subject,'text','required maxlength="200"')+area('message','Message *',greet(first),true)
   +(leader()&&can('statement')?check('statement','Also download the statement of open invoices as a PDF, to attach',true):'')+(r.disputed?check('send_disputed','Send it although the client disputes the bill'):''),'Open the message'),
   async f=>{const v=val(f);if(r.disputed&&f.get('send_disputed')!=='on')throw Error('The client disputes this bill. Tick the box if you still want to send the reminder.');
    sendTools.open(v.channel,v.to,v.subject,v.message);
    if(f.get('statement')==='on')saveFile(await request({action:'statement',view:'Open invoices',client_id,firm_id,combine:'false',starts_on:today().slice(0,4)+'-01-01',ends_on:today(),output:'pdf'}));
    return v;},
   v=>setTimeout(()=>confirmSent(v),20),{refreshWorkspace:false,pendingLabel:'Preparing…',pendingMessage:'Preparing the reminder.',successMessage:'Ready to send.'});
  const f=$('#editForm'),e=f.elements,fill=()=>{const c=people.find(x=>x.contact_id===e.contact_id.value),mail=e.channel.value==='Email';e.to.value=(mail?c?.email_address:c?.phone_number)||'';e.to.type=mail?'email':'tel';e.subject.closest('label').hidden=!mail;e.subject.disabled=!mail;};
  let written=greet(first);e.channel.onchange=fill;e.contact_id.onchange=()=>{fill();const next=greet(people.find(x=>x.contact_id===e.contact_id.value));if(e.message.value===written)e.message.value=next;written=next;};fill();
  function confirmSent(v){
   modal('Did the reminder go?',`<p>${esc(r.company_name)}, to ${esc(v.to)} by ${esc(v.channel)}.</p><p class="muted">Recording it adds the message to the reminder history and holds the next reminder for 7 days.</p><div class="actions"><button type="button" class="primary" id="reminderSent">Yes, record it</button><button type="button" id="reminderNot">Not sent</button></div>`);
   $('#reminderNot').onclick=()=>$('#editor').close();
   $('#reminderSent').onclick=async ev=>{ev.currentTarget.disabled=true;try{await request({action:'billing_follow_up_add',kind:'Reminder',request_id,client_id,firm_id,channel:v.channel,contact_name:people.find(c=>c.contact_id===v.contact_id)?.full_name||v.to,message:v.message});invalidate();$('#editor').close();ctx.render();notice('The reminder is recorded.');}catch(error){$('#editorNotice').textContent=error.message;$('#reminderSent').disabled=false;}};
  }
 }

 // ---- Previous system: compare, correct, lock ------------------------------------------------------------------------------------
 const priorFilters=()=>`<form class="filters" data-office-search><label>Search client<input type="search" name="query" value="${esc(prior.query)}" maxlength="150"></label>${pick('show','Show',['All','To reconcile','Locked'],prior.show)}<button type="submit">Show</button></form>`;
 const previous=r=>`<p class="info">${r.locked} of ${plural(r.accounts,'account')} reconciled and locked. Compare each client with the old system, correct what differs, then ask a Partner to approve and lock it.</p>`
  +(r.rows.length?open('Previous-system accounts',table(['Client / firm','Invoices','Still owed','Status',''],r.rows.map(x=>[`<b>${esc(x.company_name)}</b><small>${esc(x.firm_code)}</small>`,x.invoices,money(x.owed),x.locked?`${badge('Locked')}<small>As at ${shortDate(x.locked_at_date)}</small>`:badge('To reconcile'),button('bill-prior','Open',x.client_id,who(x))])))+pages('Previous system',r):empty('No account matches.'));
 const typed=new Map();let here=null;
 async function openPrior(client_id,firm_id,cutoff=''){
  const r=await request({action:'billing_prior_compare',client_id,firm_id,cutoff_date:cutoff}),key=client_id+firm_id,mine=typed.get(key)||new Map();typed.set(key,mine);here={client_id,firm_id,cutoff:r.cutoff_date,data:r};
  const write=financeWrite()&&leader()&&can('billing_prior_correct')&&!r.locked,last=r.reconciliations.find(x=>x.status==='Locked');
  modal(`Previous system · ${r.company_name}`,recordHead(esc(r.legal_name||r.firm_code),r.locked?'Locked':'To reconcile')
   +(last?`<p class="info">Reconciled as at ${shortDate(last.cutoff_date)} at ${money(last.nexus_balance)}. Prepared by ${esc(last.prepared_by_name||'')}, approved by ${esc(last.approved_by_name||'')}.</p>`:'')
   +(r.waiting.length?`<h3>Waiting for a Partner</h3>${table(['Request','Amount','Reason',''],r.waiting.map(x=>{const label=`data-label="${esc(x.kind+' · '+x.target_label)}"`,own=x.requested_by===d().me.staff_id;return [`<b>${esc(x.target_label)}</b><small>${esc(x.requested_by_name||'')}, ${shortDate(x.requested_at)}</small>`,money(x.amount),esc(x.reason),(partner()&&can('billing_request_decide')?button('acct-request-approve','Approve',x.approval_id,`data-own="${own}" ${label}`)+button('acct-request-reject','Reject',x.approval_id,label):'')+(own?button('acct-request-withdraw','Withdraw',x.approval_id,label):'')];}))}`:'')
   +`<form class="filters" id="priorCutoff"><label>Compare as at<input type="date" name="cutoff" value="${esc(r.cutoff_date)}" max="${today()}" required></label><button type="submit">Compare</button></form>`
   +(write?`<p class="muted">Type the balance the old system shows for each invoice. Use 0 for one that was settled.</p>`:'')
   +(r.invoices.length?table(['Invoice','Total','Balance in Nexus',...(write?['Old-system balance','Difference','']:[])],r.invoices.map(x=>[`<b>${esc(x.reference)}</b><small>${shortDate(x.doc_date)}</small>${x.twins?'<small class="overdue-text">Same date and amount as another invoice</small>':''}`,`${money(x.total)}${x.total!==x.original_total?`<small>Brought over as ${money(x.original_total)}</small>`:''}`,`<b>${money(x.balance_at)}</b>`,
     ...(write?[`<input type="number" min="0" step="0.01" data-original="${esc(x.doc_id)}" aria-label="Old-system balance of ${esc(x.reference)}" value="${esc(mine.get(x.doc_id)??'')}">`,'<span data-gap></span>',button('bill-prior-fix','Correct',x.doc_id)]:[])])):'<p class="muted">No previous-system invoice up to this date.</p>')
   +`<p class="info" id="priorTotals" role="status">Balance in Nexus ${money(r.nexus_balance)}</p>`
   +workflow(write?(button('bill-prior-reconcile','Send for approval and lock',client_id,'class="primary"')+button('bill-prior-add','Add a missing invoice','invoice')+button('bill-prior-add','Add unused credit','advance')):r.locked&&financeWrite()&&leader()&&can('billing_prior_reopen')?button('bill-prior-reopen','Reopen',client_id):'')
   +(r.changes.length?`<h3 class="section-space">Corrections made</h3>${table(['Correction','Date','Change in balance','Reason','By'],r.changes.map(x=>[`<b>${esc(x.kind)}</b><small>${esc(x.invoice)}</small>`,shortDate(x.effective_date),money(x.owed_change),`${esc(x.reason)}<small>${esc(x.evidence_type)}</small>`,`${esc(x.prepared_by_name||'')}<small>Approved by ${esc(x.approved_by_name||'')}</small>`]))}`:'')
   +(r.reconciliations.length?`<h3 class="section-space">Reconciliations</h3>${table(['As at','Balance','Status','Prepared by','Approved by'],r.reconciliations.map(x=>[shortDate(x.cutoff_date),money(x.nexus_balance),badge(x.status),esc(x.prepared_by_name||''),esc(x.approved_by_name||'')]))}`:''));
  $('#priorCutoff').onsubmit=e=>{e.preventDefault();void openPrior(client_id,firm_id,e.target.elements.cutoff.value).catch(error=>{$('#editorNotice').textContent=error.message;});};
  const inputs=[...document.querySelectorAll('[data-original]')],show=()=>{let sum=0,done=0;for(const i of inputs){const x=r.invoices.find(y=>y.doc_id===i.dataset.original),gap=i.closest('tr').querySelector('[data-gap]');if(i.value===''){mine.delete(x.doc_id);gap.textContent='';continue;}mine.set(x.doc_id,i.value);done++;sum+=Number(i.value);const g=Math.round((Number(i.value)-x.balance_at)*100)/100;gap.textContent=g===0?'Agrees':money(g);gap.className=g===0?'':'overdue-text';}
   if(inputs.length)$('#priorTotals').innerHTML=`Balance in Nexus <b>${money(r.nexus_balance)}</b> · Old system <b>${money(sum)}</b> (${done} of ${inputs.length} typed)${done===inputs.length?` · Difference <b>${money(sum-r.nexus_balance)}</b>`:''}`;};
  for(const i of inputs)i.oninput=show;show();
 }
 const reopenPrior=()=>here&&openPrior(here.client_id,here.firm_id,here.cutoff);
 const evidenceFields=()=>select('evidence_type','Evidence *',EVIDENCE,'Upload document')+`<label data-evidence="text" hidden><span data-evidence-label>Reference *</span><input name="evidence_reference" type="text" maxlength="100" autocomplete="off" disabled></label><label data-evidence="file">Document *<input name="evidence_file" type="file" accept=".pdf,.png,.jpg,.jpeg" required></label>`;
 function wireEvidence(f){const e=f.elements,go=()=>{const file=e.evidence_type.value==='Upload document';e.evidence_reference.closest('label').hidden=file;e.evidence_file.closest('label').hidden=!file;e.evidence_reference.disabled=file;e.evidence_file.disabled=!file;e.evidence_reference.required=!file;e.evidence_file.required=file;f.querySelector('[data-evidence-label]').textContent=e.evidence_type.value+' *';};
  e.evidence_type.onchange=go;if(e.method)e.method.onchange=()=>{const t=EVIDENCE_FOR[e.method.value];if(t){e.evidence_type.value=t;go();}};go();}
 const STEPS=[['payment','Add a payment the old system had'],['credit','Add a credit note the old system had'],['amounts','Correct the total or the balance'],['cancel','Cancel it: duplicate or withdrawn'],['move','Move it to another client']];
 function correct(step,x=null){
  const {client_id,firm_id}=here,request_id=crypto.randomUUID();let done=null;const steps=x?STEPS:null;
  const amounts=x?`<div data-step="payment credit" class="full form-grid">${field('amount','Amount (KES) *',x.owed,'number',`min="0.01" max="${x.owed}" step="0.01"`)}${field('reference','Original receipt or credit note number','','text','maxlength="100"')}</div><div data-step="amounts" class="full form-grid">${field('total','Correct invoice total (KES) *',x.total,'number','min="0.01" step="0.01"')}${field('owed','Correct amount still owed (KES) *',x.owed,'number','min="0" step="0.01"')}</div><div data-step="move" class="full form-grid">${select('to_client_id','Client it belongs to *',clientOptions().filter(c=>c[0]!==client_id&&(d().client_firms||[]).some(l=>l.client_id===c[0]&&l.firm_id===firm_id)))}</div>`
   :step==='invoice'?field('reference','Original invoice number *','','text','required maxlength="60"')+field('due_date','Due date','','date')+field('total','Invoice total (KES) *','','number','required min="0.01" step="0.01"')+field('owed','Still owed today (KES) *','','number','required min="0" step="0.01"')
   :field('reference','Original receipt number *','','text','required maxlength="60"')+field('amount','Unused credit left (KES) *','','number','required min="0.01" step="0.01"');
  const method=step==='advance'||x?`<div data-step="payment advance" class="full form-grid">${select('method','Payment method *',METHODS,'Bank')}</div>`:'';
  financeForm(x?`Correct ${x.reference}`:step==='invoice'?'Add a missing invoice':'Add unused credit',form((x?`<p class="info full">Total ${money(x.total)}, still owed ${money(x.owed)}. The invoice keeps its number and its history.</p>`:'')+alone('correction')+(steps?select('step','What is wrong *',Number(x.owed)>0?steps:steps.filter(y=>!['payment','credit'].includes(y[0])),Number(x.owed)>0?'payment':'amounts'):`<input type="hidden" name="step" value="${step}">`)+field('date',step==='invoice'?'Invoice date *':'Date *',today(),'date',`required max="${today()}"`)+amounts+method+evidenceFields()
   +`<div class="full" id="priorDuplicate" hidden><p role="alert"></p><label>Why this is a separate payment (at least 10 characters) *<textarea name="duplicate_reason" minlength="10" maxlength="500" disabled></textarea></label></div>`+reason('Why the old record is wrong (at least 10 characters) *'),partner()?'Save correction':'Send for approval'),
   async f=>{const v=val(f);let evidence_document_id;delete v.evidence_file;const file=$('#editForm').elements.evidence_file.files[0];
    if(v.evidence_type==='Upload document'){if(!file)throw Error('Choose the document that shows the correct figures.');if(done?.file!==file)done={file,id:await upload(file,client_id,firm_id)};evidence_document_id=done.id;}
    const r=await request({action:'billing_prior_correct',request_id,client_id,firm_id,...v,...(evidence_document_id?{evidence_document_id}:{})});
    if(r.saved===false){const box=$('#priorDuplicate'),why=box.querySelector('textarea');box.hidden=false;box.querySelector('p').textContent='This payment evidence is already on '+r.duplicates.map(y=>`${y.receipt_number} (${shortDate(y.received_date)}, ${money(y.amount)})`).join('; ')+'.';why.disabled=false;why.required=true;throw Error('Check whether this money is already recorded. If it is a separate payment, give the reason and save again.');}
    return r;},r=>{invalidate();ctx.render();tell(r?.requested?'Sent to a Partner for approval.':'The correction is saved.');void reopenPrior();});
  const f=$('#editForm');wireEvidence(f);
  if(steps){const s=f.elements.step,go=()=>{for(const g of f.querySelectorAll('[data-step]')){const on=g.dataset.step.split(' ').includes(s.value);g.hidden=!on;for(const i of g.querySelectorAll('input,select')){i.disabled=!on;i.required=on&&!(i.name==='reference');}}};s.onchange=go;go();}
 }

 // ---- Billing settings -------------------------------------------------------------------------------------------------------------
 function settings(r){
  const own=r.can_change&&partner();
  return open('Each firm',table(['Firm','Days to pay','Invoice numbers','Payment instructions','Reset posted invoices','Manager discount limit',''],r.firms.map(x=>[`<b>${esc(x.firm_code)}</b><small>${esc(x.legal_name)}</small>`,plural(x.due_days,'day'),`${esc(x.invoice_prefix||'INV/'+x.firm_code)}<small>${x.invoice_numbering==='continuous'?'Continuous':'Restart each year'}</small>`,x.payment_instructions?'Set':'<span class="overdue-text">Not set</span>',x.allow_invoice_reset_to_draft?'Allowed':'Not allowed',`${esc(x.manager_discount_limit_pct)}%`,own?button('firm','Change',x.firm_id):''])))
   +open('Accounts that receive money',`<p class="muted">Staff choose one of these on each receipt, so the money can be matched to the bank, till or Paybill.</p>${r.accounts.length?table(['Firm','Account','Status',''],r.accounts.map(x=>[esc(firmName(x.firm_id)),`<b>${esc(x.label)}</b>`,badge(x.is_active?'Active':'Off'),own?button('bill-account-state',x.is_active?'Turn off':'Turn on',x.account_id,`data-on="${!x.is_active}"`):''])):'<p>No account is set up yet.</p>'}${own?`<div class="actions">${button('bill-account-new','+ Add account','','class="primary"')}</div>`:'<p class="muted">Only a Partner changes these settings.</p>'}`);
 }

 async function exportReport(p){const r=await request({action:'billing_report_export',...p});saveFile(r);notice(`${r.rows} row${r.rows===1?'':'s'} in ${r.file_name}.`);}
 async function handle(action,id,b){
  if(!action.startsWith('bill-'))return false;const c=b?.dataset.client||id,firm=b?.dataset.firm||'',name=b?.dataset.label||'';
  if(action==='bill-page')refresh(b.dataset.tab,Math.max(0,Number(id)||0));
  else if(action==='bill-retry')refresh(id);
  else if(action==='bill-report'){asked={report:id,period:b?.dataset.period||'Any date',source:b?.dataset.source||'',bucket:b?.dataset.bucket||'',overdue:b?.dataset.overdue==='true'};states.Reports=null;openTab('Reports');}
  else if(action==='bill-report-clear'){asked={report:asked.report,period:'Any date'};refresh('Reports');}
  else if(action==='bill-export')await exportReport(reportParams(stateOf('Reports').firm));
  else if(action==='bill-export-all')await exportReport({report:'invoices',firm_id:stateOf('Reports').firm});
  else if(action==='bill-follow')await openFollow(c,firm,name);
  else if(action==='bill-contact')contact(c,firm,name);
  else if(action==='bill-assign')assign(c,firm,name);
  else if(action==='bill-remind')await remind(c,firm);
  else if(action==='bill-statement')openStatement({client_id:c,firm_id:firm,view:'Open invoices'});
  else if(action==='bill-prior')await openPrior(c,firm);
  else if(action==='bill-prior-fix')correct('',here.data.invoices.find(x=>x.doc_id===id));
  else if(action==='bill-prior-add')correct(id);
  else if(action==='bill-prior-reconcile'){
   const r=here.data,mine=typed.get(here.client_id+here.firm_id)||new Map(),missing=r.invoices.filter(x=>!mine.has(x.doc_id)),wrong=r.invoices.filter(x=>mine.has(x.doc_id)&&Number(mine.get(x.doc_id))!==x.balance_at);
   if(missing.length)throw Error(`Type the old-system balance of ${missing[0].reference}${missing.length>1?` and ${missing.length-1} more`:''}. Use 0 if it was settled.`);
   if(wrong.length)throw Error(`${wrong[0].reference} still differs${wrong.length>1?`, and ${wrong.length-1} more`:''}. Correct it first.`);
   const request_id=crypto.randomUUID();
   financeForm(`Reconcile ${r.company_name}`,form(`<p class="info full">Both systems show ${money(r.nexus_balance)} as at ${shortDate(r.cutoff_date)}. Once a Partner approves, the account is locked and its previous-system records cannot be corrected without reopening.</p>`+alone('reconciliation')+reason('What you compared it with (at least 10 characters) *'),partner()?'Approve and lock':'Send for approval'),
    f=>request({action:'billing_prior_reconcile',request_id,client_id:r.client_id,firm_id:r.firm_id,cutoff_date:r.cutoff_date,lines:r.invoices.map(x=>({doc_id:x.doc_id,original:mine.get(x.doc_id)})),...val(f)}),x=>{invalidate();ctx.render();tell(x?.requested?'Sent to a Partner for approval.':'The account is reconciled and locked.');void reopenPrior();});
  }
  else if(action==='bill-prior-reopen'){const request_id=crypto.randomUUID(),r=here;financeForm('Reopen this reconciliation',form(alone('reopening')+reason(),partner()?'Reopen':'Send for approval'),f=>request({action:'billing_prior_reopen',request_id,client_id:r.client_id,firm_id:r.firm_id,...val(f)}),x=>{invalidate();ctx.render();tell(x?.requested?'Sent to a Partner for approval.':'The account is open again.');void reopenPrior();});}
  else if(action==='bill-account-new')financeForm('Add an account that receives money',form(select('firm_id','Firm *',d().firms.map(f=>[f.firm_id,f.firm_code]),ctx.firm()||'')+field('label','Account name *','','text','required minlength="3" maxlength="100" placeholder="M-Pesa Paybill, KCB current account"'),'Add account'),f=>request({action:'billing_account_add',...val(f)}),()=>{invalidate();ctx.render();tell('The account is added.');});
  else if(action==='bill-account-state'){await request({action:'billing_account_state',account_id:id,is_active:b.dataset.on==='true'});refresh('Billing settings');notice('Saved.');}
  return true;
 }
 return {html,settingsPage,paint,invalidate,handle};
}
