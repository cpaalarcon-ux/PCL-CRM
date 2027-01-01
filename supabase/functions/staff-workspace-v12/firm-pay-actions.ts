import {fail,uuid,text,date,choice,revision,fileType} from './validation.mjs';
import {keys,pickRate} from './tax-registry.mjs';
import {preferredRates,stagingRates} from './testing-rates.mjs';
import {PERMISSIONS,classify,personIssues,rateIssues,buildRun,joinedRun,feeFigures,addWorkingDays} from './firm-pay-rules.mjs';
import {buildNssf,buildShif,buildP10,toCsv,LAYOUTS} from './statutory-file-rules.mjs';
import {buildP9,p9PdfName,p9DueOn,P9_COLUMNS} from './p9-rules.mjs';
import {p9Pdf} from './p9-pdf.mjs';
import {payslipPdf,feePdf} from './firm-pay-pdf.mjs';
import {checkFinalPdf} from './pdf-safety.mjs';
// The firm's own payroll and consultant payments (30 Dec 2026). Who may do what is decided by named permissions in the database
// (20270402100000_firm_payroll.sql), never by a role. Everybody else reaches only firm_pay_home and the firm_pay_own_* actions, about themselves.
const day=(v:any)=>v==null?null:v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10);
const today=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
const GONE='This is unavailable to your account.';
const one=(r:any[],m=GONE)=>{if(!r.length)fail(403,m);return r[0];};
const same=(r:any,p:any)=>{if(String(r.revision)!==revision(p.revision))fail(409,'This record changed. Refresh before you continue.');};
const hex=async(s:string|Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',(typeof s==='string'?new TextEncoder().encode(s):s) as BufferSource))).map(n=>n.toString(16).padStart(2,'0')).join('');
const base64=(b:Uint8Array)=>{let s='';for(let i=0;i<b.length;i+=0x8000)s+=String.fromCharCode(...b.subarray(i,i+0x8000));return btoa(s);};
const pdfFile=(name:string,b:Uint8Array)=>({name,mime_type:'application/pdf',base64:base64(b)});
const slug=(s:any)=>String(s||'').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,40)||'file';
const reason=(v:any,min:number,message:string,max=1000)=>{const s=text(v||'',max,false);if(s.length<min)fail(400,message);return s;};
const need=(v:any,message:string):string=>date(v)||fail(400,message);
const notLater=(v:any,message:string)=>{const d=need(v,message);if(d>today())fail(400,'That date is in the future.');return d;};
const monthOf=(v:any)=>{if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v||'')))fail(400,'Choose the month.');return String(v);};
const money=(c:number)=>Math.round(c)/100;
const PIN=/^[A-Z]\d{9}[A-Z]$/,pin=(v:any)=>String(v||'').toUpperCase().replace(/\s+/g,'');
const cut=(o:any,...k:string[])=>{const x={...o};for(const f of k)delete x[f];return x;};

async function mine(tx:any){
 return tx`select f.firm_id,coalesce(f.trading_name,f.legal_name) name,f.legal_name,f.kra_pin,erp_private.firm_pay_partner(f.firm_id) partner,array(select p from unnest(${tx.array(PERMISSIONS)}::text[]) p where erp_private.firm_pay_may(f.firm_id,p)) may from erp_private.firms f where f.deleted_at is null and f.is_active order by 2`;
}
const firmOf=async(tx:any,id:any)=>one(await tx`select firm_id,legal_name name,kra_pin pin from erp_private.firms where firm_id=${uuid(id)}`);
async function must(tx:any,firm:string,...perms:string[]){if(!(await tx`select erp_private.firm_pay_may(${firm}::uuid,variadic ${tx.array(perms)}::text[]) ok`)[0]?.ok)fail(403,'A Partner of this firm has not given you this payroll permission.');}
const seen=(tx:any,firm:string,subject:string,id:string|null,action='Opened')=>tx`select erp_private.firm_pay_seen(${firm}::uuid,${subject},${id}::uuid,${action})`;

async function rules(tx:any,month:string){
 const start=month+'-01',end=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10),out:any={},missing:string[]=[],kept:any[]=[];
 const rows=stagingRates(await tx`select * from erp_private.tax_rates where status in('Approved','Testing') and deleted_at is null and rate_key=any(${tx.array(keys.PAYE)}::text[])`,typeof Deno==='undefined'?'https://yfjiculexbzpkvtapudk.supabase.co':Deno.env.get('SUPABASE_URL')||'');
 for(const k of keys.PAYE)try{const r:any=pickRate(preferredRates(rows,k,start,end),k,start,end);out[k]=r;kept.push({rate_key:k,rate_id:r.rate_id,label:r.label,parameters:r.parameters,effective_from:day(r.effective_from),effective_to:day(r.effective_to),testing:r.approval_scope==='Testing'});}catch(e){missing.push((e as Error).message);}
 return {out,missing,kept};
}
async function whtRates(tx:any,at:string){
 return stagingRates(await tx`select * from erp_private.tax_rates where status in('Approved','Testing') and deleted_at is null and tax_type='Withholding tax'`,typeof Deno==='undefined'?'https://yfjiculexbzpkvtapudk.supabase.co':Deno.env.get('SUPABASE_URL')||'').filter((r:any)=>day(r.effective_from)!<=at&&(!r.effective_to||day(r.effective_to)!>=at)&&/^KE_WHT_/.test(r.rate_key)&&Number(r.parameters?.rate)>0);
}
const runLines=(tx:any,id:string)=>tx`select line_id,person_id,staff_id,slip,employee,calculated,net from erp_private.firm_pay_lines where run_id=${id} order by slip->>'name'`;
async function calculate(tx:any,run:any){
 const month=day(run.month)!.slice(0,7),end=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10),r=await rules(tx,month),firm=await firmOf(tx,run.firm_id);
 const people=await tx`select * from erp_private.firm_pay_people where firm_id=${run.firm_id}`,rates=await tx`select * from erp_private.firm_pay_rates where firm_id=${run.firm_id} and status='Approved'`,leave=await tx`select * from erp_private.firm_pay_leave(${run.firm_id}::uuid,${month+'-01'}::date,${end}::date)`,time=await tx`select * from erp_private.firm_pay_time(${run.firm_id}::uuid,${month+'-01'}::date,${end}::date)`;
 // A correction is compared with the payroll it replaces; an ordinary month with the month before.
 const last=(run.amends_run_id?await tx`select run_id from erp_private.firm_pay_runs where run_id=${run.amends_run_id}`:await tx`select run_id from erp_private.firm_pay_runs where firm_id=${run.firm_id} and status='Approved' and month<${month+'-01'}::date order by month desc limit 1`)[0];
 const built:any=buildRun({month,people,rates,inputs:run.inputs||{},rules:r.out,missingRules:r.missing,leave,time,before:last?await runLines(tx,last.run_id):null});
 if(!firm.pin){built.issues.push('The firm has no KRA PIN in Settings. Add it first: it goes on every payslip and return.');built.ready=false;}
 return {...built,rules:r.kept,sha:await hex(JSON.stringify([built.lines.map((l:any)=>[l.person_id,l.slip,l.calculated]),built.totals,r.kept.map((k:any)=>[k.rate_key,k.parameters])]))};
}
const newPoints=(now:string[],then:any)=>now.filter(w=>!(then||[]).includes(w));
const loadRun=async(tx:any,p:any)=>{const r=one(await tx`select * from erp_private.firm_pay_runs where run_id=${uuid(p.run_id)} for update`);same(r,p);return r;};
const loadClaim=async(tx:any,p:any)=>{const c=one(await tx`select * from erp_private.firm_fee_claims where claim_id=${uuid(p.claim_id)} for update`);same(c,p);return c;};

async function p9Built(tx:any,firm:any,year:number,empty:any[]){
 const runs=await tx`select run_id,month,rules,content_sha256 from erp_private.firm_pay_runs where firm_id=${firm.firm_id} and status='Approved' and month between ${year+'-01-01'}::date and ${year+'-12-31'}::date order by month`,months:any[]=[],staff=new Map<string,any>();
 for(const r of runs){const lines=await runLines(tx,r.run_id);for(const l of lines)staff.set(l.employee.pin,l.staff_id);months.push({month:day(r.month)!.slice(0,7),import_id:r.run_id,rules:r.rules,employees:lines.map((l:any)=>l.employee),calculated:lines.map((l:any)=>l.calculated)});}
 const people=await tx`select * from erp_private.firm_pay_people where firm_id=${firm.firm_id} order by created_at`;
 const b:any=buildP9({year,months,people,client:{name:firm.name,pin:firm.pin||''},emptyMonths:empty,p10:{}});
 if(!firm.pin)b.issues.push('The firm has no KRA PIN in Settings.');b.ready=!b.issues.length&&b.employees.length>0;
 for(const c of b.coverage)if(c.status==='Confirmed payroll')c.status='Approved payroll';
 b.cards=[];for(const e of b.employees){const card={year,name:e.name,surname:e.surname,other_names:e.other_names,pin:e.pin,months_on_payroll:e.months_on_payroll,rows:e.rows.map((r:any)=>r&&Object.fromEntries(P9_COLUMNS.map(([l])=>[l,r[l]]))),totals:e.totals,employer:b.client};b.cards.push({card,staff_id:staff.get(e.pin)||null,sha:await hex(JSON.stringify(card))});}
 b.sources=runs.map((r:any)=>({month:day(r.month)!.slice(0,7),run_id:r.run_id,hash:r.content_sha256}));b.sha=await hex(b.cards.map((c:any)=>c.card.pin+c.sha).join('')+JSON.stringify(b.sources));
 return b;
}
const cardShown=(c:any)=>({name:c.name,pin:c.pin,months:c.months_on_payroll,chargeable_pay:money(c.totals.K),paye:money(c.totals.O)});

export async function firmPayAction(tx:any,a:any,p:any,pdf:()=>any=()=>fail(500,'The PDF writer is not available.')):Promise<any>{
 if(!String(p.action).startsWith('firm_pay_'))return undefined;
 const act=String(p.action).slice(9);

 // ---- What anyone may see about themselves
 if(act==='home'){
  const firms=await mine(tx),slips=await tx`select line_id,firm_id,month,payment_date,net,revision_no from erp_private.firm_pay_own_slips()`,p9=await tx`select card_id,firm_id,tax_year,version,released_at from erp_private.firm_pay_own_p9()`,fees=await tx`select claim_id,fee from erp_private.firm_pay_own_fees()`;
  return {firms:firms.filter((f:any)=>f.may.length||f.partner||slips.some((s:any)=>s.firm_id===f.firm_id)||p9.some((s:any)=>s.firm_id===f.firm_id)||fees.some((s:any)=>s.fee.firm_id===f.firm_id)).map((f:any)=>cut(f,'legal_name')),own:{slips:slips.map((s:any)=>({...s,month:day(s.month)!.slice(0,7),payment_date:day(s.payment_date)})),p9,fees:fees.map((x:any)=>({claim_id:x.claim_id,...x.fee}))}};
 }
 if(act==='own_slip'){
  const s=one(await tx`select * from erp_private.firm_pay_own_slips() where line_id=${uuid(p.line_id)}`),firm=await firmOf(tx,s.firm_id),month=day(s.month)!.slice(0,7);
  await seen(tx,s.firm_id,'Own payslip',s.line_id,p.pdf===true?'Downloaded':'Opened');
  return p.pdf===true?{files:[pdfFile(`Payslip_${month}.pdf`,await payslipPdf({slip:s.slip,firm,month,payment_date:day(s.payment_date),revision_no:s.revision_no,approved_at:s.approved_at},pdf()))]}:{line_id:s.line_id,month,payment_date:day(s.payment_date),employer:firm.name,revision_no:s.revision_no,slip:s.slip};
 }
 if(act==='own_p9'){
  const c=one(await tx`select * from erp_private.firm_pay_own_p9() where card_id=${uuid(p.card_id)}`);await seen(tx,c.firm_id,'Own P9 card',c.card_id,'Downloaded');
  return {files:[pdfFile(p9PdfName(c.card,c.card.employer),await p9Pdf({card:c.card,version:c.version,released_at:c.released_at},pdf()))]};
 }
 if(act==='own_fee'){
  const f=one(await tx`select fee from erp_private.firm_pay_own_fees() where claim_id=${uuid(p.claim_id)}`).fee;await seen(tx,f.firm_id,'Own payment confirmation',f.claim_id,'Downloaded');
  return {files:[pdfFile(`Payment_confirmation_${slug(f.invoice_number)}.pdf`,await feePdf({fee:f,firm:await firmOf(tx,f.firm_id)},pdf()))]};
 }
 if(['ADMIN','INTERN'].includes(a.category_code))fail(403,'Payroll work needs a permission from a Partner. Administrators and Interns cannot hold one.');

 // ---- Permissions: a Partner of the firm names each person
 if(['grants','grant','grant_end','events'].includes(act)){
  if(act==='grant_end'){one(await tx`update erp_private.firm_pay_grants set ended_by=${a.staff_id},ended_at=now() where grant_id=${uuid(p.grant_id)} and ended_at is null returning 1`,'This permission has already ended.');return {ok:true};}
  const f=uuid(p.firm_id),partner=(await tx`select erp_private.firm_pay_partner(${f}::uuid) ok`)[0].ok;
  if(act==='events'){if(!partner)await must(tx,f,'Approve');return {rows:await tx`select e.event_id,e.subject,e.action,e.detail,e.created_at,erp_private.staff_label(e.staff_id) by_name from erp_private.firm_pay_events e where e.firm_id=${f} order by e.event_id desc limit 100`};}
  if(!partner)fail(403,'A Partner of the firm gives and ends payroll permissions.');
  if(act==='grants')return {grants:await tx`select g.grant_id,g.staff_id,g.permission,g.reason,g.expires_on::text,g.granted_at,g.ended_at,erp_private.staff_label(g.staff_id) person,erp_private.staff_label(g.granted_by) by_name from erp_private.firm_pay_grants g where g.firm_id=${f} order by g.ended_at is not null,person,g.permission limit 200`,
   people:await tx`select s.staff_id,s.full_name,s.category_code from erp_private.staff_members s join erp_private.staff_firm_access x on x.staff_id=s.staff_id and x.firm_id=${f} and x.deleted_at is null where s.access_status='Active' and s.deleted_at is null and s.category_code in('PARTNER','MANAGER','SUPERVISOR','ASSISTANT') order by s.full_name`};
  const person=uuid(p.staff_id),list=[...new Set((Array.isArray(p.permissions)?p.permissions:[p.permissions]).map((x:any)=>choice(x,PERMISSIONS)))],why=reason(p.reason,10,'Say why this person needs it (at least 10 characters).',500),until=date(p.expires_on);if(!list.length)fail(400,'Choose at least one permission.');if(until&&until<today())fail(400,'The last day has already passed.');
  for(const x of list){await tx`update erp_private.firm_pay_grants set ended_by=${a.staff_id},ended_at=now() where firm_id=${f} and staff_id=${person} and permission=${x} and ended_at is null`;await tx`insert into erp_private.firm_pay_grants(firm_id,staff_id,permission,reason,expires_on,granted_by) values(${f},${person},${x},${why},${until},${a.staff_id})`;}
  return {ok:true};
 }

 // ---- Employees and their pay
 if(act==='people'){
  const f=uuid(p.firm_id);await must(tx,f,'View','Records','Prepare','Check','Approve');await seen(tx,f,'Employees',null);
  const people=await tx`select q.*,q.started_on::text,q.left_on::text,erp_private.staff_label(q.changed_by) changed_by_name,erp_private.staff_label(q.staff_id) staff_name from erp_private.firm_pay_people q where q.firm_id=${f} order by q.left_on is not null,q.surname,q.other_names`;
  const rates=await tx`select r.*,r.effective_from::text,erp_private.staff_label(r.proposed_by) proposed_by_name,erp_private.staff_label(r.decided_by) decided_by_name from erp_private.firm_pay_rates r where r.firm_id=${f} order by r.effective_from desc,r.proposed_at desc`;
  const staff=await tx`select s.staff_id,s.full_name,s.employment_type from erp_private.staff_members s join erp_private.staff_firm_access x on x.staff_id=s.staff_id and x.firm_id=${f} and x.deleted_at is null where s.deleted_at is null and s.access_status='Active' order by s.full_name`;
  return {people:people.map((q:any)=>({...q,revision:String(q.revision),mine:q.changed_by===a.staff_id,self:q.staff_id===a.staff_id,rates:rates.filter((r:any)=>r.person_id===q.person_id).map((r:any)=>({...r,revision:String(r.revision),mine:r.proposed_by===a.staff_id}))})),staff,as_client:(await tx`select client_name from erp_private.firm_pay_as_client(${f}::uuid,${today().slice(0,8)+'01'}::date) where has_run`)[0]?.client_name||null};
 }
 if(act==='person_save'){
  const f=uuid(p.firm_id);await must(tx,f,'Records');
  const x:any={staff_id:p.staff_id?uuid(p.staff_id):null,no_staff_reason:p.staff_id?null:reason(p.no_staff_reason,5,'Choose the person’s Nexus staff record, or say why there is none.',300),payroll_number:text(p.payroll_number,30),surname:text(p.surname,80),other_names:text(p.other_names,120),employment_type:choice(p.employment_type,['Permanent','Contract','Internship']),job_title:text(p.job_title||'',120,false),
   contract_reference:text(p.contract_reference,200),classification_note:reason(p.classification_note,10,'Say why this person is an employee and not an independent consultant (at least 10 characters).'),kra_pin:pin(p.kra_pin),id_type:choice(p.id_type,['National ID','Passport','Alien ID']),national_id:text(p.national_id,30),resident:choice(p.resident,['Resident','Non-resident'])==='Resident',
   nssf_number:text(p.nssf_number||'',20,false)||null,sha_number:text(p.sha_number||'',20,false)||null,phone:text(p.phone||'',16,false).replace(/[\s-]/g,'')||null,disability:p.disability===true||p.disability==='true'||p.disability==='on',exemption_certificate:text(p.exemption_certificate||'',50,false)||null,
   pay_method:choice(p.pay_method,['Bank','M-Pesa']),pay_bank:text(p.pay_bank||'',120,false)||null,pay_account:text(p.pay_account,40),started_on:need(p.started_on,'Enter the first day of work.'),left_on:date(p.left_on),left_reason:text(p.left_reason||'',500,false)||null};
  const bad=personIssues(x);if(x.pay_method==='Bank'&&!x.pay_bank)bad.push('Enter the bank and branch.');if(x.left_on&&(x.left_on<x.started_on||!x.left_reason))bad.push('Enter a last day after the first day, and the reason for leaving.');if(bad.length)fail(400,bad[0]);
  const clash=(await tx`select 1 from erp_private.firm_consultants where firm_id=${f} and state<>'Ended' and (tax_pin=${x.kra_pin} or staff_id=${x.staff_id}::uuid) and coalesce(employment_note,'')=''`).length;if(clash)fail(409,'This person is an active consultant of this firm. End that engagement first, or record on it why both apply.');
  let r;
  if(p.person_id){const old=one(await tx`select * from erp_private.firm_pay_people where person_id=${uuid(p.person_id)} and firm_id=${f} for update`);same(old,p);
   r=await tx`update erp_private.firm_pay_people t set staff_id=n.staff_id,no_staff_reason=n.no_staff_reason,payroll_number=n.payroll_number,surname=n.surname,other_names=n.other_names,employment_type=n.employment_type,job_title=n.job_title,contract_reference=n.contract_reference,classification_note=n.classification_note,kra_pin=n.kra_pin,id_type=n.id_type,national_id=n.national_id,resident=n.resident,nssf_number=n.nssf_number,sha_number=n.sha_number,phone=n.phone,disability=n.disability,exemption_certificate=n.exemption_certificate,pay_method=n.pay_method,pay_bank=n.pay_bank,pay_account=n.pay_account,started_on=n.started_on,left_on=n.left_on,left_reason=n.left_reason,state='To approve',changed_by=${a.staff_id},approved_by=null,approved_at=null
     from jsonb_populate_record(null::erp_private.firm_pay_people,${tx.json(x)}::jsonb) n where t.person_id=${old.person_id} returning t.person_id`;}
  else{r=await tx`insert into erp_private.firm_pay_people(firm_id,staff_id,no_staff_reason,payroll_number,surname,other_names,employment_type,job_title,contract_reference,classification_note,kra_pin,id_type,national_id,resident,nssf_number,sha_number,phone,disability,exemption_certificate,pay_method,pay_bank,pay_account,started_on,left_on,left_reason,changed_by)
    select ${f}::uuid,n.staff_id,n.no_staff_reason,n.payroll_number,n.surname,n.other_names,n.employment_type,n.job_title,n.contract_reference,n.classification_note,n.kra_pin,n.id_type,n.national_id,n.resident,n.nssf_number,n.sha_number,n.phone,n.disability,n.exemption_certificate,n.pay_method,n.pay_bank,n.pay_account,n.started_on,n.left_on,n.left_reason,${a.staff_id}::uuid from jsonb_populate_record(null::erp_private.firm_pay_people,${tx.json(x)}::jsonb) n returning person_id`;}
  return {ok:true,person_id:one(r).person_id};
 }
 if(act==='person_approve'){
  const q=one(await tx`select * from erp_private.firm_pay_people where person_id=${uuid(p.person_id)} for update`);same(q,p);await must(tx,q.firm_id,'Approve');if(q.state!=='To approve')fail(409,'This record is already approved.');
  if(q.changed_by===a.staff_id||q.staff_id===a.staff_id)fail(403,'Another person approves this record.');
  one(await tx`update erp_private.firm_pay_people set state='Approved',approved_by=${a.staff_id} where person_id=${q.person_id} returning 1`);return {ok:true};
 }
 if(act==='rate_propose'){
  const q=one(await tx`select * from erp_private.firm_pay_people where person_id=${uuid(p.person_id)}`);await must(tx,q.firm_id,'Records');if(q.staff_id===a.staff_id)fail(403,'Another person proposes your pay.');
  const {issues,values:v}:any=rateIssues(p);if(issues.length)fail(400,issues[0]);const from=monthOf(String(p.effective_month||'').slice(0,7))+'-01';
  if((await tx`select 1 from erp_private.firm_pay_rates where person_id=${q.person_id} and status='Proposed'`).length)fail(409,'A proposal for this person already waits for a decision.');
  one(await tx`insert into erp_private.firm_pay_rates(person_id,firm_id,effective_from,basic,allowances,taxable_benefits,quarters,quarters_type,other_pension,mortgage_interest,postretirement_medical,insurance_premium,evidence_reference,reason,proposed_by) values(${q.person_id},${q.firm_id},${from},${v.basic},${tx.json(v.allowances)},${v.taxable_benefits},${v.quarters},${v.quarters_type},${v.other_pension},${v.mortgage_interest},${v.postretirement_medical},${v.insurance_premium},${text(p.evidence_reference,300)},${reason(p.reason,10,'Give the reason for the pay (at least 10 characters).',500)},${a.staff_id}) returning 1`);
  return {ok:true};
 }
 if(act==='rate_decide'){
  const r=one(await tx`select r.*,q.staff_id from erp_private.firm_pay_rates r join erp_private.firm_pay_people q using(person_id) where rate_id=${uuid(p.rate_id)} for update of r`);same(r,p);await must(tx,r.firm_id,'Approve');if(r.status!=='Proposed')fail(409,'This pay was already decided.');
  if(r.proposed_by===a.staff_id||r.staff_id===a.staff_id)fail(403,'Another person decides on this pay.');const yes=p.approve===true;
  if(yes)await tx`update erp_private.firm_pay_rates set status='Replaced' where person_id=${r.person_id} and effective_from=${day(r.effective_from)}::date and status='Approved'`;
  one(await tx`update erp_private.firm_pay_rates set status=${yes?'Approved':'Rejected'},decided_by=${a.staff_id},decision_note=${yes?text(p.note||'',500,false)||null:reason(p.note,5,'Say why the pay is not approved.',500)} where rate_id=${r.rate_id} returning 1`);
  return {ok:true};
 }

 // ---- The month
 if(act==='runs'){
  const f=uuid(p.firm_id);await must(tx,f,'View','Prepare','Check','Approve','Journal','Payment');
  return {rows:(await tx`select r.run_id,r.month,r.revision_no,r.status,r.totals,r.payment_date::text,r.paid_on::text,r.journal_on::text,erp_private.staff_label(r.prepared_by) prepared_by_name,(select count(*)::int from erp_private.firm_pay_returns t where t.run_id=r.run_id and t.amount>0 and t.paid_on is null) returns_open,(select min(t.due_on)::text from erp_private.firm_pay_returns t where t.run_id=r.run_id and t.amount>0 and t.paid_on is null) next_due from erp_private.firm_pay_runs r where r.firm_id=${f} and r.status<>'Cancelled' order by r.month desc,r.prepared_at desc limit 60`).map((r:any)=>({...r,month:day(r.month)!.slice(0,7)}))};
 }
 if(act==='run_start'){
  const f=uuid(p.firm_id),m=monthOf(p.month);await must(tx,f,'Prepare');if(m>today().slice(0,7))fail(400,'This month has not started.');
  if((await tx`select 1 from erp_private.firm_pay_runs where firm_id=${f} and month=${m+'-01'}::date and status in('Draft','In review','Checked')`).length)fail(409,'A payroll for this month is already open.');
  const old=(await tx`select run_id from erp_private.firm_pay_runs where firm_id=${f} and month=${m+'-01'}::date and status='Approved'`)[0],why=old?reason(p.amend_reason,10,'This month is approved. Say what the correction is for (at least 10 characters).'):null;
  // Start from the inputs of the payroll being corrected, or of the one that was returned, so nothing is typed twice.
  const from=old||(await tx`select run_id from erp_private.firm_pay_runs where firm_id=${f} and month=${m+'-01'}::date and status='Returned' order by prepared_at desc limit 1`)[0],inputs=from?(await tx`select inputs from erp_private.firm_pay_runs where run_id=${from.run_id}`)[0].inputs:{};
  const r=one(await tx`insert into erp_private.firm_pay_runs(firm_id,month,revision_no,amends_run_id,amend_reason,inputs,prepared_by) values(${f},${m+'-01'},1,${old?.run_id||null},${why},${tx.json(inputs)},${a.staff_id}) returning run_id`);return {ok:true,run_id:r.run_id};
 }
 if(act==='run'){
  const r=one(await tx`select r.*,r.payment_date::text,r.paid_on::text,r.journal_on::text,erp_private.staff_label(r.prepared_by) prepared_by_name,erp_private.staff_label(r.checked_by) checked_by_name,erp_private.staff_label(r.approved_by) approved_by_name,erp_private.staff_label(r.closed_by) closed_by_name,erp_private.staff_label(r.paid_by) paid_by_name,erp_private.staff_label(r.journal_by) journal_by_name from erp_private.firm_pay_runs r where run_id=${uuid(p.run_id)}`),month=day(r.month)!.slice(0,7);
  const may=(await mine(tx)).find((f:any)=>f.firm_id===r.firm_id)?.may||[],full=may.some((x:string)=>['View','Prepare','Check','Approve','Payment'].includes(x));await seen(tx,r.firm_id,'Payroll',r.run_id);
  const me=a.staff_id,base={...cut(r,'inputs','content_sha256','rules'),revision:String(r.revision),month,may,rules:(r.rules||[]).map((x:any)=>({label:x.label,from:x.effective_from,to:x.effective_to,testing:x.testing})),
   can:{edit:r.status==='Draft'&&r.prepared_by===me,check:r.status==='In review'&&may.includes('Check')&&r.prepared_by!==me,approve:r.status==='Checked'&&may.includes('Approve')&&![r.prepared_by,r.checked_by].includes(me),return:['In review','Checked'].includes(r.status)&&r.prepared_by!==me&&may.some((x:string)=>['Check','Approve'].includes(x)),pay:r.status==='Approved'&&!r.paid_on&&may.includes('Payment')&&r.prepared_by!==me,journal:r.status==='Approved'&&!r.journal_on&&may.includes('Journal'),amend:r.status==='Approved'&&may.includes('Prepare'),files:r.status==='Approved'&&may.some((x:string)=>['View','Prepare','Approve'].includes(x)),filed:r.status==='Approved'&&may.some((x:string)=>['Prepare','Approve'].includes(x)),taxpaid:r.status==='Approved'&&may.includes('Payment')}};
  if(r.status==='Draft'){if(!may.some((x:string)=>['View','Prepare'].includes(x)))fail(403,GONE);const b=await calculate(tx,r);return {...base,inputs:r.inputs,issues:b.issues,warnings:b.warnings,lines:b.lines.map((l:any)=>({person_id:l.person_id,net:l.net,slip:l.slip})),totals:b.totals,journal:b.journal,obligations:b.obligations,rules:b.rules.map((x:any)=>({label:x.label,from:x.effective_from,to:x.effective_to,testing:x.testing})),
   people:(await tx`select person_id,surname,other_names from erp_private.firm_pay_people where firm_id=${r.firm_id} and started_on<(${month+'-01'}::date+interval '1 month') and (left_on is null or left_on>=${month+'-01'}::date) order by surname,other_names`)};}
  // Time, leave and attendance can change while a payroll waits. The checker and the approver see what is new since it was prepared.
  const since=['In review','Checked'].includes(r.status)&&may.some((x:string)=>['View','Prepare','Check','Approve'].includes(x))?newPoints((await calculate(tx,r)).warnings,r.warnings):[];
  return {...base,since,lines:full?(await runLines(tx,r.run_id)).map((l:any)=>({line_id:l.line_id,person_id:l.person_id,net:Number(l.net),slip:l.slip})):[],returns:(await tx`select t.*,t.due_on::text,t.filed_on::text,t.paid_on::text,erp_private.staff_label(t.filed_by) filed_by_name,erp_private.staff_label(t.paid_by) paid_by_name from erp_private.firm_pay_returns t where t.run_id=${r.run_id} order by array_position(array['PAYE','Housing levy','NITA','NSSF','SHIF'],t.kind)`).map((t:any)=>({...t,revision:String(t.revision)})),
   replaced:r.amends_run_id?await tx`select kind,amount,paid_amount,paid_on::text from erp_private.firm_pay_returns where run_id=${r.amends_run_id}`:[]};
 }
 if(act==='run_save'){
  const r=await loadRun(tx,p);if(r.status!=='Draft'||r.prepared_by!==a.staff_id)fail(409,'Only your own draft can be changed.');
  const ok=new Set((await tx`select person_id from erp_private.firm_pay_people where firm_id=${r.firm_id}`).map((x:any)=>x.person_id)),inputs:any={...(r.inputs||{})};
  for(const [k,v] of Object.entries(p.inputs&&typeof p.inputs==='object'?p.inputs:{}) as any)if(ok.has(k))inputs[k]={earnings:(Array.isArray(v?.earnings)?v.earnings:[]).slice(0,12).map((x:any)=>({name:text(String(x?.name||''),80,false),amount:text(String(x?.amount??''),20,false)})),deductions:(Array.isArray(v?.deductions)?v.deductions:[]).slice(0,12).map((x:any)=>({name:text(String(x?.name||''),80,false),amount:text(String(x?.amount??''),20,false)})),unpaid:text(String(v?.unpaid??''),20,false),unpaid_reason:text(String(v?.unpaid_reason||''),120,false)};
  await tx`update erp_private.firm_pay_runs set inputs=${tx.json(inputs)} where run_id=${r.run_id}`;return {ok:true,run_id:r.run_id};
 }
 if(act==='run_submit'){
  const r=await loadRun(tx,p);if(r.status!=='Draft'||r.prepared_by!==a.staff_id)fail(409,'Only your own draft can be sent.');const pays=need(p.payment_date,'Enter the date the pay is due to reach the staff.');if(pays<day(r.month)!)fail(400,'The payment date is before the month.');
  const b=await calculate(tx,r);if(!b.ready)fail(409,'The payroll is not ready: '+b.issues.slice(0,3).join(' '));const note=b.warnings.length?reason(p.note,10,'Explain the points to check before you send it (at least 10 characters).'):text(p.note||'',1000,false)||null;
  for(const l of b.lines)await tx`insert into erp_private.firm_pay_lines(run_id,firm_id,person_id,staff_id,slip,employee,calculated,net) values(${r.run_id},${r.firm_id},${l.person_id},${l.staff_id},${tx.json(l.slip)},${tx.json(l.employee)},${tx.json(l.calculated)},${l.net})`;
  await tx`update erp_private.firm_pay_runs set status='In review',payment_date=${pays},totals=${tx.json(b.totals)},rules=${tx.json(b.rules)},journal=${tx.json(b.journal)},warnings=${tx.json(b.warnings)},content_sha256=${b.sha},prepare_note=${note} where run_id=${r.run_id}`;return {ok:true,run_id:r.run_id};
 }
 if(act==='run_cancel'){const r=await loadRun(tx,p);if(r.status!=='Draft'||r.prepared_by!==a.staff_id)fail(409,'Only your own draft can be cancelled.');await tx`update erp_private.firm_pay_runs set status='Cancelled',closed_reason=${text(p.reason||'',1000,false)||null} where run_id=${r.run_id}`;return {ok:true};}
 if(act==='run_check'||act==='run_return'||act==='run_approve'){
  const r=await loadRun(tx,p),back=act==='run_return';if(r.prepared_by===a.staff_id)fail(403,'Another person checks and approves the payroll you prepared.');
  if(back){if(!['In review','Checked'].includes(r.status))fail(409,'This payroll has moved on.');await must(tx,r.firm_id,'Check','Approve');await tx`update erp_private.firm_pay_runs set status='Returned',closed_by=${a.staff_id},closed_reason=${reason(p.note,10,'Say what must be corrected (at least 10 characters).')} where run_id=${r.run_id}`;return {ok:true,run_id:r.run_id};}
  if(act==='run_check'){if(r.status!=='In review')fail(409,'This payroll is not waiting for a check.');await must(tx,r.firm_id,'Check');await tx`update erp_private.firm_pay_runs set status='Checked',checked_by=${a.staff_id},check_note=${reason(p.note,10,'Write what you checked (at least 10 characters).')} where run_id=${r.run_id}`;return {ok:true,run_id:r.run_id};}
  if(r.status!=='Checked')fail(409,'A payroll is approved after it was checked.');if(r.checked_by===a.staff_id)fail(403,'A third person approves the payroll you checked.');await must(tx,r.firm_id,'Approve');
  // The figures are worked out again: a changed record, pay or tax rule stops the approval.
  const b=await calculate(tx,r);if(!b.ready||b.sha!==r.content_sha256)fail(409,'An employee record, pay or tax rule changed after this payroll was prepared. Return it, so it is prepared again.');
  if(newPoints(b.warnings,r.warnings).length&&p.seen_new!==true&&p.seen_new!=='on')fail(409,'There are new points since this payroll was prepared. Read them and tick the box, or return it.');
  await tx`update erp_private.firm_pay_runs set status='Approved',approved_by=${a.staff_id} where run_id=${r.run_id}`;
  for(const o of b.obligations)await tx`insert into erp_private.firm_pay_returns(run_id,firm_id,kind,amount,due_on) values(${r.run_id},${r.firm_id},${o.kind},${o.amount},${o.due_on})`;
  return {ok:true,run_id:r.run_id};
 }
 if(act==='run_paid'||act==='run_journal'){
  const r=await loadRun(tx,p),on=notLater(p.on,'Enter the date.'),ref=reason(p.reference,3,'Enter the reference.',200);if(r.status!=='Approved')fail(409,'Only an approved payroll is paid and posted.');
  if(act==='run_paid'){await must(tx,r.firm_id,'Payment');if(r.paid_on)fail(409,'The payment is already recorded.');if(r.prepared_by===a.staff_id)fail(403,'Another person confirms the payment of the payroll you prepared.');await tx`update erp_private.firm_pay_runs set paid_on=${on},paid_reference=${ref},paid_by=${a.staff_id} where run_id=${r.run_id}`;}
  else{await must(tx,r.firm_id,'Journal');if(r.journal_on)fail(409,'The posting is already recorded.');await tx`update erp_private.firm_pay_runs set journal_on=${on},journal_reference=${ref},journal_by=${a.staff_id} where run_id=${r.run_id}`;}
  return {ok:true,run_id:r.run_id};
 }
 if(act==='return_record'){
  const t=one(await tx`select t.* from erp_private.firm_pay_returns t where return_id=${uuid(p.return_id)} for update`);same(t,p);const on=notLater(p.on,'Enter the date.'),ref=reason(p.reference,3,'Enter the reference from the portal or the bank.',200);
  if(choice(p.what,['Filed','Paid'])==='Filed'){await must(tx,t.firm_id,'Prepare','Approve');if(t.filed_on)fail(409,'The filing is already recorded.');await tx`update erp_private.firm_pay_returns set filed_on=${on},filed_reference=${ref},filed_by=${a.staff_id} where return_id=${t.return_id}`;}
  else{await must(tx,t.firm_id,'Payment');if(t.paid_on)fail(409,'The payment is already recorded.');const amount=Number(String(p.amount??'').replace(/,/g,''));if(!(amount>=0)||String(p.amount??'')==='')fail(400,'Enter the amount paid.');await tx`update erp_private.firm_pay_returns set paid_on=${on},paid_amount=${Math.round(amount*100)/100},paid_reference=${ref},paid_by=${a.staff_id} where return_id=${t.return_id}`;}
  return {ok:true,run_id:t.run_id};
 }
 if(act==='return_file'){
  const r=one(await tx`select * from erp_private.firm_pay_runs where run_id=${uuid(p.run_id)}`),kind=choice(p.kind,['PAYE_P10','NSSF','SHIF']);await must(tx,r.firm_id,'View','Prepare','Approve');if(r.status!=='Approved')fail(409,'Statutory files come from the approved payroll.');
  const firm=await firmOf(tx,r.firm_id),people=await tx`select * from erp_private.firm_pay_people where firm_id=${r.firm_id} order by created_at`,joined=joinedRun(await runLines(tx,r.run_id),people),f:any=kind==='NSSF'?buildNssf({joined}):kind==='SHIF'?buildShif({joined}):buildP10({joined});
  if(f.issues.length)fail(409,f.issues.slice(0,4).join(' '));await seen(tx,r.firm_id,`${kind==='PAYE_P10'?'P10':kind} file`,r.run_id,'Downloaded');
  return {files:[{name:`${kind}_${slug(firm.name)}_${day(r.month)!.slice(0,7)}.csv`,mime_type:'text/csv',text:toCsv((LAYOUTS as any)[kind].columns,f.rows)}],notes:f.notes||[]};
 }
 if(act==='slip'){
  const l=one(await tx`select l.*,r.month,r.payment_date,r.revision_no,r.approved_at,r.status from erp_private.firm_pay_lines l join erp_private.firm_pay_runs r using(run_id) where line_id=${uuid(p.line_id)}`);await must(tx,l.firm_id,'View','Prepare','Check','Approve');if(!['Approved','Superseded'].includes(l.status))fail(409,'Payslips are given out after the payroll is approved.');
  await seen(tx,l.firm_id,'Payslip',l.line_id,'Downloaded');const month=day(l.month)!.slice(0,7);
  return {files:[pdfFile(`${l.status==='Superseded'?'REPLACED_':''}Payslip_${month}_${slug(l.slip.name)}.pdf`,await payslipPdf({slip:l.slip,firm:await firmOf(tx,l.firm_id),month,payment_date:day(l.payment_date),revision_no:l.revision_no,approved_at:l.approved_at},pdf()))]};
 }

 // ---- P9 cards of the year
 if(act==='p9'){
  const f=uuid(p.firm_id);await must(tx,f,'View','Prepare','Check','Approve');
  const sets=await tx`select s.*,erp_private.staff_label(s.prepared_by) prepared_by_name,erp_private.staff_label(s.reviewed_by) reviewed_by_name,s.keep_until::text from erp_private.firm_p9_sets s where s.firm_id=${f} order by s.tax_year desc,s.prepared_at desc limit 40`,cards=await tx`select card_id,set_id,card from erp_private.firm_p9_cards where firm_id=${f} order by employee_name`,ok=(await tx`select erp_private.firm_pay_may(${f}::uuid,'Approve') ok`)[0].ok;
  await seen(tx,f,'P9 cards',null);
  const live=await tx`select run_id,month,content_sha256 from erp_private.firm_pay_runs where firm_id=${f} and status='Approved' order by month`;
  return {years:[...new Set(live.map((r:any)=>Number(day(r.month)!.slice(0,4))))].sort((x:any,y:any)=>y-x),sets:sets.map((s:any)=>({...cut(s,'sources','content_sha256'),due_on:p9DueOn(s.tax_year),revision:String(s.revision),up_to_date:JSON.stringify(s.sources.map((x:any)=>x.run_id))===JSON.stringify(live.filter((r:any)=>Number(day(r.month)!.slice(0,4))===Number(s.tax_year)).map((r:any)=>r.run_id)),can_review:s.status==='In review'&&ok&&s.prepared_by!==a.staff_id,cards:cards.filter((c:any)=>c.set_id===s.set_id).map((c:any)=>({card_id:c.card_id,...cardShown(c.card)}))}))};
 }
 if(act==='p9_prepare'||act==='p9_submit'){
  const f=uuid(p.firm_id);await must(tx,f,'Prepare');const y=Number(p.year);if(!Number.isInteger(y)||y<2015||y>2100)fail(400,'Choose the year.');
  const empty=(Array.isArray(p.empty_months)?p.empty_months:[]).slice(0,12).map((m:any)=>({month:String(m?.month||''),reason:text(String(m?.reason||''),300,false)})),b=await p9Built(tx,await firmOf(tx,f),y,empty),was=(await tx`select set_id,version,content_sha256 from erp_private.firm_p9_sets where firm_id=${f} and tax_year=${y} and status='Released'`)[0];
  if(act==='p9_prepare')return {year:y,ready:b.ready,issues:b.issues,look:b.look,due_on:b.due_on,coverage:b.coverage,cards:b.cards.map((c:any)=>cardShown(c.card)),released_version:was?.version||null,same:!!was&&was.content_sha256===b.sha};
  if(!b.ready)fail(409,'The cards are not ready: '+b.issues.slice(0,3).join(' '));if(was?.content_sha256===b.sha)fail(409,'These cards are already released. Nothing has changed.');
  if((await tx`select 1 from erp_private.firm_p9_sets where firm_id=${f} and tax_year=${y} and status='In review'`).length)fail(409,'Cards for this year already wait for a check.');
  const why=was?reason(p.change_reason,10,'Say why a new version is needed (at least 10 characters).',500):null;
  const s=one(await tx`insert into erp_private.firm_p9_sets(firm_id,tax_year,change_reason,sources,empty_months,coverage,employee_count,total_chargeable_pay,total_paye,payroll_paye,content_sha256,prepared_by) values(${f},${y},${why},${tx.json(b.sources)},${tx.json(empty)},${tx.json(b.coverage)},${b.cards.length},${money(b.totals.chargeable_pay)},${money(b.totals.paye)},${money(b.totals.payroll_paye)},${b.sha},${a.staff_id}) returning set_id`);
  for(const c of b.cards)await tx`insert into erp_private.firm_p9_cards(set_id,firm_id,staff_id,employee_pin,employee_name,card,content_sha256) values(${s.set_id},${f},${c.staff_id},${c.card.pin},${c.card.name},${tx.json(c.card)},${c.sha})`;
  return {ok:true};
 }
 if(act==='p9_decide'){
  const s=one(await tx`select * from erp_private.firm_p9_sets where set_id=${uuid(p.set_id)} for update`);same(s,p);await must(tx,s.firm_id,'Approve');if(s.status!=='In review')fail(409,'These cards are not waiting for a check.');if(s.prepared_by===a.staff_id)fail(403,'Another person checks the P9 cards you prepared.');
  const yes=p.release===true,note=reason(p.note,10,yes?'Write what you checked (at least 10 characters).':'Say what must be corrected (at least 10 characters).');
  if(yes){const b=await p9Built(tx,await firmOf(tx,s.firm_id),s.tax_year,s.empty_months);if(!b.ready||b.sha!==s.content_sha256)fail(409,'The payroll or a record changed after these cards were prepared. Return them, so they are prepared again.');}
  await tx`update erp_private.firm_p9_sets set status=${yes?'Released':'Returned'},reviewed_by=${a.staff_id},review_note=${note} where set_id=${s.set_id}`;return {ok:true};
 }
 if(act==='p9_card'){
  const c=one(await tx`select c.*,s.version,s.reviewed_at,s.status from erp_private.firm_p9_cards c join erp_private.firm_p9_sets s using(set_id) where card_id=${uuid(p.card_id)}`);await must(tx,c.firm_id,'View','Prepare','Approve');if(!['Released','Superseded'].includes(c.status))fail(409,'P9 cards are given out after they are released.');
  await seen(tx,c.firm_id,'P9 card',c.card_id,'Downloaded');return {files:[pdfFile((c.status==='Superseded'?`REPLACED_v${c.version}_`:'')+p9PdfName(c.card,c.card.employer),await p9Pdf({card:c.card,version:c.version,released_at:c.reviewed_at},pdf()))]};
 }

 // ---- Consultants and their fees
 if(act==='consultants'){
  const f=uuid(p.firm_id);await must(tx,f,'View','Records','Prepare','Check','Approve','Journal','Payment');await seen(tx,f,'Consultants',null);
  const people=await tx`select c.*,c.contract_from::text,c.contract_to::text,erp_private.staff_label(c.changed_by) changed_by_name,erp_private.staff_label(c.approved_by) approved_by_name from erp_private.firm_consultants c where c.firm_id=${f} order by c.state='Ended',c.legal_name`,claims=await tx`select x.*,x.invoice_date::text,x.period_from::text,x.period_to::text,x.paid_on::text,x.wht_due_on::text,x.wht_paid_on::text,x.certificate_on::text,x.journal_on::text,c.legal_name consultant_name,c.staff_id consultant_staff,c.residency,erp_private.staff_label(x.prepared_by) prepared_by_name,erp_private.staff_label(x.checked_by) checked_by_name,erp_private.staff_label(x.approved_by) approved_by_name,erp_private.staff_label(x.paid_by) paid_by_name from erp_private.firm_fee_claims x join erp_private.firm_consultants c using(consultant_id) where x.firm_id=${f} order by x.prepared_at desc limit 200`,files=await tx`select file_id,consultant_id,claim_id,kind,file_name,uploaded_at from erp_private.firm_pay_files where firm_id=${f} order by uploaded_at`;
  const staff=await tx`select s.staff_id,s.full_name,s.employment_type from erp_private.staff_members s join erp_private.staff_firm_access x on x.staff_id=s.staff_id and x.firm_id=${f} and x.deleted_at is null where s.deleted_at is null and s.access_status='Active' order by s.full_name`;
  return {consultants:people.map((c:any)=>({...c,revision:String(c.revision),mine:c.changed_by===a.staff_id,self:c.staff_id===a.staff_id,files:files.filter((x:any)=>x.consultant_id===c.consultant_id)})),staff,
   claims:claims.map((x:any)=>({...cut(x,'consultant_staff'),revision:String(x.revision),mine:x.prepared_by===a.staff_id,i_checked:x.checked_by===a.staff_id,self:x.consultant_staff===a.staff_id,files:files.filter((y:any)=>y.claim_id===x.claim_id)})),rates:(await whtRates(tx,today())).map((r:any)=>({rate_key:r.rate_key,label:r.label,rate:Number(r.parameters.rate),residency:r.parameters.payee_residency||null,testing:r.approval_scope==='Testing'}))};
 }
 if(act==='consultant_save'){
  const f=uuid(p.firm_id);await must(tx,f,'Records');const answers=p.classification&&typeof p.classification==='object'?p.classification:{},c=classify(answers);if(c.missing.length)fail(400,'Answer every question about how the person works.');
  const residency=choice(p.residency,['Resident','Non-resident']),tax=pin(p.tax_pin)||null,staff=p.staff_id?uuid(p.staff_id):null,note=text(p.employment_note||'',500,false)||null;
  if(residency==='Resident'&&!PIN.test(tax||''))fail(400,'Enter a valid KRA PIN. A resident consultant needs one.');if(residency==='Non-resident'&&text(p.country||'',80,false).length<2)fail(400,'Enter the country of tax residence.');
  if(!note&&(await tx`select 1 from erp_private.firm_pay_people where firm_id=${f} and left_on is null and (kra_pin=${tax} or staff_id=${staff}::uuid)`).length)fail(409,'This person is an employee of this firm. Pay them through the payroll, or explain why separate independent services apply.');
  const v:any={staff_id:staff,legal_name:text(p.legal_name,200),payee_kind:choice(p.payee_kind,['Individual','Company or firm']),residency,country:text(p.country||'',80,false)||null,tax_pin:tax,service_type:text(p.service_type,200),contract_reference:text(p.contract_reference,200),contract_from:need(p.contract_from,'Enter the first day of the contract.'),contract_to:date(p.contract_to),classification:Object.fromEntries(Object.entries(answers).slice(0,12)),classification_result:c.result,classification_note:reason(p.classification_note,10,'Describe the engagement and the evidence for it (at least 10 characters).'),employment_note:note,pay_method:choice(p.pay_method,['Bank','M-Pesa']),pay_bank:text(p.pay_bank||'',120,false)||null,pay_account:text(p.pay_account,40)};
  if(v.pay_method==='Bank'&&!v.pay_bank)fail(400,'Enter the bank and branch.');if(v.contract_to&&v.contract_to<v.contract_from)fail(400,'The contract ends before it starts.');
  if(p.consultant_id){const old=one(await tx`select * from erp_private.firm_consultants where consultant_id=${uuid(p.consultant_id)} and firm_id=${f} for update`);same(old,p);
   one(await tx`update erp_private.firm_consultants t set staff_id=n.staff_id,legal_name=n.legal_name,payee_kind=n.payee_kind,residency=n.residency,country=n.country,tax_pin=n.tax_pin,service_type=n.service_type,contract_reference=n.contract_reference,contract_from=n.contract_from,contract_to=n.contract_to,classification=n.classification,classification_result=n.classification_result,classification_note=n.classification_note,employment_note=n.employment_note,pay_method=n.pay_method,pay_bank=n.pay_bank,pay_account=n.pay_account,tax_lead_note=null,state='To approve',changed_by=${a.staff_id},approved_by=null,approved_at=null from jsonb_populate_record(null::erp_private.firm_consultants,${tx.json(v)}::jsonb) n where t.consultant_id=${old.consultant_id} returning 1`);return {ok:true,consultant_id:old.consultant_id};}
  const r=one(await tx`insert into erp_private.firm_consultants(firm_id,staff_id,legal_name,payee_kind,residency,country,tax_pin,service_type,contract_reference,contract_from,contract_to,classification,classification_result,classification_note,employment_note,pay_method,pay_bank,pay_account,changed_by) select ${f}::uuid,n.staff_id,n.legal_name,n.payee_kind,n.residency,n.country,n.tax_pin,n.service_type,n.contract_reference,n.contract_from,n.contract_to,n.classification,n.classification_result,n.classification_note,n.employment_note,n.pay_method,n.pay_bank,n.pay_account,${a.staff_id}::uuid from jsonb_populate_record(null::erp_private.firm_consultants,${tx.json(v)}::jsonb) n returning consultant_id`);return {ok:true,consultant_id:r.consultant_id};
 }
 if(act==='consultant_approve'||act==='consultant_end'){
  const c=one(await tx`select * from erp_private.firm_consultants where consultant_id=${uuid(p.consultant_id)} for update`);same(c,p);
  if(act==='consultant_end'){await must(tx,c.firm_id,'Records');one(await tx`update erp_private.firm_consultants set state='Ended',changed_by=${a.staff_id},ended_reason=${reason(p.reason,5,'Say why the engagement ends.',500)} where consultant_id=${c.consultant_id} returning 1`);return {ok:true};}
  await must(tx,c.firm_id,'Approve');if(c.state!=='To approve')fail(409,'This record does not wait for approval.');if(c.changed_by===a.staff_id||c.staff_id===a.staff_id)fail(403,'Another person approves this record.');
  // Work that looks like employment is not approved as a consultancy without the Tax Lead's written view.
  const lead=c.classification_result==='Independent'?text(p.tax_lead_note||'',1000,false)||null:reason(p.tax_lead_note,20,'Some answers point to employment. Record the Tax Lead’s view and who gave it (at least 20 characters), or have the person added to the payroll.');
  one(await tx`update erp_private.firm_consultants set state='Approved',approved_by=${a.staff_id},tax_lead_note=${lead} where consultant_id=${c.consultant_id} returning 1`);return {ok:true};
 }
 if(act==='claim_figures'||act==='claim_save'){
  const c=one(await tx`select * from erp_private.firm_consultants where consultant_id=${uuid(p.consultant_id)}`);await must(tx,c.firm_id,'Prepare');if(c.state==='Ended')fail(409,'This engagement has ended.');if(c.staff_id===a.staff_id)fail(403,'Another person prepares your fee.');
  const invoiced=need(p.invoice_date,'Enter the invoice date.'),code=text(p.wht_code||'',60,false),rate:any=code?(await whtRates(tx,today())).find((r:any)=>r.rate_key===code):null;
  if(rate?.parameters.payee_residency&&rate.parameters.payee_residency!==c.residency)fail(400,`${rate.label} is for a ${String(rate.parameters.payee_residency).toLowerCase()} payee. ${c.legal_name} is recorded as ${String(c.residency).toLowerCase()}.`);
  const g:any=feeFigures(p,rate);if(g.issues.length)fail(400,g.issues[0]);
  const twin=await tx`select invoice_number,status from erp_private.firm_fee_claims where consultant_id=${c.consultant_id} and status<>'Cancelled' and claim_id is distinct from ${p.claim_id?uuid(p.claim_id):null}::uuid and fee=${g.fee} and period_from<=${date(p.period_to)||invoiced}::date and period_to>=${date(p.period_from)||invoiced}::date`;
  const month=await tx`select coalesce(sum(fee*kes_rate),0) total from erp_private.firm_fee_claims where consultant_id=${c.consultant_id} and status not in('Cancelled') and claim_id is distinct from ${p.claim_id?uuid(p.claim_id):null}::uuid and date_trunc('month',invoice_date)=date_trunc('month',${invoiced}::date)`,warnings=[...(twin.length?[`Another fee of the same amount covers these dates (invoice ${twin.map((t:any)=>t.invoice_number).join(', ')}). Check that this is not a duplicate.`]:[]),...(g.wht_treatment==='Below the threshold'?[`Other invoices of this consultant in the same month come to KES ${Number(month[0].total).toFixed(2)}. The threshold looks at the whole month.`]:[])];
  if(act==='claim_figures')return {figures:g,warnings};
  const currency=text(p.currency||'KES',3).toUpperCase(),kes=currency==='KES'?1:Number(p.kes_rate);if(!/^[A-Z]{3}$/.test(currency)||!(kes>0))fail(400,'Enter the exchange rate to Kenya shillings.');
  const etims=text(p.etims_number||'',60,false)||null,none=etims?null:reason(p.no_etims_reason,10,'Enter the eTIMS invoice number, or say why there is none (at least 10 characters).',300);
  if(twin.length&&p.not_duplicate!==true&&p.not_duplicate!=='on')fail(409,warnings[0]+' Tick the box to confirm.');
  const v:any={invoice_number:text(p.invoice_number,60),invoice_date:invoiced,etims_number:etims,no_etims_reason:none,period_from:need(p.period_from,'Enter the first day of the service.'),period_to:need(p.period_to,'Enter the last day of the service.'),cost_centre:text(p.cost_centre,160),description:reason(p.description,10,'Describe what was delivered (at least 10 characters).'),currency,kes_rate:kes,fee:g.fee,vat:g.vat,wht_treatment:g.wht_treatment,wht_basis:text(p.wht_basis||'',500,false)||null,wht_code:rate?.rate_key||null,wht_label:rate?.label||null,wht_rate:g.wht_rate,wht_base:g.wht_base,wht:g.wht,adjustment:g.adjustment,adjustment_reason:text(p.adjustment_reason||'',300,false)||null,net:g.net};
  if(v.period_to<v.period_from)fail(400,'The service ends before it starts.');
  if((await tx`select 1 from erp_private.firm_fee_claims where consultant_id=${c.consultant_id} and status<>'Cancelled' and claim_id is distinct from ${p.claim_id?uuid(p.claim_id):null}::uuid and lower(regexp_replace(invoice_number,'[^A-Za-z0-9]','','g'))=lower(regexp_replace(${v.invoice_number},'[^A-Za-z0-9]','','g'))`).length)fail(409,'This invoice number is already recorded for this consultant.');
  if(p.claim_id){const old=await loadClaim(tx,p);if(old.status!=='Draft'||old.prepared_by!==a.staff_id||old.consultant_id!==c.consultant_id)fail(409,'Only your own draft can be changed.');
   one(await tx`update erp_private.firm_fee_claims t set invoice_number=n.invoice_number,invoice_date=n.invoice_date,etims_number=n.etims_number,no_etims_reason=n.no_etims_reason,period_from=n.period_from,period_to=n.period_to,cost_centre=n.cost_centre,description=n.description,currency=n.currency,kes_rate=n.kes_rate,fee=n.fee,vat=n.vat,wht_treatment=n.wht_treatment,wht_basis=n.wht_basis,wht_code=n.wht_code,wht_label=n.wht_label,wht_rate=n.wht_rate,wht_base=n.wht_base,wht=n.wht,adjustment=n.adjustment,adjustment_reason=n.adjustment_reason,net=n.net from jsonb_populate_record(null::erp_private.firm_fee_claims,${tx.json(v)}::jsonb) n where t.claim_id=${old.claim_id} returning 1`);return {ok:true,claim_id:old.claim_id};}
  const r=one(await tx`insert into erp_private.firm_fee_claims(firm_id,consultant_id,invoice_number,invoice_date,etims_number,no_etims_reason,period_from,period_to,cost_centre,description,currency,kes_rate,fee,vat,wht_treatment,wht_basis,wht_code,wht_label,wht_rate,wht_base,wht,adjustment,adjustment_reason,net,prepared_by) select ${c.firm_id}::uuid,${c.consultant_id}::uuid,n.invoice_number,n.invoice_date,n.etims_number,n.no_etims_reason,n.period_from,n.period_to,n.cost_centre,n.description,n.currency,n.kes_rate,n.fee,n.vat,n.wht_treatment,n.wht_basis,n.wht_code,n.wht_label,n.wht_rate,n.wht_base,n.wht,n.adjustment,n.adjustment_reason,n.net,${a.staff_id}::uuid from jsonb_populate_record(null::erp_private.firm_fee_claims,${tx.json(v)}::jsonb) n returning claim_id`);return {ok:true,claim_id:r.claim_id};
 }
 if(act==='claim_step'){
  const c=await loadClaim(tx,p),step=choice(p.step,['Send','Check','Approve','Return','Cancel']),need_=(s:string[])=>{if(!s.includes(c.status))fail(409,'This fee has moved on. Refresh and look again.');};
  if(step==='Send'){need_(['Draft']);if(!(await tx`select 1 from erp_private.firm_pay_files where claim_id=${c.claim_id} and kind='Invoice'`).length)fail(409,'Attach the invoice first.');if((await tx`select state from erp_private.firm_consultants where consultant_id=${c.consultant_id}`)[0]?.state!=='Approved')fail(409,'The consultant’s record waits for approval.');await tx`update erp_private.firm_fee_claims set status='In review',return_note=null where claim_id=${c.claim_id}`;return {ok:true};}
  if(step==='Cancel'){need_(['Draft','Approved']);const why=reason(p.note,10,'Say why this fee is cancelled (at least 10 characters).');await tx`update erp_private.firm_fee_claims set status='Cancelled',cancel_reason=${why} where claim_id=${c.claim_id}`;return {ok:true};}
  if(c.prepared_by===a.staff_id)fail(403,'Another person checks and approves the fee you prepared.');
  if(step==='Check'){need_(['In review']);await must(tx,c.firm_id,'Check');await tx`update erp_private.firm_fee_claims set status='Checked',checked_by=${a.staff_id},check_note=${reason(p.note,10,'Write what you checked: the work, the invoice and the tax (at least 10 characters).')} where claim_id=${c.claim_id}`;}
  else if(step==='Return'){need_(['In review','Checked']);await must(tx,c.firm_id,'Check','Approve');await tx`update erp_private.firm_fee_claims set status='Draft',return_note=${reason(p.note,5,'Say what must be corrected.')},checked_by=null,checked_at=null,check_note=null where claim_id=${c.claim_id}`;}
  else{need_(['Checked']);if(c.checked_by===a.staff_id)fail(403,'A third person approves the fee you checked.');await must(tx,c.firm_id,'Approve');
   // The rate must still be the approved one on the day of approval.
   const now:any=c.wht_code?(await whtRates(tx,today())).find((r:any)=>r.rate_key===c.wht_code):null;if(c.wht_treatment==='Withhold'&&Number(now?.parameters?.rate)!==Number(c.wht_rate))fail(409,'The approved withholding tax rate changed. Return the fee, so it is worked out again.');
   await tx`update erp_private.firm_fee_claims set status='Approved',approved_by=${a.staff_id} where claim_id=${c.claim_id}`;}
  return {ok:true};
 }
 if(act==='claim_record'){
  const c=await loadClaim(tx,p),what=choice(p.what,['Payment','Posting','Tax paid','KRA certificate']),on=notLater(p.on,'Enter the date.'),ref=reason(p.reference,3,'Enter the reference.',200),has=async(k:string)=>(await tx`select 1 from erp_private.firm_pay_files where claim_id=${c.claim_id} and kind=${k}`).length;
  if(what==='Posting'){await must(tx,c.firm_id,'Journal');if(!['Approved','Paid'].includes(c.status)||c.journal_on)fail(409,'The posting of an approved fee is recorded once.');await tx`update erp_private.firm_fee_claims set journal_on=${on},journal_reference=${ref},journal_by=${a.staff_id} where claim_id=${c.claim_id}`;return {ok:true};}
  await must(tx,c.firm_id,'Payment');
  if(what==='Payment'){
   if(c.status!=='Approved')fail(409,'Only an approved fee is paid.');if(c.prepared_by===a.staff_id)fail(403,'Another person confirms the payment of the fee you prepared.');if(on<day(c.invoice_date)!)fail(400,'The payment is before the invoice.');if(!(await has('Payment evidence')))fail(409,'Attach the proof of payment first. The confirmation is issued only after it.');
   // The rate that counts is the one in force on the day of payment.
   if(c.wht_treatment==='Withhold'){const r:any=(await whtRates(tx,on)).find((x:any)=>x.rate_key===c.wht_code);if(Number(r?.parameters?.rate)!==Number(c.wht_rate))fail(409,'The withholding tax rate on the payment date is not the one on this fee. Cancel it and prepare it again.');}
   const holidays=(await tx`select holiday_date from erp_private.public_holidays where holiday_date>${on}::date and holiday_date<${on}::date+30`).map((h:any)=>day(h.holiday_date));
   await tx`update erp_private.firm_fee_claims set status='Paid',paid_on=${on},paid_reference=${ref},paid_by=${a.staff_id},confirmed_at=now(),wht_due_on=${Number(c.wht)>0?addWorkingDays(on,5,holidays):null} where claim_id=${c.claim_id}`;
  }else if(what==='Tax paid'){if(c.status!=='Paid'||!(Number(c.wht)>0)||c.wht_paid_on)fail(409,'The tax of a paid fee is recorded once.');if(on<day(c.paid_on)!)fail(400,'The tax cannot be paid before the fee.');await tx`update erp_private.firm_fee_claims set wht_paid_on=${on},wht_reference=${ref},wht_paid_by=${a.staff_id} where claim_id=${c.claim_id}`;}
  else{if(!c.wht_paid_on||c.certificate_number)fail(409,'KRA issues the certificate after the tax is paid, and it is recorded once.');if(ref.length<5||ref.length>60)fail(400,'Enter the certificate number.');if(!(await has('KRA certificate')))fail(409,'Attach the certificate that KRA issued.');await tx`update erp_private.firm_fee_claims set certificate_number=${ref},certificate_on=${on},certificate_by=${a.staff_id} where claim_id=${c.claim_id}`;}
  return {ok:true};
 }
 if(act==='claim_confirmation'){
  const c=one(await tx`select x.*,c.legal_name consultant_name,c.tax_pin consultant_pin,c.contract_reference from erp_private.firm_fee_claims x join erp_private.firm_consultants c using(consultant_id) where claim_id=${uuid(p.claim_id)}`);await must(tx,c.firm_id,'View','Prepare','Approve','Payment');if(c.status!=='Paid')fail(409,'The confirmation is issued only after the payment is recorded with its proof.');
  await seen(tx,c.firm_id,'Payment confirmation',c.claim_id,'Downloaded');for(const k of ['invoice_date','period_from','period_to','paid_on'])c[k]=day(c[k]);return {files:[pdfFile(`Payment_confirmation_${slug(c.consultant_name)}_${slug(c.invoice_number)}.pdf`,await feePdf({fee:c,firm:await firmOf(tx,c.firm_id)},pdf()))]};
 }
 return undefined;
}

// A PDF behind a consultant's payment. `kept` tells the caller which stored file to remove if this fails.
export async function firmPayUpload(tx:any,a:any,form:any,storage:any,lib:any,kept:string[]){
 const kind=choice(String(form.get('kind')||''),['Contract','Invoice','Payment evidence','KRA certificate']),id=uuid(String(form.get('record_id')||'')),f=form.get('file');if(!(f instanceof File))fail(400,'Choose a PDF.');
 const r=one(kind==='Contract'?await tx`select firm_id from erp_private.firm_consultants where consultant_id=${id}`:await tx`select firm_id from erp_private.firm_fee_claims where claim_id=${id}`);await must(tx,r.firm_id,kind==='Contract'?'Records':kind==='Invoice'?'Prepare':'Payment');
 const name=text(f.name.replace(/[\x00-\x1f\\/]/g,' '),200),bytes=new Uint8Array(await f.arrayBuffer());if(!/\.pdf$/i.test(name)||fileType(name,bytes)!=='application/pdf')fail(400,'Choose a PDF.');
 await checkFinalPdf(bytes,lib,'document');const key=`firm-pay/${r.firm_id}/${crypto.randomUUID()}.pdf`,put=await storage.upload(key,bytes,{contentType:'application/pdf',upsert:false});if(put.error)fail(502,'The file could not be stored. Try again.');kept.push(key);
 const x=one(await tx`insert into erp_private.firm_pay_files(firm_id,consultant_id,claim_id,kind,file_name,object_key,sha256,size_bytes,uploaded_by) values(${r.firm_id},${kind==='Contract'?id:null},${kind==='Contract'?null:id},${kind},${name},${key},${await hex(bytes)},${bytes.length},${a.staff_id}) returning file_id`);
 return {ok:true,file_id:x.file_id};
}
// A stored file: for a person with permission, or the KRA certificate of the signed-in consultant's own fee.
export async function firmPayFile(tx:any,_a:any,p:any,storage:any){
 const id=uuid(p.file_id),f=one(p.action==='firm_pay_own_file'?await tx`select * from erp_private.firm_pay_own_file(${id}::uuid)`:await tx`select object_key,file_name,firm_id from erp_private.firm_pay_files where file_id=${id}`);
 await seen(tx,f.firm_id,'File',id,'Downloaded');const got=await storage.download(f.object_key);if(got.error||!got.data)fail(404,'The file is unavailable.');return {blob:got.data,name:f.file_name};
}
