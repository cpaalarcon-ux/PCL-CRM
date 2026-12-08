import {fail,uuid,date,text} from './validation.mjs';
import {digestOf} from './statement-version-rules.mjs';
import {buildModel,referenceFor,REFERENCE_RE,TPS_KIND} from './tax-status-rules.mjs';
import {taxStatusPdf} from './tax-status-pdf.mjs';
// Tax planning status report: preview, generate (PDF, printed reference, register entry), Tax Lead confirmation and lookup by reference. Everything is read-only for the ledger: no journal is posted
// and no figure changes. The Tax Lead rule is: any Manager or Partner other than the person who generated the report. The lookup is for signed-in staff only.
const ACTIONS=['ledger_tps_read','ledger_tps_generate','ledger_tps_confirm','ledger_tps_lookup'];
const day=(v:any)=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const canWrite=(a:any)=>['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(a.category_code);
const parse=(v:any)=>typeof v==='string'?JSON.parse(v):v;

async function build(tx:any,l:any,asOf:string,gateFor:(tx:any,l:any,k:string,asOf:string)=>Promise<any>){
 if(asOf<day(l.starts_on)||asOf>day(l.ends_on))fail(400,'Choose a report date inside this financial year.');
 const figures=parse((await tx`select erp_private.tax_planning_status(${l.period_id},${asOf}::date) r`)[0].r);
 const c=(await tx`select company_name,kra_pin,legal_entity_type from erp_private.clients where client_id=${l.client_id}`)[0]||{};
 const g=await gateFor(tx,l,'Year to date',asOf),checks=(g.gate.checks||[]).filter((x:any)=>x.code!=='SIGN_OFF');
 const dep=(await tx`select 1 from erp_private.ledger_lines ll join erp_private.ledger_journals j on j.journal_id=ll.journal_id join erp_private.account_catalog a on a.code=ll.account_code where j.period_id=${l.period_id} and j.status='Posted' and j.kind<>'Opening' and j.journal_date<=${asOf}::date and a.name ilike '%depreciation%' and ll.debit>0 limit 1`).length>0;
 const rent=(await tx`select 1 from erp_private.ledger_lines ll join erp_private.ledger_journals j on j.journal_id=ll.journal_id join erp_private.account_catalog a on a.code=ll.account_code where j.period_id=${l.period_id} and j.status='Posted' and j.kind<>'Opening' and j.journal_date<=${asOf}::date and ll.account_code like '4%' and a.name ilike '%rent%' limit 1`).length>0;
 const model=buildModel({client:{name:c.company_name||'Client',pin:c.kra_pin,legal_form:c.legal_entity_type},asOf,period:{starts_on:day(l.starts_on),ends_on:day(l.ends_on)},figures,checks,facts:{depreciationPosted:dep,rentalIncome:rent,kraAgreement:false}});
 return {model,fingerprint:await digestOf(model),pin:c.kra_pin};
}
export async function tpsFingerprint(tx:any,l:any,asOf:string,gateFor:any){return (await build(tx,l,asOf,gateFor)).fingerprint;}

const registerOf=async(tx:any,l:any,a:any)=>{
 const rows=await tx`select k.pack_id,k.report_reference,k.as_of,k.fingerprint,k.is_final,k.generated_by,k.generated_at,erp_private.staff_name(k.generated_by) generated_name from erp_private.ledger_report_packs k where k.period_id=${l.period_id} and k.pack_kind=${TPS_KIND} order by k.generated_at desc limit 50`;
 const ids=rows.map((r:any)=>r.pack_id),ev=ids.length?await tx`select pack_id,actor_id,occurred_at,erp_private.staff_name(actor_id) actor_name from erp_private.ledger_report_pack_events where event='TaxLeadConfirmed' and pack_id=any(${tx.array(ids)}::uuid[])`:[];
 const mgr=['PARTNER','MANAGER'].includes(a.category_code);
 return rows.map((r:any)=>{const c=ev.find((e:any)=>e.pack_id===r.pack_id);
  return {pack_id:r.pack_id,reference:r.report_reference,as_of:day(r.as_of),fingerprint:r.fingerprint,is_final:r.is_final,generated_name:r.generated_name,generated_at:r.generated_at,
   confirmed:!!c,confirmed_name:c?c.actor_name:null,confirmed_at:c?c.occurred_at:null,can_confirm:mgr&&!c&&r.generated_by!==a.staff_id,
   confirm_blocked:c?'Confirmed already.':!mgr?'Only a Manager or Partner confirms.':r.generated_by===a.staff_id?'Someone else confirms a report you generated.':''};});
};

export async function taxStatusAction(tx:any,a:any,l:any,p:any,deps:{gateFor:any,pdfLib:()=>any}){
 if(!ACTIONS.includes(p.action))return undefined;
 if(['INTERN','ADMIN'].includes(a.category_code))fail(403,'The tax planning status is for staff who prepare or review reports.');
 if(p.action==='ledger_tps_lookup'){
  const ref=text(p.reference,40).toUpperCase().trim();
  if(!REFERENCE_RE.test(ref))fail(400,'A reference looks like TPS-P051509092S-20261031-01.');
  const r=(await tx`select erp_private.tax_status_lookup(${ref}) r`)[0].r;
  return {...parse(r),note:'Names and staff IDs are for staff only. The printed report shows only the reference, the fingerprint and whether the Tax Lead confirmed.'};
 }
 if(p.action==='ledger_tps_confirm'){
  const id=uuid(p.pack_id),pack=(await registerOf(tx,l,a)).find((x:any)=>x.pack_id===id);
  if(!pack)fail(404,'That report is not in this ledger year’s register.');
  if(pack.confirmed)fail(409,'The tax positions are confirmed already.');
  if(!['PARTNER','MANAGER'].includes(a.category_code))fail(403,'A Manager or Partner confirms the tax positions.');
  if(!pack.can_confirm)fail(403,pack.confirm_blocked||'You cannot confirm this report.');
  const now=await tpsFingerprint(tx,l,pack.as_of,deps.gateFor);
  if(now!==pack.fingerprint)fail(409,'The figures changed after this report was generated. Generate it again, then confirm the new one.');
  await tx`insert into erp_private.ledger_report_pack_events(pack_id,project_id,event,actor_id) values(${id},${l.project_id},'TaxLeadConfirmed',${a.staff_id})`;
  return {confirmed:true,reference:pack.reference};
 }
 const asOf=date(p.as_of)||day(l.ends_on),built=await build(tx,l,asOf,deps.gateFor),m=built.model;
 if(p.action==='ledger_tps_read')return {model:m,fingerprint:built.fingerprint,register:await registerOf(tx,l,a),can_generate:canWrite(a)};
 // generate
 if(!canWrite(a))fail(403,'Staff who prepare reports generate this report.');
 const lib=deps.pdfLib();if(!lib)fail(500,'The PDF writer is not available.');
 await tx`select pg_advisory_xact_lock(hashtextextended(${l.period_id+':tps'},0))`;
 let row=(await tx`select pack_id,report_reference from erp_private.ledger_report_packs where period_id=${l.period_id} and pack_kind=${TPS_KIND} and as_of=${asOf}::date and fingerprint=${built.fingerprint} and is_final=${m.is_final}`)[0];
 if(!row){
  const seq=Number((await tx`select count(*)::int n from erp_private.ledger_report_packs where pack_kind=${TPS_KIND} and client_id=${l.client_id} and as_of=${asOf}::date`)[0].n)+1;
  const reference=referenceFor({pin:built.pin,clientId:l.client_id,asOf,seq});
  row=(await tx`insert into erp_private.ledger_report_packs(period_id,project_id,client_id,pack_kind,report_kind,as_of,file_format,file_name,status_word,fingerprint,is_final,generated_by,report_reference)
   values(${l.period_id},${l.project_id},${l.client_id},${TPS_KIND},'Year to date',${asOf}::date,'pdf',${reference+'.pdf'},${m.status_word},${built.fingerprint},${m.is_final},${a.staff_id},${reference}) returning pack_id,report_reference`)[0];
 }
 const confirmed=(await tx`select 1 from erp_private.ledger_report_pack_events where pack_id=${row.pack_id} and event='TaxLeadConfirmed'`).length>0;
 const bytes=await taxStatusPdf(m,lib,{reference:row.report_reference,fingerprint:built.fingerprint,confirmed,issuedAt:asOf+'T00:00:00Z'});
 let str='';for(let i=0;i<bytes.length;i+=16384)str+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return {reference:row.report_reference,pack_id:row.pack_id,status_word:m.status_word,is_final:m.is_final,fingerprint:built.fingerprint,confirmed,file_name:row.report_reference+'.pdf',mime_type:'application/pdf',base64:btoa(str)};
}
