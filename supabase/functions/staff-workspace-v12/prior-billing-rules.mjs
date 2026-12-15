// Billing from the previous system (Odoo): the checks made on a load file before anything is kept. Pure rules, no database.
// One sheet, "Prior billing", one line per invoice, credit note or payment. Amounts are positive. Dates are YYYY-MM-DD.
// One error anywhere stops the whole file. Differences between a client's documents and the balance the previous system showed
// are listed for the approver; they do not stop the file, because money paid on account is a normal case.
export const PRIOR_SHEET='Prior billing',MAX_PRIOR_ROWS=5000;
export const PRIOR_COLUMNS=['kind','reference','client_name','firm_code','document_date','due_date','amount_before_vat','vat','total','amount_still_due','previous_status','reverses_invoice','method'];
const KINDS=['Invoice','Credit note','Payment'],r2=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
export const clientKey=s=>String(s??'').normalize('NFKC').replace(/[’‘]/g,"'").toUpperCase().replace(/\s+/g,' ').trim();
const isDay=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const day=v=>{if(v instanceof Date)return v.toISOString().slice(0,10);const s=String(v??'').trim();return s.length>=10&&isDay(s.slice(0,10))?s.slice(0,10):s;};
const num=v=>{const s=String(v??'').replace(/,/g,'').trim();if(s==='')return null;const n=Number(s);return Number.isFinite(n)?n:NaN;};
// Optional source evidence is carried with the historical document and has no accounting effect.
function sourceDetails(value, kind, total, services) {
 const raw=String(value??'').trim();
 if(!raw)return {};
 if(raw.length>16000)throw Error('Source details must fit in 16,000 characters.');
 let x;
 try{x=JSON.parse(raw);}catch{throw Error('Source details must be a JSON object.');}
 if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Source details must be a JSON object.');
 const detail={};
 const readText=(v,limit,label)=>{
  if(typeof v!=='string'||!v.trim()||v.length>limit)throw Error('Invalid '+label+' in source details.');
  return v.trim();
 };
 for(const [key,limit] of [['source_id',80],['company',180],['journal',160],['issuer_evidence',240],['customer_name',180],['service_code',40]]){
  if(key in x)detail[key]=readText(x[key],limit,key.replaceAll('_',' '));
 }
 if(detail.service_code&&(!services.has(detail.service_code)||kind!=='Invoice'))throw Error('Choose a recognised Nexus service code for an invoice.');
 if(x.order_refs!==undefined){
  if(!Array.isArray(x.order_refs)||x.order_refs.length>25)throw Error('Use up to 25 sales-order references.');
  detail.order_refs=[...new Set(x.order_refs.map(v=>readText(v,80,'sales-order reference')))];
 }
 if(x.lines!==undefined){
  if(kind==='Payment'||!Array.isArray(x.lines)||x.lines.length>50)throw Error('Use up to 50 source lines on invoices or credits.');
  detail.lines=x.lines.map(l=>{
   if(!l||typeof l!=='object'||Array.isArray(l))throw Error('Use a source description for each invoice line.');
   const line={description:readText(l.description,1000,'line description')};
   if(l.net!==undefined){if(typeof l.net!=='number'||!Number.isFinite(l.net)||Math.abs(l.net)>1e12)throw Error('Invalid source line net amount.');line.net=r2(l.net);}
   for(const field of ['quantity','unit_price']){
    if(l[field]!==undefined){if(typeof l[field]!=='number'||!Number.isFinite(l[field])||Math.abs(l[field])>1e12)throw Error('Invalid source line '+field.replace('_',' ')+'.');line[field]=l[field];}
   }
   return line;
  });
 }
 if(x.allocations!==undefined){
  if(kind!=='Invoice'||!Array.isArray(x.allocations)||x.allocations.length>50)throw Error('Use up to 50 historical allocations on an invoice.');
  const ids=new Set();
  detail.allocations=x.allocations.map(a=>{
   if(!a||typeof a!=='object'||Array.isArray(a))throw Error('Invalid historical allocation.');
   const id=readText(a.source_id,80,'allocation source ID');
   if(ids.has(id))throw Error('The historical allocation source ID is repeated.');
   ids.add(id);
   if(!['Payment','Credit note','Other'].includes(a.kind)||typeof a.amount!=='number'||!Number.isFinite(a.amount)||r2(a.amount)<=0||a.amount>1e12)throw Error('Invalid historical allocation kind or amount.');
   return {source_id:id,kind:a.kind,reference:readText(a.reference,80,'allocation reference'),amount:r2(a.amount)};
  });
  if(Number.isFinite(total)&&r2(detail.allocations.reduce((sum,a)=>sum+a.amount,0))>total+.01)throw Error('Historical allocations exceed the invoice total.');
 }
 return detail;
}
// rows: [{row,values}] as read from the sheet. clients: Map(clientKey -> client_id, or null when two clients share the name). firms: Map(firm_code -> firm_id).
export function checkPriorBilling(rows,{clients,firms,today,existing=new Set(),clientPins=new Map(),services=new Set(),existingInvoices=new Map()}){
 const errors=[],clean=[],seen=new Set(),err=(row,field,message)=>errors.push({row,field,message});
 if(!rows.length)return {errors:[{row:0,field:'',message:'The sheet has no lines.'}],clean,summary:null};
 if(rows.length>MAX_PRIOR_ROWS)return {errors:[{row:0,field:'',message:`Load at most ${MAX_PRIOR_ROWS} lines in one file.`}],clean,summary:null};
 for(const {row,values:v} of rows){
  const kind=KINDS.find(k=>k.toLowerCase()===String(v.kind??'').trim().toLowerCase()),reference=String(v.reference??'').trim(),before=errors.length;
  if(!kind)err(row,'kind','Use Invoice, Credit note or Payment.');
  if(reference.length<3||reference.length>60)err(row,'reference','Give the document number from the previous system (3 to 60 characters).');
  const id=`${kind}|${reference.toUpperCase()}`;
  if(kind&&reference){if(seen.has(id))err(row,'reference','This number appears twice in the file.');else if(existing.has(id))err(row,'reference','This document is already loaded.');seen.add(id);}
  const key=clientKey(v.client_name),client=clients.get(key);
  if(!key)err(row,'client_name','Give the client name as it is in the ERP.');
  else if(client===undefined)err(row,'client_name',`No client named “${String(v.client_name).trim()}” is in the ERP.`);
  else if(client===null)err(row,'client_name',`More than one client is named “${String(v.client_name).trim()}”. Rename one before loading.`);
  const suppliedPin=String(v.client_pin??'').trim().toUpperCase();
  const knownPin=String(clientPins.get(client)??'').trim().toUpperCase();
  if(suppliedPin&&client&&suppliedPin!==knownPin)err(row,'client_pin','The source PIN does not match the Nexus client PIN.');
  const code=String(v.firm_code??'').trim().toUpperCase(),firm=code?firms.get(code):null;
  if(code&&!firm)err(row,'firm_code',`“${code}” is not one of the firms.`);
  if(!code&&kind&&kind!=='Payment')err(row,'firm_code','Give the firm that issued this document.');
  const date=day(v.document_date),due=day(v.due_date);
  if(!isDay(date))err(row,'document_date','Use a date as YYYY-MM-DD.');else if(date>today)err(row,'document_date','The date is in the future.');
  if(due&&!isDay(due))err(row,'due_date','Use a date as YYYY-MM-DD, or leave it blank.');
  const total=num(v.total),net=num(v.amount_before_vat),vat=num(v.vat),owed=num(v.amount_still_due);
  if(total===null||Number.isNaN(total)||total<=0)err(row,'total','Give the total as a number greater than zero.');
  if(kind==='Payment'){if(net!==null||vat!==null)err(row,'amount_before_vat','Leave the VAT columns blank for a payment.');if(owed)err(row,'amount_still_due','Leave this blank for a payment.');}
  else if(kind){
   if(net===null||vat===null||Number.isNaN(net)||Number.isNaN(vat)||net<=0||vat<0)err(row,'amount_before_vat','Give the amount before VAT and the VAT as numbers.');
   else if(total>0&&Math.abs(r2(net+vat)-total)>0.01)err(row,'total','The amount before VAT plus VAT does not equal the total.');
   if(kind==='Credit note'&&owed)err(row,'amount_still_due','Leave this blank for a credit note.');
   if(kind==='Invoice'&&(Number.isNaN(owed)||(owed??0)<0||(total>0&&(owed??0)>total+0.001)))err(row,'amount_still_due','The amount still due must be between zero and the total.');
  }
  const status=String(v.previous_status??'').trim();if(!status||status.length>40)err(row,'previous_status','Give the status the document had in the previous system.');
  let source_detail={};
  try{source_detail=sourceDetails(v.source_detail,kind,total,services);if(suppliedPin)source_detail.customer_pin=suppliedPin;}catch(e){err(row,'source_detail',e.message);}
  if(errors.length===before)clean.push({row,kind,reference,client_id:client,client_name:String(v.client_name).trim(),firm_id:firm||'',firm_code:code,doc_date:date,due_date:kind==='Invoice'&&due&&due>=date?due:'',
   net_amount:kind==='Payment'?'':r2(net),vat_amount:kind==='Payment'?'':r2(vat),total_amount:r2(total),amount_due:kind==='Invoice'?r2(owed??0):0,prior_status:status,
   reverses_reference:kind==='Credit note'?String(v.reverses_invoice??'').trim():'',method:kind==='Payment'?String(v.method??'').trim().slice(0,40):'',source_detail});
 }
 if(!errors.length){const invoices=new Map([...existingInvoices,...clean.filter(d=>d.kind==='Invoice').map(d=>[d.reference.toUpperCase(),d])]);
  for(const d of clean)if(d.kind==='Credit note'&&d.reverses_reference){const i=invoices.get(d.reverses_reference.toUpperCase());
   if(!i)err(d.row,'reverses_invoice','This invoice number is not in the file or approved billing history.');else if(i.client_id!==d.client_id)err(d.row,'reverses_invoice','That invoice belongs to a different client.');}}
 if(errors.length)return {errors,clean:[],summary:null};
 return {errors,clean,summary:summarise(clean)};
}
// Totals for the approver, and each client whose documents do not add up to the balance the previous system showed.
export function summarise(docs){
 const sum=(k,f='total_amount')=>r2(docs.filter(d=>d.kind===k).reduce((s,d)=>s+Number(d[f]||0),0)),n=k=>docs.filter(d=>d.kind===k).length,per=new Map();
 for(const d of docs){const c=per.get(d.client_id)||{client_id:d.client_id,client_name:d.client_name,invoiced:0,credited:0,paid:0,due:0};
  if(d.kind==='Invoice'){c.invoiced+=d.total_amount;c.due+=d.amount_due;}else if(d.kind==='Credit note')c.credited+=d.total_amount;else c.paid+=d.total_amount;per.set(d.client_id,c);}
 const differences=[...per.values()].map(c=>({...c,invoiced:r2(c.invoiced),credited:r2(c.credited),paid:r2(c.paid),due:r2(c.due),difference:r2(c.invoiced-c.credited-c.paid-c.due)})).filter(c=>Math.abs(c.difference)>0.5)
  .map(c=>({...c,meaning:c.difference<0?'Paid more than was invoiced: money held on account':'Less paid than the balance implies: a payment or credit note may be missing'})).sort((x,y)=>x.client_name.localeCompare(y.client_name));
 return {lines:docs.length,clients:per.size,invoices:n('Invoice'),credit_notes:n('Credit note'),payments:n('Payment'),invoiced:sum('Invoice'),credited:sum('Credit note'),paid:sum('Payment'),still_due:sum('Invoice','amount_due'),
  open_invoices:docs.filter(d=>d.kind==='Invoice'&&d.amount_due>0).length,differences};
}
