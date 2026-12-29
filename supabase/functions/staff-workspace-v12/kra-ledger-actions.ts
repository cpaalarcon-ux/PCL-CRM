// KRA general ledger of a client (29 December 2026): the file from iTax gives the tax payments, the credits withheld, the penalties and interest, and what KRA still shows as open.
// The file is kept as it was received and every entry is kept once. From it staff draft payment journals, register credits and fill the payroll payment records.
// KRA's ledger is the evidence of the payment, so a bank line and a bank reference are optional. Nothing is posted here: a different Manager or Partner approves each journal.
// A bank line for the same payment is matched to it and entered once; the database refuses the second entry (20270322100000_kra_ledger.sql).
import {fail,uuid,text,choice,revision} from './validation.mjs';
import {financialYear,iso} from './tax-area-rules.mjs';
import {approvedChart} from './client-chart.ts';
import {creditAction} from './credit-actions.ts';
import {prefilingAction} from './prefiling-actions.ts';
import {readSourceSheet} from './source-reader.mjs';
import {sheetValues} from './workbook-templates.mjs';
import {BANK_LEDGER_CODES} from './bank-close.mjs';
import {PENALTY_SOURCE} from './tax-tb-rules.mjs';
import {ledgerSheets} from './kra-ledger-reader.mjs';
import {parseKraLedger,HEADS,settles,paymentLabel,suggestParts,paymentLines,groupPayments,creditType,periodSummary,paymentState,INSTALMENT_ACCOUNT} from './kra-ledger-rules.mjs';
const ACTIONS=['kra_ledger_read','kra_ledger_original','kra_ledger_upload','kra_ledger_draft','kra_ledger_account','kra_ledger_match','kra_ledger_answer','kra_ledger_withdraw','kra_ledger_credits','kra_ledger_payroll','kra_ledger_link'];
// Money can leave a bank, cash, the owner's own pocket or a clearing account; staff say which.
const PAID_FROM=['10000','10010','10260','20250','20260',...BANK_LEDGER_CODES];
const today=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10),cents=(v:any)=>Math.round((Number(v)||0)*100),leader=(a:any)=>['PARTNER','MANAGER'].includes(a.category_code);
const one=(r:any[],m='This is unavailable to your account.')=>{if(!r.length)fail(403,m);return r[0];};
const said=(v:any,what:string)=>{const t=text(v||'',1000,false).trim();if(t.length<10)fail(400,`${what} (at least 10 characters).`);return t;};
const lineOut=(l:any)=>({...l,period_start:iso(l.period_start),period_end:iso(l.period_end),txn_date:iso(l.txn_date),debit:Number(l.debit),credit:Number(l.credit)});

async function context(tx:any,p:any){
 const cid=uuid(p.client_id),c=one(await tx`select client_id,company_name,kra_pin,year_end_month,year_end_day from erp_private.clients where client_id=${cid} and deleted_at is null and erp_private.client_allowed(client_id)`);
 const years=await tx`select period_id,project_id,starts_on,ends_on,status,erp_private.project_allowed(project_id) allowed from erp_private.ledger_periods where client_id=${cid} order by starts_on desc`;
 const endYear=p.year==null||p.year===''?null:Number(p.year);if(endYear!==null&&!(Number.isInteger(endYear)&&endYear>=2020&&endYear<=2100))fail(400,'Choose a financial year between 2020 and 2100.');
 const fy=financialYear({yearEndMonth:c.year_end_month,yearEndDay:c.year_end_day,ledgerYears:years,onDate:today(),endYear}),ledger=years.find((y:any)=>iso(y.starts_on)===fy.starts_on&&iso(y.ends_on)===fy.ends_on)||null;
 return {cid,c,fy,ledger,years};
}
const lock=(tx:any,cid:string)=>tx`select pg_advisory_xact_lock(hashtextextended(${'kra_ledger:'+cid},0))`;
const linesOf=async(tx:any,cid:string,ids:string[])=>(await tx`select * from erp_private.kra_ledger_lines where client_id=${cid} and line_id=any(${tx.array(ids)}::uuid[]) order by txn_date,source_row`).map(lineOut);
const idList=(v:any,max:number,what:string)=>{if(!Array.isArray(v)||!v.length||v.length>max||new Set(v).size!==v.length)fail(400,`Choose between 1 and ${max} ${what}.`);return v.map((x:any)=>uuid(x)) as string[];};

async function paidFrom(tx:any,cid:string,at:string){
 const chart=await approvedChart(tx,cid,at),banks=await tx`select gl_code::text code,bank_name,account_label,account_last4 from erp_private.client_bank_accounts where client_id=${cid} and gl_code is not null`;
 const rows=await tx`select code,name from erp_private.account_catalog where code=any(${tx.array(PAID_FROM)}::text[]) and status='Active' and not is_legacy order by code`;
 return rows.filter((r:any)=>!chart||chart.codes.has(r.code)).map((r:any)=>{const b=banks.find((x:any)=>x.code===r.code);return {code:r.code,name:b?`${r.name} (${b.account_label||b.bank_name}${b.account_last4?' '+b.account_last4:''})`:r.name};});
}
// Every payment of the year with where it stands. Suggested penalty and interest look at the whole ledger, because a payment can settle an earlier period.
async function payments(tx:any,x:any,all:any[]){
 const list=all.filter((l:any)=>l.class==='payment'&&l.txn_date>=x.fy.starts_on&&l.txn_date<=x.fy.ends_on),ids=list.map((l:any)=>l.line_id);if(!ids.length)return [];
 const records=await tx`select r.record_id,r.line_id,r.kind,r.journal_id,r.bank_row_id,r.penalty::float8 penalty,r.interest::float8 interest,r.reason,erp_private.staff_name(r.recorded_by) recorded_by_name,j.reference,j.status,j.revision::text revision,j.prepared_by,j.last_prepared_by,erp_private.kra_payment_journal(r.line_id)=r.journal_id live,
   (select s.account_code from erp_private.ledger_lines s where s.journal_id=r.journal_id and s.source_reference=r.line_id::text and s.credit>0 limit 1) paid_from,
   exists(select 1 from erp_private.ledger_sources g where g.source_kind='Workbook row' and g.source_key=r.bank_row_id::text) claimed
  from erp_private.kra_payment_records r left join erp_private.ledger_journals j on j.journal_id=r.journal_id where r.client_id=${x.cid} and r.line_id=any(${tx.array(ids)}::uuid[]) and r.withdrawn_at is null and r.kind<>'Not the same'`;
 const suspects=(await tx`select s.*,(select j.reference from erp_private.ledger_sources g join erp_private.ledger_journals j using(journal_id) where g.source_kind='Workbook row' and g.source_key=s.bank_row_id::text) bank_journal from erp_private.kra_payment_suspects(${x.cid}::uuid,null,${tx.array(ids)}::uuid[]) s`).map((s:any)=>({line_id:s.line_id,bank_row_id:s.bank_row_id,paid_on:iso(s.paid_on),amount:Number(s.amount),description:s.description,bank_journal:s.bank_journal}));
 const linked=new Set((await tx`select kra_line_id from erp_private.tax_payment_links where client_id=${x.cid} and removed_at is null and kra_line_id is not null`).map((r:any)=>r.kra_line_id)),parts=suggestParts(all),newest=x.latest;
 return list.map((l:any)=>{
  const mine=records.filter((r:any)=>r.line_id===l.line_id),j=mine.find((r:any)=>r.kind==='Journal'&&r.live),old=mine.some((r:any)=>r.kind==='Journal'&&!r.live),b=mine.find((r:any)=>r.kind==='Bank line'),k=mine.find((r:any)=>r.kind==='In the books');
  // A bank line that a reversed journal still holds is not an entry of its own, so the payment is open again.
  const bank=b&&(j||!old||!b.claimed)?b:null,account=settles(l,x.fy),s=suspects.filter((q:any)=>q.line_id===l.line_id),part=j?{penalty:j.penalty,interest:j.interest}:parts.get(l.line_id)||{penalty:0,interest:0};
  const out:any={line_id:l.line_id,date:l.txn_date,head:l.head,label:paymentLabel(l,x.fy),period_start:l.period_start,period_end:l.period_end,amount:l.credit,reference:l.reference,particulars:l.particulars,account,...part,suspects:s,linked:linked.has(l.line_id),reversed:old&&!j,
   gone:!!newest&&l.last_upload_id!==newest.upload_id&&l.txn_date>=iso(newest.covers_from)!&&l.txn_date<=iso(newest.covers_to)!,
   journal:j?{journal_id:j.journal_id,reference:j.reference,status:j.status,revision:j.revision,paid_from:j.paid_from,can_change:['Draft','Returned'].includes(j.status),mine:[j.prepared_by,j.last_prepared_by].includes(x.staff)}:null,
   bank:bank?{record_id:bank.record_id,bank_row_id:bank.bank_row_id}:null,recorded:k?{record_id:k.record_id,reason:k.reason,by:k.recorded_by_name}:null};
  out.state=paymentState(out);return out;
 }).sort((p:any,q:any)=>q.date.localeCompare(p.date)||p.label.localeCompare(q.label));
}
async function returnsFor(tx:any,cid:string){
 return (await tx`select distinct on(c.kind,c.starts_on,c.ends_on) c.case_id,c.kind,c.starts_on,c.ends_on from erp_private.tax_cases c join erp_private.projects p using(project_id) where p.client_id=${cid} and c.deleted_at is null and erp_private.project_allowed(c.project_id) order by c.kind,c.starts_on,c.ends_on,c.amendment_no desc`).map((c:any)=>({...c,starts_on:iso(c.starts_on),ends_on:iso(c.ends_on)}));
}
// A journal's payment pays the return of the same tax and period. An instalment is a credit in the annual computation and pays no return.
async function linkReturns(tx:any,a:any,x:any,list:any[]){
 const cases=await returnsFor(tx,x.cid);let n=0;
 for(const p of list){
  if(!p.journal||p.linked||p.account===INSTALMENT_ACCOUNT)continue;const c=cases.find((y:any)=>y.kind===(HEADS as any)[p.head].kind&&y.starts_on===p.period_start&&y.ends_on===p.period_end),tax=(cents(p.amount)-cents(p.penalty)-cents(p.interest))/100;if(!c||tax<=0)continue;
  await tx`insert into erp_private.tax_payment_links(client_id,case_id,kra_line_id,amount,prn,linked_by) values(${x.cid},${c.case_id},${p.line_id},${tax},${/^[A-Za-z0-9-]{3,60}$/.test(p.reference)?p.reference:null},${a.staff_id})`;n++;
 }
 return n;
}
const latestUpload=async(tx:any,cid:string)=>(await tx`select upload_id,covers_from,covers_to,file_name,uploaded_at from erp_private.kra_ledger_uploads where client_id=${cid} order by uploaded_at desc limit 1`)[0]||null;
async function read(tx:any,a:any,p:any){
 const x:any={...await context(tx,p),staff:a.staff_id};x.latest=await latestUpload(tx,x.cid);
 const uploads=(await tx`select upload_id,file_name,covers_from,covers_to,line_count,new_count,uploaded_at,erp_private.staff_name(uploaded_by) uploaded_by_name from erp_private.kra_ledger_uploads where client_id=${x.cid} order by uploaded_at desc limit 20`).map((u:any)=>({...u,covers_from:iso(u.covers_from),covers_to:iso(u.covers_to)}));
 const all=(await tx`select * from erp_private.kra_ledger_lines where client_id=${x.cid} order by txn_date,source_row`).map(lineOut),{starts_on,ends_on}=x.fy,inYear=(l:any)=>l.period_end>=starts_on&&l.period_end<=ends_on;
 const pays=await payments(tx,x,all),listed=await tx`select credit_type,lower(btrim(source_reference)) ref,status from erp_private.tax_credit_entries where client_id=${x.cid} and status<>'REJECTED'`;
 const credits=all.filter((l:any)=>creditType(l)&&inYear(l)).map((l:any)=>{const type=creditType(l),r=listed.find((c:any)=>c.credit_type===type&&c.ref===creditReference(l).toLowerCase());return {line_id:l.line_id,type,label:type==='WHT_VAT'?'VAT withheld by customers':'Instalment tax paid',date:l.txn_date,period_start:l.period_start,period_end:l.period_end,amount:l.credit,reference:creditReference(l),status:r?.status||null};});
 const known=(await tx`select j.evidence,j.status from erp_private.ledger_sources s join erp_private.ledger_journals j using(journal_id) join erp_private.projects q on q.project_id=s.project_id where s.source_kind=${PENALTY_SOURCE} and q.client_id=${x.cid}`);
 const charges=all.filter((l:any)=>['penalty','interest','relief'].includes(l.class)&&l.txn_date>=starts_on&&l.txn_date<=ends_on).map((l:any)=>({line_id:l.line_id,date:l.txn_date,head:l.head,label:(HEADS as any)[l.head].label,penalty_head:(HEADS as any)[l.head].penalty,kind:l.class,period_start:l.period_start,period_end:l.period_end,amount:l.debit-l.credit,reference:l.reference,entered:l.reference?known.find((k:any)=>k.evidence.includes(chargeKey(l)))?.status||null:null,evidence:`KRA general ledger, ${chargeKey(l)}`}));
 const due=await returnsFor(tx,x.cid),summary=periodSummary(all.filter((l:any)=>inYear(l)||l.txn_date>=starts_on&&l.txn_date<=ends_on)).filter((s:any)=>s.period_end>=starts_on).map((s:any)=>({...s,in_nexus:due.some((c:any)=>c.kind===s.kind&&c.starts_on===s.period_start&&c.ends_on===s.period_end)}));
 const paye=await payrollMonths(tx,x,pays),sum=(list:any[],f=(q:any)=>true)=>list.filter(f).reduce((n,q)=>n+cents(q.amount),0)/100,settled=(q:any)=>['Posted','Entered from the bank line','Already in the books'].includes(q.state);
 return {ok:true,client:{client_id:x.cid,company_name:x.c.company_name,kra_pin:x.c.kra_pin},financial_year:x.fy,today:today(),ledger:x.ledger?{open:x.ledger.status==='Open',allowed:x.ledger.allowed,project_id:x.ledger.project_id,period_id:x.ledger.period_id}:null,uploads,payments:pays,credits,charges,summary,
  payroll:paye,accounts:await paidFrom(tx,x.cid,ends_on<today()?ends_on:today()),linkable:pays.filter((q:any)=>q.journal&&!q.linked&&q.account!==INSTALMENT_ACCOUNT&&due.some((c:any)=>c.kind===(HEADS as any)[q.head].kind&&c.starts_on===q.period_start&&c.ends_on===q.period_end)).length,
  totals:{paid:sum(pays),settled:sum(pays,settled),open:pays.filter((q:any)=>!q.journal&&!settled(q)).length,look:pays.filter((q:any)=>q.suspects.length).length,credits:sum(credits,(c:any)=>c.type==='WHT_VAT'),instalments:sum(credits,(c:any)=>c.type==='INSTALMENT_TAX'),charges:sum(charges)},
  by_head:Object.entries(pays.reduce((o:any,q:any)=>{o[q.label]=(o[q.label]||0)+cents(q.amount);return o;},{})).map(([label,n]:any)=>({label,amount:n/100})).sort((p:any,q:any)=>q.amount-p.amount)};
}
const creditReference=(l:any)=>l.reference.length>=3?l.reference:`KRA ledger ${l.txn_date} ${l.period_end}`;
const chargeKey=(l:any)=>`${l.reference} of ${l.txn_date} (${l.class})`;
// Months of the year with a confirmed payroll, PAYE paid at KRA, and no payment record yet.
async function payrollMonths(tx:any,x:any,pays:any[]){
 const by=new Map<string,any>();for(const q of pays.filter((r:any)=>r.head==='paye')){const m=q.period_start.slice(0,7),t=by.get(m)||{month:m,paid:0,refs:[]};t.paid+=cents(q.amount)-cents(q.penalty)-cents(q.interest);if(q.reference)t.refs.push(q.reference);by.set(m,t);}
 const have=await tx`select distinct i.project_id,to_char(i.starts_on,'YYYY-MM') m from erp_private.period_imports i where i.client_id=${x.cid} and i.kind='Payroll' and i.status='Confirmed' and i.starts_on between ${x.fy.starts_on}::date and ${x.fy.ends_on}::date
  and not exists(select 1 from erp_private.payroll_payments r where r.project_id=i.project_id and r.head='paye' and r.month=date_trunc('month',i.starts_on)::date)`;
 return have.filter((h:any)=>by.has(h.m)).map((h:any)=>({project_id:h.project_id,month:h.m,paid:by.get(h.m).paid/100,reference:`KRA ledger ${[...new Set(by.get(h.m).refs)].join(', ')}`.slice(0,190)})).sort((p:any,q:any)=>p.month.localeCompare(q.month));
}

async function upload(tx:any,a:any,p:any){
 const x=await context(tx,p),pin=String(x.c.kra_pin||'').trim().toUpperCase(),name=text(String(p.file_name||''),180).replace(/[\x00-\x1f/\\]/g,'_'),b64=String(p.content_base64||'');
 if(!pin)fail(400,'This client has no KRA PIN in Nexus. Record it first, so that the ledger can be checked against it.');if(!b64||b64.length>5_900_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))fail(400,'Choose the general ledger file (up to 4 MB).');
 const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)),sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(n=>n.toString(16).padStart(2,'0')).join('');
 const other=async(data:Uint8Array,file:string)=>{const {sheet}:any=await readSourceSheet(data,file,null);return [{name:sheet.name,rows:Array.from({length:Math.min(sheet.rowCount,20000)},(_,i)=>sheetValues(sheet,i+1))}];};
 const r:any=parseKraLedger(await ledgerSheets(bytes,name,other));
 if(r.pin&&r.pin!==pin)fail(400,`This ledger is of KRA PIN ${r.pin}, not of ${x.c.company_name}. Nothing was saved.`);
 if(r.problems.length)fail(400,r.problems.slice(0,4).join(' ')+(r.problems.length>4?` (and ${r.problems.length-4} more)`:''));
 const own=await tx`select project_id from erp_private.projects where client_id=${x.cid} and deleted_at is null and status<>'Archived' and erp_private.project_allowed(project_id) order by created_at desc`;
 const project=x.ledger?.allowed?x.ledger.project_id:own[0]?.project_id;if(!project)fail(400,'Open a project for this client first.');
 await lock(tx,x.cid);
 const before=(await tx`select uploaded_at from erp_private.kra_ledger_uploads where client_id=${x.cid} and file_sha256=${sha}`)[0];if(before)fail(409,`This exact file was already uploaded on ${iso(before.uploaded_at)}.`);
 const have=new Set((await tx`select line_key from erp_private.kra_ledger_lines where client_id=${x.cid}`).map((l:any)=>l.line_key)),fresh=r.lines.filter((l:any)=>!have.has(l.line_key)),seen=r.lines.filter((l:any)=>have.has(l.line_key)).map((l:any)=>l.line_key);
 const id=one(await tx`insert into erp_private.kra_ledger_uploads(client_id,project_id,file_name,file_sha256,kra_pin,covers_from,covers_to,line_count,new_count,uploaded_by) values(${x.cid},${project},${name},${sha},${pin},${r.from},${r.to},${r.lines.length},${fresh.length},${a.staff_id}) returning upload_id`).upload_id;
 await tx`insert into erp_private.kra_ledger_files(upload_id,client_id,content_base64) values(${id},${x.cid},${b64})`;
 for(let i=0;i<seen.length;i+=2000)await tx`update erp_private.kra_ledger_lines set last_upload_id=${id} where client_id=${x.cid} and line_key in(select jsonb_array_elements_text(${tx.json(seen.slice(i,i+2000))}::jsonb))`;
 for(let i=0;i<fresh.length;i+=1000)await tx`insert into erp_private.kra_ledger_lines(client_id,upload_id,last_upload_id,line_key,source_row,obligation,head,class,period_start,period_end,txn_date,reference,particulars,txn_type,debit,credit)
  select ${x.cid}::uuid,${id}::uuid,${id}::uuid,l.line_key,l.source_row,l.obligation,l.head,l.class,l.period_start,l.period_end,l.txn_date,l.reference,l.particulars,l.txn_type,l.debit,l.credit
  from jsonb_to_recordset(${tx.json(fresh.slice(i,i+1000))}::jsonb) l(line_key text,source_row integer,obligation text,head text,class text,period_start date,period_end date,txn_date date,reference text,particulars text,txn_type text,debit numeric,credit numeric)`;
 return {ok:true,upload_id:id,lines:r.lines.length,added:fresh.length,known:seen.length,from:r.from,to:r.to};
}

async function draft(tx:any,a:any,p:any){
 const x:any={...await context(tx,p),staff:a.staff_id},l=x.ledger;
 if(!l||!l.allowed)fail(400,'This client has no financial year in the ledger for this year. A Manager opens the year in the client ledger first.');if(l.status!=='Open')fail(400,'This financial year is closed, so no journal can be added.');
 const asked=Array.isArray(p.payments)?p.payments:[],ids=idList(asked.map((q:any)=>q?.line_id),500,'payments');
 await tx`select pg_advisory_xact_lock(hashtextextended(${l.project_id+':client-ledger'},0))`;await lock(tx,x.cid);
 const lines=await linesOf(tx,x.cid,ids);if(lines.length!==ids.length||lines.some((q:any)=>q.class!=='payment'))fail(400,'Choose payments from this client’s KRA ledger.');
 if(lines.some((q:any)=>q.txn_date<x.fy.starts_on||q.txn_date>x.fy.ends_on))fail(400,'Choose payments made in this financial year.');
 const allowed=await paidFrom(tx,x.cid,x.fy.ends_on<today()?x.fy.ends_on:today()),items=lines.map((line:any)=>{const q=asked.find((z:any)=>z.line_id===line.line_id),n=(v:any)=>{const m=Number(v||0);if(!Number.isFinite(m)||m<0)fail(400,'Enter penalty and interest as amounts of zero or more.');return cents(m)/100;};
  if(!allowed.some((c:any)=>c.code===String(q.paid_from||'')))fail(400,'Choose the account each payment left: a bank, cash or another account of this client.');return {line,paid_from:String(q.paid_from),penalty:n(q.penalty),interest:n(q.interest)};});
 const made:any[]=[],source=await latestUpload(tx,x.cid);
 for(const g of groupPayments(items)){
  const e:any=paymentLines(g.items,x.fy);if(e.problem)fail(400,e.problem);
  const base=`KRAPAY-${g.month}-${g.paid_from}`,n=(await tx`select count(*)::int n from erp_private.ledger_journals where period_id=${l.period_id} and reference like ${base+'%'}`)[0].n,reference=n?`${base}-${n+1}`:base,count=`${g.items.length} payment${g.items.length===1?'':'s'}`;
  const snapshot={kind:'KRA payments',month:g.month,paid_from:g.paid_from,upload_id:source?.upload_id||null,total:e.total,payments:g.items.map((q:any)=>({line_id:q.line.line_id,reference:q.line.reference,date:q.line.txn_date,amount:q.line.credit,penalty:q.penalty,interest:q.interest}))};
  const id=one(await tx`insert into erp_private.ledger_journals(period_id,project_id,kind,journal_date,reference,description,evidence,source_snapshot,generated,prepared_by,last_prepared_by)
   values(${l.period_id},${l.project_id},'Adjustment',${g.date}::date,${reference},${`Tax paid to KRA ${g.month}: ${count}, drafted by Nexus from the client's KRA general ledger`},${`KRA general ledger of ${x.c.company_name}${source?`, file ${source.file_name}`:''}: ${count}. KRA payment numbers are on the lines. A bank line is not needed; one that comes in later is matched to this journal.`.slice(0,5000)},${tx.json(snapshot)}::jsonb,true,${a.staff_id},${a.staff_id}) returning journal_id`).journal_id;
  await tx`insert into erp_private.ledger_lines(journal_id,project_id,line_no,account_code,description,debit,credit,source_status,source_reference,activity_id) select ${id}::uuid,${l.project_id}::uuid,q.line_no,q.account_code,q.description,q.debit,q.credit,q.source_status,q.source_reference,null
   from jsonb_to_recordset(${tx.json(e.lines)}::jsonb) q(line_no integer,account_code text,description text,debit numeric,credit numeric,source_status text,source_reference text)`;
  for(const q of g.items)await tx`insert into erp_private.kra_payment_records(client_id,line_id,kind,journal_id,penalty,interest,recorded_by) values(${x.cid},${q.line.line_id},'Journal',${id},${q.penalty},${q.interest},${a.staff_id})`;
  await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id) values('KRA payments',${id},${id},${l.project_id})`;
  made.push({journal_id:id,reference,month:g.month,payments:g.items.length,total:e.total});
 }
 const linked=await linkReturns(tx,a,x,(await payments(tx,x,lines)).filter((q:any)=>ids.includes(q.line_id)));
 return {ok:true,journals:made,linked};
}
// The account a draft was paid from, corrected before it is approved. Every payment of the journal moves together.
async function account(tx:any,a:any,p:any){
 const x=await context(tx,p),j=one(await tx`select j.* from erp_private.ledger_journals j join erp_private.projects q using(project_id) where j.journal_id=${uuid(p.journal_id)} and q.client_id=${x.cid} and j.source_snapshot->>'kind'='KRA payments' for update of j`);
 if(String(j.revision)!==revision(p.revision))fail(409,'This journal changed. Refresh first.');if(!['Draft','Returned'].includes(j.status))fail(400,'Only a draft or returned journal can be changed.');
 if(!leader(a)&&![j.prepared_by,j.last_prepared_by].includes(a.staff_id))fail(403,'The preparer or a Manager changes this draft.');
 const code=String(p.paid_from||'');if(!(await paidFrom(tx,x.cid,iso(j.journal_date)!)).some((c:any)=>c.code===code))fail(400,'Choose a bank, cash or another account of this client.');await lock(tx,x.cid);
 if((await tx`select 1 from erp_private.kra_payment_records r join erp_private.kra_payment_records b on b.line_id=r.line_id and b.kind='Bank line' and b.withdrawn_at is null where r.journal_id=${j.journal_id} limit 1`).length)fail(400,'A payment of this journal is matched to a bank line, so its account stays.');
 await tx`update erp_private.ledger_lines set account_code=${code} where journal_id=${j.journal_id} and credit>0`;
 await tx`update erp_private.ledger_journals set source_snapshot=source_snapshot||${tx.json({paid_from:code})}::jsonb,last_prepared_by=${a.staff_id},status='Draft' where journal_id=${j.journal_id}`;return {ok:true};
}
// The bank line and the payment are the same money. If the payment has its journal, that journal takes the bank line, so the statement cannot enter it again. If not, the bank line enters it.
async function match(tx:any,a:any,p:any){
 const x=await context(tx,p),ids=idList(p.line_ids,100,'payments'),row=uuid(p.bank_row_id);await lock(tx,x.cid);
 const b=one(await tx`select w.row_id,w.project_id,w.revision,w.normalized->>'debit' paid from erp_private.workbook_rows w where w.row_id=${row} and w.client_id=${x.cid} and w.dataset='Bank'`),lines=await linesOf(tx,x.cid,ids);
 if(lines.length!==ids.length)fail(400,'Choose payments from this client’s KRA ledger.');if(lines.reduce((n:number,l:any)=>n+cents(l.credit),0)!==cents(b.paid))fail(400,'The payments you chose do not add up to the bank line.');
 const live=(await tx`select x.id,erp_private.kra_payment_journal(x.id) journal_id from unnest(${tx.array(ids)}::uuid[]) x(id)`).map((r:any)=>r.journal_id),journal=live[0]||null;
 if(live.some((j:any)=>(j||null)!==journal))fail(400,'These payments are not all in the same journal. Match a bank line to payments of one journal.');
 for(const id of ids)await tx`insert into erp_private.kra_payment_records(client_id,line_id,kind,bank_row_id,recorded_by) values(${x.cid},${id},'Bank line',${row},${a.staff_id})`;
 if(journal&&!(await tx`select 1 from erp_private.ledger_sources where source_kind='Workbook row' and source_key=${row}`).length)await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id,source_revision) values('Workbook row',${row},${journal},${b.project_id},${b.revision})`;
 return {ok:true,entered_by:journal?'journal':'bank line'};
}
export async function kraLedgerAction(tx:any,a:any,p:any,storage:any,pdf:any=null):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code))fail(403,'Accounting staff work with a client’s KRA ledger.');
 if(p.action==='kra_ledger_read')return await read(tx,a,p);
 if(p.action==='kra_ledger_upload')return await upload(tx,a,p);
 if(p.action==='kra_ledger_draft')return await draft(tx,a,p);
 if(p.action==='kra_ledger_account')return await account(tx,a,p);
 if(p.action==='kra_ledger_match')return await match(tx,a,p);
 const x:any={...await context(tx,p),staff:a.staff_id};
 if(p.action==='kra_ledger_original'){const f=one(await tx`select u.file_name,f.content_base64 from erp_private.kra_ledger_uploads u join erp_private.kra_ledger_files f using(upload_id) where u.upload_id=${uuid(p.upload_id)} and u.client_id=${x.cid}`);return {file_name:f.file_name,content_base64:f.content_base64};}
 await lock(tx,x.cid);
 if(p.action==='kra_ledger_answer'){
  const kind=choice(p.decision,['Not the same','In the books']),why=said(p.reason,kind==='In the books'?'Say where the payment is already entered':'Say why they are not the same payment');
  await tx`insert into erp_private.kra_payment_records(client_id,line_id,kind,bank_row_id,reason,recorded_by) values(${x.cid},${uuid(p.line_id)},${kind},${kind==='Not the same'?uuid(p.bank_row_id):null},${why},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='kra_ledger_withdraw'){
  const r=await tx`update erp_private.kra_payment_records set withdrawn_by=${a.staff_id},withdrawn_at=now(),withdrawn_reason=${said(p.reason,'Say why this is taken back')} where record_id=${uuid(p.record_id)} and client_id=${x.cid} and withdrawn_at is null returning record_id`;one(r,'That record is unavailable.');return {ok:true};
 }
 if(p.action==='kra_ledger_credits'){
  const ids=idList(p.line_ids,300,'credits'),lines=await linesOf(tx,x.cid,ids),project=x.ledger?.allowed?x.ledger.project_id:null;if(!project)fail(400,'This client has no financial year in the ledger for this year. A Manager opens the year in the client ledger first.');
  if(lines.length!==ids.length||lines.some((l:any)=>!creditType(l)))fail(400,'Choose credits from this client’s KRA ledger.');
  // The other person who checks iTax, and the certificate behind a withholding VAT credit, stay as they are in the credit register.
  for(const l of lines)await creditAction(tx,a,{action:'tax_credit_add',project_id:project,credit_type:creditType(l),period_start:l.period_start,period_end:l.period_end,source_reference:creditReference(l),erp_amount:l.credit});return {ok:true,added:lines.length};
 }
 const all=(await tx`select * from erp_private.kra_ledger_lines where client_id=${x.cid} order by txn_date,source_row`).map(lineOut),pays=await payments(tx,x,all);
 if(p.action==='kra_ledger_link')return {ok:true,linked:await linkReturns(tx,a,x,pays)};
 const done:string[]=[],skipped:any[]=[];
 for(const m of await payrollMonths(tx,x,pays)){
  try{await tx.savepoint((t:any)=>prefilingAction(t,a,{action:'prefiling_payment_save',project_id:m.project_id,ends_on:x.fy.ends_on,month:m.month,head:'paye',paid:m.paid,reference:m.reference},storage,pdf));done.push(m.month);}
  catch(e:any){if(!e?.status)throw e;skipped.push({month:m.month,reason:e.message});}
 }
 return {ok:true,done,skipped};
}
