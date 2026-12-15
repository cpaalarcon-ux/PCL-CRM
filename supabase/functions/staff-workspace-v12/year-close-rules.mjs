// Year close and next-year opening proposal. Pure rules; the facts are read by year-close-actions.ts.
// All amounts are handled in whole cents so nothing drifts.
const cents=v=>Math.round(Number(v||0)*100);
const kes=c=>c/100;
const isPl=code=>Number(code)>=40000;
// Where the profit for the year goes when the P&L is closed. A company closes to retained earnings and a sole proprietor to the owner's capital.
// A partnership shares the profit between partners by the signed deed, so it is not guessed here.
export const CLOSE_TARGETS={'Limited company':{code:'31000',label:'retained earnings'},'Sole proprietor':{code:'35000',label:"owner's capital"}};
export function closeTarget(entityType){return CLOSE_TARGETS[entityType]||null;}
// rows: trial balance rows {code,name,net} where net is debit minus credit in KES for the year to date.
// The closing entry zeroes every profit-and-loss account and moves the net result to the target account.
export function closingEntry(rows,entityType){
 const target=closeTarget(entityType);
 if(!target)return {ok:false,reason:`A year close for a ${entityType||'client of this type'} is not prepared here yet. Profit is shared between partners or accounts by the signed deed or rules, so a Partner must decide the allocation first.`,lines:[],profit:0};
 const lines=[];let sum=0;
 for(const r of rows||[]){if(!isPl(r.code))continue;const n=cents(r.net);if(!n)continue;sum+=n;lines.push({account_code:r.code,source_name:r.name||'',debit:n<0?kes(-n):0,credit:n>0?kes(n):0,description:'Close to '+target.label});}
 if(!lines.length)return {ok:false,reason:'There are no profit or loss balances to close.',lines:[],profit:0,target};
 const profit=-sum;
 lines.push({account_code:target.code,source_name:'',debit:profit<0?kes(-profit):0,credit:profit>0?kes(profit):0,description:`Net ${profit>=0?'profit':'loss'} for the year to ${target.label}`});
 return {ok:true,lines,profit:kes(profit),target};
}
// The balance-sheet position the next year should open with: every balance-sheet account's closing balance, and the year's result in the target account.
// rows must be the balances BEFORE the year close is posted. When a year close is already posted its P&L is zero, so nothing is added twice.
export function proposeOpening(rows,entityType){
 const target=closeTarget(entityType);
 const bal=new Map();
 for(const r of rows||[]){if(isPl(r.code))continue;const n=cents(r.net);if(n)bal.set(r.code,{code:r.code,name:r.name||'',net:n});}
 const plNet=(rows||[]).filter(r=>isPl(r.code)).reduce((s,r)=>s+cents(r.net),0);
 if(plNet&&!target)return {ok:false,reason:'The profit for this entity type has no automatic closing account, so an opening proposal is not prepared.',lines:[]};
 if(plNet){const t=bal.get(target.code)||{code:target.code,name:'',net:0};t.net+=plNet;if(t.net)bal.set(target.code,t);else bal.delete(target.code);}
 const lines=[...bal.values()].sort((a,b)=>a.code.localeCompare(b.code)).map(r=>({account_code:r.code,source_name:r.name,debit:r.net>0?kes(r.net):0,credit:r.net<0?kes(-r.net):0}));
 const total=lines.reduce((s,r)=>s+cents(r.debit)-cents(r.credit),0);
 return {ok:true,lines,balanced:total===0,difference:kes(total)};
}
// Compare the proposal with an opening journal already loaded for the next year. A difference is shown, never overwritten.
export function openingVariance(proposed,loaded,loadedStatus){
 if(!loaded)return {state:'Not loaded',rows:[],differences:0,detail:'No opening trial balance has been loaded for the next year yet.'};
 const net=l=>cents(l.debit)-cents(l.credit);
 const map=new Map();
 for(const p of proposed||[])map.set(p.account_code,{account_code:p.account_code,name:p.source_name||'',proposed:net(p),loaded:0});
 for(const l of loaded){const r=map.get(l.account_code)||{account_code:l.account_code,name:l.source_name||'',proposed:0,loaded:0};r.loaded+=net(l);map.set(l.account_code,r);}
 const rows=[...map.values()].filter(r=>r.proposed!==r.loaded).sort((a,b)=>a.account_code.localeCompare(b.account_code)).map(r=>({account_code:r.account_code,name:r.name,proposed:kes(r.proposed),loaded:kes(r.loaded),difference:kes(r.loaded-r.proposed)}));
 return {state:rows.length?'Differs':'Agrees',rows,differences:rows.length,status:loadedStatus||null,detail:rows.length?`${rows.length} account${rows.length===1?'':'s'} differ between this year's closing position and the opening trial balance loaded for the next year.`:'The next year’s opening agrees with this year’s closing position.'};
}
// What stops a year close being prepared now.
export function closeBlockers({period,journals,hasPosted,ledgerClosed}){
 const out=[];
 if(ledgerClosed)out.push('This ledger year is already closed.');
 if(!(journals||[]).some(j=>j.kind==='Opening'&&j.status==='Posted')&&hasPosted)out.push('Post the opening balances for this year before closing it.');
 const open=(journals||[]).filter(j=>j.kind!=='Year close'&&j.status!=='Posted'&&j.status!=='Rejected'&&j.status!=='Discarded');
 if(open.length)out.push(`${open.length} journal${open.length===1?'':'s'} still await preparation or review. Post or discard them first.`);
 return out;
}
