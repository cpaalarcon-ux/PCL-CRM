// Monthly Accounting Control Centre (release 2). Pure rules: each section's state comes from the records, never from a typed status.
// What the records are asked. The database answers each item (20270201110000_month_ticks_from_records.sql); nobody ticks them.
export const WEEK_ITEMS=[['sales','Sales are in'],['purchases','Purchases and expenses are in'],['bank','Bank statement is in'],['mapping','Every line has its account'],['review','Nothing waits for review'],['reporting','Everything is posted']];
// The month-end checklist. The records answer the first eight; "figures" is the preparer's own confirmation of what no record proves. Filing and payment are read from the return.
export const CLOSE_ITEMS=[
 ['setup','Tax profile, financial year, opening balances and chart are in place'],
 ['coverage','The records reach the last day of the month'],
 ['sources','Sales, purchases, expenses, bank and payroll are in, or declared nil'],
 ['exceptions','No unmapped line, unconfirmed VAT or waiting credit note'],
 ['balances','Each bank account agrees with the ledger and payroll is approved'],
 ['stock_assets','Closing stock and depreciation are posted'],
 ['journals','Every line, summary and journal is posted'],
 ['tax','The monthly returns are prepared'],
 ['figures','I have read the final figures and checked what Nexus cannot prove: customer and supplier balances, accruals, prepayments, other income, finance costs, and VAT against the VAT control account']];
const longDay=v=>new Date(v+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
// The weekly note to a client: what is in and what is still needed. No amounts, and none of the staff's own explanations.
export function weekMessage(w){
 const names={sales:'Sales records',purchases:'Purchase and expense records',bank:'Bank statement'},facts=(w.facts||[]).filter(f=>names[f.key]);
 const part=(title,list)=>list.length?`${title}\n${list.map(x=>'- '+x).join('\n')}\n\n`:'',period=`${longDay(w.window_start)} to ${longDay(w.window_end)}`;
 return {subject:`${w.company_name}: records for ${period}`,message:`Dear client,\n\nWe have reviewed the records you sent us for ${period}.\n\n${part('Received:',facts.filter(f=>f.ok).map(f=>names[f.key]+(/^Declared/.test(f.detail||'')?' (nothing to report)':'')))}${part('Still needed from you:',facts.filter(f=>!f.ok).map(f=>names[f.key]))}Please confirm that these records are complete, or send us anything that is missing.\n\nThank you,\n${w.legal_name}`};
}
export const STATES=['Not started','In progress','Blocked','Complete','Not applicable'];
const RETURN_LABEL={VAT:'VAT return',PAYE:'PAYE return',TOT:'Turnover tax return',MRI:'Rental income tax return'};
const plural=(n,w)=>`${n} ${w}${n===1?'':'s'}`;

// facts: {stock:{holds,posted,approved},depreciation:{assets,uncovered},apportion_rows,profile,obligations[],ledger:{periods,opening,posted,waiting},imports:[{kind,status,n}],rows:[{dataset,n,unmapped,open_vat}],declared:[source_key],returns:[{kind,status,payment}],report,month,ended}
export function controlSections(facts){
 const f=facts||{},led=f.ledger||{},month=f.month,out=[];
 const add=(key,label,state,detail='',view='')=>out.push({key,label,state,detail,view});
 const rows=k=>(f.rows||[]).filter(r=>[].concat(k).includes(r.dataset)),sum=(list,k)=>list.reduce((n,r)=>n+Number(r[k]||0),0);
 const imp=(kind,status)=>sum((f.imports||[]).filter(i=>i.kind===kind&&(!status||i.status===status)),'n'),declared=k=>(f.declared||[]).includes(k),has=o=>(f.obligations||[]).includes(o);

 if(!f.profile)add('setup','Client set-up','Blocked','No verified tax profile covers this month.','client');
 else if(!Number(led.periods))add('setup','Client set-up','Not started','The client ledger for this financial year is not set up.','ledger');
 else add('setup','Client set-up','Complete','Tax profile verified and the ledger year is open.','client');
 add('opening','Opening balances',Number(led.opening)?'Complete':Number(led.periods)?'Not started':'Blocked',Number(led.opening)?'Opening balances posted.':Number(led.periods)?'Opening balances are not posted yet.':'Finish the client set-up first.','ledger');

 const salesRows=sum(rows('Sales'),'n'),salesOpen=imp('Sales')-imp('Sales','Confirmed');
 if(salesOpen)add('sales','Sales','In progress',(salesOpen===1?'1 sales summary is':salesOpen+' sales summaries are')+' not confirmed.','imports');
 else if(imp('Sales','Confirmed')||salesRows)add('sales','Sales','Complete',salesRows?plural(salesRows,'line')+' in.':'Sales summary confirmed.','imports');
 else if(declared('sales'))add('sales','Sales','Complete','Declared: nothing to report.','imports');
 else add('sales','Sales','Not started','Nothing has come in for this month.','imports');

 const buy=rows(['Purchases','Expenditure','Non-eTIMS']),n=sum(buy,'n'),unmapped=sum(buy,'unmapped'),vat=sum(buy,'open_vat');
 if(!n)add('purchases','Purchases and expenses',declared('purchases')?'Complete':'Not started',declared('purchases')?'Declared: nothing to report.':'Nothing has come in for this month.','imports');
 else if(unmapped||vat)add('purchases','Purchases and expenses','In progress',[unmapped?plural(unmapped,'line')+' not mapped':'',vat?plural(vat,'line')+' with VAT not confirmed':''].filter(Boolean).join(', ')+'.','imports');
 else add('purchases','Purchases and expenses','Complete',plural(n,'line')+' mapped, VAT confirmed.','imports');

 const bank=sum(rows('Bank'),'n');
 add('bank','Bank',bank||declared('bank')?'Complete':'Not started',bank?plural(bank,'line')+' in.':declared('bank')?'Declared: nothing to report.':'No bank statement for this month.','imports');

 const pay=imp('Payroll'),payOk=imp('Payroll','Confirmed');
 if(pay)add('payroll','Payroll',payOk===pay?'Complete':'In progress',payOk===pay?'Payroll approved.':'Payroll is waiting for review.','imports');
 else if(declared('payroll'))add('payroll','Payroll','Complete','Declared: nothing to report.','imports');
 else if(f.profile&&!has('PAYE')&&!has('Payroll'))add('payroll','Payroll','Not applicable','The tax profile has no PAYE or payroll.','imports');
 else add('payroll','Payroll','Not started','No payroll for this month.','imports');

 const stock=f.stock||{};
 if(!stock.holds)add('stock','Closing stock','Not applicable','The client holds no stock.','ledger');
 else if(stock.posted)add('stock','Closing stock','Complete','Stock counted and the stock journal posted.','ledger');
 else if(stock.approved)add('stock','Closing stock','In progress','The stock count is approved. The stock journal is not posted.','ledger');
 else add('stock','Closing stock','Not started','Awaiting the stock count.','ledger');

 const dep=f.depreciation||{};
 if(!Number(dep.assets))add('depreciation','Depreciation','Not applicable','No fixed asset is on the register for this month.','ledger');
 else if(Number(dep.uncovered))add('depreciation','Depreciation',Number(dep.uncovered)<Number(dep.assets)?'In progress':'Not started',`${dep.uncovered} of ${plural(Number(dep.assets),'asset')} without posted depreciation.`,'ledger');
 else add('depreciation','Depreciation','Complete','Posted for every asset.','ledger');

 const vatCase=(f.returns||[]).find(r=>r.kind==='VAT')?.status;
 if(!has('VAT')||!Number(f.apportion_rows))add('apportionment','VAT apportionment','Not applicable',has('VAT')?'No purchase is marked for exempt or mixed use.':'The tax profile has no VAT.','tax');
 else add('apportionment','VAT apportionment',['Locked','Filed'].includes(vatCase)?'Complete':vatCase?'In progress':'Not started',['Locked','Filed'].includes(vatCase)?'Approved with the VAT return.':vatCase?'Worked out in the VAT return, waiting for approval.':'It is worked out in the VAT return, which is not prepared yet.','tax');

 if(Number(led.waiting))add('journals','Adjustment journals','In progress',plural(Number(led.waiting),'journal')+' waiting to be posted.','ledger');
 else if(Number(led.posted))add('journals','Adjustment journals','Complete',plural(Number(led.posted),'journal')+' posted.','ledger');
 else add('journals','Adjustment journals',Number(led.periods)&&Number(led.opening)?'Not started':'Blocked',Number(led.periods)&&Number(led.opening)?'No journal is posted for this month.':'Finish the client set-up first.','ledger');

 if(!month)add('weeks','Weekly tasks','Not started','The month has not been opened.','month');
 else{const w=month.weeks||[],moved=w.some(x=>x.status!=='Open'),back=w.filter(x=>x.status==='Returned').length;
  add('weeks','Weekly tasks',month.cleared>=4?'Complete':moved?'In progress':'Not started',`${month.cleared} of 4 cleared${back?', '+back+' returned':''}.`,'month');}

 const kinds=Object.keys(RETURN_LABEL).filter(k=>has(k)||(f.returns||[]).some(r=>r.kind===k));
 for(const k of kinds){const c=(f.returns||[]).find(r=>r.kind===k),s=c?.status,pay=c?.payment||'',owing=['Part paid','Not paid'].includes(pay);
  add('return-'+k,RETURN_LABEL[k],s==='Filed'?(owing?'In progress':'Complete'):s?'In progress':'Not started',s==='Filed'?`Filed.${pay?' '+pay+'.':''}`:s==='Locked'?'Approved, not filed yet.':s?`The return is ${String(s).toLowerCase()}.`:'Not prepared yet.','tax');}

 const close=month?.close;
 if(!close)add('close','Month-end close','Not started',month?'This month was opened before month-end closes began.':'The month has not been opened.','month');
 else if(close.status==='Closed')add('close','Month-end close','Complete',close.self_approved?'Closed by a sole practitioner, with a recorded reason.':'Closed by an independent approver.','month');
 else if(close.status==='Submitted')add('close','Month-end close','In progress',close.needs_check?'Waiting for the Supervisor check.':'Waiting for approval.','month');
 else if(close.status==='Checked')add('close','Month-end close','In progress','Checked. Waiting for a Partner or Manager to approve.','month');
 else if(close.status==='Returned')add('close','Month-end close','In progress','Returned: '+(close.return_note||''),'month');
 else if(close.status==='Changed after close')add('close','Month-end close','Blocked','Data changed after the close. Close the month again.','month');
 else if(close.status==='Reopened')add('close','Month-end close','In progress',close.reopened_reason||'Reopened for late work.','month');
 else if(!f.ended)add('close','Month-end close','Not started','It can be submitted once the month has ended.','month');
 else add('close','Month-end close',(close.outstanding||[]).length?'Blocked':'Not started',(close.outstanding||[]).length?close.outstanding.join('; ')+'.':'Ready to submit.','month');

 const closed=close?.status==='Closed'||!close&&!!month;
 if(f.report==='Approved')add('report','Client report',closed?'Complete':'Blocked',closed?'Report approved.':'Report approved, but the month-end close is not done.','ledger');
 else if(f.report)add('report','Client report','In progress',`The report is ${String(f.report).toLowerCase()}.`,'ledger');
 else add('report','Client report',closed?'Not started':'Blocked',closed?'Not prepared yet.':'A final report needs the month-end close. A draft is available.','ledger');
 return out;
}
// Progress over the sections that apply, such as 6 of 10.
export function controlProgress(sections){
 const live=(sections||[]).filter(s=>s.state!=='Not applicable'),done=live.filter(s=>s.state==='Complete').length;
 return {done,total:live.length,percent:live.length?Math.round(done*100/live.length):0};
}
