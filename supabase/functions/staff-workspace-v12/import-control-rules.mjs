// Import control (31 Dec 2026): pure rules for the import register, the comparison of a source file with Nexus, saves that cover several VAT months, and the standard change of a stock code.
// Nothing here posts, approves VAT or changes a source amount.
import {purchaseMonthOf} from './purchase-upload.mjs';
const cents=v=>v==null||v===''||!Number.isFinite(Number(v))?null:Math.round(Number(v)*100);
const day=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const n=v=>Math.max(0,Math.trunc(Number(v)||0));

// 1. Stock codes. The same goods have one account under Periodic stock (a purchase account) and one under Perpetual stock (an inventory account).
// Only these two pairs mean the same thing. Freight, duty, goods in transit and stock adjustments are never translated.
export const STOCK_PAIRS=Object.freeze([['50000','10190'],['50010','10200']]);
export function stockTranslation(code,method){
 const pair=STOCK_PAIRS.find(x=>x.includes(String(code)));if(!pair)return null;
 const to=method==='Perpetual'?pair[1]:method==='Periodic'?pair[0]:null;
 return to&&to!==String(code)?to:null;
}
// A change between a purchase account and an inventory account is a change of stock code: it is used only when a Partner has approved it for the client (1 Jan 2027).
// Which of the two inventory or two purchase accounts a single line belongs to stays a correction of that line, with a reason.
export const stockCodeChanges=(from,to)=>{const side=c=>STOCK_PAIRS.findIndex(x=>x.includes(String(c)))<0?-1:STOCK_PAIRS.find(x=>x.includes(String(c))).indexOf(String(c));return side(from)>=0&&side(to)>=0&&side(from)!==side(to);};
// The approved mapping that lets a line with this file code use an account of the other stock method on its invoice date, or null. Kept equal to erp_private.stock_code_guard.
export function stockChangeApproval(maps,{routing_code,tb_code,to,date}){
 const rc=String(routing_code??'').trim().toUpperCase(),tb=String(tb_code??'').trim(),at=String(date||'').slice(0,10),d=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
 const fits=(maps||[]).filter(m=>m.status==='Active'&&stockCodeChanges(tb,m.erp_account_code)&&(m.item_code?String(m.item_code)===tb:String(m.routing_code).toUpperCase()===rc)&&d(m.effective_from)<=at&&(!m.effective_to||d(m.effective_to)>=at));
 return fits.find(m=>String(m.erp_account_code)===String(to))||fits[0]||null;
}

// 2. One save for several VAT months: each line keeps the client VAT month it was imported for.
export const mappingMonth=row=>day(row?.normalized?.return_month)||day(row?.period_start)||day(row?.normalized?.date);
export function byMonth(rows){
 const out=new Map();
 for(const r of rows||[]){const m=mappingMonth(r),g=out.get(m)||{period:m,rows:[],net:0,vat:0};g.rows.push(r);g.net+=cents(r.normalized?.amount)||0;g.vat+=cents(r.normalized?.vat)||0;out.set(m,g);}
 return [...out.values()].sort((a,b)=>a.period.localeCompare(b.period)).map(g=>({...g,net:g.net/100,vat:g.vat/100}));
}

// 3. The import register: one state for each worksheet of each source file, with what to do next.
// counts: source_count, new_count, duplicate_count, rejected_count as recorded at import; active, pending and refused_open (refused and not in Nexus since) as they are now.
export const REGISTER_STATES=Object.freeze(['Not imported','No lines in use','Counts differ','Lines refused','Waiting for details','Complete','Removed']);
export function registerState(x){
 if(x.document_archived||x.batch_id&&x.batch_archived)return {state:'Removed',next:'Kept for the record. Its lines are not used.'};
 if(!x.batch_id)return {state:'Not imported',next:'The file is stored, but none of its lines were imported. Open it and import it, or remove it with a reason.'};
 const source=n(x.source_count),accepted=n(x.new_count),duplicate=n(x.duplicate_count),refused=n(x.rejected_count),active=n(x.active),pending=n(x.pending),open=n(x.refused_open);
 if(source!==accepted+duplicate+refused||active!==accepted)return {state:'Counts differ',next:'The lines read, imported and refused do not add up. Compare the file with Nexus.'};
 if(!active&&source&&duplicate<source&&(open||pending))return {state:'No lines in use',next:pending?'Every line waits for details. Complete them in the file and upload it again.':'No line of this sheet was accepted. Read the reasons, correct the file and upload it again.'};
 if(open)return {state:'Lines refused',next:`${open} line${open===1?' was':'s were'} refused. Read the reasons, correct the file and upload it again.`};
 if(pending)return {state:'Waiting for details',next:`${pending} credit note${pending===1?' waits':'s wait'} for the original invoice.`};
 return {state:'Complete',next:duplicate&&duplicate===source?'Every line was already in Nexus from an earlier file.':''};
}
// A month with no source is never read as a month with nothing to report.
export function monthSummary(rows,months){
 return months.map(m=>{
  const mine=(rows||[]).filter(r=>purchaseMonthOf(r.period_start)===m&&r.state!=='Removed'&&r.dataset==='Purchases'),sum=k=>Math.round(mine.reduce((s,r)=>s+Number(r[k]||0),0)*100)/100;
  return {month:m,sources:mine.length,lines:sum('active'),net:sum('net'),vat:sum('vat'),no_vat:sum('no_vat'),stock:sum('stock_net'),expense:sum('expense_net'),asset:sum('asset_net'),unmapped:sum('unmapped_net'),unmapped_lines:sum('unmapped'),attention:mine.filter(r=>r.state!=='Complete').length,state:!mine.length?'No source':mine.some(r=>r.state!=='Complete')?'Check':'In'};
 });
}

// 4. A source sheet against Nexus, line by line. file: [{row,invoice,party,date,net,vat}] as read from the stored file (vat null when the file gives none).
// Every line of the file ends in exactly one group, so the groups always add up to the file.
const noIdentity=f=>!String(f.invoice||'').trim()&&!String(f.pin||'').trim()&&!String(f.party||'').trim()&&!f.date;
export function compareSource({file,active,refused,elsewhere}){
 const here=new Map((active||[]).map(r=>[Number(r.source_row),r])),no=new Map((refused||[]).map(r=>[Number(r.source_row),r])),other=new Map((elsewhere||[]).map(r=>[Number(r.source_row),r]));
 const names=['imported','different','waiting','refused','earlier','missing'],groups=Object.fromEntries(names.map(k=>[k,{lines:0,net:0}])),lines=[],total={lines:0,net:0,vat:0,vat_missing:0,unreadable:0},aside={lines:0,net:0,rows:[]};
 for(const f of file||[]){
  // A line with an amount but no supplier, number or date is a total or an empty line of the sheet, not a purchase. It is counted apart, so that a total is never added to its own lines.
  if(!here.has(Number(f.row))&&noIdentity(f)){aside.lines++;aside.net+=cents(f.net)||0;if(aside.rows.length<50)aside.rows.push(Number(f.row));continue;}
  const net=cents(f.net),vat=cents(f.vat);total.lines++;if(net==null)total.unreadable++;else total.net+=net;if(vat==null)total.vat_missing++;else total.vat+=vat;
  const a=here.get(Number(f.row)),r=no.get(Number(f.row)),o=other.get(Number(f.row));let group,reason='';
  if(a){const same=cents(a.net)===net&&(vat==null||cents(a.vat)===vat);group=same?'imported':'different';if(!same)reason='The amount in Nexus is not the amount in the file.';}
  else if(r){group=r.pending?'waiting':'refused';reason=r.reason||'';}
  else if(o){group='earlier';reason=o.reason||'Already in Nexus from another file.';}
  else{group='missing';reason='This line is not in Nexus and no reason was recorded.';}
  groups[group].lines++;groups[group].net+=net||0;
  if(group!=='imported')lines.push({row:Number(f.row),group,invoice:f.invoice||'',party:f.party||'',date:f.date||null,net:net==null?null:net/100,nexus_net:a?Number(a.net):o?.net==null?null:Number(o.net),reason});
  here.delete(Number(f.row));
 }
 const extra=[...here.values()];
 for(const k of names)groups[k].net/=100;
 aside.net/=100;
 const agrees=!groups.different.lines&&!groups.missing.lines&&!extra.length&&!total.unreadable;
 return {total:{...total,net:total.net/100,vat:total.vat/100},groups,extra:{lines:extra.length,net:extra.reduce((s,r)=>s+(cents(r.net)||0),0)/100},aside,agrees,complete:agrees&&!groups.waiting.lines&&!groups.refused.lines,lines:lines.slice(0,300),more:Math.max(0,lines.length-300)};
}
