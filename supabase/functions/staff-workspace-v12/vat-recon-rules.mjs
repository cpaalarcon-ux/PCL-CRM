// Post-filing VAT reconciliation, part 1 (27 Dec 2026): compares what was filed, what KRA shows later and what Nexus holds, and says what each difference needs.
// Pure rules: nothing here reads or writes the database, files a return or changes a register. Every result is a recommendation for a person to check.
// An invoice is the supplier or customer PIN, the invoice number and the VAT category together, the same key as the weekly eTIMS update: one invoice can hold a taxed and an untaxed line.
import {importEntry,importWithoutPin,purchaseReference} from './purchase-upload.mjs';
import {RATE_OF,SALES_SECTIONS,PURCHASE_SECTIONS,SECTION_OF_SALES} from './kra-csv-rules.mjs';
const clean=v=>String(v??'').trim(),up=v=>clean(v).toUpperCase(),PIN=/^[A-Z]\d{9}[A-Z]$/;
const cents=v=>Math.round(Number(v||0)*100),kes=c=>c/100;
const VAT_CATEGORIES=['16%','8%'];
// Rounding only. KRA and the register may round VAT per line, so a cent either way is the same figure.
const SAME=1;
export const LIMIT_KEY='KE_VAT_INPUT_LIMIT';
export const RULES=Object.freeze({
 S01:'Late sale: may already be declared',S02:'Sale missing from the filed return',S03:'Sale in the books or return, not at KRA',S04:'Sale at KRA, not in the books',S05:'Sale differs from the filed return',S06:'Credit note not on the filed return',S07:'Zero-rated or exempt sale missing from the return',
 P01:'Input VAT not yet claimed',P02:'Input VAT claimed more than once',P03:'Evidence missing',P04:'Wrong or invalid PIN',P05:'Input VAT restricted or shared use',P06:'Claim time limit',P07:'Purchase credit note',P08:'No input VAT to claim',P09:'Claim history incomplete'});
export const OUTCOMES=Object.freeze(['Amend the return','Reverse a claim','Refer to the Tax Lead','Check the evidence','Claim','On hold','Expired']);
export const BUCKETS=Object.freeze(['Passed','0 to 7 days','8 to 15 days','16 to 30 days','31 to 60 days','Over 60 days']);
export const lineKey=(l,category=l.vat_category)=>`${up(l.party_pin)}|${up(purchaseReference(l.invoice_no))}|${category}`;
export const looseKey=l=>`${up(l.party_pin)}|${up(purchaseReference(l.invoice_no))}`;

const iso=d=>d.toISOString().slice(0,10),utc=s=>new Date(s+'T00:00:00Z');
export const nextMonth=(m,n=1)=>{const d=utc(m+'-01');d.setUTCMonth(d.getUTCMonth()+n);return iso(d).slice(0,7);};
export const monthEnd=m=>{const d=utc(nextMonth(m)+'-01');d.setUTCDate(0);return iso(d);};
export const returnDue=m=>nextMonth(m)+'-20';
const daysBetween=(a,b)=>Math.round((utc(b)-utc(a))/864e5);
// The two dates are kept apart. The Act counts from the end of the tax period of the supply; the KRA guidance on the pre-filled return counts from the invoice date.
export function claimDates(date,rule){
 if(!date||!rule)return null;
 const limit=monthEnd(nextMonth(date.slice(0,7),Number(rule.limit_months))),m=nextMonth(date.slice(0,7),Number(rule.checkpoint_months)),last=monthEnd(m),day=m+'-'+date.slice(8,10);
 return {limit,checkpoint:day>last?last:day};
}
export function bucketOf(days){return days<0?BUCKETS[0]:days<=7?BUCKETS[1]:days<=15?BUCKETS[2]:days<=30?BUCKETS[3]:days<=60?BUCKETS[4]:BUCKETS[5];}

// One file: the same line twice counts once; the same invoice with different amounts is added up and marked.
// every: a filed return, where a line listed twice was also claimed twice, so each line counts.
function fold(lines,every=false){
 const m=new Map();
 for(const l of lines){const k=lineKey(l),x={...l,net:cents(l.net),vat:cents(l.vat),claimed:l.claimed==null?null:cents(l.claimed)},old=m.get(k);
  if(!old){m.set(k,{...x,key:k,parts:[`${x.net}|${x.vat}`]});continue;}
  if(old.parts.includes(`${x.net}|${x.vat}`)){old.repeated=true;if(!every)continue;}
  old.parts.push(`${x.net}|${x.vat}`);old.net+=x.net;old.vat+=x.vat;if(x.claimed!=null||old.claimed!=null)old.claimed=(old.claimed||0)+(x.claimed||0);old.several=true;}
 return m;
}
// files: every kept KRA file of one section and month, oldest first: {version,uploaded_on,lines}. A line missing from a later file stays listed, because a partial download does not prove a cancellation.
export function snapshotLines(files){
 const all=new Map(),at=new Map();
 files.forEach((f,i)=>{const now=fold(f.lines);
  for(const [k,l] of now){const old=all.get(k);all.set(k,{...l,first_seen:old?.first_seen||f.uploaded_on,first_version:old?.first_version||f.version,latest:i===files.length-1,changed_from:old&&(old.net!==l.net||old.vat!==l.vat)?{net:kes(old.net),vat:kes(old.vat)}:old?.changed_from||null});}
  // A later file without a part that came before says nothing about that part: its lines stay counted, and are marked.
  for(const [k,l] of all)if(now.has(k))at.set(k,i);else all.set(k,{...l,latest:false,carried:(at.get(k)===i-1||!!l.carried)&&!!l.part&&l.part!=='Other'&&!!f.parts&&!f.parts.includes('Other')&&!f.parts.includes(l.part)});});
 return [...all.values()];
}
// The return that counts for a month: the latest amendment. A return recorded with its invoice lines wins over the totals Nexus kept for the same return.
export function effectiveReturn(list){
 return [...list].sort((a,b)=>b.amendment_no-a.amendment_no||Number(b.source==='Recorded')-Number(a.source==='Recorded'))[0]||null;
}
// Every input VAT amount on an effective return, by invoice. byMonth: Map of month to effective return.
export function claimLedger(byMonth){
 const out=new Map();
 for(const [month,r] of byMonth)for(const [k,l] of fold(r.purchases||[],true)){
  if(!VAT_CATEGORIES.includes(l.vat_category))continue;
  const claimed=l.claimed!=null?l.claimed:Math.round(l.vat*Number(r.claim_percentage??100)/100);if(!claimed)continue;
  out.set(k,[...(out.get(k)||[]),{month,claimed,label:r.label,confirmed:r.confirmed}]);}
 return out;
}
const sumClaims=c=>c.reduce((n,x)=>n+x.claimed,0);

function finding(rule,l,x){
 return {key:l.key,amend_month:null,rule,title:RULES[rule],side:rule[0]==='S'?'Sales':'Purchases',id:`${rule}:${x.month}:${l.key}`,invoice:l.invoice_no||null,pin:l.party_pin||null,party:l.party_name||null,date:l.invoice_date||null,category:l.vat_category||null,
  net:l.net==null?null:kes(l.net),vat:l.vat==null?null:kes(l.vat),first_seen:l.first_seen||null,inferred:false,severity:'Medium',output_vat:0,available:0,at_risk:0,reversal:0,limit:null,checkpoint:null,days_left:null,target_month:null,note:null,...x};
}
const extra=l=>[l.changed_from?`KRA now shows other amounts than the earlier file (net ${l.changed_from.net.toFixed(2)}, VAT ${l.changed_from.vat.toFixed(2)}).`:'',l.carried?'The latest KRA download has no file for this group of sales, so this comes from the earlier file.':l.latest===false?'It is not in the latest KRA file. That alone does not prove it was cancelled.':'',l.several?'The file has several lines for this invoice, added together.':'',l.repeated?'The same line is in the file twice and is counted once.':''].filter(Boolean).join(' ')||null;

// Sales of one month. lines: snapshotLines of B, C, D1 and E. filed: the effective return or null. books: the approved sales register by category {category:{net,vat}} or null where there is none.
export function salesFindings({month,lines,filed,books=null,sectionsSeen=[]}){
 const out=[],loose=new Map(),matched={lines:0,late:0,keys:[]},add=(rule,l,x)=>out.push(finding(rule,l,{month,note:extra(l),...x}));
 const filedLines=filed?.sales?fold(filed.sales):null,byInvoice=new Map();
 if(filedLines)for(const l of filedLines.values())byInvoice.set(looseKey(l),[...(byInvoice.get(looseKey(l))||[]),l]);
 const used=new Set(),inferred=!!filed&&!filed.confirmed;
 if(filed)for(const l of lines){
  const zero=!VAT_CATEGORIES.includes(l.vat_category),credit=l.document_type==='Credit note'||l.net<0,late=l.first_seen>filed.filed_on,f=filedLines?.get(l.key);
  if(f){used.add(f.key);const dn=l.net-f.net,dv=l.vat-f.vat;
   if(Math.abs(dn)<=SAME&&Math.abs(dv)<=SAME){
    if(f.repeated&&!l.repeated){add('S05',l,{inferred,outcome:'Check the evidence',filed_net:kes(f.net),filed_vat:kes(f.vat),action:'The return lists this sale twice and KRA shows it once. Check whether it was declared twice.'});continue;}
    matched.lines++;if(late)matched.late++;if(filed.confirmed)matched.keys.push({key:l.key,month:null});continue;}
   add('S05',l,{inferred,outcome:dv>SAME||dn>SAME?'Amend the return':'Check the evidence',severity:dv>SAME?'High':'Medium',output_vat:kes(Math.max(0,dv)),filed_net:kes(f.net),filed_vat:kes(f.vat),
    action:dv>SAME||dn>SAME?'KRA shows more than the return. Check the invoice, then prepare an amended return for this month.':'KRA shows less than the return. Check the invoice before any correction: KRA normally refuses a lower pre-filled sale.'});continue;}
  const other=(byInvoice.get(looseKey(l))||[]).find(x=>!lines.some(y=>y.key===x.key));
  if(other){used.add(other.key);const dv=l.vat-other.vat;add('S05',l,{inferred,outcome:'Check the evidence',severity:dv>SAME?'High':'Medium',output_vat:kes(Math.max(0,dv)),filed_net:kes(other.net),filed_vat:kes(other.vat),filed_category:other.vat_category,action:`The return has this invoice as ${other.vat_category}, KRA has it as ${l.vat_category}. Confirm the right category, then decide on an amended return.`});continue;}
  // Sales without a customer PIN go on the return as one lump sum, so they are compared as one total below and never one by one.
  if(l.no_pin){if(filedLines&&(l.latest||l.carried))loose.set(l.vat_category,[...(loose.get(l.vat_category)||[]),l]);continue;}
  if(credit){
   if(!filedLines&&!late)continue;
   add('S06',l,{inferred:inferred||!filedLines,outcome:'Check the evidence',action:`Check the credit note, its original invoice${l.original_invoice?` ${l.original_invoice}`:' (not named in the file)'} and its issue date. If it is valid and was missed, it belongs to the return of the month it was issued.`});continue;}
  const lump=filed.sections?.[SECTION_OF_SALES[l.vat_category]],section=SECTION_OF_SALES[l.vat_category];
  // What is left of the filed total once the sales KRA already showed at filing are taken off, where the return has no invoice lines.
  const rest=k=>kes(Math.max(0,cents(lump?.[k])-lines.filter(y=>y.vat_category===l.vat_category&&y.first_seen<=filed.filed_on).reduce((n,y)=>n+y[k],0)));
  if(!filedLines){
   // Only category totals are known. A line KRA already showed at filing is covered by the category check below.
   if(late)add('S01',l,{lump:{section,net:rest('net'),vat:rest('vat')},inferred:true,outcome:'Check the evidence',severity:zero?'Low':'Medium',action:'KRA showed this sale after the return was filed, and Nexus has only the totals of that return. Check whether the sale was in the filed total. If it was not, amend this month.'});
   continue;}
  if(lump&&Math.abs(cents(lump.lump_net))>SAME){add('S01',l,{lump:{section,net:kes(cents(lump.lump_net)),vat:kes(cents(lump.lump_vat))},inferred,outcome:'Check the evidence',severity:zero?'Low':'Medium',action:'This sale is not a line on the return, but the return has a lump sum in this category. Find the paper that shows whether it is in the lump sum. If it is not, amend this month.'});continue;}
  add(zero?'S07':'S02',l,{inferred,outcome:'Amend the return',severity:zero?'Medium':'High',output_vat:kes(l.vat),action:zero?'No VAT is due on this line, but the return left it out. Confirm the category and review an amended return for this month.':'Prepare an amended return for this month. Do not add the sale to the current month.'});
 }
 if(filedLines)for(const f of filedLines.values()){
  const section=SECTION_OF_SALES[f.vat_category];if(used.has(f.key)||!sectionsSeen.includes(section))continue;
  out.push(finding('S03',f,{month,inferred,outcome:'Check the evidence',severity:'Low',action:'The return declared this invoice but the KRA files do not show it. The declaration stands. Follow up the transmission with the client.'}));}
 for(const category of ['16%','8%','0%','Exempt']){
  const section=SECTION_OF_SALES[category],b=books?{net:cents(books[category]?.net),vat:cents(books[category]?.vat)}:null,here=lines.filter(l=>l.vat_category===category&&(l.latest||l.carried)),k={net:here.reduce((n,l)=>n+l.net,0),vat:here.reduce((n,l)=>n+l.vat,0)};
  const total={key:'total:'+category,vat_category:category,party_name:'Category total'};
  const row=(rule,x)=>out.push(finding(rule,{...total,key:`total:${x.basis}:${category}`,net:x.net,vat:x.vat},{month,...x,net:kes(x.net),vat:kes(x.vat)}));
  const walkIn=loose.get(category);
  if(walkIn){const s=filed.sections?.[section]||{},n=walkIn.reduce((t,l)=>t+l.net,0)-cents(s.lump_net),v=walkIn.reduce((t,l)=>t+l.vat,0)-cents(s.lump_vat);
   if(Math.abs(n)<=100){matched.lines+=walkIn.length;matched.late+=walkIn.filter(l=>l.first_seen>filed.filed_on).length;}
   else row(n>0?'S02':'S03',{basis:'nopin',net:Math.abs(n),vat:Math.abs(v),inferred:true,outcome:'Check the evidence',severity:n>0&&v>100?'High':'Medium',total:true,action:n>0?`KRA lists ${walkIn.length} sales without a customer PIN, and together they are more than the lump sum on the return by this amount. Check which sales were left out of the lump sum.`:'The lump sum on the return is more than the sales without a customer PIN at KRA by this amount. The declaration stands. Follow up the transmission with the client.'});}
  if(filed?.sections?.[section]!=null||filed&&b){const s=filed.sections?.[section]||{net:0,vat:0},fn=cents(s.net),fv=cents(s.vat);
   if(b&&b.net-fn>SAME)row('S02',{basis:'books',net:b.net-fn,vat:b.vat-fv,inferred:true,outcome:'Check the evidence',severity:b.vat-fv>100?'High':'Medium',total:true,action:`The approved sales register is higher than the filed return by this amount. Find the sales that were left out. They may be the same invoices listed one by one.`});
   if(!filedLines&&sectionsSeen.includes(section)&&k.net-fn>SAME)row('S02',{basis:'kra',net:k.net-fn,vat:k.vat-fv,inferred:true,outcome:'Check the evidence',severity:k.vat-fv>100?'High':'Medium',total:true,action:'KRA shows more sales than the filed total. Record the filed return with its invoice lines to see which sales were left out.'});}
  if(b&&sectionsSeen.includes(section)){const d=k.net-b.net,dv=k.vat-b.vat;
   if(Math.abs(d)>SAME)row(d>0?'S04':'S03',{basis:'register',net:Math.abs(d),vat:Math.abs(dv),inferred:false,outcome:'Check the evidence',severity:'Medium',total:true,action:d>0?'KRA shows more sales than the approved register. Check who made the sale, duplicates, the category and the date. Nothing is posted from here.':'The approved register is higher than KRA. All sales are still declared. Follow up the transmission separately.'});}
 }
 return {findings:out,matched};
}

// Purchases of one month. claims: claimLedger over every known return. books: Map of 'PIN|INVOICE' to recorded purchase lines {vat_category,decision,deductible_percentage}.
// history: {gaps:[months without a return on record],next:first month not yet filed}. rule: the approved claim limit for a date, or null.
export function purchaseFindings({month,lines,claims,books,historyFor,ruleFor,today,clientPin='',sectionsSeen=[],recorded=[]}){
 const out=[],matched={lines:0,late:0,keys:[]},none={lines:0};
 const notes=new Map();for(const l of lines)if((l.document_type==='Credit note'||l.net<0)&&l.original_invoice&&!claims.has(l.key)){const k=`${up(l.party_pin)}|${up(purchaseReference(l.original_invoice))}|${l.vat_category}`;notes.set(k,(notes.get(k)||0)+Math.abs(l.vat));}
 // An import from a supplier without a KRA PIN is known by its customs entry number: KRA may list it under another invoice number than the register.
 const byEntry=new Map();for(const list of books.values())for(const r of list)if(importEntry(r))byEntry.set(importEntry(r),[...(byEntry.get(importEntry(r))||[]),r]);
 const entries=new Set(lines.filter(importWithoutPin).map(importEntry));
 const seen=new Set(),listed=new Set(lines.map(l=>l.key)),byNumber=new Map();
 for(const [k,list] of claims){const [pin,number,category]=k.split('|');byNumber.set(number,[...(byNumber.get(number)||[]),{k,pin,category,list}]);}
 // A claim of the same invoice number under another VAT category, or without a valid PIN, may be this invoice. It is never offered as a second claim.
 const similar=l=>(byNumber.get(up(purchaseReference(l.invoice_no)))||[]).filter(c=>c.k!==l.key&&!listed.has(c.k)&&(c.pin===up(l.party_pin)||!PIN.test(c.pin)));
 for(const l of lines){
  seen.add(looseKey(l));
  const add=(rule,x)=>out.push(finding(rule,l,{month,note:extra(l),...x}));
  if(!VAT_CATEGORIES.includes(l.vat_category)){none.lines++;continue;}
  const past=claims.get(l.key)||[],claimed=sumClaims(past),where=past.map(c=>`${c.month} (${kes(c.claimed).toFixed(2)})`).join(', '),unsure=past.some(c=>!c.confirmed),settle=()=>{if(!unsure)matched.keys.push({key:l.key,month:past.at(-1)?.month||null});};
  if(l.document_type==='Credit note'||l.net<0){
   if(past.length){matched.lines++;settle();continue;}
   const orig=l.original_invoice?claims.get(`${up(l.party_pin)}|${up(purchaseReference(l.original_invoice))}|${l.vat_category}`)||[]:[],was=sumClaims(orig),back=Math.min(Math.abs(l.vat),Math.max(0,was));
   add('P07',{outcome:was>0?'Reverse a claim':'Check the evidence',severity:was>0?'High':'Medium',inferred:orig.some(c=>!c.confirmed),reversal:kes(back),action:was>0?`The original invoice ${l.original_invoice} was claimed in ${orig.map(c=>c.month).join(', ')}. Reduce input VAT in the return of the month the credit note was received.`:`No claim of the original invoice${l.original_invoice?` ${l.original_invoice}`:''} is on record. KRA still expects the credit note on the return. ${l.original_invoice?'It is already taken off the amount left to claim.':'Find the original invoice.'}`});continue;}
  if(claimed>l.vat+SAME){add('P02',{amend_month:past.at(-1).month,outcome:l.repeated?'Check the evidence':'Reverse a claim',severity:'High',inferred:unsure||!!l.repeated,reversal:kes(claimed-l.vat),action:`Claimed in ${where}, which is more than the VAT on the invoice. Review an amended return for the extra amount.`});continue;}
  if(claimed>0&&claimed>=l.vat-SAME){matched.lines++;settle();continue;}
  const foreign=importWithoutPin(l);
  if(!PIN.test(up(l.party_pin))&&!foreign||clientPin&&up(l.party_pin)===up(clientPin)){add('P04',{outcome:'On hold',at_risk:kes(l.vat-claimed),action:'The supplier PIN is missing, not valid or is the client\'s own PIN. Ask the supplier for a credit note and a correct invoice. Do not claim it.'});continue;}
  const dates=claimDates(l.invoice_date,ruleFor(l.invoice_date)),days=dates?daysBetween(today,dates.checkpoint):null,timing=dates?{limit:dates.limit,checkpoint:dates.checkpoint,days_left:days}:{};
  const record=books.get(looseKey(l))||(foreign?byEntry.get(importEntry(l)):null)||[],mine=record.find(r=>r.vat_category===l.vat_category)||record[0];
  const excluded=mine?.decision==='Excluded',share=mine?.decision==='Eligible'?Number(mine.deductible_percentage??100):100;
  const eligible=Math.round((l.vat-(notes.get(l.key)||0))*share/100),left=Math.max(0,eligible-claimed),part=claimed>0?` ${kes(claimed).toFixed(2)} was already claimed in ${where}.`:'';
  if(excluded||mine?.decision==='Eligible'&&share===0){add('P05',{outcome:'On hold',severity:'Low',...timing,action:'The reviewer excluded this purchase from input VAT. No claim. Keep the invoice.'});continue;}
  if(left<=SAME){matched.lines++;settle();continue;}
  if(dates&&today>dates.limit){add('P06',{outcome:'Expired',severity:'High',at_risk:kes(left),...timing,action:`The ordinary limit passed on ${dates.limit}. No routine claim. Keep the invoice; the Tax Lead decides whether anything else is possible. Never change the invoice date.${part}`});continue;}
  if(!mine){add('P03',{outcome:'On hold',at_risk:kes(left),...timing,action:`${foreign?'KRA shows this import but Nexus does not. Get the customs entry, the proof that the VAT was paid and the supplier invoice, confirm that it is this client\'s business purchase, then record it.':'KRA shows this invoice but Nexus does not. Get the supplier invoice and confirm that it is this client\'s business purchase, then record it.'}${part}`});continue;}
  if(mine.decision!=='Eligible'){add('P03',{outcome:'On hold',at_risk:kes(left),...timing,action:`The purchase is recorded but its VAT is not yet reviewed as eligible.${part}`});continue;}
  const like=claimed>0?[]:similar(l);
  if(like.length){add('P02',{outcome:'Check the evidence',severity:'High',inferred:true,at_risk:kes(left),...timing,action:`The same invoice number was claimed in ${like.flatMap(c=>c.list.map(x=>`${x.month} as ${c.category}${PIN.test(c.pin)?'':' without a valid PIN'}`)).join(', ')}. Check whether it is this invoice before anything is claimed.`});continue;}
  const history=historyFor(l.invoice_date.slice(0,7));
  if(history.gaps.length){add('P09',{outcome:'On hold',at_risk:kes(left),...timing,action:`Nexus has no filed return on record for ${history.gaps.join(', ')}, so an earlier claim cannot be ruled out. Record ${history.gaps.length===1?'that return':'those returns'} first.${part}`});continue;}
  if(!dates){add('P06',{outcome:'On hold',at_risk:kes(left),action:`The claim time limit for this date is not approved yet. A Partner or Tax Lead approves the rule ${LIMIT_KEY} under Accounting & Tax Rules.${part}`});continue;}
  const planned=[returnDue(history.next),today].sort().at(-1),shared=share<100?` ${share}% is deductible; ${kes(l.vat-Math.round(l.vat*share/100)).toFixed(2)} is not.`:'';
  if(planned>dates.limit||planned>dates.checkpoint){add('P06',{outcome:'Refer to the Tax Lead',severity:'High',at_risk:kes(left),target_month:history.next,...timing,inferred:unsure,
    action:`The next open return is ${history.next}, planned for ${planned}. That is after ${planned>dates.limit?`the ordinary limit of ${dates.limit}`:`KRA's six months from the invoice date (${dates.checkpoint}), though before the ordinary limit of ${dates.limit}`}. The Tax Lead checks the law and what iTax accepts before anything is claimed.${shared}${part}`});continue;}
  const unconfirmed=unsure||history.unconfirmed;
  add(share<100?'P05':'P01',{outcome:unconfirmed?'Check the evidence':'Claim',severity:days<=15?'High':days<=60?'Medium':'Low',inferred:unconfirmed,available:unconfirmed?0:kes(left),at_risk:unconfirmed?kes(left):0,target_month:history.next,...timing,
   action:`${unconfirmed?'A return behind this result is not confirmed yet. Confirm it, then claim':'Claim'} in the ${history.next} return, once.${shared}${part}`});
 }
 for(const r of recorded){
  if(seen.has(looseKey(r))||importWithoutPin(r)&&entries.has(importEntry(r))||!VAT_CATEGORIES.includes(r.vat_category)||!sectionsSeen.includes(r.vat_category==='16%'?'F':'G')||cents(r.vat)<=0)continue;
  const l={...r,key:lineKey(r),net:cents(r.net),vat:cents(r.vat)},past=claims.get(l.key)||[],was=sumClaims(past);
  out.push(finding('P03',l,{month,outcome:was>0?'Check the evidence':'On hold',severity:was>0?'High':'Medium',at_risk:kes(l.vat),action:was>0?`Claimed in ${past.map(c=>c.month).join(', ')}, but the KRA files do not show the invoice. Get proof that it was sent to KRA.`:importWithoutPin(r)?'In Nexus but not in the KRA files. Check the customs entry number against the customs documents and the proof that the VAT was paid before it is claimed.':'In Nexus but not in the KRA files. Ask the supplier to send it to KRA before it is claimed.'}));}
 return {findings:out,matched,none};
}
// Claims of the same invoice in more than one month where no KRA file covers the invoice, so the total cannot be compared with the invoice itself.
export function repeatedClaims(claims,known,details){
 const out=[];for(const [k,list] of claims){if(known.has(k))continue;const l=details.get(k);if(!l)continue;const total=sumClaims(list);if(total<=l.vat+SAME||l.vat<=0)continue;
  out.push(finding('P02',l,{month:list[0].month,amend_month:list.at(-1).month,outcome:list.length>1?'Reverse a claim':'Check the evidence',severity:'High',inferred:list.some(c=>!c.confirmed),reversal:kes(total-l.vat),action:`Claimed in ${list.map(c=>`${c.month} (${kes(c.claimed).toFixed(2)})`).join(', ')}. Review an amended return for the extra amount.`}));}
 return out;
}
export const filedDetails=byMonth=>{const m=new Map();for(const r of byMonth.values())for(const [k,l] of fold(r.purchases||[]))if(!m.has(k)||Math.abs(l.vat)>Math.abs(m.get(k).vat))m.set(k,l);return m;};
// Months between the invoice and today whose return is due but not on record, and the first month after the last filed return.
export function claimHistory(byMonth,from,today){
 const gaps=[];let unconfirmed=false,next=from;
 const filed=[...byMonth.keys()].sort(),last=filed.at(-1);if(last&&last>=from)next=nextMonth(last);
 for(let m=from;monthEnd(m)<today;m=nextMonth(m)){const r=byMonth.get(m);if(!r){if(returnDue(m)<today||m<next)gaps.push(m);}else if(!r.confirmed)unconfirmed=true;}
 return {gaps,next,unconfirmed};
}
export function totals(findings){
 const sum=k=>findings.filter(f=>!f.total).reduce((n,f)=>n+cents(f[k]),0)/100,count=o=>findings.filter(f=>f.outcome===o).length;
 const buckets=Object.fromEntries(BUCKETS.map(b=>[b,{lines:0,vat:0}]));
 for(const f of findings)if(f.days_left!=null&&(f.available||f.at_risk)&&f.outcome!=='Expired'){const b=buckets[bucketOf(f.days_left)];b.lines++;b.vat=(cents(b.vat)+cents(f.available)+cents(f.at_risk))/100;}
 return {output_vat:sum('output_vat'),available:sum('available'),at_risk:sum('at_risk'),reversal:sum('reversal'),expired:findings.filter(f=>f.outcome==='Expired').reduce((n,f)=>n+cents(f.at_risk),0)/100,outcomes:Object.fromEntries(OUTCOMES.map(o=>[o,count(o)])),buckets};
}
const RANK={High:0,Medium:1,Low:2};
export const sortFindings=list=>[...list].sort((a,b)=>RANK[a.severity]-RANK[b.severity]||(a.days_left??9999)-(b.days_left??9999)||String(a.id).localeCompare(String(b.id)));

// A filed return as staff record it: the section files that went into it, the lump sums typed on iTax and the two VAT totals on the KRA acknowledgment.
// parsed: {section:{lines}} from parseKraCsv. The parts must add up to the acknowledgment, or the record is refused.
export function buildReturn({parsed,lumps={},output_vat,input_vat,claim_percentage=100}){
 const issues=[],sections={},T=100,total=side=>side.reduce((n,s)=>n+cents(sections[s]?.vat),0);
 for(const s of [...SALES_SECTIONS,...PURCHASE_SECTIONS]){
  const lines=parsed[s]?.lines||[],lump=lumps[s]||{},ln=cents(lump.net),lv=cents(lump.vat),rate=RATE_OF[s]==='16%'?16:RATE_OF[s]==='8%'?8:0;
  if(!lines.length&&!ln&&!lv)continue;
  if(PURCHASE_SECTIONS.includes(s)&&(ln||lv))issues.push(`Section ${s}: purchases are claimed invoice by invoice, so a lump sum is not accepted.`);
  if(Math.abs(lv-ln*rate/100)>T)issues.push(`Section ${s}: the lump sum VAT is not ${RATE_OF[s]} of its net amount.`);
  sections[s]={lines:lines.length,net:kes(lines.reduce((n,l)=>n+cents(l.net),0)+ln),vat:kes(lines.reduce((n,l)=>n+cents(l.vat),0)+lv),lump_net:kes(ln),lump_vat:kes(lv)};}
 const out=total(SALES_SECTIONS),inp=Math.round(total(PURCHASE_SECTIONS)*Number(claim_percentage)/100);
 if(Math.abs(out-cents(output_vat))>T)issues.push(`Output VAT does not agree: the files and lump sums come to ${kes(out).toFixed(2)}, the acknowledgment says ${kes(cents(output_vat)).toFixed(2)}.`);
 if(Math.abs(inp-cents(input_vat))>T)issues.push(`Input VAT does not agree: the files come to ${kes(inp).toFixed(2)}, the acknowledgment says ${kes(cents(input_vat)).toFixed(2)}.`);
 return {sections,issues};
}
const cell=v=>{let s=v==null?'':String(v);if(typeof v!=='number'&&/^[=+\-@\t\r]/.test(s))s="'"+s;return /[",\n\r]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;};
export function findingsCsv(client,findings){
 const head=['Client','Client PIN','Original period','Rule','Finding','Type','Invoice','Invoice date','PIN','Name','VAT category','Net KES','VAT KES','Filed net KES','Filed VAT KES','First seen in a KRA file','Extra output VAT KES','Proposed claim KES (not filed)','VAT on hold or at risk KES','Proposed reversal KES','Claim in return','KRA six months from invoice','Ordinary legal limit','Outcome','Urgency','Certainty','What to do','Note','Case status','Case owner','Reserved for a claim KES (not filed)'];
 return [head,...findings.map(f=>[client.company_name,client.kra_pin,f.month,f.rule,f.title,f.side,f.invoice,f.date,f.pin,f.party,f.category,f.net,f.vat,f.filed_net,f.filed_vat,f.first_seen,f.output_vat,f.available,f.at_risk,f.reversal,f.target_month,f.checkpoint,f.limit,f.outcome,f.severity,f.inferred?'Inferred':'From a confirmed return or record',f.action,f.note,f.case?.status,f.case?.owner,f.reserved])].map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n';
}
