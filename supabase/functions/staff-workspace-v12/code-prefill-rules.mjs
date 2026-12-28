// Suggested routing and T.B codes for the lines of the eTIMS template (Partner's choice, 28 Dec 2026). Pure rules: nothing here reads or writes the database.
// The codes come only from the same client's earlier lines for the same supplier. eTIMS gives no description of the goods, so there is nothing else to match on.
// A suggestion is not an approval: staff can change it, and the upload checks every code again.
export const STRONG_MIN=3,AGREE_MIN=0.8,TRACK_MIN=0.95,UNUSUAL_TIMES=5,UNUSUAL_FROM=100000;
const yearBefore=d=>`${Number(d.slice(0,4))-1}${d.slice(4)}`,plural=n=>`${n} earlier line${n===1?'':'s'}`;
// rows: this client's coded lines {pin,invoice,code,at,amount,kept}. An unchanged suggestion nobody has reviewed (kept) is not evidence.
export function buildHistory(rows){
 const byPin=new Map(),byInvoice=new Map();
 for(const r of rows){
  const k=r.pin+'|'+r.invoice;if(r.invoice)byInvoice.set(k,(byInvoice.get(k)||new Set()).add(r.code));
  if(!r.kept){const list=byPin.get(r.pin)||[];list.push({code:r.code,at:r.at,amount:Math.abs(Number(r.amount)||0)});byPin.set(r.pin,list);}
 }
 return {byPin,byInvoice};
}
function count(list){
 const by=new Map();for(const x of list)by.set(x.code,(by.get(x.code)||0)+1);
 const top=[...by].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
 return top?{code:top[0],n:top[1],total:list.length}:null;
}
const strong=c=>c.n===c.total&&c.n>=STRONG_MIN,agrees=c=>c.n/c.total>=AGREE_MIN;
// How often the strong rule would have been right for this client, each month judged only from the months before it.
export function trackRecord({byPin}){
 let tested=0,right=0;
 for(const list of byPin.values()){
  const months=[...new Set(list.map(x=>x.at.slice(0,7)))].sort();
  for(const m of months){const c=count(list.filter(x=>x.at.slice(0,7)<m));if(!c||!strong(c))continue;for(const x of list)if(x.at.slice(0,7)===m){tested++;if(x.code===c.code)right++;}}
 }
 return {tested,right,weak:tested>0&&right/tested<TRACK_MIN};
}
// line: {pin,invoice,date,net (cents),original_invoice}. refuse(code,date,pin): the reason the code cannot be used for this client on that date, or null.
export function suggestCode(line,history,{refuse=()=>null,track={weak:false},hints=new Map()}={}){
 const none=reason=>({code:null,level:'None',reason}),hint=hints.get(line.pin),blank=why=>none(hint&&!refuse(hint,line.date,line.pin)?`${why} Other clients usually use ${hint} for this supplier. Not filled: check what was bought.`:why);
 const give=(code,level,reason)=>{const no=refuse(code,line.date,line.pin);return no?none(`${reason} It cannot be used now: ${no}`):{code,level,reason};};
 if(line.net<0&&line.original_invoice){const own=history.byInvoice.get(line.pin+'|'+String(line.original_invoice).toUpperCase());if(own?.size===1)return give([...own][0],'High',`Credit note: the code of the original invoice ${line.original_invoice}.`);}
 const list=(history.byPin.get(line.pin)||[]).filter(x=>x.at<=line.date&&x.at>=yearBefore(line.date)),c=count(list);
 if(!c)return blank('New supplier for this client.');
 if(!agrees(c))return none(`This supplier's ${plural(c.total)} use different codes.`);
 const why=c.n===c.total?`${plural(c.n)} from this supplier, all ${c.code}.`:`${c.n} of ${plural(c.total)} from this supplier use ${c.code}.`;
 const net=Math.abs(line.net)/100,most=Math.max(...list.map(x=>x.amount));
 if(net>=UNUSUAL_FROM&&net>UNUSUAL_TIMES*most)return give(c.code,'Check',`${why} The amount is far above this supplier's usual size. Check whether it is an asset.`);
 if(strong(c)&&track.weak)return give(c.code,'Check',`${why} Past codes for this client often changed, so check it.`);
 return give(c.code,strong(c)?'High':'Check',why);
}
