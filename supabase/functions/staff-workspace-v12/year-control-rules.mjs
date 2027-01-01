// The two control registers of management (1 Jan 2027). Completion: what each client still needs before a year is finished. Readiness: what each client still needs
// before the next year's work can run. Pure rules, no database. Every state is read from the records each time; nothing here is stored, approved, posted or filed.
// kind of a cell: done | na (not needed) | approve (prepared, another person decides) | work (started or wrong) | none (nothing recorded)
import {pinFormatOk} from './work-ready-rules.mjs';
import {SECTIONS,sectionLabel} from './setup-review-rules.mjs';
const n=(k,one,many=one+'s')=>`${k} ${k===1?one:many}`;
const cell=(kind,state,note='')=>({kind,state,note});
// Months of a stage that wait for an approval. Other months of the same stage can still be missing, so the kind alone would hide them.
export const waiting=c=>c.count?.approve||(c.kind==='approve'?1:0);
export const settled=c=>c.kind==='done'||c.kind==='na';
export const ANNUAL_KINDS=['Company','Individual','Partnership'];
export const COMPLETION_STAGES=[
 {key:'year',label:'Year and opening balances'},{key:'sales',label:'Sales'},{key:'purchases',label:'Purchases'},{key:'payroll',label:'Payroll'},{key:'bank',label:'Bank'},
 {key:'journals',label:'Journals'},{key:'returns',label:'VAT and PAYE returns'},{key:'stock',label:'Year-end stock'},{key:'annual',label:'Income tax return'},{key:'closed',label:'Year closed'}];
// monthly: this stage is needed before the client's monthly work can run. The others are needed before entries of the year are posted.
export const READINESS_STAGES=[
 {key:'kyc',label:'PIN and KYC',monthly:true},{key:'letter',label:'Engagement letter',monthly:true},{key:'tax',label:'Tax profile',monthly:true},{key:'engagement',label:'Engagement active',monthly:true},{key:'team',label:'Team and schedule',monthly:true},
 {key:'sections',label:'Set-up sections'},{key:'chart',label:'Chart of accounts'},{key:'paycodes',label:'Payroll codes'},{key:'stock',label:'Stock method'},{key:'year',label:'Accounting year'},{key:'opening',label:'Opening balances'}];
// A month's cell of the catch-up grid. A line that waits only for its journal is complete as a source; the journal has its own column.
export function monthKind(state){
 if(['Confirmed','In journals','Nothing'].includes(state)||/ to journal$/.test(state))return 'done';
 return state==='To review'?'approve':state==='Missing'?'none':'work';
}
function months(list,total,{open=0}={}){
 const c={done:0,approve:0,work:0,none:0};for(const k of list)c[k]++;
 const note=[c.approve&&`${c.approve} to approve`,c.work&&`${c.work} to finish`,c.none&&`${c.none} missing`,open&&`${n(open,'open item')}`].filter(Boolean).join(', ');
 const kind=!total?'na':c.done===total?(open?'work':'done'):c.none===total?'none':c.work||c.none||open?'work':'approve';
 return {...cell(kind,total?`${c.done} of ${total}`:'Not needed',note),count:c};
}
function opening(status,confirmedNone){
 if(confirmedNone)return cell('done','No opening balances');
 return status==='Posted'?cell('done','Posted'):status==='Submitted'?cell('approve','Opening balances to approve'):status?cell('work',status==='Returned'?'Opening balances returned':'Opening balances in draft'):cell('none','No opening balances entered');
}
// A month's journals are finished when something is posted, nothing waits and no source line is left out; or when the month had nothing at all.
function journalKind(m){
 const j=m.journals.state,src=['sales','purchases','payroll','bank'].map(k=>m[k].state);
 if(/ to approve$/.test(j))return 'approve';
 if(/ draft$/.test(j)||src.some(s=>/ to journal$/.test(s)))return 'work';
 if(/ posted$/.test(j))return 'done';
 return src.every(s=>s==='Nothing')?'done':src.every(s=>s==='Missing'||s==='Nothing')?'none':'work';
}
/** f: {grid (the catch-up row of the client or null), months, opening, confirmed_none, obligations (verified, or null), open_items, returns:[{kind,month,status}], holds_stock, stock:[statuses], annual (status or null), closure (status of the latest request to close the year, or null)} */
export function completionRow(f){
 const g=f.grid,ms=g?.months||f.months.map(month=>({month,...Object.fromEntries(['sales','purchases','payroll','bank'].map(k=>[k,{state:'Missing'}])),journals:{state:'None'}})),total=ms.length,ob=f.obligations,c={};
 c.year=!g?cell('none','No engagement'):!g.has_year?cell('none','No accounting year'):opening(f.opening,f.confirmed_none);
 for(const k of ['sales','purchases','payroll','bank'])c[k]=months(ms.map(m=>monthKind(m[k].state)),total,k==='purchases'?{open:f.open_items||0}:{});
 if(ob&&!ob.includes('PAYE')&&c.payroll.kind==='none')c.payroll=cell('na','Not registered');
 c.journals=months(ms.map(journalKind),total);
 const need=ob?['VAT','PAYE'].filter(k=>ob.includes(k)):[],at=new Map(f.returns.map(r=>[r.kind+'|'+r.month,r.status]));
 c.returns=!ob?cell('none','No verified tax profile'):!need.length?cell('na','Not registered'):months(need.flatMap(k=>ms.map(m=>{const s=at.get(k+'|'+m.month);return s==='Filed'?'done':s==='Submitted'?'approve':s?'work':'none';})),need.length*total);
 c.stock=!f.holds_stock?cell('na','Holds no stock'):!f.stock.length?cell('none','No count'):f.stock.every(s=>s==='Approved')?cell('done','Approved'):f.stock.every(s=>['Approved','Submitted'].includes(s))?cell('approve','To approve'):cell('work','In draft');
 c.annual={Filed:cell('done','Filed'),Locked:cell('work','Reviewed, not filed'),Submitted:cell('approve','To review'),Returned:cell('work','Returned'),Draft:cell('work','Draft')}[f.annual]||cell('none','Not started');
 c.closed={Approved:cell('done','Closed'),Submitted:cell('approve','To approve'),Returned:cell('work','Returned'),Reopened:cell('work','Reopened')}[f.closure]||cell('none','Not closed');
 const nothing=['sales','purchases','payroll','bank','journals'].every(k=>['none','na'].includes(c[k].kind));
 return {cells:c,...verdict(COMPLETION_STAGES,c,nothing?'Not started':'In progress','Complete'),next:nextStep(COMPLETION_STAGES,c,COMPLETION_NEXT)};
}
function verdict(stages,c,open,complete){
 const left=stages.filter(s=>!settled(c[s.key])),approvals=left.filter(s=>c[s.key].kind==='approve').length;
 return {left:left.length,approvals,status:!left.length?complete:approvals===left.length?'Only approvals left':open};
}
// The same year as counts, month by month (1 Jan 2027). Expected is one file for each source the client needs in the month. Each later figure is a part of the one before it,
// so a gap between two columns is the work that is left. A source with nothing recorded counts as expected and not received; it is never taken as nil.
export const PROGRESS=[['expected','Expected'],['received','Received'],['validated','Validated'],['mapped','Mapped or approved'],['review','Awaiting review'],['posted','Months posted'],['reconciled','Bank agreed'],['filed','Returns filed'],['closed','Months closed'],['exceptions','Exceptions']];
/** f: {grid, months, obligations, returns, bank:[{from,to,ok}] (statements by month), closed:Set of months, exceptions:Map month to number, unsupported:Set of months whose VAT Nexus worked out without evidence, opening, confirmed_none, closure, next_opening} */
export function progressRow(f){
 const ms=f.grid?.months||[],ob=f.obligations,need=ob?['VAT','PAYE'].filter(k=>ob.includes(k)):[],filed=new Set(f.returns.filter(r=>r.status==='Filed').map(r=>r.kind+'|'+r.month));
 const periods=f.months.map((month,i)=>{
  const m=ms[i]||{},state=k=>m[k]?.state||'Missing',src=['sales','purchases','bank','payroll'].filter(k=>k!=='payroll'||state(k)!=='Missing'||!ob||ob.includes('PAYE')).map(state),has=(t)=>src.filter(t).length;
  const received=has(x=>x!=='Missing'),bank=state('bank'),held=f.bank.filter(b=>b.from<=month&&b.to>=month),waits=/^(\d+) to approve$/.exec(m.journals?.state||'');
  const p={month,expected:src.length,received,validated:has(x=>!['Missing','Draft','Returned'].includes(x)),mapped:has(x=>monthKind(x)==='done'),review:has(x=>x==='To review')+(waits?Number(waits[1]):0),posted:m.journals&&journalKind(m)==='done'?1:0,
   reconciled:bank==='Nothing'||monthKind(bank)==='done'&&held.length&&held.every(b=>b.ok)?1:0,filed:need.filter(k=>filed.has(k+'|'+month)).length,returns:need.length,known:!!ob,closed:f.closed.has(month)?1:0,exceptions:f.exceptions.get(month)||0,unverified:f.unsupported.has(month)};
  return {...p,complete:p.mapped===p.expected&&!p.review&&!!p.posted&&!!p.reconciled&&!!ob&&p.filed===p.returns&&!p.exceptions&&!p.unverified&&!!p.closed};
 });
 const sum=k=>periods.reduce((n,p)=>n+p[k],0),vat=periods.filter(p=>p.unverified).length,t=Object.fromEntries(PROGRESS.map(([k])=>[k,sum(k)]));
 return {periods,...t,returns:sum('returns'),known:!!ob,months:periods.length,complete:periods.filter(p=>p.complete).length,
  unverified:[!ob&&'No verified tax profile',!f.confirmed_none&&f.opening!=='Posted'&&'Opening balances not posted',vat&&`VAT worked out by Nexus without evidence: ${n(vat,'month')}`].filter(Boolean),
  closing:f.closure==='Approved'?'Approved':f.closure==='Submitted'?'To approve':'Not approved',next_opening:f.next_opening||'Not drafted'};
}
// Two separate totals: the periods that are complete, and the clients that are ready to be closed. One says nothing about the other.
export function progressTotals(rows){
 const sum=k=>rows.reduce((n,r)=>n+r.progress[k],0),ready=r=>COMPLETION_STAGES.every(s=>s.key==='closed'||settled(r.cells[s.key]));
 return {...Object.fromEntries(PROGRESS.map(([k])=>[k,sum(k)])),returns:sum('returns'),months:sum('months'),complete:sum('complete'),clients:rows.length,ready:rows.filter(ready).length,closed_clients:rows.filter(r=>r.cells.closed.kind==='done').length,unverified:rows.filter(r=>r.progress.unverified.length).length};
}
export const progressSheet=rows=>({headers:['Client','Month',...PROGRESS.map(([,l])=>l),'Returns needed','Complete','Unverified VAT','Project owner'],rows:rows.flatMap(r=>r.progress.periods.map(p=>[r.client_name,p.month,...PROGRESS.map(([k])=>p[k]),p.returns,p.complete?'Yes':'No',p.unverified?'Yes':'No',r.owner||'']))});
/** f: see yearReadiness in year-control-actions.ts. `on` is a day in the first month of the year. */
export function readinessRow(f){
 const c={},pin=pinFormatOk(f.kra_pin),kyc=!f.kyc_verified?'KYC not verified':!f.kyc_current?'KYC review date passed':f.edd_needed&&!f.edd_ok?'Enhanced checks need a Partner':'';
 c.kyc=pin&&!kyc?cell('done','Verified'):cell(f.kyc_recorded?'work':'none',!pin?'PIN missing or wrong':kyc,!pin&&kyc?kyc:'');
 c.letter=f.letter==='ok'?cell('done','Signed'):f.letter==='waiting'?cell('approve','To verify'):f.letter==='expired'?cell('work','Expired'):cell('none','No signed letter');
 const t=f.tax;c.tax=!t?cell('none',`No ${f.year} profile`):t.status==='Verified'?cell('done','Verified',t.to<`${f.year}-12-31`?`Ends ${t.to}`:''):cell('approve','Draft to verify');
 c.engagement=f.hold?cell('work','On hold'):!f.project?cell('none','No engagement'):f.project!=='Active'?cell('work','Draft, not activated'):!f.lead?cell('work','No Manager or Partner on it'):cell('done','Active');
 const s=f.schedule,gaps=!s?[]:[!s.in_year&&`no dates in ${f.year}`,!s.enabled&&'switched off',!s.preparer&&'no preparer',!s.reviewer&&'no reviewer'].filter(Boolean);
 c.team=!s?cell('none','No schedule'):gaps.length?cell('work','Incomplete',gaps.join(', ')):cell('done','Set');
 const ok=new Set(f.sections.filter(x=>x.status==='Approved').map(x=>x.code)),sent=new Set(f.sections.filter(x=>x.status==='Pending Review').map(x=>x.code)),missing=SECTIONS.filter(x=>!ok.has(x.code));
 c.sections=cell(!missing.length?'done':missing.every(x=>sent.has(x.code))?'approve':ok.size||sent.size?'work':'none',`${ok.size} of ${SECTIONS.length}`,missing.length?'Open: '+missing.map(x=>sectionLabel(x.code)).join(', '):'');
 c.chart={Approved:cell('done','Approved'),Draft:cell('approve','To approve'),Returned:cell('work','Returned')}[f.chart]||cell('none','No chart');
 const payroll=f.obligations?f.obligations.includes('PAYE'):f.has_payroll;
 c.paycodes=!payroll?cell('na',f.obligations?'Not registered':'No payroll known'):{Active:cell('done','Approved'),Draft:cell('approve','To approve')}[f.paycodes]||cell('none','No payroll codes');
 c.stock=f.no_activity?cell('none','No business activity'):!f.holds_stock?cell('na','Holds no stock'):f.stock_missing?cell('none','Not chosen',f.stock_missing===1?'':`${f.stock_missing} activities`):cell('done','Chosen');
 c.year=f.period?cell('done','Open'):f.rollover==='Draft'?cell('approve','Rollover to review'):cell('none','Not opened');
 c.opening=f.confirmed_none&&!f.earlier_year?cell('done','No opening balances'):f.period&&f.opening?opening(f.opening,false):f.earlier_year&&f.earlier_year!=='Closed'?cell('none',`Waits for the ${f.year-1} close`):opening(f.period?f.opening:null,false);
 const first=READINESS_STAGES.filter(x=>x.monthly),v=verdict(READINESS_STAGES,c,'Not ready','Ready'),early=first.every(x=>settled(c[x.key]));
 return {cells:c,...v,status:v.status==='Ready'?'Ready':early?'Ready for monthly work':v.status,next:nextStep(READINESS_STAGES,c,READINESS_NEXT)};
}
const APPROVER='A Manager or Partner who did not prepare it',CHECKER='A Supervisor, Manager or Partner who did not prepare it',STAFF='Preparer',LEAD='Manager or Partner';
// What to do next: [when nothing is recorded, when it was started], who does it, and who approves it.
const COMPLETION_NEXT={year:['Open the year and enter the opening balances','Finish the opening balances',LEAD,APPROVER],sales:['Bring in the sales','Finish the sales',STAFF,CHECKER],purchases:['Bring in the purchases','Finish the purchases',STAFF,CHECKER],payroll:['Bring in the payroll','Finish the payroll',STAFF,CHECKER],bank:['Bring in the bank statements','Finish the bank statements',STAFF,CHECKER],
 journals:['Draft the journals','Finish the journals',STAFF,APPROVER],returns:['Prepare the VAT and PAYE returns','Finish and file the VAT and PAYE returns',STAFF,CHECKER],stock:['Count the year-end stock','Finish the stock count',STAFF,CHECKER],annual:['Prepare the income tax return','Finish the income tax return',STAFF,APPROVER],closed:['Ask to close the year','Finish closing the year','Supervisor, Manager or Partner',APPROVER]};
const READINESS_NEXT={kyc:['Record the KYC','Correct the PIN or KYC',LEAD,APPROVER],letter:['Record the signed engagement letter','Renew the engagement letter',LEAD,APPROVER],tax:['Prepare the tax profile','Prepare the tax profile',LEAD,APPROVER],engagement:['Create the engagement','Activate the engagement',LEAD,APPROVER],team:['Set the schedule and team','Complete the schedule and team',LEAD,APPROVER],
 sections:['Complete the set-up sections','Complete the set-up sections',STAFF,APPROVER],chart:['Propose the chart of accounts','Correct the chart of accounts',LEAD,'A Partner or Manager who did not prepare it'],paycodes:['Propose the payroll codes','Propose the payroll codes',LEAD,'A Partner who did not propose them'],stock:['Choose the stock method','Choose the stock method',LEAD,APPROVER],year:['Open the accounting year','Open the accounting year',LEAD,APPROVER],opening:['Enter the opening balances','Finish the opening balances',LEAD,APPROVER]};
function nextStep(stages,c,words){
 const s=stages.find(x=>!settled(c[x.key]));if(!s)return null;
 const x=c[s.key],[start,finish,who,approver]=words[s.key];
 // Nothing is half done but some months wait for a decision: that comes before the missing ones.
 if(x.count?.approve&&!x.count.work)return {stage:s.key,text:`Approve: ${s.label.toLowerCase()}, ${n(x.count.approve,s.key==='returns'?'return':'month')}`,who:approver};
 return {stage:s.key,text:x.kind==='approve'?`Approve: ${s.label.toLowerCase()}`:x.kind==='none'?start:finish,who:x.kind==='approve'?approver:who};
}
// The figures above the list: how many clients stand where, and at which stage the work is held.
// To approve counts every client with something to decide at that stage, also when other months are missing, so a client can be in two columns.
export function totals(stages,rows){
 const statuses={};for(const r of rows)statuses[r.status]=(statuses[r.status]||0)+1;
 return {clients:rows.length,statuses,stages:stages.map(s=>{const t={key:s.key,label:s.label,monthly:!!s.monthly,done:0,na:0,approve:0,work:0,none:0};let months=0;for(const r of rows){const x=r.cells[s.key];if(x.kind!=='approve')t[x.kind]++;if(waiting(x)){t.approve++;months+=x.count?.approve||0;}}return {...t,months_to_approve:months};})};
}
const MEANS={done:'Done',na:'Not needed',approve:'To approve',work:'To finish',none:'Nothing recorded'};
export function sheetRows(stages,rows){
 return {headers:['Client','Firm','Status','Stages left','Next step','Who','Project owner','Preparer','Late tasks',...stages.map(s=>s.label)],
  rows:rows.map(r=>[r.client_name,r.firm_name||'',r.status,r.left,r.next?.text||'',r.next?.who||'',r.owner||'',r.preparer||'',r.late,...stages.map(s=>{const x=r.cells[s.key];return `${MEANS[x.kind]}: ${x.state}${x.note?' ('+x.note+')':''}`;})])};
}
