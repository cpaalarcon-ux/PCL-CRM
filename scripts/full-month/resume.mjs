// Continues the one saved month after the job time limit. It never creates a client.
import {S,call,rec,refuse,signIn,results} from './lib.mjs';import {rest} from './s3.mjs';
const e=process.env,ctx={cid:e.R_CID,pid:e.R_PID,period:e.R_PERIOD,activity:e.R_ACTIVITY,sales:e.R_SALES,payroll:e.R_PAYROLL,ydoc:e.R_YDOC};
try{
 await signIn(['PARTNER','MANAGER','SUPERVISOR','ASSISTANT']);
 ctx.month=async(r='MANAGER')=>(await call(r,'month_work_read',{project_id:ctx.pid})).months.find(m=>String(m.month_start||m.month||'').startsWith('2026-11')||m.due_on==='2026-12-15');
 ctx.ir=async(r,id)=>(await call(r,'period_import_read',{project_id:ctx.pid,import_id:id})).record;
 const bl=[['2026-11-06','Sales banked week 1',0,400000,'10060'],['2026-11-12','Sales banked week 2',0,500000,'10060'],['2026-11-13','Payment Fictional Cement Ltd',556800,0,'20000'],['2026-11-15','Payment Fictional Steel Ltd',116000,0,'20000'],['2026-11-19','Sales banked week 3',0,500000,'10060'],['2026-11-20','Payment Fictional Properties Ltd',58000,0,'20000'],['2026-11-21','Payment Fictional Computers Ltd',104400,0,'20000'],['2026-11-25','Payment Fictional Steel Ltd zero-rated',250000,0,'20000'],['2026-11-26','Payment Fictional Cement Ltd exempt',150000,0,'20000'],['2026-11-27','Sales banked week 4',0,560000,'10060'],['2026-11-28','Net salaries November',78058.30,0,'21610'],['2026-11-30','Bank charges',1000,0,ctx.charges||'62510']];
 ctx.bl=bl;
 const maps=(await call('PARTNER','routing_map_read',{client_id:ctx.cid,module:'Payroll'})).maps;
 for(const d of maps)if(d.status==='Draft')await call('PARTNER','routing_map_approve',{client_id:ctx.cid,routing_id:d.routing_id,revision:d.revision});
 // weeks
 const items=k=>Object.fromEntries(k.map(x=>[x,true]));
 for(const [n,w] of (await ctx.month()).weeks.entries()){if(w.status==='Cleared')continue;
  if(n===0&&w.status==='Open'){await refuse('A week cannot be submitted with an unticked item','ASSISTANT','month_work_submit',{task_id:w.task_id,checklist:{sales:true}},/Tick every/);}
  if(w.status!=='Submitted')await call('ASSISTANT','month_work_submit',{task_id:w.task_id,checklist:items(['sales','purchases','bank','mapping','review','reporting'])});
  if(n===0&&w.status==='Open'){await call('SUPERVISOR','month_work_clear',{task_id:w.task_id,clear:false,note:'Fictional return: attach the bank reference'});await call('ASSISTANT','month_work_submit',{task_id:w.task_id,checklist:items(['sales','purchases','bank','mapping','review','reporting'])});}
  await call('SUPERVISOR','month_work_clear',{task_id:w.task_id,clear:true});}
 rec('Four weeks submitted, one returned and corrected, all cleared by the Supervisor',(await ctx.month()).cleared===4);
 await rest(ctx);
}catch(x){console.log('STOPPED '+x.message);process.exitCode=1;}
if(results.some(r=>!r.ok))process.exitCode=1;
