// The firm's own payroll, for people a Partner named: employees and their pay, the month, P9 cards, permissions and the record of activity.
import {nameAndNumber} from './staff-numbers.mjs';
import {monthName,slipHtml,lines} from './staff-firm-pay.mjs?v=1&tp=1&since=1';
const HOUSING=["Employer's Owned House","Employer's Rented House",'Agriculture Farm','House to Non full time service Director'];
const PERMISSIONS=[['View','See every payroll page and change nothing. For a Partner'],['Records','Keep employees, consultants, contracts and proposed pay'],['Prepare','Prepare the month, statutory files, P9 cards and fee claims'],['Check','Check what another person prepared. For a Supervisor, Manager or Partner'],['Approve','Approve records, pay, payrolls, P9 cards and fees. For a Manager or Partner'],['Journal','See totals and record the posting in the books'],['Payment','Record payments and attach the proof']];
const TONE={Approved:'good',Released:'good','In review':'warn',Checked:'warn','To approve':'warn',Proposed:'warn',Returned:'bad',Rejected:'bad'};
export function createFirmPayWorkUI({ctx,button,table,area,check,kes,num,ask,again,firm,show,get}){
 const {$,esc,request,modal,field,select,shortDate,today,empty,notice}=ctx;let data=null,p9check=null,p9typed={year:'',reasons:{}};
 const may=(...p)=>p.some(x=>firm().may.includes(x)),F=()=>firm().firm_id,mark=(s,label=s)=>`<span class="badge ${TONE[s]||''}">${esc(label)}</span>`;
 const facts=list=>`<div class="fpay-facts">${list.filter(([,v])=>v).map(([k,v])=>`<div><small>${esc(k)}</small><b>${v}</b></div>`).join('')}</div>`;
 const note=(label,min=10,extra='')=>`<label class="full">${esc(label)} *<textarea name="note" required minlength="${min}" maxlength="1000"></textarea></label>${extra}`,info=t=>`<p class="info full">${esc(t)}</p>`;
 const back=t=>`<p>${button('fpay-back',t)}</p>`,bullets=(list,cls='')=>`<ul${cls?` class="${cls}"`:''}>${list.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`;
 const pay=r=>Number(r.basic)+(r.allowances||[]).reduce((s,a)=>s+Number(a.amount),0),name=q=>`${q.other_names} ${q.surname}`;
 const pick=(list,key,id)=>list?.find(x=>x[key]===id)||(()=>{throw Error('Refresh the page and try again.');})();
 // Up to twelve named amounts, for allowances, one-off earnings and deductions.
 const pairs=(key,label,list=[],hint='')=>`<fieldset class="full fpay-pairs"><legend>${esc(label)}</legend>${Array.from({length:Math.min(12,Math.max(3,list.length+2))},(_,i)=>`<div><input name="${key}_name" aria-label="${esc(label)}, name ${i+1}" maxlength="80" placeholder="${esc(hint)}" value="${esc(list[i]?.name||'')}"><input name="${key}_amount" aria-label="${esc(label)}, amount ${i+1}" inputmode="decimal" placeholder="KES" value="${esc(list[i]?.amount??'')}"></div>`).join('')}</fieldset>`;
 const readPairs=(f,key)=>{const a=f.getAll(key+'_amount');return f.getAll(key+'_name').map((n,i)=>({name:String(n).trim(),amount:String(a[i]??'').trim()})).filter(x=>x.name||x.amount);};

 // ---- Employees
 function people(id){
  if(id)return person(pick(data.people,'person_id',id));
  const month=today().slice(0,7)+'-01',rows=data.people.map(q=>{const now=q.rates.find(r=>r.status==='Approved'&&r.effective_from<=month),wait=q.rates.find(r=>r.status==='Proposed');
   return [`<b>${esc(name(q))}</b><small>${esc(q.payroll_number)}${q.job_title?' · '+esc(q.job_title):''}</small>`,mark(q.left_on?'Left':q.state)+(wait?` ${mark('Proposed','Pay to approve')}`:''),now?num(pay(now)):'<span class="muted">No approved pay</span>',button('fpay-show','Open',q.person_id)];});
  return `<div class="actions">${may('Records')?button('fpay-person-new','Add employee','','class="primary"'):''}</div>${data.as_client?`<p class="info">This firm’s payroll for this month is already in ${esc(data.as_client)}’s client record. A month is run in one place only.</p>`:''}${rows.length?table(['Employee','Record','Monthly pay (KES)',''],rows):empty('No employees yet. Add each person, then propose their pay.')}`;
 }
 function person(q){
  const wait=q.rates.find(r=>r.status==='Proposed'),approve=may('Approve')&&!q.self,extra=r=>[['Taxable benefits',r.taxable_benefits],['Of which housing',r.quarters],['Pension contribution',r.other_pension],['Mortgage interest',r.mortgage_interest],['Post-retirement medical',r.postretirement_medical],['Insurance premium',r.insurance_premium]].filter(([,v])=>Number(v)).map(([k,v])=>`<small>${k} ${kes(v)}</small>`).join('');
  return `${back('All employees')}<h2>${esc(name(q))} ${mark(q.left_on?'Left':q.state)}</h2><div class="actions">${q.state==='To approve'&&approve&&!q.mine?button('fpay-person-approve','Approve this record',q.person_id,'class="primary"'):''}${may('Records')&&!q.self?button('fpay-person-edit','Edit record',q.person_id)+(wait?'':button('fpay-rate-new','Propose pay',q.person_id)):''}</div>
   ${q.state==='To approve'?`<p class="info">Changed by ${esc(q.changed_by_name||'')}. ${q.mine?'Another person approves it.':'It is used in a payroll only after it is approved.'}</p>`:''}
   ${facts([['Payroll number',esc(q.payroll_number)],['Employment',esc(q.employment_type)],['Job',esc(q.job_title)],['Contract',esc(q.contract_reference)],['KRA PIN',esc(q.kra_pin)],[q.id_type,esc(q.national_id)],['Tax residence',q.resident?'Resident':'Non-resident'],['NSSF number',esc(q.nssf_number||'Missing')],['SHA number',esc(q.sha_number||'Missing')],['Disability exemption',q.disability?esc(q.exemption_certificate):''],['Paid to',`${esc(q.pay_method==='Bank'?q.pay_bank:'M-Pesa')} ${esc(q.pay_account)}`],['Started',esc(shortDate(q.started_on))],['Left',q.left_on?`${esc(shortDate(q.left_on))}, ${esc(q.left_reason)}`:''],['Nexus staff record',esc(q.staff_name||q.no_staff_reason)]])}
   <p class="muted">Why an employee: ${esc(q.classification_note)}</p><h3>Pay</h3>${q.rates.length?table(['From','Monthly pay (KES)','Status','Reason and evidence',''],q.rates.map(r=>[esc(monthName(r.effective_from)),`${num(pay(r))}<small>Basic ${kes(r.basic)}</small>${(r.allowances||[]).map(a=>`<small>${esc(a.name)} ${kes(a.amount)}</small>`).join('')}${extra(r)}`,`${mark(r.status)}<small>${esc(r.decided_by_name||r.proposed_by_name||'')}</small>`,`${esc(r.reason)}<small>${esc(r.evidence_reference)}</small>${r.decision_note?`<small>${esc(r.decision_note)}</small>`:''}`,
    r.status==='Proposed'&&approve&&!r.mine?button('fpay-rate-yes','Approve pay',r.rate_id,'class="primary"')+button('fpay-rate-no','Reject',r.rate_id):''])):'<p class="muted">No pay has been proposed.</p>'}`;
 }
 function personForm(q=null){
  const v=q||{},f=(n,l,x='',t='text')=>field(n,l,v[n]??'',t,x);
  ask(q?'Edit '+name(q):'Add employee',info('Somebody else approves this record before it is used. Consultants who invoice us belong under Consultants.')+select('staff_id','Nexus staff record',data.staff.map(s=>[s.staff_id,nameAndNumber(s)]),v.staff_id||'','No staff record')+f('no_staff_reason','If there is none, why','maxlength="300"')+
   f('payroll_number','Payroll number *','required maxlength="30"')+f('surname','Surname *','required maxlength="80"')+f('other_names','Other names *','required maxlength="120"')+select('employment_type','Employment *',['Permanent','Contract','Internship'],v.employment_type||'Permanent')+f('job_title','Job title','maxlength="120"')+f('contract_reference','Contract reference *','required maxlength="200"')+
   f('kra_pin','KRA PIN *','required maxlength="13"')+select('id_type','Identity document *',['National ID','Passport','Alien ID'],v.id_type||'National ID')+f('national_id','Document number *','required maxlength="30"')+select('resident','Tax residence *',['Resident','Non-resident'],v.resident===false?'Non-resident':'Resident')+f('nssf_number','NSSF number','maxlength="20"')+f('sha_number','SHA number','maxlength="20"')+f('phone','Phone','maxlength="16"')+
   select('pay_method','Paid by *',['Bank','M-Pesa'],v.pay_method||'Bank')+f('pay_bank','Bank and branch','maxlength="120"')+f('pay_account','Account or M-Pesa number *','required maxlength="40"')+f('started_on','First day of work *','required','date')+f('left_on','Last day of work','','date')+f('left_reason','Reason for leaving','maxlength="500"')+
   check('disability','Holds a disability exemption certificate',!!v.disability)+f('exemption_certificate','Certificate number','maxlength="50"')+area('classification_note','Why this person is an employee and not an independent consultant *',v.classification_note||'',true),
   'Save for approval',x=>({action:'firm_pay_person_save',firm_id:F(),...Object.fromEntries(x),disability:x.has('disability'),...(q?{person_id:q.person_id,revision:q.revision}:{})}),'Saved. Another person approves it.',r=>show(r.person_id));
 }
 function rateForm(q){
  const v=q.rates.find(r=>r.status==='Approved')||{},n=(k,l)=>field(k,l,Number(v[k])?v[k]:'','text','inputmode="decimal"');
  ask('Propose pay for '+name(q),field('effective_month','From the month of *',today().slice(0,7),'month','required')+field('basic','Basic pay a month (KES) *',v.basic||'','text','required inputmode="decimal"')+pairs('allowance','Regular allowances paid in cash',v.allowances||[],'For example: House allowance')+
   `<details class="full"><summary>Benefits and reliefs</summary><div class="form-grid">${n('taxable_benefits','Taxable benefits, not paid in cash')}${n('quarters','Of which value of housing')}${select('quarters_type','Type of housing',HOUSING,v.quarters_type||'')}${n('other_pension','Employee pension contribution, taken from pay')}${n('mortgage_interest','Mortgage interest')}${n('postretirement_medical','Post-retirement medical fund')}${n('insurance_premium','Insurance premium for relief')}</div></details>`+
   field('evidence_reference','Evidence: contract clause or letter *','','text','required maxlength="300"')+field('reason','Reason *','','text','required minlength="10" maxlength="500"'),'Send for approval',
   f=>{const {allowance_name,allowance_amount,...p}=Object.fromEntries(f);return {action:'firm_pay_rate_propose',person_id:q.person_id,...p,allowances:readPairs(f,'allowance')};},'Sent. Another person approves the pay.');
 }

 // ---- The month
 const STATUS={'In review':'Waiting for a check',Checked:'Waiting for approval',Superseded:'Replaced'};
 function runs(){
  const rows=data.rows.map(r=>[`<b>${esc(monthName(r.month))}</b>${Number(r.revision_no)>1?`<small>Correction, version ${esc(r.revision_no)}</small>`:''}`,mark(r.status,STATUS[r.status]||r.status),r.totals?.net!=null?num(r.totals.net):'',r.status==='Approved'?`${r.paid_on?`Paid ${esc(shortDate(r.paid_on))}`:'<span class="missing">Not paid</span>'}<small>${r.journal_on?'Posted in the books':'Not posted in the books'}</small>`:'',r.returns_open?`<span class="${r.next_due<today()?'missing':''}">${esc(r.returns_open)} to pay, next ${esc(shortDate(r.next_due))}</span>`:'',button('fpay-show','Open',r.run_id)]);
  return `<div class="actions">${may('Prepare')?button('fpay-run-new','Prepare a month','','class="primary"'):''}</div>${rows.length?table(['Month','Status','Net pay (KES)','Payment and books','Taxes and contributions',''],rows):empty('No payroll has been prepared for this firm.')}`;
 }
 const sums=(t,j)=>`<div class="fpay-slip"><section><h4>Totals</h4>${lines([['Gross pay',t.gross],['PAYE',t.paye],['NSSF, employees',t.employee_nssf],['SHIF',t.shif],['Housing levy, employees',t.employee_ahl],['Other deductions',t.other_deductions],['Net pay',t.net,true],['NSSF, employer',t.employer_nssf],['Housing levy, employer',t.employer_ahl],['NITA levy',t.nita]],esc)}</section><section><h4>Entry for the books</h4>${table(['Account','Debit','Credit'],(j||[]).map(x=>[`${esc(x.code)}<small>${esc(x.description)}</small>`,x.side==='Debit'?num(x.amount):'',x.side==='Credit'?num(x.amount):'']))}</section></div>`;
 function run(){
  const r=data,c=r.can,draft=r.status==='Draft',amount=(s,n)=>num((s.deductions.find(d=>d.name===n)||{}).amount||0),fixed=['PAYE','NSSF','SHIF','Affordable housing levy'];
  const steps=draft?(c.edit?button('fpay-run-send','Send for checking',r.run_id,r.issues.length?'disabled':'class="primary"')+button('fpay-run-cancel','Cancel this draft',r.run_id):''):(c.check?button('fpay-run-check','I have checked it',r.run_id,'class="primary"'):'')+(c.approve?button('fpay-run-approve','Approve',r.run_id,'class="primary"'):'')+(c.return?button('fpay-run-return','Return for correction',r.run_id):'')+(c.pay?button('fpay-run-paid','Record the payment',r.run_id,'class="primary"'):'')+(c.journal?button('fpay-run-journal','Record the posting',r.run_id):'')+(c.files?[['PAYE_P10','P10 file'],['NSSF','NSSF file'],['SHIF','SHIF file']].map(([k,l])=>button('fpay-return-file',l,k)).join(''):'')+(c.amend?button('fpay-run-amend','Correct this month',r.month):'');
  const who=[['Prepared by',r.prepared_by_name],['Checked by',r.checked_by_name],['Approved by',r.approved_by_name],['Returned by',r.status==='Returned'?r.closed_by_name:'']].map(([k,v])=>[k,v?esc(v):'']);
  const rows=(r.lines||[]).map(l=>[`<b>${esc(l.slip.name)}</b><small>${esc(l.slip.payroll_number)}</small>`,num(l.slip.gross),...fixed.map(k=>amount(l.slip,k)),num(l.slip.deductions.filter(d=>!fixed.includes(d.name)).reduce((s,d)=>s+Number(d.amount),0)),`<b>${num(l.net)}</b>`,button('fpay-line','View',l.person_id)+(draft&&c.edit?button('fpay-line-edit','Change',l.person_id):l.line_id&&['Approved','Superseded'].includes(r.status)?button('fpay-line-pdf','Payslip',l.line_id):'')]);
  const left=draft?(r.people||[]).filter(q=>!(r.lines||[]).some(l=>l.person_id===q.person_id)):[];
  const dues=(r.returns||[]).map(t=>[esc(t.kind),num(t.amount),`<span class="${!t.paid_on&&Number(t.amount)&&t.due_on<today()?'missing':''}">${esc(shortDate(t.due_on))}</span>`,t.filed_on?`${esc(shortDate(t.filed_on))}<small>${esc(t.filed_reference)}</small>`:c.filed?button('fpay-filed','Record filing',t.return_id):'Not recorded',t.paid_on?`${num(t.paid_amount)}<small>${esc(shortDate(t.paid_on))}, ${esc(t.paid_reference)}</small>${Number(t.paid_amount)!==Number(t.amount)?`<small class="missing">Differs by ${kes(Number(t.paid_amount)-Number(t.amount))}</small>`:''}`:c.taxpaid?button('fpay-taxpaid','Record payment',t.return_id):'Not recorded']);
  const testing=(r.rules||[]).filter(x=>x.testing).length;
  return `${back('All months')}<h2>${esc(monthName(r.month))}${Number(r.revision_no)>1?`, version ${esc(r.revision_no)}`:''} ${mark(r.status,STATUS[r.status]||r.status)}</h2><div class="actions">${steps}</div>
   ${r.amend_reason?`<p class="info">Corrects an approved payroll: ${esc(r.amend_reason)}</p>`:''}${r.closed_reason?`<p class="info">${esc(r.closed_reason)}</p>`:''}${testing?`<p class="info">Worked out with ${testing} tax ${testing===1?'rule':'rules'} that ${testing===1?'is':'are'} still being tested. Do not pay from these figures.</p>`:''}
   ${r.issues?.length?`<div class="info error" role="alert"><b>To put right before it can be sent</b>${bullets(r.issues)}</div>`:''}${r.warnings?.length?`<div class="info"><b>To look at</b>${bullets(r.warnings)}</div>`:''}${r.since?.length?`<div class="info error" role="alert"><b>New since it was prepared</b>${bullets(r.since)}</div>`:''}
   ${facts([...who,['Pay reaches staff on',r.payment_date?esc(shortDate(r.payment_date)):''],['Paid',r.paid_on?`${esc(shortDate(r.paid_on))}, ${esc(r.paid_reference)}`:''],['Posted in the books',r.journal_on?`${esc(shortDate(r.journal_on))}, ${esc(r.journal_reference)}`:'']])}
   ${[['Preparer',r.prepare_note],['Checker',r.check_note]].filter(([,v])=>v).map(([k,v])=>`<p><b>${k}:</b> ${esc(v)}</p>`).join('')}
   ${left.length?`<h3>Not worked out yet</h3>${table(['Employee',''],left.map(q=>[esc(name(q)),c.edit?button('fpay-line-edit','Change',q.person_id):'']))}`:''}
   ${rows.length?`<h3>Employees (${rows.length})</h3>${table(['Employee','Gross','PAYE','NSSF','SHIF','Housing levy','Other','Net pay',''],rows)}`:r.status==='Draft'?'':'<p class="muted">Your permission shows the totals, not each person’s pay.</p>'}
   ${r.totals?.gross!=null?sums(r.totals,r.journal):''}
   ${dues.length?`<h3>Taxes and contributions</h3>${table(['For','Amount (KES)','Due','Filed','Paid'],dues)}${(r.replaced||[]).some(x=>x.paid_on)?`<p class="info">Already paid on the payroll this one replaces: ${(r.replaced||[]).filter(x=>x.paid_on).map(x=>`${esc(x.kind)} ${kes(x.paid_amount)}`).join(', ')}. Pay or claim only the difference.</p>`:''}`:''}
   ${(r.rules||[]).length?`<details><summary>Tax rules used</summary><ul>${r.rules.map(x=>`<li>${esc(x.label)}, from ${esc(shortDate(x.from))}${x.to?' to '+esc(shortDate(x.to)):''}${x.testing?' (being tested)':''}</li>`).join('')}</ul></details>`:''}`;
 }
 function lineForm(id){
  const q=pick(data.people,'person_id',id),v=data.inputs?.[id]||{};
  ask(`${name(q)} · ${monthName(data.month)}`,info('Regular pay comes from the employee’s approved pay. Add here only what is different in this month.')+pairs('earning','One-off earnings',v.earnings||[],'For example: Overtime')+pairs('deduction','Other deductions',v.deductions||[],'For example: Staff loan')+field('unpaid','Pay taken off for days not worked (KES)',v.unpaid||'','text','inputmode="decimal"')+field('unpaid_reason','Why pay is taken off',v.unpaid_reason||'','text','maxlength="120"'),'Save',
   f=>({action:'firm_pay_run_save',run_id:data.run_id,revision:data.revision,inputs:{[id]:{earnings:readPairs(f,'earning'),deductions:readPairs(f,'deduction'),unpaid:f.get('unpaid'),unpaid_reason:f.get('unpaid_reason')}}}),'Saved and worked out again.');
 }

 // ---- P9 cards
 const cards=(list,act)=>table(['Employee','KRA PIN','Months','Chargeable pay','PAYE',...(act?['']:[])],list.map(c=>[esc(c.name),esc(c.pin),esc(c.months),num(c.chargeable_pay),num(c.paye),...(act?[act(c)]:[])]));
 function p9(id){
  if(id){const s=pick(data.sets,'set_id',id),out=['Released','Superseded'].includes(s.status)&&may('View','Prepare','Approve');
   return `${back('All years')}<h2>P9 cards ${esc(s.tax_year)} ${mark(s.status,s.status==='In review'?'Waiting for a check':`${s.status==='Superseded'?'Replaced':s.status}${s.version?', version '+s.version:''}`)}</h2><div class="actions">${s.can_review?button('fpay-p9-release','Release the cards',s.set_id,'class="primary"')+button('fpay-p9-return','Return for correction',s.set_id):''}</div>${s.up_to_date?'':'<p class="info error" role="alert">An approved payroll of this year changed after these cards were prepared. Prepare them again.</p>'}
    ${facts([['Prepared by',esc(s.prepared_by_name)],['Checked by',esc(s.reviewed_by_name||'')],['Employees must have them by',s.due_on?esc(shortDate(s.due_on)):''],['Why a new version',esc(s.change_reason||'')],['Kept until',s.keep_until?esc(shortDate(s.keep_until)):''],['PAYE on the cards',kes(s.total_paye)],['PAYE in the payrolls',kes(s.payroll_paye)]])}${s.review_note?`<p><b>Checker:</b> ${esc(s.review_note)}</p>`:''}${cards(s.cards,out?c=>button('fpay-p9-card','PDF',c.card_id):null)}`;}
  const years=[...new Set([...(data.years||[]),Number(today().slice(0,4))])].sort((a,b)=>b-a);
  return `${may('Prepare')?`<div class="filters"><label>Year<select data-p9-year>${years.map(y=>`<option${String(y)===String(p9typed.year)?' selected':''}>${esc(y)}</option>`).join('')}</select></label>${button('fpay-p9-check','Check the cards for this year')}</div>`:''}${p9check?p9Ready():''}
   <h2>Prepared cards</h2>${data.sets.length?table(['Year','Status','Employees','PAYE',''],data.sets.map(s=>[esc(s.tax_year),mark(s.status,s.status==='In review'?'Waiting for a check':`${s.status==='Superseded'?'Replaced':s.status}${s.version?', version '+s.version:''}`)+(s.status==='Released'&&!s.up_to_date?'<small class="missing">The payroll changed since</small>':''),esc(s.employee_count),num(s.total_paye),button('fpay-show','Open',s.set_id)])):'<p class="muted">No P9 cards have been prepared for this firm.</p>'}`;
 }
 function p9Ready(){
  const x=p9check,gaps=x.coverage.filter(c=>c.status!=='Approved payroll');
  return `<section class="card section-space" data-p9-check><h2>Cards for ${esc(x.year)}</h2>${x.same?'<p class="info">These cards are already released. Nothing has changed.</p>':x.ready?'<p><span class="badge good">Complete, and agrees with the payroll</span></p>':`<div class="info error" role="alert"><b>To put right first</b>${bullets(x.issues.slice(0,30))}</div>`}
   ${x.due_on?`<p>Each employee must have their card by <b>${esc(shortDate(x.due_on))}</b>.</p>`:''}${x.look?.length?`<div class="info"><b>Look at these before you send the cards</b>${bullets(x.look.slice(0,30))}</div>`:''}
   ${gaps.length?`<h3>Months without a payroll in Nexus</h3><p class="muted">A P9 card covers the whole year. If pay ran outside Nexus in one of these months, the cards would be too low: enter that payroll first.</p>${gaps.map(c=>`<label>${esc(monthName(c.month))}: why no payroll ran<input data-p9-month="${esc(c.month)}" maxlength="300" value="${esc(p9typed.reasons[c.month]||'')}"></label>`).join('')}<div class="actions">${gaps.length>1?'<button type="button" data-p9-copy>Use the first reason for every blank month</button>':''}${button('fpay-p9-check','Check again')}</div>`:''}
   ${x.cards.length?cards(x.cards):''}${x.ready&&!x.same?`<div class="actions">${button('fpay-p9-send','Send for checking','','class="primary"')}</div>`:''}</section>`;
 }
 const empties=()=>Object.entries(p9typed.reasons).filter(([m,r])=>m.startsWith(p9typed.year)&&r.trim()).map(([month,reason])=>({month,reason}));
 function bindP9(body){
  const y=body.querySelector('[data-p9-year]');if(y){p9typed.year=y.value;y.onchange=()=>{p9typed.year=y.value;p9check=null;void again();};}
  const inputs=[...body.querySelectorAll('[data-p9-month]')];for(const i of inputs)i.oninput=()=>{p9typed.reasons[i.dataset.p9Month]=i.value;};
  const copy=body.querySelector('[data-p9-copy]');if(copy)copy.onclick=()=>{const v=inputs.find(i=>i.value.trim())?.value;if(!v){notice('Type the first reason.',true);return;}for(const i of inputs)if(!i.value.trim()){i.value=v;i.oninput();}};
 }

 // ---- Permissions and activity
 function grants(){
  const now=today(),live=data.grants.filter(g=>!g.ended_at&&(!g.expires_on||g.expires_on>=now)),old=data.grants.filter(g=>!live.includes(g));
  return `<p>Nobody sees payroll because of their role, Partners included. Give each person only the steps they need. View lets a Partner see every payroll page without taking any step. One person cannot prepare, check and approve the same payroll, so at least three people are needed.</p><div class="actions">${button('fpay-grant','Give permission','','class="primary"')}</div>
   ${live.length?table(['Person','May','Until','Reason',''],live.map(g=>[esc(g.person),`${esc(g.permission)}<small>${esc(PERMISSIONS.find(([k])=>k===g.permission)?.[1]||'')}</small>`,g.expires_on?esc(shortDate(g.expires_on)):'No end date',`${esc(g.reason)}<small>Given by ${esc(g.by_name||'')}, ${esc(shortDate(g.granted_at))}</small>`,button('fpay-grant-end','End',g.grant_id)])):empty('Nobody may open this firm’s payroll yet.')}
   ${old.length?`<details><summary>Ended (${old.length})</summary>${table(['Person','May','Ended'],old.map(g=>[esc(g.person),esc(g.permission),esc(shortDate(g.ended_at||g.expires_on))]))}</details>`:''}`;
 }
 const events=()=>`<p class="muted">The last 100 entries. Changes list the fields that changed, never the amounts.</p>${data.rows.length?table(['When','Who','What'],data.rows.map(e=>[esc(new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi'}).format(new Date(e.created_at))),esc(e.by_name||''),`${esc(e.subject)}: ${esc(String(e.action).toLowerCase())}${e.detail?`<small>${esc(e.detail)}</small>`:''}`])):empty('Nothing is recorded yet.')}`;

 async function view(tab,id){
  if(tab==='runs'&&id){data=await request({action:'firm_pay_run',run_id:id});return {html:run()};}
  data=await request({action:'firm_pay_'+tab,firm_id:F()});
  if(tab==='people')return {html:people(id)};
  if(tab==='runs')return {html:runs()};
  if(tab==='p9')return {html:p9(id),bind:bindP9};
  return {html:tab==='grants'?grants():events()};
 }
 const month=(title,extra,label,payload)=>ask(title,extra,label,payload,'Draft opened. Check each person, then send it.',r=>show(r.run_id)),step=(title,body,label,action,done)=>ask(title,body,label,f=>({action:'firm_pay_'+action,run_id:data.run_id,revision:data.revision,...Object.fromEntries(f)}),done);
 const dated=(what,ref)=>field('on',what+' *',today(),'date','required')+field('reference',ref+' *','','text','required minlength="3" maxlength="200"');
 async function handle(action,id){
  switch(action){
  case 'fpay-person-new':return personForm();
  case 'fpay-person-edit':return personForm(pick(data.people,'person_id',id));
  case 'fpay-person-approve':{const q=pick(data.people,'person_id',id);return ask('Approve '+name(q),info(`Compare the KRA PIN, identity document, start date and payment account with the contract: ${q.contract_reference}.`),'Approve',()=>({action:'firm_pay_person_approve',person_id:id,revision:q.revision}),'Record approved.');}
  case 'fpay-rate-new':return rateForm(pick(data.people,'person_id',id));
  case 'fpay-rate-yes':case 'fpay-rate-no':{const q=data.people.find(x=>x.rates.some(r=>r.rate_id===id)),r=pick(q?.rates,'rate_id',id),yes=action==='fpay-rate-yes';return ask(`${yes?'Approve':'Reject'} pay for ${name(q)}`,info(`KES ${kes(pay(r))} a month from ${monthName(r.effective_from)}. Evidence: ${r.evidence_reference}.`)+(yes?'':note('Why not',5)),yes?'Approve pay':'Reject',f=>({action:'firm_pay_rate_decide',rate_id:id,revision:r.revision,approve:yes,note:f.get('note')||''}),yes?'Pay approved.':'Pay rejected.');}
  case 'fpay-run-new':return month('Prepare a month',field('month','Month *',today().slice(0,7),'month','required'),'Open the draft',f=>({action:'firm_pay_run_start',firm_id:F(),month:f.get('month')}));
  case 'fpay-run-amend':return month('Correct '+monthName(id),info('The approved payroll stays in force until the correction is checked and approved. Then the old payslips are replaced.')+field('amend_reason','What the correction is for *','','text','required minlength="10" maxlength="1000"'),'Open the correction',f=>({action:'firm_pay_run_start',firm_id:F(),month:id,amend_reason:f.get('amend_reason')}));
  case 'fpay-line':{const l=pick(data.lines,'person_id',id);modal(`${l.slip.name} · ${monthName(data.month)}`,slipHtml(l.slip,esc),null,null,{backLabel:'Close'});return;}
  case 'fpay-line-edit':return lineForm(id);
  case 'fpay-line-pdf':return get({action:'firm_pay_slip',line_id:id});
  case 'fpay-run-send':return step('Send for checking',(data.warnings.length?`<div class="info full"><b>Explain these to the checker</b>${bullets(data.warnings)}</div>`:'')+field('payment_date','The pay reaches staff on *','','date','required')+(data.warnings.length?note('Your explanation'):area('note','Note for the checker')),'Send','run_submit','Sent. Another person checks it.');
  case 'fpay-run-cancel':return ask('Cancel this draft',area('reason','Why (optional)'),'Cancel the draft',f=>({action:'firm_pay_run_cancel',run_id:data.run_id,revision:data.revision,reason:f.get('reason')||''}),'Draft cancelled.',()=>show(''));
  case 'fpay-run-check':return step('Check this payroll',info('Compare the people, pay, one-off items and payment accounts with the evidence. A third person approves it.')+note('What you checked'),'I have checked it','run_check','Checked. A third person approves it.');
  case 'fpay-run-approve':return step('Approve this payroll',info(`Net pay KES ${kes(data.totals.net)} for ${data.totals.employees} ${data.totals.employees===1?'person':'people'}. After you approve it, it cannot be changed and each person sees their own payslip.`)+(data.since?.length?`<div class="info error full" role="alert"><b>New since it was prepared</b>${bullets(data.since)}</div><label class="check full"><input type="checkbox" name="seen_new" required> I have read these points and the payroll is still right</label>`:''),'Approve','run_approve','Approved. Payslips are ready.');
  case 'fpay-run-return':return step('Return for correction',note('What must be corrected'),'Return','run_return','Returned.');
  case 'fpay-run-paid':return step('Record the payment',info('This records a payment you already made at the bank. Nexus does not move money.')+dated('Paid on','Bank reference'),'Record','run_paid','Payment recorded.');
  case 'fpay-run-journal':return step('Record the posting',info('Post the entry in the firm’s books first. Nexus does not post it by itself.')+dated('Posted on','Journal number'),'Record','run_journal','Posting recorded.');
  case 'fpay-return-file':return get({action:'firm_pay_return_file',run_id:data.run_id,kind:id});
  case 'fpay-filed':case 'fpay-taxpaid':{const t=pick(data.returns,'return_id',id),paid=action==='fpay-taxpaid';return ask(`${t.kind} · ${monthName(data.month)}`,(paid?field('amount','Amount paid (KES) *',t.amount,'text','required inputmode="decimal"'):'')+dated(paid?'Paid on':'Filed on',paid?'Payment reference':'Acknowledgement number'),'Record',f=>({action:'firm_pay_return_record',return_id:id,revision:t.revision,what:paid?'Paid':'Filed',...Object.fromEntries(f)}),'Recorded.');}
  case 'fpay-p9-check':p9check=await request({action:'firm_pay_p9_prepare',firm_id:F(),year:p9typed.year,empty_months:empties()});return again();
  case 'fpay-p9-send':return ask('Send the P9 cards for checking',info('A different person compares them with the payroll and releases them. Then each employee sees their own card.')+(p9check.released_version?field('change_reason','Why a new version is needed *','','text','required minlength="10" maxlength="500"'):''),'Send',f=>({action:'firm_pay_p9_submit',firm_id:F(),year:p9typed.year,empty_months:empties(),change_reason:f.get('change_reason')||''}),'Sent for checking.',()=>{p9check=null;});
  case 'fpay-p9-release':case 'fpay-p9-return':{const s=pick(data.sets,'set_id',id),yes=action==='fpay-p9-release';return ask(yes?'Release the P9 cards':'Return the P9 cards',note(yes?'What you checked':'What must be corrected'),yes?'Release':'Return',f=>({action:'firm_pay_p9_decide',set_id:id,revision:s.revision,release:yes,note:f.get('note')}),yes?'Released. Each person sees their own card.':'Returned.');}
  case 'fpay-p9-card':return get({action:'firm_pay_p9_card',card_id:id});
  case 'fpay-grant':return ask('Give payroll permission',select('staff_id','Person *',data.people.map(s=>[s.staff_id,nameAndNumber(s)]))+`<fieldset class="full"><legend>May *</legend>${PERMISSIONS.map(([k,l])=>`<label><input type="checkbox" name="permissions" value="${k}"> <b>${k}</b>: ${esc(l)}</label>`).join('')}</fieldset>`+field('expires_on','Last day (empty: no end)','','date',`min="${today()}"`)+field('reason','Why this person needs it *','','text','required minlength="10" maxlength="500"'),'Give permission',
   f=>{const permissions=f.getAll('permissions');if(!f.get('staff_id'))throw Error('Choose the person.');if(!permissions.length)throw Error('Tick at least one permission.');return {action:'firm_pay_grant',firm_id:F(),staff_id:f.get('staff_id'),permissions,expires_on:f.get('expires_on'),reason:f.get('reason')};},'Permission given.');
  case 'fpay-grant-end':{const g=pick(data.grants,'grant_id',id);return ask('End this permission',info(`${g.person} will no longer be able to: ${g.permission}. It ends at once.`),'End permission',()=>({action:'firm_pay_grant_end',grant_id:id}),'Permission ended.');}
  default:throw Error('This action is not available.');
  }
 }
 return {view,handle};
}
