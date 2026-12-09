import {fail,text} from './validation.mjs';
import {trialBalance} from './ledger-rules.mjs';
import {closingEntry,proposeOpening,openingVariance,closeBlockers,closeTarget} from './year-close-rules.mjs';
// Year close and the next year's opening. Read is open to anyone who can see the ledger. Preparing the draft needs a Manager or Partner.
// The draft goes through the same review and posting as every other journal: a different Manager or Partner approves it.
const ACTIONS=['ledger_year_close_read','ledger_year_close_prepare'];
const day=(v:any)=>String(v instanceof Date?v.toISOString():v||'').slice(0,10);
const isLeader=(a:any)=>['PARTNER','MANAGER'].includes(a.category_code);
async function position(tx:any,l:any){
 const accounts=await tx`select * from erp_private.account_catalog order by code`;
 const posted=await tx`select x.account_code,x.debit,x.credit,j.kind from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) where j.period_id=${l.period_id} and j.status='Posted'`;
 const rows=trialBalance(accounts,posted.filter((r:any)=>r.kind==='Opening'),posted.filter((r:any)=>r.kind!=='Opening')).filter((r:any)=>Math.abs(Number(r.net))>=0.005).map((r:any)=>({code:r.code,name:r.name,net:Number(r.net)}));
 return {rows,hasPosted:posted.length>0};
}
export async function yearCloseAction(tx:any,a:any,l:any,p:any,newJournal:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 const start=day(l.starts_on),end=day(l.ends_on);
 const journals=await tx`select journal_id,kind,status,reference,journal_date,prepared_by,reviewed_by from erp_private.ledger_journals where period_id=${l.period_id} order by created_at`;
 const closeJournal=journals.find((j:any)=>j.kind==='Year close'&&!['Discarded','Rejected','Superseded'].includes(j.status))||null;
 const {rows,hasPosted}=await position(tx,l);
 const entity=l.entity_type,target=closeTarget(entity);
 const entry=closingEntry(rows,entity),opening=proposeOpening(rows,entity);
 const blockers=closeBlockers({period:l,journals,hasPosted,ledgerClosed:l.status!=='Open'});
 const next=(await tx`select * from erp_private.ledger_periods where project_id=${l.project_id} and starts_on>${end} order by starts_on limit 1`)[0]||null;
 if(p.action==='ledger_year_close_read'){
  let variance:any={state:'No next year',rows:[],differences:0,detail:'The next accounting year has not been opened. Use Continue setup to open it.'};
  let loaded:any=null;
  if(next){
   const oj=(await tx`select journal_id,status from erp_private.ledger_journals where period_id=${next.period_id} and kind='Opening' and status not in ('Discarded','Rejected','Superseded') order by (status='Posted') desc,created_at desc limit 1`)[0];
   if(oj){const ls=await tx`select account_code,source_name,debit,credit from erp_private.ledger_lines where journal_id=${oj.journal_id} and (debit<>0 or credit<>0)`;loaded=ls;}
   // Once the year close is posted the closing balances are the same figures, so the comparison stays valid either way.
   variance=openingVariance(opening.ok?opening.lines:[],loaded,oj?.status);
   if(!opening.ok)variance={...variance,state:'Not proposed',detail:opening.reason};
  }
  return {period_id:l.period_id,starts_on:start,ends_on:end,entity_type:entity,target,close:{journal:closeJournal,ok:entry.ok,reason:entry.reason||null,profit:entry.profit,lines:entry.lines,blockers,posted:closeJournal?.status==='Posted'},opening_proposal:{ok:opening.ok,reason:opening.reason||null,lines:opening.lines,balanced:opening.balanced,difference:opening.difference||0,next_period:next?{period_id:next.period_id,starts_on:day(next.starts_on),ends_on:day(next.ends_on)}:null},variance};
 }
 if(!isLeader(a))fail(403,'A Manager or Partner prepares the year close.');
 if(closeJournal)return {journal_id:closeJournal.journal_id,reused:true,status:closeJournal.status};
 if(blockers.length)fail(409,blockers[0]);
 if(!target)fail(400,entry.reason);
 if(!entry.ok)fail(400,entry.reason);
 const evidence=text(p.evidence||`Year close for the year to ${end}: profit and loss accounts closed to ${target.label}.`,5000,false);
 const r=await newJournal(tx,a,l,'Year close',{journal_date:end,reference:'YC-'+end,description:`Year close ${start} to ${end}: net ${entry.profit>=0?'profit':'loss'} KES ${Math.abs(entry.profit).toLocaleString('en-KE',{minimumFractionDigits:2})} to ${target.label}`,evidence},entry.lines.map((x:any)=>({...x,source_status:'Confirmed',source_reference:'Closing trial balance to '+end})),{kind:'Year close',profit:entry.profit,target:target.code},true);
 return {journal_id:r.journal_id,prepared:true,profit:entry.profit};
}
