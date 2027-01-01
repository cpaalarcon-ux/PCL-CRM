import {fail,text,uuid} from './validation.mjs';
// What stands behind a journal: its files, its source lines, recorded evidence and who did what. The database decides whether it may be posted (journal_support_problem).
export const EVIDENCE_TYPES=['Sales invoices or eTIMS list','VAT return or KRA acknowledgement','Withholding VAT certificates','Bank or payment record','Contract or agreement','Client schedule','Other document'];
const ACTIONS=['ledger_evidence_read','ledger_evidence_add','ledger_evidence_withdraw'];
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10),when=(v:any)=>v?new Date(v).toISOString():null,kes=(c:any)=>c==null?null:Number(c)/100;
const cents=(v:any,what:string)=>{const n=Number(String(v??'').replaceAll(',','').trim());if(String(v??'').trim()===''||!Number.isFinite(n)||Math.abs(n)>1e12)fail(400,`Enter the ${what} shown by the evidence, as a number.`);return Math.round(n*100);};
async function one(tx:any,id:any){const j=(await tx`select j.*,p.client_id from erp_private.ledger_journals j join erp_private.projects p on p.project_id=j.project_id where j.journal_id=${uuid(id)}::uuid`)[0];if(!j)fail(403,'You do not have access to this journal.');return j;}
// The other months made from the same sales file, so that one document can support them together.
const siblings=(tx:any,j:any)=>j.source_snapshot?.kind==='Period import'&&j.kind==='Sales'?tx`select j.journal_id,j.reference,j.journal_date,j.status from erp_private.ledger_journals j where j.project_id=${j.project_id} and j.kind='Sales' and j.source_snapshot->>'import_id'=${j.source_snapshot.import_id} order by j.journal_date,j.reference limit 24`:[];
export async function journalEvidenceAction(tx:any,a:any,p:any):Promise<any>{
 if(!ACTIONS.includes(p.action))return undefined;
 if(p.action==='ledger_evidence_withdraw'){
  const reason=text(p.reason,1000).trim();if(reason.length<10)fail(400,'Say why this evidence is withdrawn, in at least 10 characters.');
  const r=await tx`update erp_private.journal_evidence set withdrawn_by=${a.staff_id},withdrawn_at=now(),withdrawn_reason=${reason} where evidence_id=${uuid(p.evidence_id)}::uuid and withdrawn_by is null returning journal_id`;
  if(!r.length)fail(403,'Only the person who recorded this evidence, a Manager or a Partner can withdraw it.');
  return {ok:true};
 }
 const j=await one(tx,p.journal_id),writer=!['INTERN','ADMIN'].includes(a.category_code);
 if(p.action==='ledger_evidence_add'){
  if(!writer)fail(403,'Assigned accounting staff record evidence.');
  if(!EVIDENCE_TYPES.includes(p.evidence_type))fail(400,'Choose what kind of evidence this is.');
  const reference=text(p.reference||'',500,false).trim(),note=text(p.note||'',2000,false).trim(),doc=p.document_id?uuid(p.document_id):null;
  if(!doc&&reference.length<10)fail(400,'Choose the file, or write where the evidence is kept (at least 10 characters).');
  if(doc&&!(await tx`select 1 from erp_private.documents where document_id=${doc}::uuid and client_id=${j.client_id} and deleted_at is null and archived_at is null`).length)fail(400,'Choose a file of this client that is still in use.');
  const items=Array.isArray(p.items)?p.items.slice(0,24):[],allowed=new Set((await siblings(tx,j)).map((x:any)=>x.journal_id)),sales=j.kind==='Sales';let made=0;
  const save=(id:string,net:number|null,vat:number|null)=>tx`insert into erp_private.journal_evidence(journal_id,project_id,evidence_type,document_id,reference,net_cents,vat_cents,note,recorded_by) values(${id}::uuid,${j.project_id},${p.evidence_type},${doc},${reference},${net},${vat},${note},${a.staff_id})`;
  if(sales){
   for(const x of items){const id=uuid(x.journal_id);if(id!==j.journal_id&&!allowed.has(id))fail(400,'Choose months of the same sales file.');if(String(x.net??'').trim()===''&&String(x.vat??'').trim()==='')continue;await save(id,cents(x.net,'net sales'),cents(x.vat,'VAT'));made++;}
   if(!made)fail(400,'Enter the net sales and VAT that the evidence shows, for at least one month.');
  }else{await save(j.journal_id,null,null);made=1;}
  return {ok:true,recorded:made};
 }
 const s=j.source_snapshot||{},[support]=await tx`select * from erp_private.journal_support_read(${j.journal_id}::uuid)`,[sum]=await tx`select coalesce(sum(debit),0)::float8 debit,coalesce(sum(credit),0)::float8 credit,count(*)::int n from erp_private.ledger_lines where journal_id=${j.journal_id}`;
 let sources:any[]=[],rows:any=null,basis='';
 if(s.kind==='Workbook'){
  sources=await tx`select b.document_id,coalesce(d.file_name,'File you cannot open') file_name,d.document_id is not null can_open,string_agg(distinct b.sheet_name,', ') sheet,min(b.period_start) starts_on,max(b.period_end) ends_on,count(*)::int lines from erp_private.ledger_sources x join erp_private.workbook_rows r on r.row_id::text=x.source_key join erp_private.workbook_batches b on b.batch_id=r.batch_id left join erp_private.documents d on d.document_id=b.document_id where x.journal_id=${j.journal_id} and x.source_kind='Workbook row' group by 1,2,3 order by min(b.period_start)`;
  rows=(await tx`select count(*)::int lines,count(*) filter(where coalesce(r.normalized->>'invoice','')<>'')::int with_invoice,count(*) filter(where r.normalized->>'vat' is null)::int vat_missing,count(*) filter(where v.decision='Confirmed' and v.source_revision=r.revision)::int reviewed from erp_private.ledger_sources x join erp_private.workbook_rows r on r.row_id::text=x.source_key left join erp_private.tax_row_reviews v on v.row_id=r.row_id where x.journal_id=${j.journal_id} and x.source_kind='Workbook row'`)[0];
  basis='Made from the lines of the uploaded file. Each line keeps its invoice number.';
 }else if(s.kind==='Period import'){
  const i=(await tx`select i.status,i.kind,i.starts_on,i.ends_on,i.document_id,i.payload->>'vat_calculated' calc,i.reviewed_by,d.file_name,d.document_id is not null can_open from erp_private.period_imports i left join erp_private.documents d on d.document_id=i.document_id where i.import_id=${uuid(s.import_id)}::uuid`)[0];
  if(i){sources=[{document_id:i.document_id,file_name:i.file_name||(i.document_id?'File you cannot open':'Typed in Nexus, no file'),can_open:i.can_open,starts_on:i.starts_on,ends_on:i.ends_on,status:i.status,checked_by:i.reviewed_by}];
   basis=i.kind==='Sales'?(i.calc==='true'?'The file holds net sales only. Nexus worked out the VAT from the sales category, so the file does not show the VAT charged.':'The file holds net sales and VAT for each category. It is a summary, not a list of invoices.'):'Made from the payroll summary, recalculated by Nexus.';}
 }else if(s.kind==='Excel'){sources=await tx`select document_id,file_name,true can_open from erp_private.documents where document_id=${uuid(s.document_id)}::uuid`;basis='Made from the uploaded opening trial balance.';}
 else basis=!s.kind||s.kind==='Payroll control'?'Typed by hand. Nothing in Nexus supports it except the evidence written here.':`Made by Nexus from: ${s.kind}.`;
 const evidence=await tx`select e.evidence_id,e.evidence_type,e.document_id,d.file_name,d.document_id is not null can_open,e.reference,e.net_cents,e.vat_cents,e.note,e.recorded_by,erp_private.colleague_label(e.recorded_by) recorded_name,e.recorded_at,e.withdrawn_at,e.withdrawn_reason,erp_private.colleague_label(e.withdrawn_by) withdrawn_name from erp_private.journal_evidence e left join erp_private.documents d on d.document_id=e.document_id where e.journal_id=${j.journal_id} order by e.recorded_at`;
 const twins=await tx`select j2.reference,j2.status from erp_private.ledger_journals j2 where j2.period_id=${j.period_id} and j2.journal_id<>${j.journal_id} and j2.kind=${j.kind} and j2.journal_date=${j.journal_date} and j2.status<>'Returned' and j2.kind not in('Reversal','Year close') and (select coalesce(sum(debit),0) from erp_private.ledger_lines where journal_id=j2.journal_id)=${sum.debit}::numeric and not exists(select 1 from erp_private.ledger_journals b where b.reversal_of=j2.journal_id and b.status='Posted') limit 5`;
 const names=(await tx`select erp_private.colleague_label(${j.prepared_by}) prepared,erp_private.colleague_label(${j.last_prepared_by}) sent,erp_private.colleague_label(${j.checked_by}) checked,erp_private.colleague_label(${j.reviewed_by}) reviewed`)[0];
 const active=evidence.filter((e:any)=>!e.withdrawn_at),posted=j.status==='Posted',stop=support.problem&&!posted;
 const checks=[
  {label:'Debits equal credits',state:Math.abs(sum.debit-sum.credit)<0.005&&sum.n?'ok':'stop',detail:sum.n?'':'There are no lines.'},
  {label:'Evidence for the amounts',state:stop?'stop':support.problem?'look':'ok',detail:support.problem?(posted?'Posted before this check existed. ':'')+support.problem:active.some((e:any)=>e.net_cents!=null)?'Net and VAT agree with the recorded evidence.':basis},
  ...(rows?[{label:'Source lines reviewed',state:rows.reviewed===rows.lines?'ok':'look',detail:`${rows.reviewed} of ${rows.lines} lines have a current review; ${rows.with_invoice} have an invoice number${rows.vat_missing?`; ${rows.vat_missing} have no VAT amount in the file`:''}.`}]:[]),
  ...(s.kind==='Period import'&&sources[0]?[{label:'Sales or payroll summary',state:sources[0].status==='Confirmed'?'ok':'look',detail:sources[0].status==='Confirmed'?'Confirmed by a reviewer.':'Not confirmed yet. Posting this journal also confirms the summary.'}]:[]),
  {label:'Recorded only once',state:twins.length?'look':'ok',detail:twins.length?`Same kind, date and total as ${twins.map((x:any)=>`${x.reference} (${x.status})`).join(', ')}. Check that it is not a duplicate.`:''}];
 const trail=[{step:'Prepared',who:names.prepared||'Nexus',at:when(j.created_at)},...evidence.flatMap((e:any)=>[{step:'Evidence recorded',who:e.recorded_name,at:when(e.recorded_at),note:e.evidence_type},...(e.withdrawn_at?[{step:'Evidence withdrawn',who:e.withdrawn_name,at:when(e.withdrawn_at),note:e.withdrawn_reason}]:[])]),
  ...(j.checked_by?[{step:'Checked',who:names.checked,at:when(j.checked_at),note:j.check_note}]:[])].sort((x:any,y:any)=>String(x.at).localeCompare(String(y.at)));
 if(j.reviewed_by&&['Posted','Returned'].includes(j.status))trail.push({step:j.status,who:names.reviewed,at:when(j.updated_at),note:j.review_note});
 else if(j.status==='Submitted')trail.push({step:'Waiting for review',who:`sent by ${names.sent||names.prepared}`,at:null} as any);
 const months=await siblings(tx,j),open=writer&&!posted,docs=open?await tx`select document_id,file_name,category from erp_private.documents where client_id=${j.client_id} and deleted_at is null and archived_at is null order by uploaded_at desc limit 200`:[];
 return {journal_id:j.journal_id,kind:j.kind,status:j.status,posted,basis,debit:sum.debit,credit:sum.credit,net:kes(support.net_cents),vat:kes(support.vat_cents),problem:posted?null:support.problem,sources:sources.map((x:any)=>({...x,starts_on:day(x.starts_on),ends_on:day(x.ends_on)})),checks,
  evidence:evidence.map((e:any)=>({...e,net_cents:undefined,vat_cents:undefined,net:kes(e.net_cents),vat:kes(e.vat_cents),recorded_at:when(e.recorded_at),withdrawn_at:when(e.withdrawn_at),can_withdraw:!e.withdrawn_at&&!posted&&(e.recorded_by===a.staff_id||['PARTNER','MANAGER'].includes(a.category_code))})),
  trail,can_record:open,types:EVIDENCE_TYPES,documents:docs,months:(months.length?months:[j]).filter((x:any)=>x.status!=='Posted').map((x:any)=>({journal_id:x.journal_id,month:day(x.journal_date).slice(0,7),reference:x.reference,status:x.status}))};
}
