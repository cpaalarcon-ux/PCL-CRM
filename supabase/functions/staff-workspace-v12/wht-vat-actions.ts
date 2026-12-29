import {fail,uuid,text,date,fileType} from './validation.mjs';
import {stagingRates,preferredRates} from './testing-rates.mjs';
import {readWorkbookSheet} from './workbook-reader.mjs';
import {checkWorkbookZip} from './workspace-rules.mjs';
import {purchasePairRules,purchasePairCheck} from './auto-map.ts';
import {suggestionsFor} from './purchase-history.ts';
import {approvedChart} from './client-chart.ts';
import {writeLines} from './month-journals-actions.ts';
import {RATE_KEY,LIABILITY,PIN_RE,CHOOSABLE,TEMPLATE_HEADS,TEMPLATE_SHEET,ruleOn,withheldVat,agentLineIssues,certificateLineIssues,certificateState,readTemplate,invoiceKey,purchaseInvoices,matchLine,rowCodes,payBy,monthPositions,exactRemittances,journalLines} from './wht-vat-rules.mjs';
// Withholding VAT. Supplier side: the sales invoices a certificate covers (the credit itself stays in the credit register), tables in 20261116210000_wht_vat.sql.
// Agent side: the VAT the client kept back from its suppliers. KRA's template is uploaded, each line finds its purchase by supplier PIN and invoice number, and the routing and TB codes are the
// ones that purchase carries: nothing here reads, writes or asks for a code, and no purchase or input VAT is posted. A line without a purchase is held, a doubtful one is an exception, and a match a
// person chose is confirmed by a different Manager or Partner. The month's journal is a draft (20000 to 21030) for the ordinary independent review. Tables and guards are in
// 20270310100000_withholding_vat_from_purchases.sql. Nothing here is sent to KRA.
const ACTIONS=['whtvat_read','whtvat_certificate_line','whtvat_agent_add','whtvat_agent_void','whtvat_agent_export','whtvat_template','whtvat_recheck','whtvat_choose','whtvat_confirm','whtvat_withdraw','whtvat_journal','whtvat_remit_match','whtvat_remit_link','whtvat_remit_unlink'];
const OPEN=['Held','Exception','Awaiting confirmation'];
const today=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const one=(r:any[])=>{if(!r.length)fail(403,'This is unavailable to your account.');return r[0];};
const nairobiMonth=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,7);
const monthOf=(v:any)=>{const m=String(v||nairobiMonth());if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(m))fail(400,'Choose the month as YYYY-MM.');return m;};
const cents=(v:any)=>Math.round((Number(v)||0)*100);
const money=(v:any,what:string)=>{const n=Number(v);if(v===''||v==null||!Number.isFinite(n)||n<=0||n>1e12)fail(400,`Enter ${what} as an amount above zero.`);return Math.round(n*100)/100;};
const said=(v:any,min:number,max:number,what:string)=>{const t=text(v,max);if(t.length<min)fail(400,`${what} (at least ${min} characters).`);return t;};
const pinOf=(v:any,what:string)=>{const s=String(v??'').trim().toUpperCase();if(!PIN_RE.test(s))fail(400,`Enter ${what} in the KRA format: a letter, nine digits and a letter.`);return s;};
const out=(l:any)=>({...l,invoice_date:day(l.invoice_date),payment_date:l.payment_date?day(l.payment_date):undefined,certificate_date:l.certificate_date?day(l.certificate_date):undefined,period_month:l.period_month?day(l.period_month).slice(0,7):undefined,
 invoice_net:Number(l.invoice_net),vat_withheld:Number(l.vat_withheld),rate:l.rate==null?undefined:Number(l.rate)});

async function rules(tx:any){
 const rows=await tx`select * from erp_private.tax_rates where rate_key=${RATE_KEY} and status in('Approved','Testing') and deleted_at is null`;
 return stagingRates(rows,typeof Deno==='undefined'?'https://yfjiculexbzpkvtapudk.supabase.co':Deno.env.get('SUPABASE_URL')||'');
}
const ruleFor=(all:any[],at:string)=>ruleOn(preferredRates(all,RATE_KEY,at,at),at);
async function context(tx:any,p:any){
 const project=one(await tx`select project_id,client_id,status from erp_private.projects where project_id=${uuid(p.project_id)} and deleted_at is null`);
 const client=one(await tx`select company_name,kra_pin from erp_private.clients where client_id=${project.client_id}`);
 return {project,client,cid:project.client_id as string};
}
async function agentLines(tx:any,cid:string,month:string){
 return (await tx`select line_id,period_month,supplier_pin,supplier_name,invoice_no,invoice_date,invoice_net,payment_date,rate,vat_withheld,vat_whole,vat_basis,purchase_row_ids,evidence_reference,status,void_reason,journal_id,erp_private.reviewer_label(prepared_by) as prepared_by_name,created_at
  from erp_private.wht_vat_agent_lines where client_id=${cid} and period_month=${month+'-01'} order by payment_date,invoice_no`).map((l:any)=>({...out(l),vat_whole:Number(l.vat_whole)}));
}
const purchases=async(tx:any,cid:string,invoices:string[],rows:string[]=[])=>invoices.length||rows.length?(await tx`select * from erp_private.wht_vat_purchases(${cid}::uuid,${tx.json(invoices)}::jsonb,${tx.json(rows)}::jsonb)`).map((r:any)=>({...r,net:Number(r.net),vat:Number(r.vat)})):[];
const recorded=(tx:any,cid:string)=>tx`select line_id,supplier_pin,invoice_no,invoice_net,payment_date,purchase_row_ids from erp_private.wht_vat_agent_lines where client_id=${cid} and status='Active'`;
// An appointed agent on each date, or the reason why nothing is withheld.
async function notAgent(tx:any,cid:string,dates:string[]){
 const rows=await tx`select on_date::text as on_date from erp_private.wht_vat_agent_dates(${cid}::uuid,array(select jsonb_array_elements_text(${tx.json([...new Set(dates)])}::jsonb)::date)) where not is_agent order by 1`;
 return rows.length?`This client is not recorded as an appointed withholding VAT agent on ${rows.slice(0,3).map((r:any)=>r.on_date).join(', ')}${rows.length>3?' and other dates':''}. A Manager or Partner adds "Appointed withholding VAT agent" to a verified tax profile first.`:'';
}
// The codes of the given purchase rows, from the purchases themselves every time they are shown.
async function codesOf(tx:any,cid:string,ids:string[]){
 const rows=await purchases(tx,cid,[],[...new Set(ids)]),found=new Map<string,any>();if(!rows.length)return found;
 const accounts=new Map((await tx`select code,name,category_code,status,is_legacy from erp_private.account_catalog`).map((x:any)=>[x.code,x]));
 const open=rows.filter((r:any)=>!r.account_code&&!r.archived),pair=open.length?await purchasePairRules(tx,cid):null,hints=open.length?await suggestionsFor(tx,{client_id:cid},open):new Map();
 for(const r of rows)found.set(r.row_id,rowCodes(r,{account:accounts.get(r.account_code),...(pair&&!r.account_code?{check:purchasePairCheck(pair,r),hint:hints.get(r.row_id)}:{})}));
 return found;
}
const withCodes=(l:any,codes:Map<string,any>)=>{const list=(l.purchase_row_ids||[]).map((id:string)=>codes.get(id)).filter(Boolean),worst=['Replaced','Conflict','Missing'].find(s=>list.some((c:any)=>c.state===s));
 return {...l,codes:list,code_state:worst||(list.length?'Inherited':'Not visible'),purchase_posted:list.length>0&&list.every((c:any)=>c.posted)};};
// Records one line against its purchase. Supplier, invoice number and date are the purchase's own.
async function record(tx:any,a:any,ctx:any,all:any[],l:any,g:any,evidence:string){
 const r=ruleFor(all,l.payment_date),w=withheldVat(l.invoice_net,r.rate);
 const x={supplier_pin:g.pin||l.supplier_pin,supplier_name:(g.party||l.supplier_name||'').slice(0,200),invoice_no:g.invoice_no.slice(0,40),invoice_date:g.date||l.invoice_date,invoice_net:l.invoice_net,payment_date:l.payment_date};
 const issues=agentLineIssues(x,{clientPin:ctx.client.kra_pin});if(issues.length)return {issue:issues[0]};
 const row=one(await tx`insert into erp_private.wht_vat_agent_lines(client_id,project_id,period_month,supplier_pin,supplier_name,invoice_no,invoice_date,invoice_net,payment_date,rate_id,rate,vat_withheld,vat_basis,purchase_row_ids,evidence_reference,prepared_by)
  values(${ctx.cid},${ctx.project.project_id},${x.payment_date.slice(0,7)+'-01'},${x.supplier_pin},${x.supplier_name},${x.invoice_no},${x.invoice_date},${x.invoice_net},${x.payment_date},${r.rule.rate_id},${r.rate},${w.exact},'Matched purchase',${tx.array(g.row_ids)}::uuid[],${evidence.slice(0,500)},${a.staff_id}) returning line_id`);
 return {line_id:row.line_id,recorded:{line_id:row.line_id,...x,purchase_row_ids:g.row_ids}};
}
const lock=(tx:any,cid:string)=>tx`select pg_advisory_xact_lock(hashtextextended(${'wht_vat:'+cid},0))`;
const expectedOf=(all:any[],l:any)=>{const r=ruleFor(all,l.payment_date);return {rate:r.rate,whole:withheldVat(l.invoice_net,r.rate).whole};};
const pick=(g:any)=>({row_ids:g.row_ids,supplier:g.party,supplier_pin:g.pin,invoice_no:g.invoice_no,invoice_date:g.date,taxable:g.taxable});

// Matches the lines and, unless this is a preview, saves the file with what became of each line. Lines recorded or waiting already are counted and left out.
async function take(tx:any,a:any,ctx:any,lines:any[],file:{name:string,sha:string|null},save:boolean){
 const all=await rules(tx),no=await notAgent(tx,ctx.cid,lines.map(l=>l.payment_date));if(no)fail(400,no);
 for(const at of new Set(lines.map(l=>l.payment_date))){const r=ruleFor(all,at);if(r.error)fail(400,r.error);}
 if(save)await lock(tx,ctx.cid);
 const invoices=purchaseInvoices(await purchases(tx,ctx.cid,[...new Set(lines.map(l=>l.invoice_no))])),have=[...await recorded(tx,ctx.cid)];
 const same=(l:any)=>[l.supplier_pin,invoiceKey(l.invoice_no),day(l.payment_date),cents(l.invoice_net)].join('|');
 const waiting=new Set((await tx`select supplier_pin,invoice_no,payment_date,invoice_net from erp_private.wht_vat_upload_lines where client_id=${ctx.cid} and state in('Held','Exception','Awaiting confirmation')`).map(same));
 const results:any[]=[];
 for(const l of lines){
  const m:any=waiting.has(same(l))?{state:'Duplicate',code:'WAITING',reason:'This payment is uploaded already and waits below.'}:matchLine(l,invoices,have,{expected:expectedOf(all,l)});
  if(m.state==='Recorded')have.push({...l,purchase_row_ids:m.invoice.row_ids});else if(m.state!=='Duplicate')waiting.add(same(l));
  results.push({l,m});
 }
 const kept=results.filter(x=>x.m.state!=='Duplicate'),duplicates=results.length-kept.length;
 if(save&&kept.length){
  const up=one(await tx`insert into erp_private.wht_vat_uploads(client_id,project_id,file_name,file_sha256,line_count,duplicate_count,uploaded_by) values(${ctx.cid},${ctx.project.project_id},${file.name},${file.sha},${results.length},${duplicates},${a.staff_id}) returning upload_id`);
  for(const x of kept){
   let id=null;if(x.m.state==='Recorded'){const r:any=await record(tx,a,ctx,all,x.l,x.m.invoice,`${file.name}, line ${x.l.source_row}`);if(r.issue)x.m={state:'Exception',code:'LINE_REFUSED',reason:r.issue};else id=r.line_id;}
   await tx`insert into erp_private.wht_vat_upload_lines(upload_id,client_id,project_id,source_row,supplier_pin,supplier_name,invoice_no,invoice_date,invoice_net,payment_date,file_rate,file_withheld,state,reason_code,reason,agent_line_id)
    values(${up.upload_id},${ctx.cid},${ctx.project.project_id},${x.l.source_row},${x.l.supplier_pin},${x.l.supplier_name},${x.l.invoice_no},${x.l.invoice_date},${x.l.invoice_net},${x.l.payment_date},${x.l.file_rate},${x.l.file_withheld},${x.m.state},${x.m.code},${x.m.reason},${id})`;
  }
 }
 const codes=await codesOf(tx,ctx.cid,kept.flatMap(x=>x.m.state==='Recorded'?x.m.invoice.row_ids:[])),n=(s:string)=>results.filter(x=>x.m.state===s).length;
 const view=results.map(x=>withCodes({source_row:x.l.source_row,supplier_pin:x.l.supplier_pin,supplier_name:x.m.invoice?.party||x.l.supplier_name,invoice_no:x.l.invoice_no,payment_date:x.l.payment_date,invoice_net:x.l.invoice_net,vat_whole:expectedOf(all,x.l).whole,state:x.m.state,reason:x.m.reason,purchase_row_ids:x.m.state==='Recorded'?x.m.invoice.row_ids:[]},codes));
 return {saved:save&&kept.length>0,counts:{lines:results.length,recorded:n('Recorded'),held:n('Held'),exceptions:n('Exception'),duplicates,codes_open:view.filter(x=>x.state==='Recorded'&&x.code_state!=='Inherited').length},withheld:view.filter(x=>x.state==='Recorded').reduce((s,x)=>s+x.vat_whole,0),waiting_vat:view.filter(x=>['Held','Exception'].includes(x.state)).reduce((s,x)=>s+x.vat_whole,0),lines:view.slice(0,500)};
}
const plain=(c:any)=>{const v=c.value;return v&&typeof v==='object'&&!(v instanceof Date)?'formula' in v?(v as any).result??'':'richText' in v?(v as any).richText.map((t:any)=>t.text).join(''):v:v;};
export async function whtVatUpload(tx:any,a:any,f:FormData){
 if(['INTERN','ADMIN'].includes(a.category_code))fail(403,'Withholding VAT is handled by staff preparers.');
 const mode=String(f.get('mode')||'preview');if(!['preview','load'].includes(mode))fail(400,'Choose preview or load.');
 const ctx=await context(tx,{project_id:f.get('project_id')});if(ctx.project.status==='Archived')fail(400,'Archived projects retain read-only history.');
 const file=f.get('file');if(!(file instanceof File))fail(400,'Choose the completed KRA withholding VAT template.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(fileType(file.name,bytes)!=='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')fail(400,'Use an XLSX workbook. Save the KRA workbook as .xlsx first.');checkWorkbookZip(bytes);
 const names=(await readWorkbookSheet(bytes,null)).sheets.map((s:any)=>String(s.name)),name=names.find((n:string)=>n===TEMPLATE_SHEET)||(names.length===1?names[0]:'');
 if(!name)fail(400,`The workbook needs the sheet "${TEMPLATE_SHEET}" of the KRA withholding VAT return.`);
 const sheet=(await readWorkbookSheet(bytes,name)).sheet;if(sheet.rowCount>10000)fail(400,'The sheet has more than 10,000 rows. Remove the empty ones.');
 const grid=Array.from({length:sheet.rowCount},(_,r)=>Array.from({length:Math.min(sheet.columnCount,40)},(_,c)=>plain(sheet.getRow(r+1).getCell(c+1))));
 const t=readTemplate(grid,{today:today(),clientPin:ctx.client.kra_pin});if(t.problem)fail(400,t.problem);
 if(t.errors.length)return {status:'VALIDATION_FAILED',message:'Nothing was recorded. Correct these cells and upload the file again.',errors:t.errors.slice(0,200),error_count:t.errors.length};
 const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
 return {status:mode==='load'?'LOADED':'PREVIEW',codes_ignored:t.codes_ignored,...await take(tx,a,ctx,t.lines,{name:text(file.name,200),sha},mode==='load')};
}
async function openLine(tx:any,cid:string,id:any,states:string[]){
 const l=one(await tx`select u.*,f.file_name from erp_private.wht_vat_upload_lines u join erp_private.wht_vat_uploads f using(upload_id) where u.line_id=${uuid(id)} and u.client_id=${cid} for update of u`);
 if(!states.includes(l.state))fail(409,'This line changed since you opened it. Refresh the page.');
 return {...l,invoice_date:day(l.invoice_date),payment_date:day(l.payment_date),invoice_net:Number(l.invoice_net),file_rate:l.file_rate==null?null:Number(l.file_rate),file_withheld:l.file_withheld==null?null:Number(l.file_withheld)};
}
// Bank payments mapped to 21030 with money that is not linked to a month yet.
async function bankLines(tx:any,cid:string){
 return (await tx`select w.row_id,coalesce(nullif(w.normalized->>'date',''),b.period_end::text) as date,w.normalized->>'description' as description,w.normalized->>'reference' as reference,(w.normalized->>'debit')::numeric as paid,
   coalesce((select sum(amount) from erp_private.wht_vat_remittances x where x.bank_row_id=w.row_id and x.removed_at is null),0)+coalesce((select sum(amount) from erp_private.tax_payment_links x where x.bank_row_id=w.row_id and x.removed_at is null),0) as linked
  from erp_private.workbook_rows w join erp_private.workbook_batches b using(batch_id) where w.client_id=${cid} and w.dataset='Bank' and w.account_code=${LIABILITY} and b.archived_at is null and not w.is_split_parent and coalesce(nullif(w.normalized->>'debit','')::numeric,0)>0
  order by 2 desc,w.row_id limit 500`).map((r:any)=>({...r,date:day(r.date),paid:Number(r.paid),unlinked:(cents(r.paid)-cents(r.linked))/100})).filter((r:any)=>r.unlinked>0);
}
async function positions(tx:any,cid:string){
 const lines=await tx`select line_id,payment_date,vat_whole from erp_private.wht_vat_agent_lines where client_id=${cid} and status='Active'`,links=await tx`select link_id,period_month,bank_row_id,amount,prn,linked_at,erp_private.reviewer_label(linked_by) as linked_name from erp_private.wht_vat_remittances where client_id=${cid} and removed_at is null order by linked_at`;
 return {months:monthPositions(lines,links,today()),links};
}
const journalState=(j:any)=>!j?'Not in a journal':j.reversed?'Reversed':j.status;
const journalsOf=(tx:any,ids:string[])=>ids.length?tx`select j.journal_id,j.reference,j.status,exists(select 1 from erp_private.ledger_journals r where r.reversal_of=j.journal_id and r.status='Posted') as reversed from erp_private.ledger_journals j where j.journal_id=any(${tx.array(ids)}::uuid[])`:[];

export async function whtVatAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(['INTERN','ADMIN'].includes(a.category_code))fail(403,'Withholding VAT is handled by staff preparers.');
 const {project,client,cid}=await context(tx,p);
 if(p.action==='whtvat_read'){
  const month=monthOf(p.month),all=await rules(tx);
  const credits=await tx`select credit_id,period_start,period_end,source_reference,erp_amount,itax_amount,status,claimed_in_case_id from erp_private.tax_credit_entries where client_id=${cid} and credit_type='WHT_VAT' and status<>'REJECTED' order by period_start desc,created_at desc limit 60`;
  const ids=credits.map((c:any)=>c.credit_id),lines=ids.length?await tx`select line_id,credit_id,withholder_pin,withholder_name,certificate_no,certificate_date,invoice_no,invoice_date,invoice_net,vat_withheld from erp_private.wht_vat_certificate_lines where credit_id=any(${ids}::uuid[]) order by certificate_date,invoice_no`:[];
  const sales=(await tx`select distinct l.invoice_no from erp_private.kra_csv_lines l join erp_private.kra_csv_batches b on b.batch_id=l.batch_id where l.client_id=${cid} and b.side='Sales' and not exists(select 1 from erp_private.kra_csv_batches n where n.supersedes_batch_id=b.batch_id) limit 20000`).map((x:any)=>x.invoice_no);
  const mine=(c:any)=>lines.filter((l:any)=>l.credit_id===c.credit_id).map(out);
  const lastDay=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10),rule=ruleFor(all,lastDay);
  const raw=await agentLines(tx,cid,month),waiting=await tx`select u.line_id,u.source_row,u.supplier_pin,u.supplier_name,u.invoice_no,u.invoice_date,u.invoice_net,u.payment_date,u.state,u.reason_code,u.reason,u.chosen_row_ids,u.chosen_by,u.chosen_reason,u.settled_note,f.file_name,erp_private.reviewer_label(u.chosen_by) as chosen_name
   from erp_private.wht_vat_upload_lines u join erp_private.wht_vat_uploads f using(upload_id) where u.client_id=${cid} and u.state in('Held','Exception','Awaiting confirmation') order by u.payment_date,u.source_row limit 500`;
  const choices=waiting.filter((l:any)=>CHOOSABLE.includes(l.reason_code)),invoices=choices.length?purchaseInvoices(await purchases(tx,cid,[...new Set(choices.map((l:any)=>l.invoice_no))] as string[])):[];
  const codes=await codesOf(tx,cid,raw.filter((l:any)=>l.status==='Active').flatMap((l:any)=>l.purchase_row_ids||[])),journals=await journalsOf(tx,[...new Set(raw.map((l:any)=>l.journal_id).filter(Boolean))] as string[]);
  const schedule=raw.map((l:any)=>{const j=journals.find((x:any)=>x.journal_id===l.journal_id);return {...withCodes(l,codes),journal_state:journalState(j),journal_reference:j?.reference||null,pay_by:payBy(l.payment_date)};});
  const active=schedule.filter((l:any)=>l.status==='Active'),no=await notAgent(tx,cid,[lastDay]),chart=await approvedChart(tx,cid,lastDay);
  const {months,links}=await positions(tx,cid),bank=await bankLines(tx,cid),exact=exactRemittances(months,bank);
  const ledger=(await tx`select coalesce(sum(x.credit-x.debit),0) as balance,count(*)::int as n from erp_private.ledger_lines x join erp_private.ledger_journals j using(journal_id) join erp_private.ledger_periods p on p.period_id=j.period_id
   where p.client_id=${cid} and ${lastDay}::date between p.starts_on and p.ends_on and j.status='Posted' and x.account_code=${LIABILITY} and j.journal_date<=${lastDay}::date`)[0];
  const upTo=months.filter((m:any)=>m.month<=month),register=upTo.reduce((s:number,m:any)=>s+cents(m.withheld),0),paidBy=(await tx`select coalesce(sum(r.amount),0) as paid from erp_private.wht_vat_remittances r join erp_private.workbook_rows w on w.row_id=r.bank_row_id join erp_private.workbook_batches b using(batch_id)
   where r.client_id=${cid} and r.removed_at is null and coalesce(nullif(w.normalized->>'date',''),b.period_end::text)<=${lastDay}`)[0].paid;
  return {month,client_pin:client.kra_pin||null,rate:rule.error?{error:rule.error}:{rate:rule.rate,label:rule.rule.label,rate_id:rule.rule.rate_id,effective_from:day(rule.rule.effective_from),effective_to:day(rule.rule.effective_to)},
   credits:credits.map((c:any)=>{const l=mine(c);return {credit_id:c.credit_id,period_start:day(c.period_start),period_end:day(c.period_end),source_reference:c.source_reference,erp_amount:Number(c.erp_amount),status:c.status,claimed:!!c.claimed_in_case_id,lines:l,state:certificateState(c,l,sales)};}),
   schedule,schedule_totals:{active:schedule.filter((l:any)=>l.status==='Active').length,exact:schedule.filter((l:any)=>l.status==='Active').reduce((s:number,l:any)=>s+cents(l.vat_withheld),0)/100,whole:schedule.filter((l:any)=>l.status==='Active').reduce((s:number,l:any)=>s+l.vat_whole,0)},
   setup:[{key:'agent',ok:!no,text:no||'Appointed withholding VAT agent, from the verified tax profile.'},{key:'rate',ok:!rule.error,text:rule.error||`Approved rate ${rule.rate}%.`},
     {key:'chart',ok:!!chart?.codes?.has(LIABILITY),text:chart?.codes?.has(LIABILITY)?'21030 is in the approved chart.':'21030, VAT withheld from suppliers, is not in this client\'s approved chart. A Manager adds it before the journal can be posted.'}],
   waiting:waiting.map((l:any)=>{const same=invoices.filter((g:any)=>g.invoice_key===invoiceKey(l.invoice_no)&&(l.reason_code==='PIN_MISSING'?!g.pin:g.pin===l.supplier_pin||!g.pin)),r=ruleFor(all,day(l.payment_date));
     return {line_id:l.line_id,file_name:l.file_name,source_row:l.source_row,supplier_pin:l.supplier_pin,supplier_name:l.supplier_name,invoice_no:l.invoice_no,invoice_date:day(l.invoice_date),invoice_net:Number(l.invoice_net),payment_date:day(l.payment_date),state:l.state,reason:l.reason,returned_note:l.state==='Exception'?l.settled_note||'':'',
      vat_whole:r.error?0:withheldVat(l.invoice_net,r.rate).whole,choices:l.state==='Exception'&&CHOOSABLE.includes(l.reason_code)?same.map(pick):[],chosen:l.state==='Awaiting confirmation'?{by:l.chosen_name,reason:l.chosen_reason,purchase:same.filter((g:any)=>g.row_ids.some((id:string)=>(l.chosen_row_ids||[]).includes(id))).map(pick)[0]||null}:null,
      can_confirm:l.state==='Awaiting confirmation'&&['PARTNER','MANAGER'].includes(a.category_code)&&l.chosen_by!==a.staff_id};}),
   journal:{to_enter:active.filter((l:any)=>['Not in a journal','Reversed'].includes(l.journal_state)).length,drafts:journals.filter((j:any)=>['Draft','Returned'].includes(j.status)).map((j:any)=>j.reference)},
   months:[...months].reverse().slice(0,24),remittances:links.map((x:any)=>({link_id:x.link_id,month:day(x.period_month).slice(0,7),bank_row_id:x.bank_row_id,amount:Number(x.amount),prn:x.prn,linked_name:x.linked_name})),bank:bank.slice(0,100),exact_matches:exact,
   reconciliation:{as_at:lastDay,withheld:register/100,remitted:Number(paidBy),register:(register-cents(paidBy))/100,ledger:Number(ledger.balance),difference:(register-cents(paidBy)-cents(ledger.balance))/100,not_posted:active.filter((l:any)=>l.journal_state!=='Posted').reduce((s:number,l:any)=>s+l.vat_whole,0)}};
 }
 if(p.action==='whtvat_template'){
  const {workbook}=await import('./workbook-file.ts'),bytes=await workbook([[TEMPLATE_SHEET,TEMPLATE_HEADS,[]]]);let str='';for(const b of bytes)str+=String.fromCharCode(b);
  return {name:'KRA_Withholding_VAT_Template.xlsx',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:btoa(str)};
 }
 if(project.status==='Archived')fail(400,'Archived projects retain read-only history.');
 if(p.action==='whtvat_certificate_line'){
  const credit=one(await tx`select credit_id,client_id,project_id,credit_type,status,erp_amount,claimed_in_case_id from erp_private.tax_credit_entries where credit_id=${uuid(p.credit_id)} and client_id=${cid}`);
  if(credit.credit_type!=='WHT_VAT')fail(400,'Invoice lines belong to a withholding VAT credit.');
  if(credit.status==='REJECTED')fail(400,'This credit was rejected. Enter it again as a new credit.');
  if(credit.claimed_in_case_id)fail(409,'Release the credit from the return before changing the invoices it covers.');
  const l:any={withholder_pin:pinOf(p.withholder_pin,'the withholder\'s PIN'),withholder_name:said(p.withholder_name,2,200,'Enter the name of the customer who withheld'),certificate_no:said(p.certificate_no,1,60,'Enter the certificate number'),
   certificate_date:date(p.certificate_date),invoice_no:said(p.invoice_no,1,40,'Enter the sales invoice number exactly as issued'),invoice_date:date(p.invoice_date),invoice_net:money(p.invoice_net,'the invoice amount before VAT'),vat_withheld:money(p.vat_withheld,'the VAT withheld')};
  const issues=certificateLineIssues(l,{clientPin:client.kra_pin});if(issues.length)fail(400,issues[0]);
  const have=(await tx`select coalesce(sum(vat_withheld),0) as total from erp_private.wht_vat_certificate_lines where credit_id=${credit.credit_id}`)[0],after=cents(have.total)+cents(l.vat_withheld);
  if(after>cents(credit.erp_amount))fail(400,`The invoice lines would add up to ${(after/100).toFixed(2)}, more than the credit of ${Number(credit.erp_amount).toFixed(2)}.`);
  if((await tx`select 1 from erp_private.wht_vat_certificate_lines where credit_id=${credit.credit_id} and lower(btrim(invoice_no))=lower(${l.invoice_no}) and lower(btrim(certificate_no))=lower(${l.certificate_no})`).length)fail(409,'This invoice is already linked to this certificate.');
  const row=one(await tx`insert into erp_private.wht_vat_certificate_lines(credit_id,client_id,project_id,withholder_pin,withholder_name,certificate_no,certificate_date,invoice_no,invoice_date,invoice_net,vat_withheld,entered_by)
   values(${credit.credit_id},${cid},${credit.project_id},${l.withholder_pin},${l.withholder_name},${l.certificate_no},${l.certificate_date},${l.invoice_no},${l.invoice_date},${l.invoice_net},${l.vat_withheld},${a.staff_id}) returning line_id`);
  return {line_id:row.line_id,linked_total:after/100,credit_amount:Number(credit.erp_amount)};
 }
 const ctx={project,client,cid};
 if(p.action==='whtvat_agent_add'){
  // One payment typed in: the same matching as an uploaded line, so it is recorded only from its purchase.
  const l={source_row:1,supplier_pin:pinOf(p.supplier_pin,'the supplier PIN'),supplier_name:text(p.supplier_name||'',200,false),invoice_no:said(p.invoice_no,1,40,'Enter the supplier invoice number'),invoice_date:date(p.invoice_date),invoice_net:money(p.invoice_net,'the invoice amount before VAT'),payment_date:date(p.payment_date),file_rate:null,file_withheld:null};
  const issues=agentLineIssues({...l,supplier_name:l.supplier_name||'Supplier'},{clientPin:client.kra_pin});if(issues.length)fail(400,issues[0]);if(l.payment_date>today())fail(400,'The payment date has not come yet.');
  const r=await take(tx,a,ctx,[l],{name:'Typed in: '+said(p.evidence_reference,3,150,'Give the evidence reference: the payment advice or bank reference'),sha:null},true);
  if(!r.saved)fail(409,r.lines[0].reason);return {...r.lines[0],month:l.payment_date.slice(0,7)};
 }
 if(p.action==='whtvat_recheck'){
  // Held lines and exceptions are matched again, for example after the missing purchase was uploaded or its codes were corrected.
  await lock(tx,cid);const rows=await tx`select line_id from erp_private.wht_vat_upload_lines where client_id=${cid} and project_id=${project.project_id} and state in('Held','Exception') order by payment_date,source_row limit 2000`;
  const all=await rules(tx),lines:any[]=[];for(const r of rows)lines.push(await openLine(tx,cid,r.line_id,['Held','Exception']));
  const invoices=purchaseInvoices(await purchases(tx,cid,[...new Set(lines.map(l=>l.invoice_no))])),have=[...await recorded(tx,cid)];let done=0;
  for(const l of lines){
   const rule=ruleFor(all,l.payment_date),no=rule.error||await notAgent(tx,cid,[l.payment_date]);
   let m:any=no?{state:'Exception',code:'NOT_READY',reason:no}:matchLine(l,invoices,have,{expected:expectedOf(all,l)}),id=null;
   if(m.state==='Duplicate')m={state:'Exception',code:'RECORDED',reason:'This payment is recorded already. Withdraw this line.'};
   if(m.state==='Recorded'){const r:any=await record(tx,a,ctx,all,l,m.invoice,`${l.file_name}, line ${l.source_row}`);if(r.issue)m={state:'Exception',code:'LINE_REFUSED',reason:r.issue};else{id=r.line_id;have.push(r.recorded);done++;}}
   if(m.state!==l.state||m.code!==l.reason_code||m.reason!==l.reason)await tx`update erp_private.wht_vat_upload_lines set state=${m.state},reason_code=${m.code},reason=${m.reason},agent_line_id=${id} where line_id=${l.line_id}`;
  }
  return {checked:lines.length,recorded:done,still_open:lines.length-done};
 }
 if(p.action==='whtvat_choose'){
  const l=await openLine(tx,cid,p.line_id,['Exception']),ids=(Array.isArray(p.row_ids)?p.row_ids:[]).slice(0,50).map(uuid),reason=said(p.reason,10,500,'Say how you know this is the same invoice');
  if(!CHOOSABLE.includes(l.reason_code))fail(400,'This line needs a correction, not a choice of purchase. Withdraw it and upload the corrected line.');
  const g=purchaseInvoices(await purchases(tx,cid,[l.invoice_no])).find((x:any)=>x.row_ids.length===ids.length&&x.row_ids.every((id:string)=>ids.includes(id)));
  if(!g||g.pin&&g.pin!==l.supplier_pin)fail(400,'Choose a purchase of this supplier with this invoice number.');
  await tx`update erp_private.wht_vat_upload_lines set state='Awaiting confirmation',chosen_row_ids=${tx.array(ids)}::uuid[],chosen_by=${a.staff_id},chosen_reason=${reason} where line_id=${l.line_id}`;
  return {ok:true};
 }
 if(p.action==='whtvat_confirm'){
  await lock(tx,cid);const l=await openLine(tx,cid,p.line_id,['Awaiting confirmation']);
  if(!['PARTNER','MANAGER'].includes(a.category_code)||l.chosen_by===a.staff_id)fail(403,'A Manager or Partner other than the person who chose the purchase confirms it.');
  if(p.decision==='return'){const note=said(p.note,10,500,'Say why the purchase is not the right one');
   await tx`update erp_private.wht_vat_upload_lines set state='Exception',settled_by=${a.staff_id},settled_at=now(),settled_note=${note} where line_id=${l.line_id}`;return {returned:true};}
  if(p.decision!=='confirm')fail(400,'Choose confirm or return.');
  const all=await rules(tx),rule=ruleFor(all,l.payment_date),no=rule.error||await notAgent(tx,cid,[l.payment_date]);if(no)fail(400,no);
  const m:any=matchLine(l,purchaseInvoices(await purchases(tx,cid,[l.invoice_no])),await recorded(tx,cid),{expected:expectedOf(all,l),chosen:l.chosen_row_ids});if(m.state!=='Recorded')fail(409,m.reason);
  const r:any=await record(tx,a,ctx,all,l,{...m.invoice,pin:m.invoice.pin||l.supplier_pin},`${l.file_name}, line ${l.source_row}`);if(r.issue)fail(400,r.issue);
  await tx`update erp_private.wht_vat_upload_lines set state='Recorded',reason_code='',reason='',agent_line_id=${r.line_id},settled_by=${a.staff_id},settled_at=now(),settled_note=${text(p.note||'',500,false)} where line_id=${l.line_id}`;
  return {line_id:r.line_id,month:l.payment_date.slice(0,7)};
 }
 if(p.action==='whtvat_withdraw'){
  const l=await openLine(tx,cid,p.line_id,OPEN),note=said(p.reason,10,500,'Say why this line is withdrawn');
  await tx`update erp_private.wht_vat_upload_lines set state='Withdrawn',settled_by=${a.staff_id},settled_at=now(),settled_note=${note} where line_id=${l.line_id}`;return {withdrawn:true};
 }
 if(p.action==='whtvat_journal'){
  // One draft for the month's lines that are in no journal yet. An open draft of the month is written again instead of adding another.
  const month=monthOf(p.month),end=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);await lock(tx,cid);
  const l=(await tx`select period_id,status from erp_private.ledger_periods where project_id=${project.project_id} and ${end}::date between starts_on and ends_on`)[0];
  if(!l)fail(400,'This project has no financial year in the ledger for this month. A Manager opens the year in the client ledger first.');if(l.status!=='Open')fail(400,'This financial year is closed, so no journal can be added.');
  const draft=(await tx`select journal_id,reference from erp_private.ledger_journals where project_id=${project.project_id} and period_id=${l.period_id} and status in('Draft','Returned') and generated and source_snapshot->>'kind'='Withholding VAT' and source_snapshot->>'month'=${month} order by created_at limit 1 for update`)[0];
  const lines=(await tx`select w.* from erp_private.wht_vat_agent_lines w where w.client_id=${cid} and w.project_id=${project.project_id} and w.period_month=${month+'-01'} and w.status='Active' and w.purchase_row_ids is not null
   and (w.journal_id is null or w.journal_id=${draft?.journal_id??null}::uuid or exists(select 1 from erp_private.ledger_journals r where r.reversal_of=w.journal_id and r.status='Posted'))`);
  if(!lines.length)fail(400,'Every line of this month is in a journal already.');
  const entries=journalLines(lines,month),owed=entries.at(-1)!.credit,codes=await codesOf(tx,cid,lines.flatMap((x:any)=>x.purchase_row_ids));
  const snapshot={kind:'Withholding VAT',month,cents:cents(owed),lines:lines.map((x:any)=>({line_id:x.line_id,supplier_pin:x.supplier_pin,invoice_no:x.invoice_no,vat:Number(x.vat_whole),purchase_row_ids:x.purchase_row_ids,codes:x.purchase_row_ids.map((id:string)=>codes.get(id)).filter((c:any)=>c?.state==='Inherited').map((c:any)=>`${c.routing_code} / ${c.tb_code}`)}))};
  const evidence=`Withholding VAT schedule ${month}: ${lines.length} payment${lines.length===1?'':'s'}, each linked to its purchase invoice`,description=`VAT withheld from suppliers ${month}, owed to KRA`;
  let id=draft?.journal_id,reference=draft?.reference;
  if(!id){
   const n=(await tx`select count(*)::int as n from erp_private.ledger_journals where period_id=${l.period_id} and reference like ${'WHTVAT-'+month+'%'}`)[0].n;reference=`WHTVAT-${month}${n?'-'+(n+1):''}`;
   id=one(await tx`insert into erp_private.ledger_journals(period_id,project_id,kind,journal_date,reference,description,evidence,source_snapshot,generated,prepared_by,last_prepared_by)
    values(${l.period_id},${project.project_id},'Adjustment',${end}::date,${reference},${description},${evidence},${tx.json(snapshot)}::jsonb,true,${a.staff_id},${a.staff_id}) returning journal_id`).journal_id;
   await tx`insert into erp_private.ledger_sources(source_kind,source_key,journal_id,project_id) values('Withholding VAT',${id},${id},${project.project_id})`;
  }
  await writeLines(tx,id,project.project_id,entries);
  if(draft){await tx`update erp_private.ledger_lines set debit=0,credit=0,description='Unused draft line retained in audit history' where journal_id=${id} and line_no>${entries.length} and debit+credit>0`;
   await tx`update erp_private.ledger_journals set source_snapshot=${tx.json(snapshot)}::jsonb,evidence=${evidence},last_prepared_by=${a.staff_id},status='Draft' where journal_id=${id}`;}
  const fresh=lines.filter((x:any)=>x.journal_id!==id).map((x:any)=>x.line_id);if(fresh.length)await tx`update erp_private.wht_vat_agent_lines set journal_id=${id} where line_id=any(${tx.array(fresh)}::uuid[])`;
  return {journal_id:id,reference,lines:lines.length,amount:owed,refreshed:!!draft};
 }
 if(p.action==='whtvat_remit_match'){
  await lock(tx,cid);const {months}=await positions(tx,cid),pairs=exactRemittances(months,await bankLines(tx,cid));if(!pairs.length)fail(400,'No bank payment equals what one month still owes. Choose the payment for the month instead.');
  for(const x of pairs)await tx`insert into erp_private.wht_vat_remittances(client_id,project_id,period_month,bank_row_id,amount,linked_by) values(${cid},${project.project_id},${x.month+'-01'},${x.bank_row_id},${x.amount},${a.staff_id})`;
  return {linked:pairs.length};
 }
 if(p.action==='whtvat_remit_link'){
  await lock(tx,cid);const month=monthOf(p.month),{months}=await positions(tx,cid),m=months.find((x:any)=>x.month===month),b=(await bankLines(tx,cid)).find((x:any)=>x.row_id===uuid(p.bank_row_id));
  if(!b)fail(400,'Choose a bank payment that is mapped to 21030 and not linked in full.');if(!m||m.balance<=0)fail(400,'Nothing is still to be paid to KRA for this month.');
  const amount=p.amount===undefined||p.amount===''||p.amount===null?Math.min(m.balance,b.unlinked):money(p.amount,'the amount for this month');
  if(cents(amount)>cents(b.unlinked))fail(400,`Only ${b.unlinked.toFixed(2)} of this payment is not linked yet.`);if(cents(amount)>cents(m.balance))fail(400,`Only ${m.balance.toFixed(2)} is still to be paid for ${month}.`);
  const prn=text(p.prn||'',60,false).trim()||null;if(prn&&!/^[A-Za-z0-9-]{3,60}$/.test(prn))fail(400,'The PRN is the KRA payment number: letters and digits only.');
  return one(await tx`insert into erp_private.wht_vat_remittances(client_id,project_id,period_month,bank_row_id,amount,prn,linked_by) values(${cid},${project.project_id},${month+'-01'},${b.row_id},${amount},${prn},${a.staff_id}) returning link_id`);
 }
 if(p.action==='whtvat_remit_unlink'){
  const x=one(await tx`select link_id from erp_private.wht_vat_remittances where link_id=${uuid(p.link_id)} and client_id=${cid} and removed_at is null`),reason=said(p.reason,10,1000,'Say why this link is removed');
  await tx`update erp_private.wht_vat_remittances set removed_by=${a.staff_id},removed_at=now(),removed_reason=${reason} where link_id=${x.link_id}`;return {removed:true};
 }
 if(p.action==='whtvat_agent_void'){
  const l=one(await tx`select line_id,status,journal_id from erp_private.wht_vat_agent_lines where line_id=${uuid(p.line_id)} and client_id=${cid}`);
  if(l.status!=='Active')fail(409,'This line is already voided.');
  const j=(await journalsOf(tx,l.journal_id?[l.journal_id]:[]))[0],state=journalState(j);if(['Submitted','Posted'].includes(state))fail(409,`This line is in journal ${j.reference}, which is ${state.toLowerCase()}. Return or reverse the journal first.`);
  const reason=said(p.reason,10,500,'Say why this line is voided');
  await tx`update erp_private.wht_vat_agent_lines set status='Voided',void_reason=${reason},voided_by=${a.staff_id},voided_at=now() where line_id=${l.line_id}`;
  return {voided:true,draft:state==='Draft'||state==='Returned'?j.reference:null};
 }
 // whtvat_agent_export
 const month=monthOf(p.month),lines=await agentLines(tx,cid,month);
 const {whtVatFile}=await import('./wht-vat-export.ts');
 const f=await whtVatFile(client,month,lines);
 await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'exports','DOWNLOAD',${cid},${tx.json({kind:'WHTVAT',name:f.name,month,lines:f.count})})`;
 return {name:f.name,mime:f.mime,base64:f.base64,issues:f.issues};
}
