// Suggested routing and T.B codes for the lines of the eTIMS template (Partner's version 3, 28 Dec 2026). Pure rules: nothing here reads or writes the database.
// The codes come only from the same client's earlier lines for the same supplier. eTIMS gives no description of the goods, so there is nothing else to match on.
// A suggestion is not an approval: staff can change it, and the returned file and the upload check every code again.
export const PREFILL_RULES='PREFILL-3';
export const MODES=['Normal','Check every line','Off'];
// High: green, consistent history that was independently reviewed. Strong: yellow, consistent history not reviewed yet; confirmed once per supplier.
// Check: yellow, confirmed line by line. None: red, left empty.
export const STRONG_MIN=3,AGREE_MIN=0.8,TRACK_MIN=0.95,TRACK_LINES=20,UNUSUAL_TIMES=5,LARGE_SHARE=0.9;
const yearBefore=d=>`${Number(d.slice(0,4))-1}${d.slice(4)}`,plural=n=>`${n} earlier line${n===1?'':'s'}`,up=v=>String(v??'').trim().toUpperCase();
// rows: this client's coded lines {pin,invoice,code,at,amount,original,state}. state: Reviewed, Staff, Suggested or Split.
export function buildHistory(rows){
 const byPin=new Map(),byInvoice=new Map(),credited=new Map();
 for(const r of rows){
  const k=r.pin+'|'+r.invoice,amount=Number(r.amount)||0;if(r.invoice)byInvoice.set(k,[...(byInvoice.get(k)||[]),{...r,amount}]);
  if(amount<0&&r.original)credited.set(r.pin+'|'+up(r.original),(credited.get(r.pin+'|'+up(r.original))||0)-amount);
  // An unchanged suggestion nobody has reviewed is not evidence, and a divided invoice has no single code.
  if(['Reviewed','Staff'].includes(r.state)){const list=byPin.get(r.pin)||[];list.push({code:r.code,at:r.at,amount:Math.abs(amount),reviewed:r.state==='Reviewed'});byPin.set(r.pin,list);}
 }
 const amounts=[...byPin.values()].flat().map(x=>x.amount).sort((a,b)=>a-b);
 return {byPin,byInvoice,credited,large:amounts.length?amounts[Math.min(amounts.length-1,Math.floor(amounts.length*LARGE_SHARE))]:0};
}
function count(list){
 const by=new Map();for(const x of list)by.set(x.code,(by.get(x.code)||0)+1);
 const top=[...by].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
 return top?{code:top[0],n:top[1],total:list.length}:null;
}
const strong=c=>c.n===c.total&&c.n>=STRONG_MIN,agrees=c=>c.n/c.total>=AGREE_MIN;
// How often the strong rule would have been right for this client, each month judged only from the months before it.
function measure(byPin,keep){
 let tested=0,right=0;
 for(const all of byPin.values()){
  const list=all.filter(keep),months=[...new Set(list.map(x=>x.at.slice(0,7)))].sort();
  for(const m of months){const c=count(list.filter(x=>x.at.slice(0,7)<m));if(!c||!strong(c))continue;for(const x of list)if(x.at.slice(0,7)===m){tested++;if(x.code===c.code)right++;}}
 }
 return {tested,right};
}
// weak: the client's codes change too often. proven: enough reviewed lines to say that they do not.
export function trackRecord({byPin}){
 const all=measure(byPin,()=>true),reviewed=measure(byPin,x=>x.reviewed),good=t=>t.right/t.tested>=TRACK_MIN;
 return {all,reviewed,weak:all.tested>0&&!good(all)||reviewed.tested>0&&!good(reviewed),proven:reviewed.tested>=TRACK_LINES&&good(reviewed)};
}
// line: {pin,invoice,date,net (cents),original_invoice}. check(code,line): {stop:reason} when the upload would not accept the code for this line, {note:reason} when staff still have something to add, or null.
// changedAt(date): the day the client's business activities last changed before that date, or null.
export function suggestCode(line,history,{check:allowed=()=>null,track={weak:false,proven:false},hints=new Map(),mode='Normal',changedAt=()=>null}={}){
 const none=(basis,reason,x={})=>({code:null,level:'None',basis,reason,evidence:0,reviewed:0,...x}),hint=hints.get(line.pin),net=Math.abs(line.net)/100;
 if(mode==='Off')return none('Turned off','Suggestions are turned off for this client.');
 const give=(code,level,basis,reason,x={})=>{const a=allowed(code,line);return a?.stop?none('Not allowed',`${reason} ${code} cannot be used now: ${a.stop}`.slice(0,500),x):{code,level:mode==='Normal'&&!a?.note?level:'Check',basis,reason:a?.note?`${reason} ${a.note}`:reason,evidence:0,reviewed:0,...x};};
 if(line.net<0){
  // A credit note follows its original invoice or waits. The supplier's usual code is never used for it.
  const hold=why=>none('Credit note held',`Credit note: ${why} Check the original invoice and choose the codes.`),original=up(line.original_invoice);
  if(!original)return hold('the export does not name the original invoice.');
  const k=line.pin+'|'+original,own=history.byInvoice.get(k)||[],codes=new Set(own.map(x=>x.code));
  if(!own.length)return hold(`the original invoice ${line.original_invoice} has no code in Nexus.`);
  if(own.some(x=>x.state==='Split')||codes.size!==1)return hold(`the original invoice ${line.original_invoice} is divided over more than one code.`);
  const total=own.reduce((n,x)=>n+x.amount,0),left=total-(history.credited.get(k)||0);
  if(net>left+0.99)return hold(`it is more than what is left of the original invoice ${line.original_invoice}.`);
  const reviewed=own.filter(x=>x.state==='Reviewed').length;
  return give([...codes][0],reviewed===own.length?'High':'Check','Original invoice',`Credit note: the code of the original invoice ${line.original_invoice}.`,{evidence:own.length,reviewed});
 }
 const list=(history.byPin.get(line.pin)||[]).filter(x=>x.at<=line.date&&x.at>=yearBefore(line.date)),c=count(list);
 if(!c)return none('New supplier',`New supplier for this client.${hint&&!allowed(hint,line)?.stop?` Other clients usually use ${hint} for this supplier. Not filled: check what was bought.`:''}`);
 const reviewed=list.filter(x=>x.reviewed&&x.code===c.code).length,x={evidence:c.total,reviewed};
 if(!agrees(c))return none('Conflicting history',`This supplier's ${plural(c.total)} use different codes.`,x);
 const why=c.n===c.total?`${plural(c.n)} from this supplier, all ${c.code}.`:`${c.n} of ${plural(c.total)} from this supplier use ${c.code}.`,check=(basis,more='')=>give(c.code,'Check',basis,why+more,x);
 if(net>UNUSUAL_TIMES*Math.max(...list.map(x=>x.amount))&&net>=history.large)return check('Unusual amount',' The amount is far above this supplier\'s usual size. Check whether it is an asset or covers several purposes.');
 if(!strong(c))return check(c.n===c.total?'Limited history':'Mixed history');
 const change=changedAt(line.date);if(change&&list.filter(x=>x.at>=change).length<STRONG_MIN)return check('Activity changed',' The client\'s business activities changed since then.');
 if(track.weak)return check('Client quality',' Past codes for this client often changed, so check it.');
 if(track.proven&&reviewed>=STRONG_MIN)return give(c.code,'High','Reviewed history',`${why} ${reviewed} of them reviewed.`,x);
 return give(c.code,'Strong','History not reviewed',`${why} Not reviewed yet: confirm once for this supplier.`,x);
}
const key=l=>JSON.stringify([l.pin,l.invoice,l.rate]);
// The returned file against the kept copy of the template. lines: the kept copy. rows: {ref,rate,pin,invoice,date,net,vat,original,routing,code}, money in cents.
// check(routing,code,line): {stop:reason} when the pair itself is wrong for this client, {note:reason} when the upload will keep the line waiting, or null.
export function compareReturn(ref,lines,rows,{check=()=>null}={}){
 const byNo=new Map(lines.map(l=>[l.line_no,l])),byKey=new Map(lines.map(l=>[key(l),l])),problems=[],notes=[],used=new Map();
 const name=r=>`${r.invoice||'(no invoice number)'} of ${r.pin||'(no PIN)'}`;
 for(const r of rows){
  const m=/^([0-9A-F]{10})-(\d+)$/.exec(r.ref||''),l=m&&m[1]===ref?byNo.get(Number(m[2])):byKey.get(key(r));
  if(!l){problems.push(`${name(r)}: this line is not in the template. Upload it separately.`);continue;}
  if(used.has(l.line_no)){problems.push(`${name(r)}: this line is in the file twice.`);continue;}
  used.set(l.line_no,r);
  const diff=[['supplier PIN','pin'],['invoice number','invoice'],['VAT category','rate'],['date','date'],['net amount','net'],['VAT','vat'],['original invoice','original']].filter(([,k])=>k==='vat'?Math.abs((r.vat??l.vat)-l.vat)>0:r[k]!==l[k]).map(([n])=>n);
  if(diff.length)problems.push(`${name(l)}: the ${diff.join(', ')} changed. Only the codes and the description may change.`);
  if(!r.routing!==!r.code)problems.push(`${name(l)}: give both the routing code and the T.B code, or leave both empty.`);
  else if(r.code){const a=check(r.routing,r.code,l);if(a?.stop)problems.push(`${name(l)}: ${r.routing} / ${r.code} cannot be used. ${a.stop} Choose another pair, or leave both cells empty to carry the line as an exception.`);else if(a?.note)notes.push(`${name(l)}: ${a.note}`);}
 }
 const out=lines.map(l=>{const r=used.get(l.line_no),kept=!!r?.code&&r.code===l.code;return {...l,routing:r?.routing||null,given:r?.code||null,outcome:!r?'Left out':!r.code?'Empty':kept?'Kept':l.code?'Changed':'Filled'};});
 const strongKept=out.filter(l=>l.outcome==='Kept'&&l.level==='Strong'),groups=new Map();
 for(const l of strongKept){const k=l.pin+'|'+l.code,g=groups.get(k)||{key:k,supplier:l.supplier,pin:l.pin,code:l.code,lines:0,net:0,reason:l.reason};g.lines++;g.net+=l.net;groups.set(k,g);}
 return {lines:out,problems,notes,suppliers:[...groups.values()].sort((a,b)=>b.net-a.net),check:out.filter(l=>l.outcome==='Kept'&&l.level==='Check'),counts:Object.fromEntries(['Kept','Changed','Filled','Empty','Left out'].map(o=>[o,out.filter(l=>l.outcome===o).length]))};
}
// The answers staff gave, line by line. null: something yellow is still not confirmed.
export function confirmReturn(review,suppliers,lines){
 const s=new Set(suppliers),n=new Set(lines.map(Number));
 if(review.suppliers.some(g=>!s.has(g.key))||review.check.some(l=>!n.has(l.line_no)))return null;
 return review.lines.map(l=>({line_no:l.line_no,routing:l.routing,code:l.given,outcome:l.outcome,confirmed:l.outcome==='Left out'?'None':l.outcome!=='Kept'?'File':l.level==='Check'?'Line':l.level==='Strong'?'Supplier':'File'}));
}
