import {checkedDetails,CHANNELS_PREFERRED} from './contact-index-actions.ts';
import {letterPdf,letterDetails} from './letter-pdf.mjs';
import {explainTag,listTimings} from './workspace-read-profile.mjs';
import {invoicePdf,invoiceTotals,receiptPdf,statementPdf,executiveFileName} from './invoice-pdf.mjs';
import {XLSX,heldRows,invoiceFacts,reportFilters,workbook} from './billing-reports.ts';
import {invoicePreviousOutstanding,invoicePaymentSummary} from './invoice-payment-summary.mjs';
import {automaticBreakMinutes,lateClockIn} from './attendance-rules.mjs';
import {fail,text,uuid,choice,date,revision} from './validation.mjs';
import {taxTypes} from './tax-registry.mjs';
import {number,amount,day,range,safeUrl,rateParameters,invoiceLines,FIRM_VAT_RATE,VAT_POLICY,busySeason,weekdays,round,recurringFeePeriods,servicePeriod,serviceNarration,formatDay,creditNoteLines,CREDIT_REASONS,correctNarration,addMonthsAnchored,PAYMENT_METHODS} from './suite-rules.mjs';
import {askCancellation,askRefund,askReversal,takeBackCredit} from './billing-approvals.ts';
// pdf-lib is supplied by index.ts so modules loaded in tests do not need it.
let PDFLib:any=null;export function setPdfLib(lib:any){PDFLib=lib;}export const pdfLib=()=>PDFLib;
const roleLabels:any={PARTNER:'Engagement Partner',MANAGER:'Manager',SUPERVISOR:'Supervisor',ASSISTANT:'Assistant',INTERN:'Intern'};
async function issuedLetter(tx:any,c:any){
 const firm=(await tx`select legal_name,physical_address,phone,email,kra_pin from erp_private.firms where firm_id=${c.firm_id}`)[0];
 const client=(await tx`select company_name from erp_private.clients where client_id=${c.client_id}`)[0],contact=c.contact_id?(await tx`select full_name,job_title from erp_private.client_contacts where contact_id=${c.contact_id}`)[0]:null;
 const signer=(await tx`select full_name,category_code from erp_private.letter_signatory(${c.communication_id})`)[0];
 if(!firm||!client||!signer)fail(400,'The letter needs its firm, client and signatory records.');
 const letterDate=String(c.communication_date instanceof Date?c.communication_date.toISOString():c.communication_date).slice(0,10),issuedAt=new Date(c.issued_at);
 const attention=contact?[contact.full_name,contact.job_title].filter(Boolean).join(', '):'';
 const qr_text=letterDetails({reference:c.reference,subject:c.subject||c.purpose,issuedBy:firm.legal_name,addressedTo:client.company_name,attention:contact?.full_name,signatory:signer.full_name,letterDate});
 if(!PDFLib)fail(500,'Letter PDF generation is not available.');
 const bytes=await letterPdf({reference:c.reference,subject:c.subject,purpose:c.purpose,details:c.details,firm,addressed_to:client.company_name,attention,letter_date_text:new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(letterDate+'T00:00:00Z')),signatory_name:signer.full_name,signatory_role:roleLabels[signer.category_code]||'',issued_at:issuedAt.toISOString(),issued_on:new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi'}).format(issuedAt),qr_text},PDFLib);
 const sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
 let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return {file_name:String(c.reference).replace(/[^A-Za-z0-9]+/g,'_')+'_letter.pdf',mime_type:'application/pdf',base64:btoa(s),sha256,qr_text};
}
export const one=(rows:any[])=>{if(!rows.length)fail(403,'This record is not available to your account.');return rows[0];};
export const leader=(a:any)=>{if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Partner or Manager must perform this action.');};
export const partner=(a:any)=>{if(a.category_code!=='PARTNER')fail(403,'Engagement Partner approval is required.');};
// The database driver returns date columns as Date objects; the date rules want YYYY-MM-DD text.
export const dayOf=(v:any)=>day(v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10));
export const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const current=(old:any,p:any)=>{if(String(old.revision)!==revision(p.revision))fail(409,'This record changed. Refresh it before saving.');};
// The person who prepared an invoice cannot check or post it. A Partner may do so only with a recorded reason (at least 10 characters).
function selfReview(a:any,preparers:any[],p:any,step:string){
 if(!preparers.includes(a.staff_id))return '';
 const why=String(p.override_reason??'').trim();
 if(a.category_code==='PARTNER'&&why.length>=10)return why.slice(0,1000);
 const base=step==='check'?'The person who submitted an invoice cannot check it. Ask another Manager or Partner.':step==='issue'?'The person who prepared a credit note cannot issue it. Ask another Partner.':'The person who prepared an invoice cannot post it. Ask another Manager or Partner with the Post right.';
 fail(403,base+(a.category_code==='PARTNER'?' A Partner may continue by giving a reason of at least 10 characters.':''));
}
async function financial(tx:any,pid:string,write=false){one(await tx`select project_id from erp_private.projects where project_id=${pid} and erp_private.finance_allowed(project_id,${write})`);}
// Access to an invoice or a record made against it: through its project, or through its client and firm when it has none.
export async function billing(tx:any,r:any,write=false){if(r.project_id)return financial(tx,r.project_id,write);if(!one(await tx`select erp_private.billing_allowed(null::uuid,${r.client_id}::uuid,${r.firm_id}::uuid,${write}) as ok`).ok)fail(403,'This record is not available to your account.');}
// Only the invoices still owed on a date, or only those settled by it: the same rows as the invoice report.
async function invoiceStatement(tx:any,p:any,view:string,client:string,firm:string|null,from:string,to:string){
 const on=to>today()?today():to,open=view==='Open invoices',f=await reportFilters(tx,{client_id:client,firm_id:firm||undefined,as_at:on,...(open?{}:{from,to})});
 const list=(await invoiceFacts(tx,f)).filter((r:any)=>open?r.balance>0:r.balance<=0).sort((x:any,y:any)=>x.doc_date.localeCompare(y.doc_date)||x.reference.localeCompare(y.reference)),held=round((await heldRows(tx,f)).reduce((s:number,x:any)=>s+Number(x.balance),0));
 const total=(k:string)=>round(list.reduce((s:number,r:any)=>s+Number(r[k]),0)),rows=list.map((r:any)=>({date:r.doc_date,due_date:r.due_date,firm_id:r.firm_id,firm_code:r.firm_code,reference:r.reference,description:r.service,total:r.total,settled:round(r.total-r.balance),balance:r.balance,settlement:r.settlement,days_overdue:r.days_overdue}));
 const result={view,as_at:on,currency:'KES',rows,invoiced:total('total'),closing:total('balance'),overdue:round(list.filter((r:any)=>r.days_overdue>0).reduce((s:number,r:any)=>s+r.balance,0)),advances_held:held,net_after_advances:round(total('balance')-held)};
 if(!p.output)return result;
 const c=one(await tx`select company_name,kra_pin from erp_private.clients where client_id=${client}`),span=open?[on,on]:[from,to],name=executiveFileName(open?'OPEN INVOICES':'PAID INVOICES','',c.company_name,span[0],span[1]);
 if(p.output==='xlsx')return {file_name:name.replace(/\.pdf$/i,'')+'.xlsx',mime_type:XLSX,base64:await workbook(view,[c.company_name,open?`Balances as at ${on}`:`Invoices dated ${from} to ${to}, settled by ${on}`],
  [{key:'firm_code',label:'Firm'},{key:'date',label:'Invoice date',type:'date'},{key:'due_date',label:'Due date',type:'date'},{key:'reference',label:'Invoice'},{key:'description',label:'Service'},{key:'total',label:'Invoice total',type:'money',sum:true},{key:'settled',label:'Settled',type:'money',sum:true},{key:'balance',label:'Balance',type:'money',sum:true},{key:'settlement',label:'Settlement'},{key:'days_overdue',label:'Days overdue',type:'number'}],rows,open?[[],['Unused credit',held],['Net amount due',result.net_after_advances]]:[])};
 const issuers=await statementIssuers(tx,[...new Set(firm?[firm]:rows.map((r:any)=>r.firm_id))]),one_=issuers.length===1?issuers[0]:null;
 return pdfReply(name,await statementPdf({statement:{...result,list:true,combined:issuers.length>1},firm:one_,logo:one_?.logo,issuers,client:{name:c.company_name,pin:c.kra_pin},from:span[0],to:span[1]},PDFLib));
}
async function statementIssuers(tx:any,ids:any[]){
 const profiles=ids.length?await tx`select f.*,l.mime_type,l.data_base64 from erp_private.firms f left join erp_private.firm_logos l using(firm_id) where f.firm_id=any(${tx.array(ids)}::uuid[])`:[];
 return profiles.map(({mime_type,data_base64,...f}:any)=>({...f,logo:data_base64?{mime_type,bytes:Uint8Array.from(atob(data_base64),ch=>ch.charCodeAt(0))}:null}));
}
const pdfReply=(file_name:string,bytes:Uint8Array)=>{let base='';for(let k=0;k<bytes.length;k+=16384)base+=String.fromCharCode(...bytes.subarray(k,k+16384));return {file_name,mime_type:'application/pdf',base64:btoa(base)};};
export async function firmDueDays(tx:any,firm:string){return Number((await tx`select invoice_due_days as days from erp_private.firms where firm_id=${firm}`)[0]?.days??14);}
const addDays=(iso:string,days:number)=>new Date(Date.parse(iso+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
// Checks each line against the catalogue and the client's own projects. A line with no service takes the one of its project.
async function billingLines(tx:any,sent:any,head:{project_id:string|null,client_id:string,firm_id:string,invoice_date:string}){
 for(const [i,l] of (Array.isArray(sent)?sent:[]).entries())if(!String(l?.description||'').trim())fail(400,`Line ${i+1}: write the narration.`);
 const lines=invoiceLines(sent),ids=[...new Set([head.project_id,...lines.map((l:any)=>l.project_id)].filter(Boolean))] as string[];
 const projects=new Map<string,any>(ids.length?(await tx`select project_id,client_id,handling_firm_id,service_code,status,project_name from erp_private.projects where project_id=any(${tx.array(ids)}::uuid[]) and deleted_at is null`).map((p:any)=>[p.project_id,p]):[]);
 const active=new Set((await tx`select service_code from erp_private.services where is_active`).map((s:any)=>s.service_code));
 const seen=new Set<string>();
 for(const [i,l] of lines.entries()){const at=`Line ${i+1}: `;
  if(l.project_id&&l.project_id!==head.project_id){
   const p=projects.get(l.project_id);
   if(!p||p.client_id!==head.client_id||p.handling_firm_id!==head.firm_id)fail(400,at+'choose a project of this client and firm.');
   if(p.status==='Archived')fail(400,at+`${p.project_name} is closed. Choose an open project.`);
   await financial(tx,l.project_id,true);
  }
  const project=l.project_id||head.project_id;
  if(!l.service_code){l.service_code=projects.get(project)?.service_code;if(!l.service_code)fail(400,at+'choose a service.');}
  else if(!active.has(l.service_code)&&projects.get(project)?.service_code!==l.service_code)fail(400,at+'choose a service from the list.');
  if(l.billing_type!=='Recurring')continue;
  if(!project)fail(400,at+'a recurring fee needs a project, because its schedule belongs to one. Link the line to a project.');
  if(l.next_billing_date<=head.invoice_date)fail(400,at+'the next billing date must be after the invoice date.');
  const key=project+l.service_code;if(seen.has(key))fail(400,at+'this service is already recurring on another line for the same project. Combine them, or make one of them once-off.');seen.add(key);
 }
 return lines;
}
const lineGaps=async(tx:any,lines:any)=>{const gaps=one(await tx`select erp_private.invoice_line_gaps(${tx.json(lines)}) as gaps`).gaps;if(gaps)fail(400,'Complete the lines first. '+gaps);};
// Each line's service is printed as its work heading.
async function withServiceNames(tx:any,lines:any[]){
 const names=new Map((await tx`select service_code,service_name from erp_private.services`).map((s:any)=>[s.service_code,s.service_name]));
 return (Array.isArray(lines)?lines:[]).map((l:any)=>({...l,workstream:l.workstream||names.get(l.service_code)||undefined}));
}
export const INVOICE_EVENTS=['PDF prepared','Printed','Sent by email','Sent by WhatsApp','Shared'];
const recordEvent=(tx:any,a:any,e:{invoice_id:string,credit_note_id?:string,kind:string,status:string,detail?:string})=>tx`insert into erp_private.invoice_events(invoice_id,credit_note_id,kind,document_status,detail,created_by) values(${e.invoice_id},${e.credit_note_id||null},${choice(e.kind,INVOICE_EVENTS)},${e.status},${e.detail||null},${a.staff_id})`;
// Posting a recurring line starts its schedule, or joins the one already running for that project and service. An invoice that a
// schedule drafted never starts that schedule again, so each period still has one draft.
async function startSchedules(tx:any,a:any,i:any){
 const own=i.recurring_fee_schedule_id?one(await tx`select project_id,service_code from erp_private.recurring_fee_schedules where fee_schedule_id=${i.recurring_fee_schedule_id}`):null,out:any[]=[];
 for(const l of i.lines||[]){
  if(l.billing_type!=='Recurring')continue;const pid=l.project_id||i.project_id;
  if(own&&own.project_id===pid&&own.service_code===l.service_code)continue;
  const name=one(await tx`select service_name from erp_private.services where service_code=${l.service_code}`).service_name;
  const now=(await tx`select f.*,exists(select 1 from erp_private.invoices x where x.recurring_fee_schedule_id=f.fee_schedule_id) as used from erp_private.recurring_fee_schedules f where f.project_id=${pid} and f.service_code=${l.service_code} and f.status in ('Active','Paused') for update of f`)[0];
  if(!now){await tx`insert into erp_private.recurring_fee_schedules(project_id,service_code,frequency,amount_ex_vat,vat_rate,description,starts_on,source_invoice_id,created_by,updated_by) values(${pid},${l.service_code},${l.recurrence_frequency},${l.net},${FIRM_VAT_RATE},${name},${l.next_billing_date},${i.invoice_id},${a.staff_id},${a.staff_id})`;out.push({service:name,result:'started',next:l.next_billing_date});continue;}
  // The same invoice, corrected and posted again: bring its schedule in line, unless it has already drafted a period.
  if(now.source_invoice_id===i.invoice_id&&!now.used){await tx`update erp_private.recurring_fee_schedules set frequency=${l.recurrence_frequency},amount_ex_vat=${l.net},starts_on=${l.next_billing_date},ends_on=null,status='Active',status_reason=null,updated_by=${a.staff_id} where fee_schedule_id=${now.fee_schedule_id}`;out.push({service:name,result:'started',next:l.next_billing_date});continue;}
  out.push({service:name,result:'already running',amount:Number(now.amount_ex_vat),frequency:now.frequency,status:now.status});
 }
 return out;
}
// The invoice that started a schedule is being reset or voided: hold or end the schedule if it has not drafted anything yet.
export async function holdSchedules(tx:any,a:any,i:any,status:string,reason:string){
 await tx`update erp_private.recurring_fee_schedules f set status=${status},status_reason=${reason},updated_by=${a.staff_id} where f.source_invoice_id=${i.invoice_id} and f.status in ('Active','Paused') and not exists(select 1 from erp_private.invoices x where x.recurring_fee_schedule_id=f.fee_schedule_id)`;
}
export async function nextNumber(tx:any,firm:string,kind:string,date:string){const year=Number(date.slice(0,4));const f=one(await tx`select firm_code,invoice_prefix,invoice_numbering from erp_private.firms where firm_id=${firm}`);
 // A firm numbered continuously (INV/ACL/00323) keeps one running sequence, stored under year 0; otherwise the count restarts each year.
 const continuous=kind==='INV'&&f.invoice_numbering==='continuous',seq=continuous?0:year;
 const n=one(await tx`insert into erp_private.number_sequences(firm_id,kind,year,last_value) values(${firm},${kind},${seq},1) on conflict(firm_id,kind,year) do update set last_value=number_sequences.last_value+1 returning last_value`);
 const prefix=kind==='INV'&&f.invoice_prefix?f.invoice_prefix.replace(/\/+$/,''):kind+'/'+f.firm_code;
 return continuous?`${prefix}/${String(n.last_value).padStart(5,'0')}`:`${prefix}/${year}/${String(n.last_value).padStart(5,'0')}`;
}
// Unpaid balance of the client's earlier posted invoices from the same firm: the "balance brought forward" on a new invoice.
export async function broughtForward(tx:any,i:any){
 const r=(await tx`select coalesce(sum(greatest(x.total_amount-coalesce((select sum(p.amount) from erp_private.payments p where p.invoice_id=x.invoice_id),0)-erp_private.invoice_credited(x.invoice_id),0)),0) as bf
  from erp_private.invoices x where x.client_id=${i.client_id} and x.firm_id=${i.firm_id} and x.status='Posted' and x.deleted_at is null and x.invoice_id<>${i.invoice_id}`)[0];
 return round(Number(r?.bf||0));
}
export async function suiteRead(tx:any,areas:string[]|null=null,off:string[]=[],{financeRegisters=true,financeOnly=false,includeBudgetRegister=true,leadRegisters=true,peopleRegisters=true,communicationRegisters=true,taxRegisters=true,clientStatusRegisters=true,contactRegisters=true,kycDetailRegisters=true,sectionOnly='',sectionBatch=[] as string[],explain=false}={}){
 const other=!financeOnly&&!sectionOnly&&!sectionBatch.length;
 const includes=(key:string)=>other||sectionOnly===key||sectionBatch.includes(key);
 const clientStatusGroup=clientStatusRegisters&&includes('client_status_register'),contactGroup=contactRegisters&&includes('contact_register'),kycDetailGroup=kycDetailRegisters&&includes('kyc_detail_register');
 const commGroup=communicationRegisters&&includes('communications_registers'),taxGroup=taxRegisters&&includes('tax_registers');
 const leadGroup=leadRegisters&&includes('lead_registers'),peopleGroup=peopleRegisters&&includes('people_registers');
 const allowed=(area:string,right?:string)=>(areas===null||areas.includes(area))&&(!right||!off.includes(right));
 const leads=allowed('leads','lead.view'),rates=allowed('billing_wip')&&allowed('settings','settings.view'),client=allowed('clients'),finance=allowed('billing_wip'),contacts=allowed('clients','contacts.view'),kyc=allowed('clients','kycfile.view'),tax=allowed('projects','taxwork.view'),time=allowed('time_hr'),comms=allowed('communications');
 const invoices=financeRegisters&&allowed('billing_wip','invoice.view'),payments=financeRegisters&&allowed('billing_wip','receipt.view'),fees=financeRegisters&&allowed('billing_wip','fee.view'),wip=allowed('billing_wip','wip.view');
 const q=explain?explainTag(tx):tx;
 const rows=await q`select jsonb_build_object(
 'leads',case when ${leadGroup&&leads}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select l.*,a.archived_at from erp_private.leads l left join erp_private.lead_archives a using(lead_id) where l.deleted_at is null order by l.created_at desc)x) else '[]'::jsonb end,
 'rates',case when ${other&&rates}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.tax_rates where deleted_at is null order by effective_from desc limit 300)x) else '[]'::jsonb end,
 'tax_rule_approver_types',case when ${other&&rates}::boolean then (select coalesce(jsonb_agg(t),'[]') from unnest(${tx.array(taxTypes)}::text[]) t where erp_private.tax_rules_approver_for(t)) else '[]'::jsonb end,
 'tax_profiles',case when ${clientStatusGroup&&client}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.client_tax_profiles where deleted_at is null order by effective_from desc)x) else '[]'::jsonb end,
 'staff_rates',case when ${other&&wip}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.staff_rates order by effective_from desc limit 1000)x) else '[]'::jsonb end,
 'budgets',case when ${other&&wip&&includeBudgetRegister}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.project_budgets order by effective_from desc limit 1000)x) else '[]'::jsonb end,
 'recurring_fees',case when ${fees}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.recurring_fee_schedules order by starts_on desc limit 1000)x) else '[]'::jsonb end,
 'invoices',case when ${invoices}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select i.*,coalesce((select sum(p.amount) from erp_private.payments p where p.invoice_id=i.invoice_id),0) as paid_amount,(erp_private.invoice_credited(i.invoice_id)-erp_private.invoice_written_off(i.invoice_id)-erp_private.invoice_withheld(i.invoice_id)) as credited_amount,erp_private.invoice_written_off(i.invoice_id) as written_off_amount,erp_private.invoice_withheld(i.invoice_id) as withheld_amount,(select to_jsonb(e)-'project_id'-'firm_id' from erp_private.invoice_etims e where e.invoice_id=i.invoice_id) as etims from erp_private.invoices i where deleted_at is null order by invoice_date desc limit 1000)x) else '[]'::jsonb end,
 'payments',case when ${payments}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.payments order by payment_date desc limit 1000)x) else '[]'::jsonb end,
 'credit_notes',case when ${financeRegisters&&finance}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.invoice_credit_notes where deleted_at is null order by credit_date desc,created_at desc limit 1000)x) else '[]'::jsonb end,
 'advance_movements',case when ${financeRegisters&&(!financeOnly||payments)}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.advance_movements order by movement_date desc,created_at desc limit 1000)x) else '[]'::jsonb end,
 'advances',case when ${financeRegisters&&(!financeOnly||payments)}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select a.*,erp_private.advance_balance(a.advance_id) as balance from erp_private.client_advances a order by a.received_date desc,a.created_at desc limit 1000)x) else '[]'::jsonb end,
 'communications',case when ${commGroup&&comms}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select c.*,(select o.reference from erp_private.letters o where o.letter_id=c.letter_id) letter_reference from erp_private.communications c where c.deleted_at is null order by c.communication_date desc limit 500)x) else '[]'::jsonb end,
 'contacts',case when ${contactGroup&&contacts}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.client_contacts where deleted_at is null)x) else '[]'::jsonb end,
 'compliance',case when ${clientStatusGroup&&kyc}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.client_compliance where deleted_at is null)x) else '[]'::jsonb end,
 'owners',case when ${kycDetailGroup&&kyc}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.beneficial_owners where deleted_at is null)x) else '[]'::jsonb end,
 'parties',case when ${kycDetailGroup}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.client_parties order by role,appointed_on,party_id)x) else '[]'::jsonb end,
 'group_profiles',case when ${kycDetailGroup}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.client_group_profile)x) else '[]'::jsonb end,
 'licence_types',case when ${kycDetailGroup}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select type_code,label,authority,warn_days,rule_status,note from erp_private.licence_types where rule_status<>'Retired' order by sort_order)x) else '[]'::jsonb end,
 'licences',case when ${kycDetailGroup}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select l.*,erp_private.licence_state(l.expires_on,t.warn_days) as state,l.expires_on-(now() at time zone 'Africa/Nairobi')::date as days_left from erp_private.client_licences l join erp_private.licence_types t on t.type_code=l.licence_type order by l.expires_on,l.licence_id)x) else '[]'::jsonb end,
 'licence_summary',case when ${kycDetailGroup}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.licence_summary_all())x) else '[]'::jsonb end,
 'ownership_status',case when ${kycDetailGroup}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.ownership_status_all())x) else '[]'::jsonb end,
 'kyc_evidence',case when ${kycDetailGroup&&kyc}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select evidence_id,client_id,document_type,evidence_form,covered_items,document_id,document_reference,evidence_date,expires_on,physical_location,copy_type,sighted_by,sighted_at,online_source,online_reference,checked_by,checked_at,recorded_by,created_at,revision from erp_private.client_kyc_evidence where deleted_at is null)x) else '[]'::jsonb end,
 'kyc_rules',case when ${kycDetailGroup}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select rule_code,label,accepted_forms,renewal_days,required_for_entities,rule_status from erp_private.kyc_evidence_rules where rule_status<>'Retired' order by rule_code)x) else '[]'::jsonb end,
 'legal_structure_requirements',case when ${kycDetailGroup}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select r.structure,r.subtype,r.rule_code,r.requirement,r.note,r.sort_order from erp_private.legal_structure_requirements r order by r.structure,r.subtype,r.sort_order)x) else '[]'::jsonb end,
 'classification_pending_clients',case when ${clientStatusGroup}::boolean then (select coalesce(jsonb_agg(client_id),'[]') from erp_private.clients where deleted_at is null and erp_private.client_classification_pending(client_id)) else '[]'::jsonb end,
 'legal_structure_tax_defaults',case when ${kycDetailGroup}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select structure,subtype,taxpayer_class,profile_entity_type,suggested_obligations,note,rule_status from erp_private.legal_structure_tax_defaults order by structure,subtype)x) else '[]'::jsonb end,
 'kyc_changes',case when ${kycDetailGroup&&kyc}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select version_id,client_id,version_number,changed_items,change_reason,recorded_by,recorded_at,status,reviewed_by,reviewed_at from erp_private.client_kyc_change_versions order by recorded_at desc limit 1000)x) else '[]'::jsonb end,
 'engagements',case when ${clientStatusGroup&&client}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.engagement_controls where deleted_at is null)x) else '[]'::jsonb end,
 'tax_cases',case when ${taxGroup&&tax}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select case_id,project_id,kind,starts_on,ends_on,status,prepared_by,reviewed_by,filing_date,revision,amendment_no,amends_case_id from erp_private.tax_cases where deleted_at is null order by ends_on desc limit 500)x) else '[]'::jsonb end,
 'leave',case when ${peopleGroup&&time}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.leave_requests where deleted_at is null order by starts_on desc limit 500)x) else '[]'::jsonb end,
 'attendance',case when ${peopleGroup&&time}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.attendance where deleted_at is null order by work_date desc limit 1000)x) else '[]'::jsonb end,
 'credentials',case when ${peopleGroup&&time}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.staff_credentials where deleted_at is null order by expiry_date limit 1000)x) else '[]'::jsonb end,
 'reviews',case when ${peopleGroup&&time}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.performance_reviews order by created_at desc limit 300)x) else '[]'::jsonb end,
 'tickets',case when ${commGroup&&comms}::boolean then (select coalesce(jsonb_agg(x),'[]') from (select * from erp_private.support_tickets where deleted_at is null order by created_at desc limit 300)x) else '[]'::jsonb end
 ) as suite`;
 if(explain)return listTimings(rows);
 return rows[0].suite;}

export async function suiteAction(tx:any,a:any,p:any):Promise<any>{
 if(p.action==='fee_schedule_add'){
  partner(a);const pid=uuid(p.project_id);await financial(tx,pid,true);
  const project=one(await tx`select p.project_id,p.project_name,p.status,p.service_code,s.service_name from erp_private.projects p join erp_private.services s using(service_code) where p.project_id=${pid} and p.deleted_at is null`);
  if(project.status==='Archived')fail(400,'Create the fee schedule from an open project.');
  const frequency=choice(p.frequency,['Monthly','Quarterly','Annually']),starts=day(p.starts_on),ends=p.ends_on?day(p.ends_on):null;
  if(ends&&ends<starts)fail(400,'The end date must be on or after the start date.');
  const net=amount(p.amount_ex_vat);if(net<=0)fail(400,'Enter a recurring fee greater than zero before VAT.');
  if(p.vat_rate!==undefined&&p.vat_rate!==null&&p.vat_rate!==''&&Number(p.vat_rate)!==FIRM_VAT_RATE)fail(400,VAT_POLICY);const vat=FIRM_VAT_RATE,service=p.service_code?one(await tx`select service_code,service_name from erp_private.services where service_code=${text(p.service_code,20)} and (is_active or service_code=${project.service_code})`):project,description=text(String(p.description||'').trim()||service.service_name,250);
  if((await tx`select 1 from erp_private.recurring_fee_schedules where project_id=${pid} and service_code=${service.service_code} and status in ('Active','Paused')`).length)fail(400,`${service.service_name} already has a recurring fee on this project. Cancel that one first, or choose another service.`);
  const result=await tx`insert into erp_private.recurring_fee_schedules(project_id,service_code,frequency,amount_ex_vat,vat_rate,description,starts_on,ends_on,created_by,updated_by)
   values(${pid},${service.service_code},${frequency},${net},${vat},${description},${starts},${ends},${a.staff_id},${a.staff_id}) returning fee_schedule_id`;
  return {...one(result),description};
 }
 if(p.action==='fee_schedule_state'){
  leader(a);const schedule=one(await tx`select * from erp_private.recurring_fee_schedules where fee_schedule_id=${uuid(p.fee_schedule_id)} for update`);await financial(tx,schedule.project_id,true);current(schedule,p);
  const operation=choice(p.operation,['Pause','Resume','Cancel']);let status=schedule.status,reason=schedule.status_reason||null;
  if(schedule.status==='Cancelled'||schedule.status==='Ended')fail(400,'This recurring fee schedule has ended. Create a new schedule to restart fees.');
  if(operation==='Pause'){if(schedule.status==='Active')status='Paused';reason=text(p.reason||'Paused by authorised staff.',500);}
  if(operation==='Resume'){if(schedule.status==='Paused')status='Active';if(schedule.ends_on&&day(schedule.ends_on)<today())fail(400,'This fee schedule has passed its end date. Create a new schedule to restart fees.');reason=null;}
  if(operation==='Cancel'){reason=text(p.reason||'',1000);if(reason.length<3)fail(400,'Explain why future recurring fees are being cancelled.');status='Cancelled';}
  await tx`update erp_private.recurring_fee_schedules set status=${status},status_reason=${reason},updated_by=${a.staff_id} where fee_schedule_id=${schedule.fee_schedule_id}`;
  return {ok:true,status};
 }
 if(p.action==='fee_schedule_generate_due'){
  leader(a);const schedule=one(await tx`select * from erp_private.recurring_fee_schedules where fee_schedule_id=${uuid(p.fee_schedule_id)} for update`);await financial(tx,schedule.project_id,true);
  if(schedule.status!=='Active')fail(400,'Resume this recurring fee schedule before creating drafts.');
  const project=one(await tx`select * from erp_private.projects where project_id=${schedule.project_id} and deleted_at is null`);
  if(project.status!=='Active')fail(400,'Activate the verified project before creating recurring invoice drafts.');
  const todayDate=today(),periods=recurringFeePeriods(dayOf(schedule.starts_on),schedule.ends_on?dayOf(schedule.ends_on):null,schedule.frequency,todayDate,12);
  if(!periods.length)return {generated:0,already_created:0,more_due:false};
  const known=await tx`select recurring_period_start from erp_private.invoices where recurring_fee_schedule_id=${schedule.fee_schedule_id} and deleted_at is null`;
  const have=new Set(known.map((x:any)=>dayOf(x.recurring_period_start)));let generated=0,already=0;const dueDays=await firmDueDays(tx,project.handling_firm_id),step=({Monthly:1,Quarterly:3,Annually:12} as any)[schedule.frequency],starts=dayOf(schedule.starts_on);
  for(const period of periods){if(have.has(period.period_start)){already++;continue;}
   const lineDescription=serviceNarration(schedule.description,period.period_start,period.period_end),span=servicePeriod(period.period_start,period.period_end),monthStart=todayDate.slice(0,8)+'01',issueOn=period.period_start>=monthStart?period.period_start:todayDate,dueOn=addDays(issueOn,dueDays),k=recurringFeePeriods(starts,null,schedule.frequency,period.period_start,1200).length;
   const lines=invoiceLines([{description:lineDescription,quantity:1,unit_price:schedule.amount_ex_vat,service_code:schedule.service_code,billing_type:'Recurring',recurrence_frequency:schedule.frequency,next_billing_date:addMonthsAnchored(starts,k*step)}]);
   const inserted=await tx`insert into erp_private.invoices(request_id,project_id,client_id,firm_id,description,invoice_date,due_date,lines,net_amount,vat_amount,recurring_fee_schedule_id,recurring_period_start,service_from,service_to,service_months,created_by)
    values(${crypto.randomUUID()},${schedule.project_id},${project.client_id},${project.handling_firm_id},${lineDescription},${issueOn},${dueOn},${tx.json(lines)},${lines[0].net},${lines[0].vat},${schedule.fee_schedule_id},${period.period_start},${span.service_from},${span.service_to},${span.service_months},${a.staff_id})
    on conflict do nothing returning invoice_id`;
   if(inserted.length){generated++;have.add(period.period_start);}else already++;
  }
  const moreDue=periods.length===12&&recurringFeePeriods(dayOf(schedule.starts_on),schedule.ends_on?dayOf(schedule.ends_on):null,schedule.frequency,todayDate,13).length>12;
  return {generated,already_created:already,more_due:moreDue};
 }
 if(p.action==='staff_rate_add'){
  partner(a);const sid=uuid(p.staff_id),[from,to]=range(p.effective_from,p.effective_to);one(await tx`select staff_id from erp_private.staff_members where staff_id=${sid}`);
  await tx`select pg_advisory_xact_lock(hashtextextended(${sid+':rates'},0))`;
  if((await tx`select rate_id from erp_private.staff_rates where staff_id=${sid} and effective_from<=${to} and effective_to>=${from}`).length)fail(400,'Staff rate dates overlap.');
  await tx`insert into erp_private.staff_rates(staff_id,effective_from,effective_to,cost_rate,billable_rate,created_by) values(${sid},${from},${to},${amount(p.cost_rate)},${amount(p.billable_rate)},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='budget_add'){
  const pid=uuid(p.project_id);await financial(tx,pid,true);
  await tx`insert into erp_private.project_budgets(project_id,agreed_fee,budgeted_hours,budgeted_cost,effective_from,reason,created_by) values(${pid},${amount(p.agreed_fee)},${number(p.budgeted_hours)},${amount(p.budgeted_cost)},${day(p.effective_from)},${text(p.reason,1000)},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='invoice_save'||p.action==='invoice_edit'){
  const old=p.action==='invoice_edit'?one(await tx`select * from erp_private.invoices where invoice_id=${uuid(p.invoice_id)} and deleted_at is null for update`):null;
  const pid=old?old.project_id:p.project_id?uuid(p.project_id):null,rid=old?.request_id??uuid(p.request_id);
  if(!old&&!pid){leader(a);await billing(tx,{project_id:null,client_id:uuid(p.client_id),firm_id:uuid(p.firm_id)},true);}else await billing(tx,old||{project_id:pid},true);
  if(old){current(old,p);if(old.status!=='Draft')fail(400,'Only draft invoices can be edited.');if((old.review_stage||'Draft')!=='Draft')fail(400,'This invoice has been submitted for checking. Return it to Draft before editing it.');}
  else{const exists=await tx`select invoice_id from erp_private.invoices where request_id=${rid}`;if(exists.length)return exists[0];}
  const project=pid?one(await tx`select client_id,handling_firm_id,status from erp_private.projects where project_id=${pid}`):{client_id:old?.client_id??uuid(p.client_id),handling_firm_id:old?.firm_id??uuid(p.firm_id),status:null};
  if(!old&&project.status==='Archived')fail(400,'This project is closed. Choose an open project.');
  const noProject=pid?null:(text(p.no_project_reason??old?.no_project_reason??'',1000,false)||'').trim();
  if(!pid&&(noProject||'').length<10)fail(400,'Say why this invoice has no project (at least 10 characters).');
  if(!pid&&!(await tx`select 1 from erp_private.client_firm_links where client_id=${project.client_id} and firm_id=${project.handling_firm_id} and deleted_at is null`).length)fail(400,'The client is not linked to that firm. Link the client to the firm first.');
  const [issued,due]=range(p.invoice_date,p.due_date),lines=await billingLines(tx,p.lines,{project_id:pid,client_id:project.client_id,firm_id:project.handling_firm_id,invoice_date:issued});
  if(issued>today())fail(400,'Invoice date cannot be in the future.');
  const taskIds=[...new Set(lines.filter((l:any)=>l.task_id).map((l:any)=>l.task_id))];
  if(taskIds.length){const tasks=new Map((await tx`select task_id,project_id from erp_private.tasks where task_id=any(${tx.array(taskIds)}::uuid[])`).map((t:any)=>[t.task_id,t.project_id]));
   if(lines.some((l:any)=>l.task_id&&(!tasks.get(l.task_id)||tasks.get(l.task_id)!==(l.project_id||pid))))fail(400,'Each invoice line task must belong to the project of that line.');}
  const period=servicePeriod(p.service_from||null,p.service_to||null);
  if(old?.recurring_fee_schedule_id&&(period.service_from!==dayOf(old.service_from)||period.service_to!==dayOf(old.service_to)))fail(400,'A recurring invoice keeps its scheduled service period.');
  if(period.service_from&&p.confirm_not_duplicate!==true){
   const clash=await tx`select invoice_number,service_from,service_to,status from erp_private.invoices where client_id=${project.client_id} and firm_id=${project.handling_firm_id} and project_id is not distinct from ${pid}::uuid and status<>'Void' and deleted_at is null and invoice_id is distinct from ${old?.invoice_id??null}::uuid and service_from is not null and service_from<=${period.service_to} and service_to>=${period.service_from} limit 1`;
   if(clash.length)fail(409,`Another ${clash[0].status==='Draft'?'draft':'invoice '+clash[0].invoice_number} already covers ${formatDay(clash[0].service_from)} to ${formatDay(clash[0].service_to)} for this client and project. If this is a different charge, tick "Not a duplicate" and save again.`);
  }
  const description=text(p.description,500),net=round(lines.reduce((s,l)=>s+l.net,0)),vat=round(lines.reduce((s,l)=>s+l.vat,0)),reference=text(p.external_reference||'',100,false)||null;
  if(old)return one(await tx`update erp_private.invoices set description=${description},invoice_date=${issued},due_date=${due},lines=${tx.json(lines)},net_amount=${net},vat_amount=${vat},
   external_reference=${reference},service_from=${period.service_from},service_to=${period.service_to},service_months=${period.service_months},no_project_reason=${noProject} where invoice_id=${old.invoice_id} returning invoice_id,revision`);
  // For a client that is not Active the database asks for a Manager or Partner and a reason, and keeps the reason on the invoice.
  await tx`select set_config('erp.inactive_invoice_reason',${text(p.inactive_client_reason||'',1000,false)},true)`;
  return one(await tx`insert into erp_private.invoices(request_id,project_id,client_id,firm_id,description,invoice_date,due_date,lines,net_amount,vat_amount,external_reference,service_from,service_to,service_months,no_project_reason,created_by)
   values(${rid},${pid},${project.client_id},${project.handling_firm_id},${description},${issued},${due},${tx.json(lines)},${net},${vat},${reference},${period.service_from},${period.service_to},${period.service_months},${noProject},${a.staff_id}) returning invoice_id`);
 }
 // What the form fills in for a chosen project: its service, and the agreed fee still to be invoiced.
 if(p.action==='invoice_line_suggest'){
  const pid=uuid(p.project_id);await financial(tx,pid,true);
  const pr=one(await tx`select project_name,service_code,status,client_id from erp_private.projects where project_id=${pid}`);
  const agreed=(await tx`select agreed_fee from erp_private.project_budgets where project_id=${pid} and effective_from<=${today()} order by effective_from desc limit 1`)[0]?.agreed_fee??null;
  const billed=Number(one(await tx`select coalesce(sum((l->>'net')::numeric),0) as net from erp_private.invoices i cross join lateral jsonb_array_elements(i.lines) l where i.client_id=${pr.client_id} and i.status<>'Void' and i.deleted_at is null and coalesce((l->>'project_id')::uuid,i.project_id)=${pid} and coalesce(l->>'line_type','Fee')<>'Disbursement'`).net);
  return {project_name:pr.project_name,service_code:pr.service_code,closed:pr.status==='Archived',agreed_fee:agreed===null?null:Number(agreed),invoiced:round(billed),suggested:agreed===null?null:Math.max(0,round(Number(agreed)-billed))};
 }
 if(p.action==='invoice_narration'||p.action==='credit_note_narration'){
  leader(a);const credit=p.action==='credit_note_narration';
  const r=credit?one(await tx`select * from erp_private.invoice_credit_notes where credit_note_id=${uuid(p.credit_note_id)} and deleted_at is null for update`):one(await tx`select * from erp_private.invoices where invoice_id=${uuid(p.invoice_id)} and deleted_at is null for update`);
  await billing(tx,r,true);current(r,p);
  if(credit?r.status!=='Submitted':r.status!=='Draft'||!['Submitted','Checked'].includes(r.review_stage))fail(400,r.status==='Draft'?'This is still a draft. Edit it instead.':'The narration is locked.');
  if((credit?r.prepared_by:r.submitted_by)===a.staff_id)fail(403,'You prepared this. Return it to Draft to change the wording, or ask the person checking it.');
  const next=correctNarration(r.lines,r.narration_changes,p.line_no,p.description,a.staff_id,new Date().toISOString()),change=next.changes[next.changes.length-1];
  if(credit)await tx`update erp_private.invoice_credit_notes set lines=${tx.json(next.lines)},narration_changes=${tx.json(next.changes)} where credit_note_id=${r.credit_note_id}`;
  else await tx`update erp_private.invoices set lines=${tx.json(next.lines)},narration_changes=${tx.json(next.changes)} where invoice_id=${r.invoice_id}`;
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,before_values,after_values) values(${a.auth_user_id},current_user,${credit?'invoice_credit_notes':'invoices'},'NARRATION_CORRECTED',${credit?r.credit_note_id:r.invoice_id},${tx.json({line_no:change.line_no,description:change.before})},${tx.json({line_no:change.line_no,description:change.after})})`;
  return {ok:true};
 }
 if(p.action==='invoice_event_record'){
  const c=p.credit_note_id?one(await tx`select * from erp_private.invoice_credit_notes where credit_note_id=${uuid(p.credit_note_id)} and deleted_at is null`):null,i=one(await tx`select * from erp_private.invoices where invoice_id=${c?c.invoice_id:uuid(p.invoice_id)} and deleted_at is null`);await billing(tx,i,false);
  const kind=choice(p.kind,INVOICE_EVENTS),status=c?c.status:i.status;
  if(status!==(c?'Issued':'Posted')&&kind!=='Printed')fail(400,c?'Issue the credit note before sending it.':'Post the invoice before sending it.');
  await recordEvent(tx,a,{invoice_id:i.invoice_id,credit_note_id:c?.credit_note_id,kind,status,detail:text(p.detail||'',300,false)});return {ok:true};
 }
 if(p.action==='invoice_submit'||p.action==='invoice_check'){
  const i=one(await tx`select * from erp_private.invoices where invoice_id=${uuid(p.invoice_id)} and deleted_at is null for update`);await billing(tx,i,true);current(i,p);
  if(i.status!=='Draft')fail(400,'Only draft invoices go through checking.');
  if(p.action==='invoice_submit'){
   if(i.review_stage!=='Draft')fail(400,'This invoice has already been submitted.');await lineGaps(tx,i.lines);
   await tx`update erp_private.invoices set review_stage='Submitted',submitted_by=${a.staff_id},submitted_at=now(),checked_by=null,checked_at=null,return_note=null,review_override_reason=null where invoice_id=${i.invoice_id}`;return {ok:true,stage:'Submitted'};
  }
  const decision=choice(p.decision,['pass','return']);
  if(decision==='return'){
   if(i.review_stage==='Draft')fail(400,'This invoice has not been submitted.');
   const note=text(p.note,1000).trim();if(note.length<3)fail(400,'Give a reason for returning the invoice.');
   await tx`update erp_private.invoices set review_stage='Draft',return_note=${note},checked_by=null,checked_at=null where invoice_id=${i.invoice_id}`;return {ok:true,stage:'Draft'};
  }
  if(i.review_stage!=='Submitted')fail(400,i.review_stage==='Checked'?'This invoice has already been checked.':'Submit the invoice before it is checked.');
  const why=selfReview(a,[i.submitted_by],p,'check');
  await tx`update erp_private.invoices set review_stage='Checked',checked_by=${a.staff_id},checked_at=now(),review_override_reason=${why||null} where invoice_id=${i.invoice_id}`;
  if(why)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'invoices','INVOICE_SELF_REVIEW_OVERRIDE',${i.invoice_id},${tx.json({step:'check',reason:why})})`;
  return {ok:true,stage:'Checked'};
 }
 if(p.action==='invoice_reset_to_draft'){
  leader(a);
  const i=one(await tx`select * from erp_private.invoices where invoice_id=${uuid(p.invoice_id)} for update`);await billing(tx,i,true);current(i,p);
  if(i.status!=='Posted')fail(400,'Only a posted invoice can be reset to draft.');
  const reason=text(p.reason,1000).trim();if(reason.length<10)fail(400,'Give the reason for the reset (at least 10 characters).');
  const [firm]=await tx`select allow_invoice_reset_to_draft as ok from erp_private.firms where firm_id=${i.firm_id}`;
  if(!firm?.ok)fail(400,'Resetting a posted invoice to draft is switched off for this firm. A Partner can switch it on in the firm details.');
  if((await tx`select 1 from erp_private.payments where invoice_id=${i.invoice_id} limit 1`).length)fail(400,'This invoice has a payment recorded against it. Correct it with a credit note instead of resetting it.');
  if((await tx`select 1 from erp_private.invoice_credit_notes where invoice_id=${i.invoice_id} and status<>'Void' and deleted_at is null limit 1`).length)fail(400,'This invoice has a credit note. Void the credit note first, or correct the invoice with a further credit note.');
  if((await tx`select 1 from erp_private.invoice_etims where invoice_id=${i.invoice_id}`).length)fail(400,'An eTIMS reference is recorded for this invoice, so it cannot be reset. Correct it with a credit note.');
  await tx`update erp_private.invoices set status='Draft',review_stage='Draft',submitted_by=null,submitted_at=null,checked_by=null,checked_at=null,return_note=null,review_override_reason=null,narration_changes='[]',
   reset_count=reset_count+1,last_reset_by=${a.staff_id},last_reset_at=now(),last_reset_reason=${reason} where invoice_id=${i.invoice_id}`;
  await holdSchedules(tx,a,i,'Paused',`Invoice ${i.invoice_number} was reset to draft. Posting it again resumes this fee.`);
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'invoices','INVOICE_RESET_TO_DRAFT',${i.invoice_id},${tx.json({reason,invoice_number:i.invoice_number})})`;
  return {ok:true,invoice_number:i.invoice_number};
 }
 if(p.action==='invoice_post'||p.action==='invoice_void'){
  const i=one(await tx`select * from erp_private.invoices where invoice_id=${uuid(p.invoice_id)} for update`);await billing(tx,i,true);current(i,p);
  if(p.action==='invoice_post'){if(i.status!=='Draft')fail(400,'Only draft invoices can be posted.');if(i.review_stage!=='Checked')fail(400,'Submit the invoice and have it checked before posting it.');const why=selfReview(a,[i.created_by,i.submitted_by],p,'post');await lineGaps(tx,i.lines);if(i.lines.some((l:any)=>l.billing_type==='Recurring')&&!i.recurring_fee_schedule_id&&!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'This invoice starts a recurring fee, so a Manager or Partner must post it.');
   // Every project billed on this invoice must be active with a signed letter. An invoice without a project carries its recorded reason instead.
   for(const pid of new Set([i.project_id,...i.lines.map((l:any)=>l.project_id)].filter(Boolean)) as Set<string>){if(one(await tx`select status from erp_private.projects where project_id=${pid}`).status!=='Active')fail(400,'Activate the verified engagement before posting its invoice.');if(!(await tx`select erp_private.project_letter_ok(${pid}::uuid) as ok`)[0].ok)fail(400,'Billing is locked: this project has no verified, current signed engagement letter. Upload and verify it under Review and activate, then post the invoice.');}
   const ref=i.invoice_number||await nextNumber(tx,i.firm_id,'INV',i.invoice_date.toISOString().slice(0,10));const bf=await broughtForward(tx,i);await tx`update erp_private.invoices set status='Posted',invoice_number=${ref},brought_forward=${bf},posted_by=${a.staff_id},posted_at=now(),review_override_reason=${why||i.review_override_reason} where invoice_id=${i.invoice_id}`;if(why)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'invoices','INVOICE_SELF_REVIEW_OVERRIDE',${i.invoice_id},${tx.json({step:'post',reason:why,invoice_number:ref})})`;return {ok:true,invoice_number:ref,brought_forward:bf,schedules:await startSchedules(tx,a,i)};}
  if(i.status==='Void')fail(400,'This invoice is already void.');if(i.status==='Posted')return askCancellation(tx,a,p,i);
  await tx`update erp_private.invoices set status='Void',void_reason=${text(p.reason,1000)} where invoice_id=${i.invoice_id}`;await holdSchedules(tx,a,i,'Cancelled','The invoice that started this fee was voided.');return {ok:true};
 }
 if(p.action==='advance_receive'){
  const rid=uuid(p.request_id);const dup=await tx`select advance_id,receipt_number from erp_private.client_advances where request_id=${rid}`;if(dup.length)return dup[0];
  if(!(await tx`select erp_private.has_capability('FINANCE') as ok`)[0].ok)fail(403,'Only finance staff can record client advances.');
  const cid=uuid(p.client_id);let firm=p.firm_id?uuid(p.firm_id):null;const pid=p.project_id?uuid(p.project_id):null;
  if(pid){await financial(tx,pid,true);const pr=one(await tx`select client_id,handling_firm_id from erp_private.projects where project_id=${pid}`);if(pr.client_id!==cid)fail(400,'The project belongs to a different client.');if(firm&&firm!==pr.handling_firm_id)fail(400,'The project is handled by a different firm.');firm=pr.handling_firm_id;}
  if(!firm)fail(400,'Choose the firm that received the money.');
  one(await tx`select client_id from erp_private.client_firm_links where client_id=${cid} and firm_id=${firm}`);
  const when=day(p.received_date);if(when>today())fail(400,'The received date cannot be in the future.');const value=amount(p.amount);if(value<=0)fail(400,'Enter the amount received.');
  const receipt=await nextNumber(tx,firm,'ADV',when);
  return one(await tx`insert into erp_private.client_advances(request_id,client_id,firm_id,project_id,receipt_number,received_date,method,reference,amount,purpose,created_by)
   values(${rid},${cid},${firm},${pid},${receipt},${when},${choice(p.method,PAYMENT_METHODS)},${text(p.reference,200)},${value},${text(p.purpose||'',300,false)||null},${a.staff_id}) returning advance_id,receipt_number`);
 }

 if(p.action==='advance_refund'||p.action==='advance_transfer'){
  const rid=uuid(p.request_id),dup=await tx`select movement_id,voucher_number,to_advance_id from erp_private.advance_movements where request_id=${rid}`;if(dup.length)return dup[0];
  if(p.action==='advance_refund')return askRefund(tx,a,p);
  leader(a);
  const adv=one(await tx`select * from erp_private.client_advances where advance_id=${uuid(p.advance_id)}`),when=day(p.movement_date||today());
  if(when>today())fail(400,'The date cannot be in the future.');
  const value=amount(p.amount);if(value<=0)fail(400,'Enter the amount.');
  const left=Number(one(await tx`select erp_private.advance_balance(${adv.advance_id}) as b`).b);if(value>left)fail(400,`Only KES ${left.toFixed(2)} of this advance is left.`);
  const reason=text(p.reason,500).trim();if(reason.length<10)fail(400,'Give the reason (at least 10 characters).');
  const reference=text(p.reference,200).trim();if(!reference)fail(400,'Record how the money moved (bank, M-Pesa or cheque reference, or the signed voucher).');
  const toFirm=uuid(p.to_firm_id);if(toFirm===adv.firm_id)fail(400,'Choose a different firm from the one holding the advance.');
  if(!(await tx`select 1 from erp_private.client_firm_links where client_id=${adv.client_id} and firm_id=${toFirm}`).length)fail(400,'The client is not linked to that firm. Link the client to the firm first.');
  let toProject=null;if(p.to_project_id){toProject=uuid(p.to_project_id);await financial(tx,toProject,true);const pr=one(await tx`select client_id,handling_firm_id from erp_private.projects where project_id=${toProject}`);if(pr.client_id!==adv.client_id||pr.handling_firm_id!==toFirm)fail(400,'That project is not the client’s project in the receiving firm.');}
  const receipt=await nextNumber(tx,toFirm,'ADV',when),voucher=await nextNumber(tx,adv.firm_id,'TRF',when);
  const next=one(await tx`insert into erp_private.client_advances(request_id,client_id,firm_id,project_id,receipt_number,received_date,method,reference,amount,purpose,created_by)
   values(${crypto.randomUUID()},${adv.client_id},${toFirm},${toProject},${receipt},${when},'Transfer',${text('Transfer from '+adv.receipt_number+' · '+reference,200)},${value},${text(reason,300,false)||null},${a.staff_id}) returning advance_id,receipt_number`);
  const mv=one(await tx`insert into erp_private.advance_movements(request_id,advance_id,client_id,firm_id,kind,amount,movement_date,voucher_number,reference,reason,to_advance_id,created_by)
   values(${rid},${adv.advance_id},${adv.client_id},${adv.firm_id},'Transfer',${value},${when},${voucher},${reference},${reason},${next.advance_id},${a.staff_id}) returning movement_id,voucher_number`);
  return {...mv,to_advance_id:next.advance_id,to_receipt_number:next.receipt_number};
 }
 if(p.action==='credit_note_save'){
  const old=p.credit_note_id?one(await tx`select * from erp_private.invoice_credit_notes where credit_note_id=${uuid(p.credit_note_id)} and deleted_at is null for update`):null;
  const inv=one(await tx`select * from erp_private.invoices where invoice_id=${old?old.invoice_id:uuid(p.invoice_id)} and deleted_at is null for update`);
  await billing(tx,inv,true);
  const rid=old?old.request_id:uuid(p.request_id);
  if(old){current(old,p);if(old.status!=='Draft')fail(400,'Only a draft credit note can be edited. Return a submitted one to Draft first.');}
  else{const exists=await tx`select credit_note_id from erp_private.invoice_credit_notes where request_id=${rid}`;if(exists.length)return exists[0];}
  if(inv.status!=='Posted')fail(400,'Only a posted invoice can be credited.');
  const reason_code=choice(p.reason_code,CREDIT_REASONS),reason=text(p.reason,1000).trim();if(reason.length<5)fail(400,'Give the reason for the credit note.');
  const credit_date=p.credit_date?day(p.credit_date):today();if(credit_date>today())fail(400,'The credit note date cannot be in the future.');if(credit_date<dayOf(inv.invoice_date))fail(400,'The credit note date cannot be before the invoice date.');
  const others=await tx`select lines from erp_private.invoice_credit_notes where invoice_id=${inv.invoice_id} and status in ('Draft','Submitted','Issued') and deleted_at is null and credit_note_id is distinct from ${old?old.credit_note_id:null}`;
  const lines=creditNoteLines(inv.lines,others.map((r:any)=>r.lines),p.lines),net=round(lines.reduce((t:number,l:any)=>t+l.net,0)),vat=round(lines.reduce((t:number,l:any)=>t+l.vat,0));
  if(old)return one(await tx`update erp_private.invoice_credit_notes set reason_code=${reason_code},reason=${reason},credit_date=${credit_date},lines=${tx.json(lines)},net_amount=${net},vat_amount=${vat},return_note=null where credit_note_id=${old.credit_note_id} returning credit_note_id,revision`);
  return one(await tx`insert into erp_private.invoice_credit_notes(request_id,invoice_id,project_id,client_id,firm_id,reason_code,reason,credit_date,lines,net_amount,vat_amount,prepared_by) values(${rid},${inv.invoice_id},${inv.project_id},${inv.client_id},${inv.firm_id},${reason_code},${reason},${credit_date},${tx.json(lines)},${net},${vat},${a.staff_id}) returning credit_note_id,revision`);
 }
 if(p.action==='invoice_write_off'){
  partner(a);const inv=one(await tx`select * from erp_private.invoices where invoice_id=${uuid(p.invoice_id)} and deleted_at is null for update`);await billing(tx,inv,true);
  if(inv.status!=='Posted')fail(400,'Only a posted invoice can have a balance written off.');
  const why=text(p.reason,1000).trim();if(why.length<10)fail(400,'Give the reason for the write-off (at least 10 characters).');
  const paid=Number(one(await tx`select coalesce(sum(amount),0) paid from erp_private.payments where invoice_id=${inv.invoice_id}`).paid),credited=Number(one(await tx`select erp_private.invoice_credited(${inv.invoice_id}) as c`).c),owed=round(Number(inv.total_amount)-paid-credited);
  const amount=round(Number(p.amount));if(!(amount>0))fail(400,'Enter the amount to write off.');if(amount>owed)fail(400,`The client owes ${owed.toFixed(2)} on this invoice. A write-off cannot be more than that.`);
  const row=one(await tx`insert into erp_private.invoice_write_offs(request_id,invoice_id,project_id,client_id,firm_id,amount,reason,written_off_by) values(${p.request_id?uuid(p.request_id):crypto.randomUUID()},${inv.invoice_id},${inv.project_id},${inv.client_id},${inv.firm_id},${amount},${why},${a.staff_id}) returning write_off_id`);
  return {ok:true,write_off_id:row.write_off_id,owed:round(owed-amount)};
 }
 if(p.action==='invoice_write_off_reverse'){
  partner(a);const w=one(await tx`select * from erp_private.invoice_write_offs where write_off_id=${uuid(p.write_off_id)} for update`);await billing(tx,w,true);
  if(w.status==='Reversed')fail(400,'This write-off is already reversed.');
  const why=text(p.reason,1000).trim();if(why.length<10)fail(400,'Give the reason for reversing the write-off (at least 10 characters).');
  await tx`update erp_private.invoice_write_offs set status='Reversed',reversed_by=${a.staff_id},reversed_at=now(),reverse_reason=${why} where write_off_id=${w.write_off_id}`;return {ok:true};
 }
 if(['credit_note_submit','credit_note_return','credit_note_issue','credit_note_void','credit_note_etims_record'].includes(p.action)){
  const c=one(await tx`select * from erp_private.invoice_credit_notes where credit_note_id=${uuid(p.credit_note_id)} and deleted_at is null for update`);await billing(tx,c,true);current(c,p);
  if(p.action==='credit_note_submit'){
   if(c.status!=='Draft')fail(400,'Only a draft credit note can be submitted.');await lineGaps(tx,c.lines);
   await tx`update erp_private.invoice_credit_notes set status='Submitted',submitted_at=now(),return_note=null where credit_note_id=${c.credit_note_id}`;return {ok:true,status:'Submitted'};
  }
  if(p.action==='credit_note_return'){
   partner(a);if(c.status!=='Submitted')fail(400,'Only a submitted credit note can be returned.');
   const note=text(p.note,1000).trim();if(note.length<3)fail(400,'Give a reason for returning the credit note.');
   await tx`update erp_private.invoice_credit_notes set status='Draft',return_note=${note} where credit_note_id=${c.credit_note_id}`;return {ok:true,status:'Draft'};
  }
  if(p.action==='credit_note_issue'){
   if(c.status!=='Submitted')fail(400,'Submit the credit note before it is issued.');
   const inv=one(await tx`select * from erp_private.invoices where invoice_id=${c.invoice_id} for update`);
   let why='';
   if(a.category_code==='MANAGER'){
    // A Manager issues only a small discount: reason "Fee agreed down", within the firm's limit, and never one they prepared themselves.
    const limit=Number(one(await tx`select manager_discount_limit_pct pct from erp_private.firms where firm_id=${c.firm_id}`).pct);
    if(c.reason_code!=='Fee agreed down')fail(403,'A Manager issues only a "Fee agreed down" credit note. Ask a Partner to issue this one.');
    if(String(c.reason||'').trim().length<10)fail(400,'A discount needs a reason of at least 10 characters.');
    if(Number(c.net_amount)>round(Number(inv.net_amount)*limit/100))fail(403,`This discount is more than ${limit}% of the invoice (the Manager limit). Ask a Partner to issue it.`);
    if(c.prepared_by===a.staff_id)fail(403,'The person who prepared a credit note cannot issue it. Ask another Manager or a Partner.');
   }else{partner(a);why=selfReview(a,[c.prepared_by],p,'issue');}
   if(inv.status!=='Posted')fail(400,'Only a posted invoice can be credited.');
   const paid=Number(one(await tx`select coalesce(sum(amount),0) paid from erp_private.payments where invoice_id=${inv.invoice_id}`).paid),credited=Number(one(await tx`select erp_private.invoice_credited(${inv.invoice_id}) as c`).c),owed=round(Number(inv.total_amount)-paid-credited);
   const surplus=round(Math.max(0,Number(c.total_amount)-Math.max(0,owed)));
   const ref=await nextNumber(tx,c.firm_id,'CN',dayOf(c.credit_date));
   // What the client already paid on the credited part is theirs: it is held as unused credit, ready for another invoice or a refund.
   if(surplus>0)await tx`insert into erp_private.client_advances(request_id,client_id,firm_id,receipt_number,received_date,method,reference,amount,purpose,source_credit_note_id,created_by) values(${crypto.randomUUID()},${c.client_id},${c.firm_id},${ref},${dayOf(c.credit_date)},'Credit note',${inv.invoice_number},${surplus},'Credit note on a paid invoice',${c.credit_note_id},${a.staff_id})`;
   await tx`update erp_private.invoice_credit_notes set status='Issued',credit_note_number=${ref},issued_by=${a.staff_id},issued_at=now(),review_override_reason=${why||null} where credit_note_id=${c.credit_note_id}`;
   if(why)await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'invoice_credit_notes','CREDIT_NOTE_SELF_REVIEW_OVERRIDE',${c.credit_note_id},${tx.json({reason:why,credit_note_number:ref})})`;
   return {ok:true,credit_note_number:ref,client_credit:surplus};
  }
  if(p.action==='credit_note_void'){
   partner(a);if(c.status==='Void')fail(400,'This credit note is already void.');
   const why=text(p.reason,1000).trim();if(why.length<5)fail(400,'Give the reason for voiding the credit note.');
   const [adv]=await tx`select *,erp_private.advance_balance(advance_id) balance from erp_private.client_advances where source_credit_note_id=${c.credit_note_id}`;
   if(adv){
    if(Number(adv.balance)!==Number(adv.amount))fail(400,'The client credit from this credit note has been used. Reverse that use before voiding the credit note.');
    await takeBackCredit(tx,a,adv,today(),c.credit_note_number+'/VOID',why.length<10?why+' (credit note voided)':why,null);
   }
   await tx`update erp_private.invoice_credit_notes set status='Void',void_reason=${why},voided_by=${a.staff_id},voided_at=now() where credit_note_id=${c.credit_note_id}`;return {ok:true};
  }
  if(c.status!=='Issued')fail(400,'Record the eTIMS reference on an issued credit note.');
  if(c.etims_credit_note_no)fail(400,'An eTIMS reference is already recorded for this credit note. It cannot be changed.');
  const no=text(p.etims_credit_note_no,100).trim();if(!no)fail(400,'Enter the credit note number shown on eTIMS.');
  const issued=day(p.etims_issued_on);if(issued>today())fail(400,'The eTIMS issue date cannot be in the future.');if(issued<dayOf(c.credit_date))fail(400,'The eTIMS issue date cannot be before the credit note date.');
  if((await tx`select 1 from erp_private.invoice_credit_notes where firm_id=${c.firm_id} and etims_credit_note_no=${no}`).length)fail(400,'That eTIMS credit note number is already recorded against another credit note of this firm.');
  await tx`update erp_private.invoice_credit_notes set etims_credit_note_no=${no},etims_issued_on=${issued},etims_recorded_by=${a.staff_id} where credit_note_id=${c.credit_note_id}`;return {ok:true};
 }
 if(p.action==='credit_note_pdf'){
  const c=one(await tx`select * from erp_private.invoice_credit_notes where credit_note_id=${uuid(p.credit_note_id)} and deleted_at is null`);await billing(tx,c,false);
  if(c.status==='Void')fail(400,'A void credit note has no PDF.');await lineGaps(tx,c.lines);c.lines=await withServiceNames(tx,c.lines);if(!PDFLib)fail(500,'PDF generation is not available.');
  const inv=one(await tx`select invoice_number from erp_private.invoices where invoice_id=${c.invoice_id}`),firm=one(await tx`select * from erp_private.firms where firm_id=${c.firm_id}`),client=one(await tx`select company_name,kra_pin from erp_private.clients where client_id=${c.client_id}`);
  const contact=(await tx`select full_name from erp_private.client_contacts where client_id=${c.client_id} and role_in_decision='Billing Contact' and deleted_at is null order by created_at limit 1`)[0],logoRow=(await tx`select mime_type,data_base64 from erp_private.firm_logos where firm_id=${c.firm_id}`)[0];
  const service=(await tx`select s.service_name from erp_private.projects p join erp_private.services s using(service_code) where p.project_id=${c.project_id}`)[0];
  const bytes=await invoicePdf({firm,service_name:service?.service_name,client:{name:client.company_name,pin:client.kra_pin,attention:contact?.full_name?'Attn: '+contact.full_name:''},etims:c.etims_credit_note_no?{etims_invoice_no:c.etims_credit_note_no,qr_url:null,etims_issued_on:c.etims_issued_on}:null,logo:logoRow?{mime_type:logoRow.mime_type,bytes:Uint8Array.from(atob(logoRow.data_base64),ch=>ch.charCodeAt(0))}:null,credit:{against:inv.invoice_number},invoice:{...c,invoice_number:c.credit_note_number,invoice_date:c.credit_date,due_date:null,status:c.status==='Issued'?'Posted':'Draft',description:c.reason,paid_amount:0,brought_forward:0}},PDFLib);
  let b='';for(let k=0;k<bytes.length;k+=16384)b+=String.fromCharCode(...bytes.subarray(k,k+16384));
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'invoice_credit_notes','CREDIT_NOTE_PDF',${c.credit_note_id},${tx.json({status:c.status,credit_note_number:c.credit_note_number})})`;
  await recordEvent(tx,a,{invoice_id:c.invoice_id,credit_note_id:c.credit_note_id,kind:p.purpose==='print'?'Printed':'PDF prepared',status:c.status});
  return {file_name:executiveFileName('CREDIT_NOTE',c.credit_note_number||'Draft_credit_note_'+String(c.credit_note_id).slice(0,8),client.company_name),mime_type:'application/pdf',base64:btoa(b)};
 }
 if(p.action==='receipt_pdf'){
  const payment=one(await tx`select * from erp_private.payments where payment_id=${uuid(p.payment_id)}`);
  if(payment.reverses_id||(await tx`select payment_id from erp_private.payments where reverses_id=${payment.payment_id} limit 1`).length)fail(400,'A reversed receipt has no active PDF.');
  const inv=one(await tx`select i.*,c.company_name,c.kra_pin from erp_private.invoices i join erp_private.clients c using(client_id) where i.invoice_id=${payment.invoice_id} and i.deleted_at is null`);
  await billing(tx,inv,false);
  if(inv.status!=='Posted')fail(400,'A receipt PDF is available only for a posted invoice.');
  if(String(payment.firm_id)!==String(inv.firm_id))fail(400,'The receipt issuer does not match the invoice issuer. Contact a Partner.');
  const firm=one(await tx`select * from erp_private.firms where firm_id=${payment.firm_id}`),logoRow=(await tx`select mime_type,data_base64 from erp_private.firm_logos where firm_id=${payment.firm_id}`)[0];
  const logo=logoRow?{mime_type:logoRow.mime_type,bytes:Uint8Array.from(atob(logoRow.data_base64),ch=>ch.charCodeAt(0))}:null;
  const bytes=await receiptPdf({firm,logo,client:{name:inv.company_name,pin:inv.kra_pin},receipt:payment,invoiceNumber:inv.invoice_number},PDFLib);
  let base='';for(let k=0;k<bytes.length;k+=16384)base+=String.fromCharCode(...bytes.subarray(k,k+16384));
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'payments','RECEIPT_PDF',${payment.payment_id},${tx.json({receipt_number:payment.receipt_number,firm_id:payment.firm_id})})`;
  return {file_name:executiveFileName('RECEIPT','Receipt_'+payment.receipt_number,inv.company_name),mime_type:'application/pdf',base64:btoa(base)};
 }
 if(p.action==='invoice_pdf'){
  const i=one(await tx`select * from erp_private.invoices where invoice_id=${uuid(p.invoice_id)} and deleted_at is null`);await billing(tx,i,false);
  if(i.status==='Void')fail(400,'A void invoice has no PDF.');await lineGaps(tx,i.lines);i.lines=await withServiceNames(tx,i.lines);
  if(!PDFLib)fail(500,'Invoice PDF generation is not available.');
  const firm=one(await tx`select * from erp_private.firms where firm_id=${i.firm_id}`),client=one(await tx`select company_name,kra_pin from erp_private.clients where client_id=${i.client_id}`);
  const logoRow=(await tx`select mime_type,data_base64 from erp_private.firm_logos where firm_id=${i.firm_id}`)[0];
  const etims=(await tx`select etims_invoice_no,qr_url,etims_issued_on from erp_private.invoice_etims where invoice_id=${i.invoice_id}`)[0]||null;
  const sums=one(await tx`select coalesce((select sum(amount) from erp_private.payments where invoice_id=${i.invoice_id}),0) paid,(erp_private.invoice_credited(${i.invoice_id})-erp_private.invoice_written_off(${i.invoice_id})-erp_private.invoice_withheld(${i.invoice_id})) credited,erp_private.invoice_written_off(${i.invoice_id}) written_off,erp_private.invoice_withheld(${i.invoice_id}) withheld`);
  // Keep the issue-time snapshot on the posted record. The payment summary on a freshly
  // downloaded copy uses the live earlier outstanding balances and is dated accordingly.
  const previous=await invoicePreviousOutstanding(tx,i);
  const invoice={...i,paid_amount:Number(sums.paid),credited_amount:Number(sums.credited),written_off_amount:Number(sums.written_off),withheld_amount:Number(sums.withheld),previous_outstanding:previous.amount,previous_balance_note:previous.reason,balance_as_of:today()};
  const service=(await tx`select s.service_name from erp_private.projects p join erp_private.services s using(service_code) where p.project_id=${i.project_id}`)[0];
  const bytes=await invoicePdf({firm,service_name:service?.service_name,client:{name:client.company_name,pin:client.kra_pin},etims,logo:logoRow?{mime_type:logoRow.mime_type,bytes:Uint8Array.from(atob(logoRow.data_base64),c=>c.charCodeAt(0))}:null,invoice},PDFLib);
  let b='';for(let k=0;k<bytes.length;k+=16384)b+=String.fromCharCode(...bytes.subarray(k,k+16384));
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'invoices','INVOICE_PDF',${i.invoice_id},${tx.json({status:i.status,invoice_number:i.invoice_number})})`;
  await recordEvent(tx,a,{invoice_id:i.invoice_id,kind:p.purpose==='print'?'Printed':'PDF prepared',status:i.status});
  return {file_name:executiveFileName('INVOICE',i.invoice_number||'Draft_invoice_'+String(i.invoice_id).slice(0,8),client.company_name),mime_type:'application/pdf',base64:btoa(b),totals:invoiceTotals(invoice),payment_summary:invoicePaymentSummary(invoice)};
 }
 if(p.action==='firm_logo_set'){
  partner(a);const fid=uuid(p.firm_id);one(await tx`select firm_id from erp_private.firms where firm_id=${fid} and deleted_at is null`);
  const mime=choice(p.mime_type,['image/png','image/jpeg']),b64=String(p.data_base64||'').replace(/\s+/g,'');
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))fail(400,'The logo file could not be read.');
  const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));if(bytes.length>250000)fail(400,'The logo must be 250 KB or smaller.');
  const sig=mime==='image/png'?[0x89,0x50,0x4e,0x47]:[0xff,0xd8,0xff];if(!sig.every((x,k)=>bytes[k]===x))fail(400,'The file is not a real '+(mime==='image/png'?'PNG':'JPEG')+' image.');
  // A logo is replaced, never deleted: the old image stays only in the audit event's size record, and invoices always use the current one.
  await tx`insert into erp_private.firm_logos(firm_id,mime_type,data_base64,updated_by) values(${fid},${mime},${b64},${a.staff_id}) on conflict(firm_id) do update set mime_type=excluded.mime_type,data_base64=excluded.data_base64,updated_by=excluded.updated_by,updated_at=now()`;
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'firm_logos','FIRM_LOGO_SET',${fid},${tx.json({mime_type:mime,bytes:bytes.length})})`;
  return {ok:true,bytes:bytes.length};
 }
 if(p.action==='invoice_etims_record'){
  const i=one(await tx`select * from erp_private.invoices where invoice_id=${uuid(p.invoice_id)} for update`);await billing(tx,i,true);
  if(i.status!=='Posted')fail(400,'Record the eTIMS reference on a posted invoice.');
  if((await tx`select 1 from erp_private.invoice_etims where invoice_id=${i.invoice_id}`).length)fail(400,'An eTIMS reference is already recorded for this invoice. It cannot be changed; correct a mistake with a credit note in eTIMS and record that.');
  const no=text(p.etims_invoice_no,100).trim();if(!no)fail(400,'Enter the invoice number shown on eTIMS.');
  const url=text(p.qr_url||'',500,false).trim();if(url&&!/^https:\/\/\S+$/.test(url))fail(400,'The QR / verification link must start with https://.');
  const issued=day(p.etims_issued_on);if(issued>today())fail(400,'The eTIMS issue date cannot be in the future.');
  if((await tx`select 1 from erp_private.invoice_etims where firm_id=${i.firm_id} and etims_invoice_no=${no}`).length)fail(400,'That eTIMS invoice number is already recorded against another invoice of this firm.');
  return one(await tx`insert into erp_private.invoice_etims(invoice_id,project_id,firm_id,etims_invoice_no,qr_url,etims_issued_on,recorded_by) values(${i.invoice_id},${i.project_id},${i.firm_id},${no},${url||null},${issued},${a.staff_id}) returning invoice_id`);
 }
 if(p.action==='payment_reverse')return askReversal(tx,a,p,'payment',uuid(p.payment_id));
 if(p.action==='payment_add'||p.action==='advance_apply'){
  const request=uuid(p.request_id);const exists=await tx`select payment_id from erp_private.payments where request_id=${request}`;if(exists.length)return exists[0];
  const adv=p.action==='advance_apply'?one(await tx`select * from erp_private.client_advances where advance_id=${uuid(p.advance_id)}`):null;
  const i=one(await tx`select * from erp_private.invoices where invoice_id=${uuid(p.invoice_id)} for update`);await billing(tx,i,true);
  if(i.status!=='Posted')fail(400,'Record payments against a posted invoice.');const when=day(p.payment_date||(adv?today():''));if(when>today()||when<i.invoice_date.toISOString().slice(0,10))fail(400,'Payment date must be on or after invoice date and not in the future.');
  const paid=Number(one(await tx`select coalesce(sum(amount),0) paid from erp_private.payments where invoice_id=${i.invoice_id}`).paid),balance=round(Number(i.total_amount)-paid-Number(one(await tx`select erp_private.invoice_credited(${i.invoice_id}) as c`).c));
  let left=0;
  if(adv){
   if(adv.client_id!==i.client_id||adv.firm_id!==i.firm_id)fail(400,'An advance can only be applied to an invoice issued by the firm that received it.');
   if(adv.project_id&&adv.project_id!==i.project_id)fail(400,'This advance is earmarked for another project.');
   if(when<adv.received_date.toISOString().slice(0,10))fail(400,'An advance cannot be applied before the date it was received.');
   left=Number(one(await tx`select erp_private.advance_balance(${adv.advance_id}) as b`).b);
   if(left<=0)fail(400,'This advance has no credit left.');
  }
  const value=adv?((p.amount===undefined||p.amount===null||p.amount==='')?Math.min(left,balance):amount(p.amount)):amount(p.amount);
  if(value<=0||value>balance)fail(400,'Payment exceeds the invoice balance or is zero.');
  if(adv&&value>left)fail(400,'The advance credit is not enough for this amount.');
  const receipt=i.invoice_number+'/PAY/'+(await nextNumber(tx,i.firm_id,'REC',when)).split('/').slice(-1)[0];
  return one(await tx`insert into erp_private.payments(request_id,invoice_id,project_id,client_id,firm_id,receipt_number,payment_date,method,reference,amount,advance_id,created_by)
   values(${request},${i.invoice_id},${i.project_id},${i.client_id},${i.firm_id},${receipt},${when},${adv?'Advance':choice(p.method,PAYMENT_METHODS)},${adv?adv.receipt_number:text(p.reference,200)},${value},${adv?.advance_id||null},${a.staff_id}) returning payment_id,receipt_number`);
 }
 if(p.action==='statement'){
  leader(a);const cid=uuid(p.client_id),[from,to]=range(p.starts_on,p.ends_on),combine=p.combine===true||p.combine==='true',firm=!combine&&p.firm_id?uuid(p.firm_id):null;one(await tx`select client_id from erp_private.clients where client_id=${cid}`);
  const view=choice(p.view||'Detailed',['Detailed','Open invoices','Paid invoices']);
  if(view!=='Detailed')return invoiceStatement(tx,p,view,cid,firm,from,to);
  const names=new Map((await tx`select firm_id,firm_code,legal_name from erp_private.firms`).map((f:any)=>[f.firm_id,f]));
  const invoices=await tx`select invoice_date as date,invoice_number as reference,firm_id,description,total_amount as debit,0::numeric as credit from erp_private.invoices where client_id=${cid} and status='Posted' and invoice_date<=${to} and (${firm}::uuid is null or firm_id=${firm})`,payments=await tx`select p.payment_date as date,p.receipt_number as reference,p.firm_id,p.method||' / '||p.reference as description,0::numeric as debit,p.amount as credit from erp_private.payments p join erp_private.invoices i using(invoice_id) where p.client_id=${cid} and i.status='Posted' and p.payment_date<=${to} and (${firm}::uuid is null or p.firm_id=${firm})`,creditNotes=await tx`select credit_date as date,credit_note_number as reference,firm_id,'Credit note: '||reason as description,0::numeric as debit,total_amount as credit from erp_private.invoice_credit_notes where client_id=${cid} and status='Issued' and deleted_at is null and credit_date<=${to} and (${firm}::uuid is null or firm_id=${firm})`;
  const advances=(await tx`select a.advance_id,a.firm_id,a.project_id,a.receipt_number,a.received_date,a.method,a.reference,a.amount,a.purpose,round(a.amount-coalesce((select sum(p.amount) from erp_private.payments p where p.advance_id=a.advance_id and p.payment_date<=${to}),0)-coalesce((select sum(q.amount) from erp_private.prior_billing_receipts q where q.advance_id=a.advance_id and q.payment_date<=${to}),0)-coalesce((select sum(m.amount) from erp_private.advance_movements m where m.advance_id=a.advance_id and m.movement_date<=${to}),0),2) as balance from erp_private.client_advances a where a.client_id=${cid} and a.received_date<=${to} and (${firm}::uuid is null or a.firm_id=${firm}) order by a.received_date,a.receipt_number`).map((x:any)=>({...x,firm_code:names.get(x.firm_id)?.firm_code||''}));
  // Tax the client withheld and balances written off settle an invoice without money. Credit held for the client leaves the invoice account.
  const other=await tx`select w.certificate_date as date,w.certificate_number as reference,w.firm_id,'Tax withheld ('||w.tax_kind||') for '||coalesce(i.invoice_number,d.reference) as description,0::numeric as debit,w.amount as credit from erp_private.client_withholdings w left join erp_private.invoices i on i.invoice_id=w.invoice_id left join erp_private.prior_billing_documents d on d.doc_id=w.prior_doc_id where w.client_id=${cid} and w.status='Approved' and w.certificate_date<=${to} and (${firm}::uuid is null or w.firm_id=${firm})
   union all select (o.written_off_at at time zone 'Africa/Nairobi')::date,i.invoice_number,o.firm_id,'Balance written off',0,o.amount from erp_private.invoice_write_offs o join erp_private.invoices i using(invoice_id) where o.client_id=${cid} and o.status='Recorded' and (o.written_off_at at time zone 'Africa/Nairobi')::date<=${to} and (${firm}::uuid is null or o.firm_id=${firm})
   union all select v.received_date,v.receipt_number,v.firm_id,'Credit note amount kept as client credit',v.amount,0 from erp_private.client_advances v join erp_private.invoice_credit_notes c on c.credit_note_id=v.source_credit_note_id where v.client_id=${cid} and c.status='Issued' and c.deleted_at is null and v.received_date<=${to} and (${firm}::uuid is null or v.firm_id=${firm})`;
  // Billing brought over from the previous system. A payment whose firm the previous system did not give appears only when no single firm is chosen.
  const prior=await tx`select d.doc_date as date,d.source||' '||d.reference as reference,d.firm_id,(case d.kind when 'Invoice' then 'Previous-system invoice' when 'Credit note' then 'Previous-system credit note'||coalesce(' for '||d.reverses_reference,'') else 'Previous-system payment'||coalesce(' / '||d.method,'') end) as description,
   (case when d.kind='Invoice' then d.total_amount else 0 end)::numeric as debit,(case when d.kind='Invoice' then 0 else d.total_amount end)::numeric as credit from erp_private.prior_billing_documents d where d.client_id=${cid} and d.doc_date<=${to} and (${firm}::uuid is null or d.firm_id=${firm})`;
  // Approved corrections of previous-system billing, each on its own date. An invoice added or moved here was partly settled before: that part is shown too.
  const corrections=await tx`select x.effective_date as date,x.reference,x.firm_id,'Previous-system '||lower(x.kind)||' for '||d.reference as description,greatest(x.owed_change,0)::numeric as debit,greatest(-x.owed_change,0)::numeric as credit from erp_private.prior_billing_adjustments x join erp_private.prior_billing_documents d using(doc_id) where x.client_id=${cid} and x.effective_date<=${to} and x.owed_change<>0 and (${firm}::uuid is null or x.firm_id=${firm})
   union all select d.doc_date,d.reference,d.firm_id,'Settled in the previous system',0,d.total_amount-d.amount_due from erp_private.prior_billing_documents d where d.approval_id is not null and d.kind='Invoice' and d.total_amount>d.amount_due and d.client_id=${cid} and d.doc_date<=${to} and (${firm}::uuid is null or d.firm_id=${firm})`;
  const priorReceipts=await tx`select r.payment_date as date,r.receipt_number as reference,r.firm_id,r.method||' / '||r.reference||' (for '||d.reference||')' as description,0::numeric as debit,r.amount as credit from erp_private.prior_billing_receipts r join erp_private.prior_billing_documents d using(doc_id) where r.client_id=${cid} and r.payment_date<=${to} and (${firm}::uuid is null or r.firm_id=${firm})`;
  const iso=(d:any)=>d instanceof Date?d.toISOString().slice(0,10):String(d).slice(0,10);
  const all=[...invoices,...payments,...creditNotes,...other,...prior,...corrections,...priorReceipts].map((r:any)=>({...r,firm_code:names.get(r.firm_id)?.firm_code||''})).sort((a:any,b:any)=>iso(a.date).localeCompare(iso(b.date))||a.reference.localeCompare(b.reference));
  const section=(list:any[])=>{let bal=round(list.filter(r=>iso(r.date)<from).reduce((s,r)=>s+Number(r.debit)-Number(r.credit),0));const opening=bal;const rows=list.filter(r=>iso(r.date)>=from).map(r=>{bal=round(bal+Number(r.debit)-Number(r.credit));return {...r,balance:bal};});return {opening,closing:bal,rows,invoiced:round(rows.reduce((s,r)=>s+Number(r.debit),0)),paid:round(rows.reduce((s,r)=>s+Number(r.credit),0))};};
  const whole=section(all),firmIds=[...new Set([...all.map((r:any)=>r.firm_id),...advances.map((x:any)=>x.firm_id)])];
  const firms=combine?firmIds.map((id:any)=>{const f=names.get(id),sec=section(all.filter((r:any)=>r.firm_id===id)),held=round(advances.filter((x:any)=>x.firm_id===id).reduce((s:number,x:any)=>s+Number(x.balance),0));return {firm_id:id,firm_code:f?.firm_code||'',legal_name:f?.legal_name||'',opening:sec.opening,invoiced:sec.invoiced,paid:sec.paid,closing:sec.closing,advances_held:held,net_after_advances:round(sec.closing-held)};}).sort((x:any,y:any)=>x.firm_code.localeCompare(y.firm_code)):[];
  const advancesHeld=round(advances.reduce((s:number,x:any)=>s+Number(x.balance),0));
  const result={opening:whole.opening,closing:whole.closing,rows:whole.rows,currency:'KES',combined:combine,firms,advances,advances_held:advancesHeld,net_after_advances:round(whole.closing-advancesHeld)};
  if(p.output==='xlsx'){
   const name=one(await tx`select company_name from erp_private.clients where client_id=${cid}`).company_name;
   const columns:any[]=[{key:'date',label:'Date',type:'date'},...(firm?[]:[{key:'firm_code',label:'Firm'}]),{key:'reference',label:'Reference'},{key:'description',label:'Description'},{key:'debit',label:'Debit',type:'money',sum:true},{key:'credit',label:'Credit',type:'money',sum:true},{key:'balance',label:'Balance',type:'money'}];
   const rows=[{date:from,reference:'B/F',description:'Opening balance',balance:result.opening},...result.rows.map((r:any)=>({...r,date:iso(r.date),debit:Number(r.debit)||null,credit:Number(r.credit)||null}))];
   return {file_name:executiveFileName('STATEMENT','',name,from,to).replace(/\.pdf$/i,'')+'.xlsx',mime_type:XLSX,base64:await workbook('Statement of account',[name,firm?names.get(firm)?.legal_name:'All firms you can see',`${from} to ${to}`],columns,rows,[[],['Closing balance',result.closing],['Unused credit',result.advances_held],['Net amount due',result.net_after_advances]])};
  }
  if(p.output==='pdf'){
   const client=one(await tx`select company_name,kra_pin from erp_private.clients where client_id=${cid}`);
   const issuers=await statementIssuers(tx,[...new Set(firmIds.filter(Boolean))]);
   const selected=!combine&&firm?issuers.find((x:any)=>x.firm_id===firm):!combine&&issuers.length===1?issuers[0]:null;
   const bytes=await statementPdf({statement:result,firm:selected,logo:selected?.logo,issuers,client:{name:client.company_name,pin:client.kra_pin},from,to},PDFLib);
   return pdfReply(executiveFileName('STATEMENT','',client.company_name,from,to),bytes);
  }
  return result;
 }
 if(p.action==='wip_report'){
  leader(a);return {rows:await tx`select p.project_id,p.client_id,p.handling_firm_id,p.project_name,b.agreed_fee,b.budgeted_hours,b.budgeted_cost,
   coalesce(t.hours,0) actual_hours,case when coalesce(t.missing_rates,0)=0 then coalesce(t.cost,0) end actual_cost,coalesce(t.missing_rates,0) missing_rates,coalesce(i.billed,0)-coalesce(cn.credited,0) total_billed,coalesce(pay.paid,0) total_paid,coalesce(adv.held,0) advance_held
   from erp_private.projects p left join lateral (select * from erp_private.project_budgets b where b.project_id=p.project_id and effective_from<=current_date order by effective_from desc limit 1)b on true
   left join lateral (select sum(t.hours) hours,sum(t.hours*r.cost_rate) cost,count(*) filter(where r.rate_id is null) missing_rates from erp_private.timesheets t left join erp_private.staff_rates r on r.staff_id=t.staff_id and t.work_date between r.effective_from and r.effective_to where t.project_id=p.project_id and t.status='Approved')t on true
   left join lateral(select sum((l->>'net')::numeric) billed from erp_private.invoices i cross join lateral jsonb_array_elements(i.lines) l where i.client_id=p.client_id and coalesce((l->>'project_id')::uuid,i.project_id)=p.project_id and i.status='Posted')i on true
   left join lateral(select sum(amount) paid from erp_private.payments x where x.project_id=p.project_id)pay on true
   left join lateral(select sum((l->>'net')::numeric) credited from erp_private.invoice_credit_notes c cross join lateral jsonb_array_elements(c.lines) l where c.client_id=p.client_id and coalesce((l->>'project_id')::uuid,c.project_id)=p.project_id and c.status='Issued' and c.deleted_at is null)cn on true
   left join lateral(select sum(erp_private.advance_balance(a.advance_id)) held from erp_private.client_advances a where a.project_id=p.project_id)adv on true where erp_private.finance_allowed(p.project_id) order by p.project_name`};
 }
 if(p.action==='billing_by_task'){
  const pid=uuid(p.project_id);await financial(tx,pid);
  const linked=await tx`select t.task_id,t.task_name,round(sum((l->>'net')::numeric),2) billed,count(*)::int line_count from erp_private.invoices i cross join lateral jsonb_array_elements(i.lines) l join erp_private.tasks t on t.task_id=(l->>'task_id')::uuid where t.project_id=${pid} and i.status='Posted' and l->>'task_id' is not null group by t.task_id,t.task_name order by t.task_name`;
  const other=one(await tx`select coalesce(round(sum((l->>'net')::numeric),2),0) billed from erp_private.invoices i cross join lateral jsonb_array_elements(i.lines) l where coalesce((l->>'project_id')::uuid,i.project_id)=${pid} and i.status='Posted' and l->>'task_id' is null`);
  return {rows:linked,not_linked:Number(other.billed)};
 }
 if(p.action==='communication_resolve'){
  const c=one(await tx`select c.*,(select o.reference from erp_private.letters o where o.letter_id=c.letter_id) letter_reference from erp_private.communications c where opaque_reference=${uuid(p.opaque_reference)} and deleted_at is null`);
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'communications','QR_ACCESS',${c.communication_id},'{}')`;
  return {communication:c};
 }
 if(p.action==='communication_qr'){
  const c=one(await tx`select communication_id,opaque_reference,reference,channel from erp_private.communications where communication_id=${uuid(p.communication_id)} and deleted_at is null`);
  if(c.channel!=='Letter')fail(400,'Staff QR codes are available for letters only.');
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'communications','QR_GENERATE',${c.communication_id},'{}')`;
  return c;
 }
 if(p.action==='communication_issue'||p.action==='communication_letter_pdf'){
  const c=one(await tx`select * from erp_private.communications where communication_id=${uuid(p.communication_id)} and deleted_at is null for update`);
  if(c.channel!=='Letter')fail(400,'Only letters are issued on the letterhead.');
  // The signed PDF is now stored at issue (letters-actions.ts). This older route rebuilt the PDF at each download, so it issues nothing new.
  if(p.action==='communication_issue')fail(410,'Prepare and issue letters in Communications, Letters. The signed PDF is stored there.');
  if(!c.issued_at)fail(400,'Issue the letter before downloading the letterhead PDF.');
  const file=await issuedLetter(tx,c);if(file.sha256!==c.issued_sha256)fail(409,'The issued letter could not be reproduced exactly. Do not send a new copy; ask the Engagement Partner to review the record history.');
  await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'communications','LETTER_DOWNLOADED',${c.communication_id},${tx.json({sha256:file.sha256})})`;
  return file;
 }
 if(p.action==='communication_save'){
  const cid=uuid(p.client_id),firm=uuid(p.firm_id),pid=p.project_id?uuid(p.project_id):null;one(await tx`select client_id from erp_private.clients where client_id=${cid}`);one(await tx`select client_id from erp_private.client_firm_links where client_id=${cid} and firm_id=${firm}`);
  if(pid)one(await tx`select project_id from erp_private.projects where project_id=${pid} and client_id=${cid} and handling_firm_id=${firm}`);
  const contact=p.contact_id?uuid(p.contact_id):null;if(contact)one(await tx`select contact_id from erp_private.client_contacts where contact_id=${contact} and client_id=${cid}`);
  const signatory=uuid(p.signatory_id);if(signatory!==a.staff_id)one(await tx`select staff_id from erp_private.assignment_candidates() where staff_id=${signatory} and firm_id=${firm}`);
  // An entry about an official letter names that letter's reference; it does not get a second letter number.
  const about=text(p.letter_reference||'',60,false).toUpperCase(),official=about?(await tx`select letter_id from erp_private.letters where reference=${about} and client_id=${cid} and firm_id=${firm} order by version desc limit 1`)[0]?.letter_id:null;if(about&&!official)fail(400,'No official letter for this client and firm has that reference.');
  const when=day(p.communication_date);if(when>today()&&p.channel!=='Meeting')fail(400,'Use today or a past date for a recorded communication.');
  const vals={subject:text(p.subject,200),purpose:text(p.purpose,1000),details:text(p.details,8000),channel:choice(p.channel,['Letter','Email','WhatsApp','Call','Meeting','Visit','Internal note']),direction:p.direction?choice(p.direction,['Incoming','Outgoing']):null,sender:p.sender_address?text(p.sender_address,200):null,followup:date(p.followup_date),link:safeUrl(p.meeting_link,true),status:choice(p.status||'Open',['Open','Waiting','Closed'])};
  if(vals.channel==='WhatsApp'&&!vals.direction)fail(400,'Say whether the WhatsApp message was incoming or outgoing.');
  if(vals.direction&&!['Letter','Email','WhatsApp','Call'].includes(vals.channel))fail(400,'A direction applies to a letter, email, WhatsApp message or call.');
  if(vals.channel!=='Internal note'){const [g]=await tx`select erp_private.comm_external_allowed(${cid}::uuid) ok`;if(!g.ok)fail(403,'External client communications are locked for you on this client. You can record an internal note instead, or ask a Supervisor, Manager or Partner.');}
  if(p.communication_id){const old=one(await tx`select * from erp_private.communications where communication_id=${uuid(p.communication_id)} for update`);current(old,p);if(old.issued_at)fail(409,'This letter has been issued and is locked. Record a new letter for any change.');if(old.client_id!==cid||old.firm_id!==firm||old.project_id!==pid)fail(400,'Create another communication to change its client or firm.');
   await tx`update erp_private.communications set subject=${vals.subject},purpose=${vals.purpose},details=${vals.details},channel=${vals.channel},direction=${vals.direction},sender_address=${vals.sender},communication_date=${when},followup_date=${vals.followup},meeting_link=${vals.link},status=${vals.status},signatory_id=${signatory},contact_id=${contact},letter_id=case when ${p.letter_reference!==undefined} then ${official}::uuid else letter_id end where communication_id=${old.communication_id}`;return {ok:true};}
  if(vals.channel==='Letter'&&vals.direction!=='Incoming')fail(400,'Record a letter you received here, as Incoming. Prepare outgoing letters in Communications, Letters.');
  const rid=uuid(p.request_id),exists=await tx`select communication_id from erp_private.communications where request_id=${rid}`;if(exists.length)return exists[0];
  const ref=await nextNumber(tx,firm,'COM',when);return one(await tx`insert into erp_private.communications(request_id,reference,client_id,firm_id,project_id,contact_id,channel,direction,sender_address,subject,purpose,details,communication_date,followup_date,meeting_link,signatory_id,owner_id,status,letter_id)
   values(${rid},${ref},${cid},${firm},${pid},${contact},${vals.channel},${vals.direction},${vals.sender},${vals.subject},${vals.purpose},${vals.details},${when},${vals.followup},${vals.link},${signatory},${a.staff_id},${vals.status},${official}) returning communication_id,reference`);
 }
 if(p.action==='contact_save'){
  leader(a);const cid=uuid(p.client_id),email=text(p.email_address||'',200,false),role=p.role_in_decision?choice(p.role_in_decision,['Decision Maker','Influencer','Billing Contact','Day-to-Day Contact']):null;if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Check the contact email.');
  // Fields that a caller does not send stay as they are: the batch upload and proposals send only the older ones.
  const has=(k:string)=>p[k]!==undefined,checked=checkedDetails(p),channel=p.preferred_channel?choice(p.preferred_channel,CHANNELS_PREFERRED):null,main=p.is_primary===true||p.is_primary==='on',phone=text(p.phone_number||'',40,false),name=text(p.full_name,160),job=text(p.job_title||'',100,false),own=p.contact_id?uuid(p.contact_id):null;
  if(p.check_duplicate&&p.confirm_duplicate!==true&&p.confirm_duplicate!=='on'){
   const [twin]=await tx`select full_name from erp_private.client_contacts where client_id=${cid} and deleted_at is null and contact_id is distinct from ${own}::uuid and ((${email}<>'' and lower(btrim(email_address))=lower(${email})) or (erp_private.whatsapp_recipient(${phone})<>'' and erp_private.whatsapp_recipient(phone_number)=erp_private.whatsapp_recipient(${phone}))) limit 1`;
   if(twin)fail(409,`${twin.full_name} already has this email or phone. Edit that contact, or tick “Save anyway” if two people share it.`);
  }
  if(main)await tx`update erp_private.client_contacts set is_primary=false where client_id=${cid} and is_primary and deleted_at is null and contact_id is distinct from ${own}::uuid`;
  if(own){one(await tx`update erp_private.client_contacts set full_name=${name},email_address=${email},phone_number=${phone},job_title=${job},role_in_decision=${role},
    is_primary=case when ${has('is_primary')||has('check_duplicate')} then ${main} else is_primary end,preferred_channel=case when ${has('preferred_channel')} then ${channel} else preferred_channel end,
    verified_on=case when ${has('verified_on')} then ${checked.on}::date else verified_on end,verified_source=case when ${has('verified_on')} then ${checked.source} else verified_source end
    where contact_id=${own} and client_id=${cid} and deleted_at is null and revision=${revision(p.revision)} returning contact_id`);return {ok:true,contact_id:own};}
  const made=one(await tx`insert into erp_private.client_contacts(client_id,full_name,email_address,phone_number,job_title,role_in_decision,is_primary,preferred_channel,verified_on,verified_source) values(${cid},${name},${email},${phone},${job},${role},${main},${channel},${checked.on},${checked.source}) returning contact_id`);
  return {ok:true,contact_id:made.contact_id};
 }
 if(p.action==='firm_details'){
  partner(a);if(typeof p.vat_registered!=='boolean')fail(400,'Confirm whether this firm is VAT registered.');const pin=text(p.kra_pin||'',11,false);if(pin&&!/^[A-Z][0-9]{9}[A-Z]$/.test(pin))fail(400,'Check the firm KRA PIN.');const prefix=text(p.invoice_prefix||'',40,false);if(prefix&&!/^[A-Z0-9/-]+$/.test(prefix))fail(400,'Use a prefix such as INV/PCL.');
  one(await tx`update erp_private.firms set vat_registered=${p.vat_registered===true},
   payment_instructions=case when ${p.payment_instructions!==undefined && (p.bank_details!==undefined || !!String(p.payment_instructions||'').trim())} then ${text(p.payment_instructions||'',2000,false)}::text else payment_instructions end,
 bank_details=case when ${p.bank_details!==undefined} then ${text(p.bank_details||'',500,false)}::text else bank_details end,
 payment_terms=case when ${p.payment_terms!==undefined} then ${text(p.payment_terms||'',300,false)}::text else payment_terms end,
 invoice_signatory_name=case when ${p.invoice_signatory_name!==undefined} then ${text(p.invoice_signatory_name||'',120,false)}::text else invoice_signatory_name end,
   legal_name=${text(p.legal_name,200)},kra_pin=${pin||null},email=${text(p.email||'',200,false)},phone=${text(p.phone||'',40,false)},physical_address=${text(p.physical_address||'',500,false)},invoice_prefix=${prefix||null},invoice_numbering=${choice(p.invoice_numbering||'yearly',['yearly','continuous'])} where firm_id=${uuid(p.firm_id)} returning firm_id`);
  if(p.manager_discount_limit_pct!==undefined&&p.manager_discount_limit_pct!==''){
   const pct=round(Number(p.manager_discount_limit_pct));if(!Number.isFinite(pct)||pct<0||pct>100)fail(400,'The Manager discount limit must be between 0 and 100 per cent.');
   const [was]=await tx`select manager_discount_limit_pct as pct from erp_private.firms where firm_id=${uuid(p.firm_id)}`;
   if(was&&Number(was.pct)!==pct){
    await tx`update erp_private.firms set manager_discount_limit_pct=${pct} where firm_id=${uuid(p.firm_id)}`;
    await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'firms','FIRM_DISCOUNT_LIMIT',${uuid(p.firm_id)},${tx.json({manager_discount_limit_pct:pct,was:Number(was.pct)})})`;
   }
  }
  if(p.invoice_due_days!==undefined){
   const days=String(p.invoice_due_days??'').trim()===''?null:Number(p.invoice_due_days);if(days!==null&&(!Number.isInteger(days)||days<0||days>365))fail(400,'The payment period must be a whole number of days from 0 to 365.');
   await tx`update erp_private.firms set invoice_due_days=${days} where firm_id=${uuid(p.firm_id)} and invoice_due_days is distinct from ${days}::integer`;
  }
  if(typeof p.allow_invoice_reset_to_draft==='boolean'){
   const [was]=await tx`select allow_invoice_reset_to_draft as ok from erp_private.firms where firm_id=${uuid(p.firm_id)}`;
   if(was&&was.ok!==p.allow_invoice_reset_to_draft){
    await tx`update erp_private.firms set allow_invoice_reset_to_draft=${p.allow_invoice_reset_to_draft} where firm_id=${uuid(p.firm_id)}`;
    await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'firms','FIRM_INVOICE_RESET_SETTING',${uuid(p.firm_id)},${tx.json({allow_invoice_reset_to_draft:p.allow_invoice_reset_to_draft})})`;
   }
  }
  // Continue from the old system: the last number already used (for example 322) so the next invoice is 323. It can only be raised.
  if(p.invoice_last_number!==undefined&&p.invoice_last_number!==''&&p.invoice_last_number!==null){const last=Math.trunc(number(p.invoice_last_number,0,99999999));if(last>0){if(String(p.invoice_numbering)!=='continuous')fail(400,'Set the numbering to continuous to start from a given number.');await tx`insert into erp_private.number_sequences(firm_id,kind,year,last_value) values(${uuid(p.firm_id)},'INV',0,${last}) on conflict(firm_id,kind,year) do update set last_value=greatest(number_sequences.last_value,excluded.last_value)`;}}
  return {ok:true};
 }
 if(p.action==='leave_request'){
  const [from,to]=range(p.starts_on,p.ends_on),days=weekdays(from,to);if(!days.length)fail(400,'The request contains no working days.');
  await tx`select pg_advisory_xact_lock(hashtextextended(${a.staff_id+':attendance'},0))`;
  if((await tx`select leave_id from erp_private.leave_requests where staff_id=${a.staff_id} and status in ('Pending','Approved') and starts_on<=${to} and ends_on>=${from}`).length)fail(400,'A leave request already overlaps these dates.');
  return one(await tx`insert into erp_private.leave_requests(staff_id,leave_type,starts_on,ends_on,working_days,reason,busy_season) values(${a.staff_id},${choice(p.leave_type,['Annual','Sick','Study','Maternity / Paternity'])},${from},${to},${days.length},${text(p.reason,1000)},${busySeason(from,to)}) returning leave_id`);
 }
 if(p.action==='leave_review'){
  leader(a);const l=one(await tx`select * from erp_private.leave_requests where leave_id=${uuid(p.leave_id)} for update`);current(l,p);if(l.staff_id===a.staff_id)fail(403,'Another authorised reviewer must review your leave.');if(l.status!=='Pending')fail(400,'Only pending requests can be reviewed.');if(l.busy_season)partner(a);
  const status=choice(p.status,['Approved','Rejected']),note=text(p.review_note,1000);if(note.length<10)fail(400,'Record a review note of at least 10 characters.');await tx`select pg_advisory_xact_lock(hashtextextended(${l.staff_id+':attendance'},0))`;
  if(status==='Approved'){
   if((await tx`select attendance_id from erp_private.attendance where staff_id=${l.staff_id} and work_date between ${l.starts_on} and ${l.ends_on}`).length)fail(400,'Attendance already exists for these dates. Review it before approving leave.');
   const assignments=await tx`select project_id from erp_private.project_assignments where staff_id=${l.staff_id} and deleted_at is null and start_date<=${l.ends_on} and end_date>=${l.starts_on}`;
   if(assignments.length&&!p.capacity_acknowledged)fail(400,'This leave overlaps scheduled fieldwork. Confirm that cover has been arranged.');
   for(const d of weekdays(l.starts_on.toISOString().slice(0,10),l.ends_on.toISOString().slice(0,10)))await tx`insert into erp_private.attendance(staff_id,work_date,location,status,leave_id,reason,reviewed_by) values(${l.staff_id},${d},'Leave','On leave',${l.leave_id},${l.leave_type},${a.staff_id})`;
  }
  await tx`update erp_private.leave_requests set status=${status},reviewed_by=${a.staff_id},review_note=${note} where leave_id=${l.leave_id}`;return {ok:true};
 }
 if(p.action==='clock'){
  await tx`select pg_advisory_xact_lock(hashtextextended(${a.staff_id+':attendance'},0))`;const when=today(),old=(await tx`select * from erp_private.attendance where staff_id=${a.staff_id} and work_date=${when} for update`)[0];
  if(p.operation==='in'){
   if(old)fail(400,'Attendance or approved leave already exists for today.');const late=lateClockIn();
   const added=one(await tx`insert into erp_private.attendance(staff_id,work_date,clock_in,location,status,reason) values(${a.staff_id},${when},now(),${choice(p.location,['Nairobi office','Bungoma office','Kisii office','Client site','Remote'])},${late?'Late':'Present'},${text(p.reason||'',1000,late)}) returning attendance_id,clock_in,clock_out,break_minutes`);
   await tx`update erp_private.staff_presence set manual_status='Auto',break_started_at=null where staff_id=${a.staff_id}`;return added;
  }
  if(p.operation!=='out'||!old||!old.clock_in||old.clock_out||old.status==='On leave')fail(400,'No open clock-in exists for today.');const presence=(await tx`select break_started_at from erp_private.staff_presence where staff_id=${a.staff_id}`)[0],breaks=automaticBreakMinutes(old,presence);
  await tx`update erp_private.attendance set clock_out=now(),break_minutes=${breaks} where attendance_id=${old.attendance_id}`;
  await tx`update erp_private.staff_presence set manual_status='Auto',break_started_at=null where staff_id=${a.staff_id}`;return {ok:true};
 }
 if(p.action==='attendance_correct'){
  leader(a);const t=one(await tx`select * from erp_private.attendance where attendance_id=${uuid(p.attendance_id)} for update`);current(t,p);if(t.staff_id===a.staff_id)fail(403,'Another Manager must approve your correction.');if(t.status==='On leave')fail(400,'Leave records cannot be changed to working attendance.');
  const out=new Date(p.clock_out);if(!Number.isFinite(out.getTime())||out>new Date()||out<new Date(t.clock_in)||out.getTime()-new Date(t.clock_in).getTime()>24*3600000)fail(400,'Choose a valid clock-out within 24 hours of clock-in.');
  await tx`update erp_private.attendance set clock_out=${out},reason=${text(p.reason,1000)},reviewed_by=${a.staff_id},review_required=false where attendance_id=${t.attendance_id}`;return {ok:true};
 }
 if(p.action==='credential_add'){
  return one(await tx`insert into erp_private.staff_credentials(staff_id,credential_type,description,status,issue_date,expiry_date,cpd_hours,evidence_reference) values(${a.staff_id},${choice(p.credential_type,['CPA paper','ICPAK membership','CPD','Degree','Induction'])},${text(p.description,500)},${choice(p.status,['In progress','Passed','Expired'])},${day(p.issue_date)},${date(p.expiry_date)},${number(p.cpd_hours||0,0,1000)},${text(p.evidence_reference,1000)}) returning credential_id`);
 }
 if(p.action==='credential_verify'){
  leader(a);const c=one(await tx`select * from erp_private.staff_credentials where credential_id=${uuid(p.credential_id)}`);if(c.staff_id===a.staff_id)fail(403,'Another reviewer must verify your credential.');current(c,p);
  await tx`update erp_private.staff_credentials set verified_by=${a.staff_id} where credential_id=${c.credential_id}`;return {ok:true};
 }
 if(p.action==='roster_save'){
  if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'A project reviewer must schedule fieldwork.');const pid=uuid(p.project_id),sid=uuid(p.staff_id),[from,to]=range(p.starts_on,p.ends_on),allocation=number(p.allocation_percentage,1,100);
  one(await tx`select project_id from erp_private.project_assignments where project_id=${pid} and staff_id=${sid} and deleted_at is null`);
  await tx`select pg_advisory_xact_lock(hashtextextended(${sid+':roster'},0))`;
  if((await tx`select leave_id from erp_private.leave_requests where staff_id=${sid} and status='Approved' and starts_on<=${to} and ends_on>=${from}`).length)fail(400,'The staff member has approved leave in this period.');
  const rows=await tx`select start_date,end_date,allocation_percentage from erp_private.project_assignments where staff_id=${sid} and project_id<>${pid} and deleted_at is null and start_date<=${to} and end_date>=${from}`;
  for(const day0 of weekdays(from,to))if(allocation+rows.filter((r:any)=>r.start_date.toISOString().slice(0,10)<=day0&&r.end_date.toISOString().slice(0,10)>=day0).reduce((s:number,r:any)=>s+Number(r.allocation_percentage),0)>100)fail(400,'Allocation exceeds 100% on an overlapping working day.');
  await tx`update erp_private.project_assignments set start_date=${from},end_date=${to},allocation_percentage=${allocation} where project_id=${pid} and staff_id=${sid}`;return {ok:true};
 }
 if(p.action==='performance_add'){
  if(!['PARTNER','MANAGER','SUPERVISOR'].includes(a.category_code))fail(403,'A project reviewer must give engagement feedback.');const pid=uuid(p.project_id),sid=uuid(p.staff_id);one(await tx`select project_id from erp_private.project_assignments where project_id=${pid} and staff_id=${sid}`);
  await tx`insert into erp_private.performance_reviews(project_id,staff_id,technical_score,punctuality_score,workpaper_score,comments,reviewed_by) values(${pid},${sid},${number(p.technical_score,1,5)},${number(p.punctuality_score,1,5)},${number(p.workpaper_score,1,5)},${text(p.comments,2000)},${a.staff_id})`;return {ok:true};
 }
 if(p.action==='ticket_add'){
  const pid=p.project_id?uuid(p.project_id):null;if(pid)one(await tx`select project_id from erp_private.projects where project_id=${pid}`);const sid=uuid(p.assigned_to);one(await tx`select staff_id from erp_private.assignment_candidates() where staff_id=${sid} and category_code in ('PARTNER','MANAGER','SUPERVISOR')`);
  const priority=choice(p.priority,['Low','Medium','High','Critical']),hours=({Low:48,Medium:24,High:4,Critical:1} as any)[priority];
  return one(await tx`insert into erp_private.support_tickets(requester_id,assigned_to,project_id,subject,description,category,priority,sla_due_at) values(${a.staff_id},${sid},${pid},${text(p.subject,200)},${text(p.description,4000)},${choice(p.category,['IT','Audit software','Tax','Billing','Client documents','Attendance'])},${priority},now()+${hours}*interval '1 hour') returning ticket_id,ticket_number`);
 }
 if(p.action==='ticket_read')return {ticket:one(await tx`select * from erp_private.support_tickets where ticket_id=${uuid(p.ticket_id)}`),replies:await tx`select * from erp_private.ticket_replies where ticket_id=${uuid(p.ticket_id)} order by created_at`};
 if(p.action==='ticket_reply'){
  const t=one(await tx`select * from erp_private.support_tickets where ticket_id=${uuid(p.ticket_id)} for update`);current(t,p);const status=choice(p.status,['Open','In progress','Pending requester','Resolved','Closed']);
  if(![t.assigned_to].includes(a.staff_id)&&a.category_code!=='PARTNER'&&!['Open','Closed'].includes(status))fail(403,'Only the assigned support reviewer can change this status.');
  await tx`insert into erp_private.ticket_replies(ticket_id,staff_id,message) values(${t.ticket_id},${a.staff_id},${text(p.message,4000)})`;
  await tx`update erp_private.support_tickets set status=${status},first_response_at=case when ${a.staff_id}<>requester_id then coalesce(first_response_at,now()) else first_response_at end,resolved_at=case when ${status} in ('Resolved','Closed') then coalesce(resolved_at,now()) else null end where ticket_id=${t.ticket_id}`;return {ok:true};
 }
 return undefined;
}


