import ExcelJS from 'exceljs';
import {fail,choice,date} from './validation.mjs';
import {buildPeriodTemplate,templateMonths,TEMPLATE_KINDS} from './period-template-build.mjs';
import {buildFormTemplate,CLIENT_FORM_KINDS} from './form-template-build.mjs';
const LABEL:any={sales_net:'Sales_Net',sales_totals:'Sales_Totals',purchases:'Purchases',non_etims:'Non_eTIMS',payroll:'Payroll',bank_statement:'Bank_Statement',bank_totals:'Bank_Totals'};
// A blank template with the client, the PIN and the months already filled in. It reads and downloads only.
export async function periodTemplateAction(tx:any,a:any,project:any,p:any){
 const kind=choice(p.template,[...TEMPLATE_KINDS,...CLIENT_FORM_KINDS]),start=date(p.starts_on),end=date(p.ends_on);
 if(!start||!end||end<start||Date.parse(end)-Date.parse(start)>366*86400000)fail(400,'Choose the first and last month, up to one year.');
 const client=(await tx`select company_name,kra_pin from erp_private.clients where client_id=${project.client_id}`)[0];if(!client)fail(403,'This client is unavailable to your account.');
 const accounts=kind==='purchases'?await tx`select code,name,route,category_code from erp_private.account_catalog where status='Active' and not is_legacy and route in (1,2,3) order by category_code,code`:[];
 const months=templateMonths(start,end),who={name:client.company_name,pin:client.kra_pin};
 const bytes=CLIENT_FORM_KINDS.includes(kind)?await buildFormTemplate(ExcelJS,kind,{client:who,months}):await buildPeriodTemplate(ExcelJS,{kind,months,client:who,accounts});
 let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
 const name=String(client.company_name).replace(/[^A-Za-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,50);
 return {file_name:`${name}_${LABEL[kind]}_${months[0]}${months.length>1?'_to_'+months.at(-1):''}.xlsx`,mime_type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:btoa(s)};
}
