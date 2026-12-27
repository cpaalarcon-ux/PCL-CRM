// Monthly Accounting Control Centre (release 2). Pure rules: each section's state comes from the records, never from a typed status.
// The ten-step month-end checklist. Nine steps are ticked by the preparer; the tenth, filing and payment, is read from the return and its payment links.
export const CLOSE_ITEMS=[
 ['setup','Correct client, financial year, tax obligations, chart of accounts and stock policy'],
 ['coverage','The whole calendar month is covered, including the days after the 28th'],
 ['sources','eTIMS, Z or POS reports, purchases, expenses, bank and payroll are in; nil months are declared'],
 ['exceptions','No duplicate periods, waiting credit notes, unmapped lines or unexplained differences'],
 ['balances','Bank, customer and supplier balances and payroll are reconciled'],
 ['stock_assets','Stock is counted and valued; depreciation, accruals, prepayments, other income and finance costs are checked'],
 ['journals','Every adjustment, reversal and source journal is posted and the trial balance balances'],
 ['tax','VAT after apportionment agrees with the VAT control account; payroll taxes and the income tax estimate agree'],
 ['figures','The final figures have been read through and are ready for approval']];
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
