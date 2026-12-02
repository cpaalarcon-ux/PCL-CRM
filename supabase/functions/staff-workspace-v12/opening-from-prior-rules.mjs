// Proposed opening balances for a new financial year, built from what was posted in the year before it.
// Pure rules (no database): the action reads the posted lines and the account list and passes them here.
// - Balance-sheet and equity accounts (below 40000) carry forward at their closing balance.
// - Income and expense accounts (40000 and above) are not carried. Their net result goes to the client's retained-earnings account for the entity type
//   (the same account the closing hint names), added to any balance that account already has.
// - A source year that was never closed is handled by this rule; the proposal says how much profit or loss it moved.
// Nothing here posts. The proposal becomes a Draft Opening journal that a different Manager or Partner reviews and posts.
import {closingAccountHint} from './ledger-rules.mjs';
const cents=v=>Math.round(Number(v||0)*100);
export const isProfitAndLoss=code=>Number(code)>=40000;
export function proposeOpening({accounts,lines,entityType}){
 const catalogue=new Map(accounts.map(a=>[a.code,a])),net=new Map(),unknown=new Set();
 for(const l of lines){
  const code=String(l.account_code||'').trim();if(!code)continue;
  if(!catalogue.has(code)){unknown.add(code);continue;}
  net.set(code,(net.get(code)||0)+cents(l.debit)-cents(l.credit));
 }
 let plNet=0,plAccounts=0;
 for(const [code,v] of net)if(isProfitAndLoss(code)&&v){plNet+=v;plAccounts++;}
 const retained=closingAccountHint(entityType),out=new Map();
 for(const [code,v] of net)if(!isProfitAndLoss(code)&&v)out.set(code,v);
 if(plNet)out.set(retained.code,(out.get(retained.code)||0)+plNet);
 if(!catalogue.has(retained.code)&&plNet)unknown.add(retained.code);
 const result=[...out.entries()].filter(([,v])=>v!==0).sort((x,y)=>x[0].localeCompare(y[0])).map(([code,v])=>({account_code:code,source_name:catalogue.get(code)?.name||'',debit:v>0?v/100:0,credit:v<0?-v/100:0,description:'Closing balance carried forward',source_status:'Confirmed'}));
 const debit=result.reduce((n,l)=>n+cents(l.debit),0),credit=result.reduce((n,l)=>n+cents(l.credit),0);
 return {lines:result,total_debit:debit/100,total_credit:credit/100,balanced:debit===credit,profit_moved:-plNet/100,profit_and_loss_accounts:plAccounts,retained_account:retained,unknown_accounts:[...unknown].sort()};
}
// Per-account difference between the proposal and an opening journal that already exists for the new year (net debit positive).
export function openingVariance(proposed,existing){
 const net=lines=>{const m=new Map();for(const l of lines){const c=String(l.account_code||'');if(!c)continue;m.set(c,(m.get(c)||0)+cents(l.debit)-cents(l.credit));}return m;};
 const a=net(proposed),b=net(existing),codes=[...new Set([...a.keys(),...b.keys()])].sort(),out=[];
 for(const code of codes){const d=(b.get(code)||0)-(a.get(code)||0);if(d!==0)out.push({account_code:code,proposed:(a.get(code)||0)/100,existing:(b.get(code)||0)/100,difference:d/100});}
 return out;
}
