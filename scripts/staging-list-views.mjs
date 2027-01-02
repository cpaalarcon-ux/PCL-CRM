// Shared test system: every ready-made view of the work lists answers, and its total is the count shown on its button. Reads only.
import {WORK_VIEWS} from '../supabase/functions/staff-workspace-v12/work-list-rules.mjs';
const section=(name,more)=>({action:'workspace_section',section:name,page:0,query:'',...more});
const people=register=>section('people_registers',{kind:'people_page',register});
export const viewRequests=(month,year,week=month+'-01')=>({
 tasks:{action:'work_read',tab:'team',offset:0},projects:{action:'project_register',offset:0},escalations:{action:'task_case_list',closed:false,offset:0},
 clients:{action:'client_register_page',q:'',page:0,page_size:25,sort:'name',show_archived:false},kra:{action:'kra_list',offset:0},contacts:{action:'contact_index_list',page:0,query:''},
 leads:section('lead_registers',{stage:'Inbox'}),accounts:{action:'billing_client_accounts',page:0,query:''},collections:{action:'billing_collections',page:0,query:''},vat_cases:{action:'vat_case_queue',page:0},
 costs:{action:'petty_cash_costs',query:'',offset:0},refs:{action:'payment_ref_list',page:0,query:''},packs:section('tax_registers',{kind:'tax_case_page'}),payroll:{action:'statutory_file_payroll_overview',year,page:0,query:''},
 taxcal:{action:'tax_calendar_read',month,page:0,query:''},taxreg:{action:'tax_calendar_read',by:'return',month,query:''},taxdue:{action:'calendar_read',kind:'tax',month,page:0},calendar:{action:'work_calendar',month,scope:'team'},
 leave:people('leave_approvals'),attendance:people('team_attendance'),credentials:people('credentials'),roster:people('roster'),times:section('timesheet_register',{kind:'timesheet_page',week,approvals:true}),
 correspondence:section('communications_registers',{kind:'communication_page',register:'correspondence'}),support:section('communications_registers',{kind:'communication_page',register:'support'}),log:{action:'party_log_list',page:0,query:''},
 requests:{action:'client_support_list',page:0,query:'',size:50},followups:{action:'communication_followup_list',offset:0},library:{action:'library_list',page:0,query:''},
 documents:section('document_register',{kind:'Evidence'}),letters:{action:'correspondence_list',page:0,query:''},
 incoming:{action:'incoming_list',archived:false,page:0,query:'',size:50},filed:{action:'incoming_list',archived:true,page:0,query:'',size:50},
});
// The part of the answer that holds the list: its total beside the counts of its views.
export function listPart(answer,view){
 const queue=[answer];
 while(queue.length){
  const x=queue.shift();if(!x||typeof x!=='object'||Array.isArray(x))continue;
  const counts=[x.view_counts,x.views,x.counts].find(c=>c&&typeof c==='object'&&!Array.isArray(c)&&Number.isInteger(c[view]??(Number.isInteger(c.all)?0:null)));
  if(counts&&Number.isInteger(x.total))return {total:x.total,count:counts[view]??0};
  queue.push(...Object.values(x));
 }
 return null;
}
export async function checkListViews(read,{today=new Date(Date.now()+3*3600e3).toISOString().slice(0,10),views=WORK_VIEWS,together=3}={}){
 const jobs=Object.entries(viewRequests(today.slice(0,7),Number(today.slice(0,4)))).flatMap(([list,payload])=>views[list].map(view=>({list,view,payload:{...payload,view}}))),times=[],loose=new Set(),wrong=[];
 await Promise.all(Array.from({length:together},async()=>{for(let j;(j=jobs.shift());){
  const at=Date.now();let r;try{r=await read(j.payload);}catch(e){wrong.push(j.list+' '+j.view+': '+e.message);continue;}
  times.push([Date.now()-at,j.list+' '+j.view]);const part=listPart(r,j.view);
  if(!part)loose.add(j.list);else if(part.total!==part.count)wrong.push(`${j.list} ${j.view}: ${part.total} records, ${part.count} on the button`);
 }}));
 times.sort((a,b)=>a[0]-b[0]);
 return {wrong,loose:[...loose],views:times.length,middle:times[times.length>>1]?.[0],slowest:times.slice(-3).reverse().map(([ms,name])=>name+' '+ms+' ms')};
}
