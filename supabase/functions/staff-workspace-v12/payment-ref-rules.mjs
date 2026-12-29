// Bulk mapping of previous-system payment references: the checks on an upload and the wording of a client message. Pure rules, no database.
// The file only points at payments already on record. Client, firm, date and amount in the file are compared with the record and never saved.
export const REF_SHEET='Payment references',MAX_REF_ROWS=5000;
export const REF_COLUMNS=[['odoo_reference','Odoo reference'],['client_name','Client name'],['firm','Firm'],['payment_date','Payment date'],['amount','Amount'],['invoices_paid','Invoices paid'],['payment_reference','Payment reference'],['reason_if_repeated','Reason if repeated'],['note','Note']];
const sp=s=>String(s??'').normalize('NFKC').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
// The same bank or M-Pesa code typed with spaces or in small letters is still the same code.
export const codeKey=s=>String(s??'').normalize('NFKC').toUpperCase().replace(/\s/g,'');
const same=(a,b)=>sp(a).toUpperCase()===sp(b).toUpperCase();
const iso=v=>v instanceof Date?v.toISOString().slice(0,10):/^\d{4}-\d{2}-\d{2}/.test(sp(v))?sp(v).slice(0,10):sp(v);
const kes=n=>Number(n).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
export const seriesOf=p=>`HPR/${p.firm_code||'GEN'}/${String(p.doc_date).slice(0,4)}`;

// rows: [{row,values}]. payments: every previous-system payment the person can open. used: Map(codeKey -> where that code already is).
export function checkPaymentRefs(rows,{payments,used=new Map()}){
 const errors=[],notices=[],clean=[],already=[],err=(row,column,message)=>errors.push({row,column,message});
 if(!rows.length)return {errors:[{row:0,column:'',message:'The sheet has no lines.'}],notices,clean,already};
 if(rows.length>MAX_REF_ROWS)return {errors:[{row:0,column:'',message:`Load at most ${MAX_REF_ROWS} lines in one file.`}],notices,clean,already};
 const by=new Map();for(const p of payments){const k=codeKey(p.reference);by.set(k,[...(by.get(k)||[]),p]);}
 const seen=new Map(),codes=new Map();
 for(const {row,values:v} of rows){
  const k=codeKey(v.odoo_reference),found=by.get(k)||[],before=errors.length;
  if(!k){err(row,'Odoo reference','Give the Odoo payment reference.');continue;}
  if(seen.has(k)){err(row,'Odoo reference',`${sp(v.odoo_reference)} is also on line ${seen.get(k)}.`);continue;}
  seen.set(k,row);
  if(found.length!==1){err(row,'Odoo reference',found.length?`More than one payment has the reference ${sp(v.odoo_reference)}.`:`${sp(v.odoo_reference)} is not a previous-system payment you can open.`);continue;}
  const p=found[0],code=sp(v.payment_reference),why=sp(v.reason_if_repeated),note=sp(v.note);
  if(p.nexus_reference){already.push({row,reference:p.reference,nexus_reference:p.nexus_reference,differs:!!code&&codeKey(code)!==codeKey(p.payment_reference)});continue;}
  const differs=(column,file,held)=>err(row,column,`The file says ${file}, but Nexus holds ${held}. Numbering never changes a payment, so correct the file.`);
  if(sp(v.client_name)&&!same(v.client_name,p.company_name))differs('Client name',sp(v.client_name),p.company_name);
  if(sp(v.firm)&&!same(v.firm,p.firm_code||''))differs('Firm',sp(v.firm),p.firm_code||'no firm');
  if(iso(v.payment_date)&&iso(v.payment_date)!==p.doc_date)differs('Payment date',iso(v.payment_date),p.doc_date);
  if(sp(v.amount)){const n=Number(sp(v.amount).replace(/,/g,''));if(!Number.isFinite(n)||Math.abs(n-Number(p.total_amount))>0.004)differs('Amount',sp(v.amount),kes(p.total_amount));}
  if(code&&(code.length<3||code.length>100))err(row,'Payment reference','Use 3 to 100 characters.');
  if(why&&(why.length<10||why.length>500))err(row,'Reason if repeated','Give the reason in 10 to 500 characters.');
  if(note.length>500)err(row,'Note','Use at most 500 characters.');
  if(code){
   const c=codeKey(code),where=codes.has(c)?`line ${codes.get(c)}`:used.get(c);
   if(where&&!why)err(row,'Payment reference',`${code} is already on ${where}. If one deposit covered both, say so in “Reason if repeated”.`);
   else if(where)notices.push({row,message:`${code} is also on ${where}. Accepted with the reason given.`});
   if(!codes.has(c))codes.set(c,row);
  }
  if(errors.length===before)clean.push({row,doc_id:p.doc_id,client_id:p.client_id,reference:p.reference,company_name:p.company_name,firm_code:p.firm_code||'',doc_date:p.doc_date,total_amount:Number(p.total_amount),payment_reference:code,duplicate_reason:codes.has(codeKey(code))&&why?why:'',note});
 }
 // Two payments alike in client, date and amount may be one payment entered twice in Odoo. They are shown, never merged.
 const alike=new Map();for(const p of payments){const k=[p.client_id,p.doc_date,Number(p.total_amount)].join('|');alike.set(k,[...(alike.get(k)||[]),p.reference]);}
 for(const c of clean){const others=alike.get([c.client_id,c.doc_date,c.total_amount].join('|'))?.filter(r=>r!==c.reference)||[];if(others.length)notices.push({row:c.row,message:`${c.reference} has the same client, date and amount as ${others.join(', ')}. Check that it is not one payment entered twice in Odoo.`});}
 if(!errors.length&&!clean.length)errors.push({row:0,column:'',message:'Every payment in this file already has a Nexus reference.'});
 return {errors,notices:notices.sort((a,b)=>a.row-b.row),clean:errors.length?[]:clean,already};
}
// The numbers a clean file will take, one line per firm and year. last: Map(series -> last number given).
export function numberRanges(clean,last=new Map()){
 const count=new Map();for(const c of clean){const s=seriesOf(c);count.set(s,(count.get(s)||0)+1);}
 const no=n=>String(n).padStart(5,'0');
 return [...count].sort(([a],[b])=>a.localeCompare(b)).map(([series,n])=>{const from=(last.get(series)||0)+1;return {series,count:n,first:`${series}/${no(from)}`,last:`${series}/${no(from+n-1)}`};});
}
const longDate=d=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));
export function noticeText({contact_name,firm,rows}){
 const reach=[firm.email,firm.phone].filter(Boolean).join(' or '),many=rows.length>1;
 return {subject:`New reference${many?'s':''} for your earlier payment${many?'s':''} to ${firm.legal_name}`.slice(0,200),
  body:`Dear ${contact_name},\n\nWe have moved our records to a new system. ${many?'Each payment you made to us before the move now has a new reference':'The payment you made to us before the move now has a new reference'}. Only the reference is new. The amounts, the dates and your balance have not changed, and you do not need to pay or do anything.\n\n`
   +rows.map(r=>`${longDate(r.doc_date)}: KES ${kes(r.total_amount)}\n  Old reference: ${r.reference}\n  New reference: ${r.nexus_reference}`).join('\n\n')
   +`\n\nPlease quote the new reference if you ask us about ${many?'one of these payments':'this payment'}.${reach?` You can reach us at ${reach}.`:''}\n\nKind regards,\n${firm.legal_name}`};
}
