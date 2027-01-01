import {workbook,XLSX} from './billing-reports.ts';
import {executiveFileName} from './invoice-pdf.mjs';
import {today} from './suite-actions.ts';
import {EXPORT_LIMIT} from './finance-list-rules.mjs';
import {fail} from './validation.mjs';
// The Excel file holds every record the list matches, not the page on screen, read with the same query and the same access as the list.
const c=(key:string,label:string,type?:'money'|'date'|'number',sum=false)=>({key,label,type,sum});
const party=[c('firm_code','Firm'),c('company_name','Client')];
export const LIST_EXPORTS:Record<string,{title:string,columns:any[]}>={
 invoices:{title:'Invoices',columns:[...party,c('reference','Invoice'),c('source','Source'),c('billing','Billing type'),c('record_date','Invoice date','date'),c('due_date','Due date','date'),c('posting','Status'),c('settlement','Settlement'),c('days_overdue','Days overdue','number'),c('total_amount','Total','money',true),c('open_balance','Balance','money',true),c('etims_number','eTIMS number')]},
 credit_notes:{title:'Credit notes',columns:[...party,c('reference','Credit note'),c('source','Source'),c('related_reference','Invoice'),c('record_date','Date','date'),c('description','Reason'),c('status','Status'),c('amount','Amount','money')]},
 receipts:{title:'Receipts',columns:[...party,c('reference','Receipt'),c('source','Source'),c('related_reference','Invoice'),c('record_date','Date','date'),c('description','Method'),c('extra','Reference'),c('status','Status'),c('amount','Amount','money')]},
 advances:{title:'Advances received',columns:[...party,c('reference','Receipt'),c('related_reference','Project'),c('record_date','Received','date'),c('description','Method'),c('extra','Reference'),c('amount','Amount','money',true),c('applied','Applied','money',true),c('moved','Refunded or moved','money',true),c('balance','Credit left','money',true)]},
 advance_movements:{title:'Refunds and transfers',columns:[...party,c('reference','Voucher'),c('record_date','Date','date'),c('status','Type'),c('related_reference','From advance'),c('extra','Reference'),c('description','Reason'),c('amount','Amount','money')]},
 recurring_fees:{title:'Recurring fees',columns:[...party,c('related_reference','Project'),c('description','Description'),c('extra','Frequency'),c('record_date','Starts','date'),c('ends_on','Ends','date'),c('status','Status'),c('amount','Fee before VAT','money')]},
 project_budgets:{title:'Project budgets',columns:[...party,c('related_reference','Project'),c('record_date','Effective date','date'),c('budgeted_hours','Budget hours','number'),c('budgeted_cost','Budget cost','money'),c('amount','Agreed fee','money')]},
};
const stage=(r:any)=>r.status==='Void'?'Cancelled':r.status==='Draft'&&r.review_stage&&r.review_stage!=='Draft'?'Pending approval':r.status;
export async function financeListFile(tx:any,a:any,register:string,result:any,filters:any,scope:{query:string,firmName:string,client?:string|null,project?:string|null}){
 if(result.total>EXPORT_LIMIT)fail(400,`More than ${EXPORT_LIMIT} records match. Choose a shorter period.`);
 const {title,columns}=LIST_EXPORTS[register],rows=result.rows.map((r:any)=>({...r,source:(r.historical??String(r.origin||'').startsWith('historical'))?'Previous system':'Nexus',posting:stage(r),
  // A draft or cancelled invoice owes nothing, so its balance is left empty rather than shown as zero.
  open_balance:r.status==='Posted'?r.balance:null}));
 const notes=['Firm: '+(scope.firmName||'All firms you can see'),scope.client?'One client':'',scope.project?'One project':'','View: '+filters.view.replaceAll('_',' '),filters.from||filters.to?`${filters.basis==='due'?'Due':'Record'} dates: ${filters.from||'start'} to ${filters.to||'latest'}`:'All dates',
  filters.billing?'Billing type: '+filters.billing:'',filters.source?'Source: '+filters.source:'',scope.query?'Search: '+scope.query:'','Balances as at '+today()].filter(Boolean);
 const base64=await workbook(title,notes,columns,rows);
 await tx`insert into erp_private.audit_events(actor_auth_id,database_role,table_name,action,record_key,after_values) values(${a.auth_user_id},current_user,'invoices','BILLING_REPORT_EXPORT',${'list:'+register},${tx.json({list:register,rows:rows.length,filters:notes})})`;
 return {file_name:executiveFileName(title.toUpperCase(),'','PCL',filters.from||today(),filters.to||today()).replace(/\.pdf$/i,'')+'.xlsx',mime_type:XLSX,base64,rows:rows.length};
}
