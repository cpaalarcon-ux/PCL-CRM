import {fail} from './validation.mjs';
import {day} from './ledger-rules.mjs';
import {openingTbBlocks,OPENING_TB_MESSAGE} from './opening-tb-gate-rules.mjs';

// Journals provide the exact year bounds. A tax case may cover only part of that year.
export async function requireOpeningTb(tx:any,projectId:string,startsOn:string|Date,endsOn:string|Date,kind:string,exactYear=false){
 const start=day(startsOn),end=day(endsOn);
 const [r]=await tx`select s.needs_opening_tb,c.opening_balance_status,
  exists(select 1 from erp_private.ledger_periods lp join erp_private.ledger_journals j using(period_id)
    where lp.client_id=c.client_id and j.kind='Opening' and j.status='Posted' and j.journal_date=lp.starts_on
      and lp.starts_on<=${start}::date and lp.ends_on>=${end}::date
      and (not ${exactYear} or (lp.starts_on=${start}::date and lp.ends_on=${end}::date))) as posted
  from erp_private.projects p join erp_private.clients c using(client_id)
  left join erp_private.services s using(service_code) where p.project_id=${projectId}`;
 if(r&&openingTbBlocks({needsOpeningTb:r.needs_opening_tb===true,clientStatus:r.opening_balance_status,openingPosted:r.posted===true,kind}))
  fail(400,`${OPENING_TB_MESSAGE} Required financial period: ${start} to ${end}.`);
}
