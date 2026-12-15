import {choice,date,revision,text,uuid} from './validation.mjs';

export async function creditNoteReviewAction(tx:any,p:any){
 if(p.action==='workbook_credit_note_list'){
  const project=uuid(p.project_id),before=p.before?uuid(p.before):null;
  const search=text(p.search||'',200,false);
  const rows=await tx`select s.*, e.event_id, e.actor_id,
   case when e.source_revision=s.revision and e.filed_difference is not distinct from s.etims_reference
    then e.stage else 'Draft' end as stage,
   coalesce(e.evidence,'{}'::jsonb) as evidence,e.note
   from erp_private.credit_note_review_sources s
   left join lateral (select * from erp_private.credit_note_review_events
    where row_id=s.row_id order by event_id desc limit 1) e on true
   where s.project_id=${project} and (${before}::uuid is null or s.row_id<${before}::uuid)
   and (position(lower(${search}) in lower(concat_ws(' ',s.reference,s.normalized->>'invoice',s.normalized->>'original_invoice',s.etims_reference)))>0)
   order by s.row_id desc limit 51`;
  return {items:rows.slice(0,50),next_before:rows.length>50?rows[49].row_id:null};
 }
 const stage=choice(p.stage,['Draft','Submitted','Checked','Returned','Approved']);
 const evidence=stage==='Draft'||stage==='Submitted'?{
  original_invoice:text(p.original_invoice||'',200,false),
  entitlement_date:date(p.entitlement_date),
  entitlement_reference:text(p.entitlement_reference||'',500,false),
  ledger_reference:text(p.ledger_reference||'',500,false),
  net_treatment:p.net_treatment?choice(p.net_treatment,['Already in Opening TB','Current-year credit','Prior-year adjustment for review']):null,
  vat_basis:text(p.vat_basis||'',1000,false),
  filed_vat_reference:text(p.filed_vat_reference||'',500,false)
 }:{};
 const [result]=await tx`select erp_private.record_credit_note_review(${uuid(p.row_id)}::uuid,
  ${revision(p.source_revision)}::bigint,${p.event_id?revision(p.event_id):null}::bigint,
  ${stage},${tx.json(evidence)}::jsonb,${text(p.note||'',1000,false)}) as event_id`;
 return {ok:true,event_id:result.event_id};
}
