// People & Time, Pay and payroll (30 Dec 2026): each person's own payslips, P9 cards and consultant payments, and, for the few people
// a Partner named, the firm's own payroll and consultant fees. The server decides everything; tabs a person may not use are not drawn.
import {windowPages} from './staff-tool-pages.mjs?v=1&tp=1';
import {pageTabs} from './staff-page-frame.mjs?v=20261227-r3';
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
export const monthName=k=>`${MONTHS[Number(String(k).slice(5,7))-1]||''} ${String(k).slice(0,4)}`;
export const kes=v=>v==null||v===''?'':(Number(v)||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
// tab: the permissions that open it. '' is always there; 'partner' is for the Partners of the firm.
const TABS=[['mine','My pay',null],['runs','Monthly payroll',['View','Prepare','Check','Approve','Journal','Payment']],['people','Employees',['View','Records','Prepare','Check','Approve']],['p9','P9 cards',['View','Prepare','Check','Approve']],
 ['fees','Consultants',['View','Records','Prepare','Check','Approve','Journal','Payment']],['grants','Permissions','partner'],['events','Activity','events']];
export const tabsFor=f=>TABS.filter(([,,need])=>!need||f&&(need==='partner'?f.partner:need==='events'?f.partner||f.may.includes('Approve'):need.some(p=>f.may.includes(p))));
export const lines=(rows,esc)=>`<table class="fpay-lines"><tbody>${rows.map(([k,v,strong])=>`<tr>${strong?`<th scope="row">${esc(k)}</th><th class="num">${kes(v)}</th>`:`<td>${esc(k)}</td><td class="num">${kes(v)}</td>`}</tr>`).join('')}</tbody></table>`;
export const slipHtml=(s,esc)=>`<div class="fpay-slip"><section><h4>Pay</h4>${lines([...s.earnings.map(x=>[x.name,x.amount]),['Gross pay',s.gross,true]],esc)}</section><section><h4>Deductions</h4>${lines([...s.deductions.map(x=>[x.name,x.amount]),['Net pay',s.net,true]],esc)}</section><section><h4>Paid by the employer on top</h4>${lines(s.employer.map(x=>[x.name,x.amount]),esc)}</section></div>
 <p class="muted">Taxable pay ${kes(s.taxable)}. Reliefs ${kes(s.relief)}.${Number(s.benefits)?` Taxable benefits, not paid in cash, ${kes(s.benefits)}.`:''} Paid to ${esc(s.paid_to)}.</p>`;

export function createFirmPayUI({ctx,button,table,area,check,files:save=saveFiles}){
 const {$,esc,request,modal,shortDate,empty}=ctx,page=ctx.page||windowPages(modal);
 let home=null,firm='',tab='',turn=0,record='',work=null,fees=null;
 const here=()=>home?.firms.find(f=>f.firm_id===firm)||null;
 const num=v=>`<span class="num">${kes(v)}</span>`;
 // ask: one short form and one action, then the page is read again.
 const ask=(title,body,label,payload,success,then)=>modal(title,`<form id="editForm" class="form-grid">${body}<button type="submit" class="primary full">${esc(label)}</button></form>`,async f=>request(await payload(f)),async r=>{if(then)await then(r);await again();},{refreshWorkspace:false,successMessage:success,backLabel:'Close'});
 const tools={ctx,button,table,area,check,kes,num,ask,again:()=>again(),firm:()=>here(),show:id=>{record=id||'';},get:async p=>save((await request(p)).files)};
 const module=async()=>['fees'].includes(tab)?fees??=(await import('./staff-firm-pay-fees.mjs?v=1&tp=1')).createFirmFeesUI(tools):work??=(await import('./staff-firm-pay-work.mjs?v=1&tp=1&since=1')).createFirmPayWorkUI(tools);

 function mine(){
  const {slips,p9,fees:paid}=home.own,name=id=>esc(home.firms.find(f=>f.firm_id===id)?.name||''),part=(title,rows)=>rows?`<h2>${title}</h2>${rows}`:'';
  if(!slips.length&&!p9.length&&!paid.length)return empty('Nothing has been released to you yet. Payslips appear here after the month is approved, P9 cards after the year is checked, and consultant payments after they are paid.');
  return part('Payslips',slips.length?table(['Month','Employer','Paid on','Net pay (KES)',''],slips.map(s=>[`${esc(monthName(s.month))}${Number(s.revision_no)>1?`<small>Corrected, version ${esc(s.revision_no)}</small>`:''}`,name(s.firm_id),esc(shortDate(s.payment_date)),num(s.net),button('fpay-my-slip','View',s.line_id)+button('fpay-my-slip-pdf','PDF',s.line_id)])):'')
   +part('P9 cards',p9.length?table(['Year','Employer','Released',''],p9.map(c=>[`${esc(c.tax_year)}${Number(c.version)>1?`<small>Version ${esc(c.version)}</small>`:''}`,name(c.firm_id),esc(shortDate(c.released_at)),button('fpay-my-p9','PDF',c.card_id)])):'')
   +part('Payments for my services',paid.length?table(['Invoice','Paid by','Paid on','Fee','Tax withheld','Paid to you',''],paid.map(x=>[`${esc(x.invoice_number)}<small>${esc(shortDate(x.period_from))} to ${esc(shortDate(x.period_to))}</small>`,name(x.firm_id),esc(shortDate(x.paid_on)),`${num(x.fee)}<small>${esc(x.currency)}</small>`,`${num(x.wht)}${Number(x.wht)?`<small>${x.certificate_number?'KRA certificate '+esc(x.certificate_number):x.wht_paid_on?'Paid to KRA, certificate not here yet':'Not yet paid to KRA'}</small>`:''}`,num(x.net),
    button('fpay-my-fee','Payment confirmation',x.claim_id)+(x.certificate_number&&x.certificate_file?button('fpay-my-cert','KRA certificate',x.certificate_file):'')])):'');
 }
 function draw(html){
  const f=here(),tabs=tabsFor(f),many=home.firms.filter(x=>x.may.length||x.partner);
  const body=page.draw('pay','','Pay and payroll',`${many.length>1?`<div class="filters fpay-firm"><label>Firm<select data-fpay-firm>${many.map(x=>`<option value="${esc(x.firm_id)}"${x.firm_id===firm?' selected':''}>${esc(x.name)}</option>`).join('')}</select></label></div>`:''}${pageTabs({label:'Pay and payroll',tabs:tabs.map(([code,label])=>({code,label})),active:tab,attribute:'data-fpay-tab',panel:'fpayPane',esc})}<div id="fpayPane" class="fpay" data-fpay="${esc(tab)}">${html}</div>`,{
   help:{steps:['My pay shows only your own payslips, P9 cards and payments for services.','A payroll is prepared by one person, checked by a second and approved by a third. Payslips appear after the approval.','A consultant is paid against an invoice. The payment confirmation is issued after the proof of payment is attached. Only KRA issues a withholding tax certificate.'],note:'Being a Partner or a Manager does not open anybody’s pay. A Partner of the firm names each person, for each step, under Permissions. Every look is recorded.'}});
  if(!body)return null;
  const s=body.querySelector('[data-fpay-firm]');if(s)s.onchange=()=>{firm=s.value;record='';if(!tabsFor(here()).some(([k])=>k===tab))tab='mine';void show().catch(fail);};
  for(const b of body.querySelectorAll('[data-fpay-tab]'))b.onclick=()=>{tab=b.dataset.fpayTab;record='';void show().catch(fail);};
  return body;
 }
 const fail=e=>{const p=$('#fpayPane');if(p)p.innerHTML=`<p class="error" role="alert">${esc(e.message||'This could not be loaded.')}</p>`;else ctx.notice(e.message,true);};
 async function show(){
  const now=++turn;if(tab==='mine'){draw(mine());return;}
  if(!draw('<p class="muted" role="status">Loading…</p>'))return;
  const view=await (await module()).view(tab,record);if(now!==turn)return;
  const body=draw(view.html);if(body)view.bind?.(body);
 }
 async function again(){home=await request({action:'firm_pay_home'});if(!tabsFor(here()).some(([k])=>k===tab))tab='mine';await show();}
 async function handle(action,id){
  switch(action){
  case 'fpay-open':if(!await page.open('pay'))return;home=await request({action:'firm_pay_home'});{const many=home.firms.filter(x=>x.may.length||x.partner);if(!many.some(f=>f.firm_id===firm))firm=(many.find(f=>f.firm_id===ctx.firm())||many[0])?.firm_id||'';}if(!tabsFor(here()).some(([k])=>k===tab))tab='mine';await show();return;
  case 'fpay-my-slip':{const s=await request({action:'firm_pay_own_slip',line_id:id});modal(`Payslip · ${monthName(s.month)}`,`<p><b>${esc(s.employer)}</b>. Paid on ${esc(shortDate(s.payment_date))}.</p>${slipHtml(s.slip,esc)}`,null,null,{backLabel:'Close'});return;}
  case 'fpay-my-slip-pdf':return tools.get({action:'firm_pay_own_slip',line_id:id,pdf:true});
  case 'fpay-my-p9':return tools.get({action:'firm_pay_own_p9',card_id:id});
  case 'fpay-my-fee':return tools.get({action:'firm_pay_own_fee',claim_id:id});
  case 'fpay-my-cert':save([{name:'KRA_withholding_certificate.pdf',blob:await request({action:'firm_pay_own_file',file_id:id},{blob:true})}]);return;
  case 'fpay-file':save([{name:'Document.pdf',blob:await request({action:'firm_pay_file',file_id:id},{blob:true})}]);return;
  case 'fpay-back':record='';await show();return;
  case 'fpay-show':record=id;await show();return;
  default:if(!home||!here())throw Error('Open Pay and payroll again.');await (await module()).handle(action,id);
  }
 }
 return {handle};
}
export function saveFiles(list){
 for(const f of list){
  const blob=f.blob||new Blob([f.base64?Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0)):f.text],{type:f.mime_type}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=f.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
}
