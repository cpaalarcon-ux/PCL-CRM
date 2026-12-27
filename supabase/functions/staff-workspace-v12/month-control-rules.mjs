// Monthly Accounting Control Centre (release 2). Pure rules: each section's state comes from the records, never from a typed status.
export const CLOSE_ITEMS=[['late_days','Entries from the 29th to the end of the month are in'],['bank','Bank and cash balances agree with the statements'],['payroll','Payroll is posted, or there is none'],
 ['depreciation','Depreciation is posted, or there is none'],['accruals','Accruals and prepayments are posted'],['stock','Stock is counted and posted, or the client holds none'],['tax','Tax schedules agree with the ledger']];
export const STATES=['Not started','In progress','Blocked','Complete','Not applicable'];
const RETURN_LABEL={VAT:'VAT return',PAYE:'PAYE return',TOT:'Turnover tax return',MRI:'Rental income tax return'};
const plural=(n,w)=>`${n} ${w}${n===1?'':'s'}`;

// facts: {profile,obligations[],ledger:{periods,opening,posted,waiting},imports:[{kind,status,n}],rows:[{dataset,n,unmapped,open_vat}],declared:[source_key],returns:[{kind,status}],report,month,ended}
export function controlSections(facts){
 const f=facts||{},led=f.ledger||{},month=f.month,out=[];
 const add=(key,label,state,detail='',view='')=>out.push({key,label,state,detail,view});
 const rows=k=>(f.rows||[]).filter(r=>[].concat(k).includes(r.dataset)),sum=(list,k)=>list.reduce((n,r)=>n+Number(r[k]||0),0);
 const imp=(kind,status)=>sum((f.imports||[]).filter(i=>i.kind===kind&&(!status||i.status===status)),'n'),declared=k=>(f.declared||[]).includes(k),has=o=>(f.obligations||[]).includes(o);

 if(!f.profile)add('setup','Client set-up','Blocked','No verified tax profile covers this month.','client');
 else if(!Number(led.periods))add('setup','Client set-up','Not started','The client ledger for this financial year is not set up.','ledger');
 else if(!Number(led.opening))add('setup','Client set-up','In progress','Opening balances are not posted yet.','ledger');
 else add('setup','Client set-up','Complete','Tax profile verified and opening balances posted.','client');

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

 if(Number(led.waiting))add('journals','Journals and adjustments','In progress',plural(Number(led.waiting),'journal')+' waiting to be posted.','ledger');
 else if(Number(led.posted))add('journals','Journals and adjustments','Complete',plural(Number(led.posted),'journal')+' posted.','ledger');
 else add('journals','Journals and adjustments',Number(led.periods)&&Number(led.opening)?'Not started':'Blocked',Number(led.periods)&&Number(led.opening)?'No journal is posted for this month.':'Finish the client set-up first.','ledger');

 if(!month)add('weeks','Weekly tasks','Not started','The month has not been opened.','month');
 else{const w=month.weeks||[],moved=w.some(x=>x.status!=='Open'),back=w.filter(x=>x.status==='Returned').length;
  add('weeks','Weekly tasks',month.cleared>=4?'Complete':moved?'In progress':'Not started',`${month.cleared} of 4 cleared${back?', '+back+' returned':''}.`,'month');}

 const kinds=Object.keys(RETURN_LABEL).filter(k=>has(k)||(f.returns||[]).some(r=>r.kind===k));
 for(const k of kinds){const s=(f.returns||[]).find(r=>r.kind===k)?.status;
  add('return-'+k,RETURN_LABEL[k],s==='Filed'?'Complete':s?'In progress':'Not started',s==='Filed'?'Filed.':s==='Locked'?'Approved, not filed yet.':s?`The return is ${String(s).toLowerCase()}.`:'Not prepared yet.','tax');}

 const close=month?.close;
 if(!close)add('close','Month-end close','Not started',month?'This month was opened before month-end closes began.':'The month has not been opened.','month');
 else if(close.status==='Closed')add('close','Month-end close','Complete',close.self_approved?'Closed by a sole practitioner, with a recorded reason.':'Closed by an independent approver.','month');
 else if(close.status==='Submitted')add('close','Month-end close','In progress','Waiting for approval.','month');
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
