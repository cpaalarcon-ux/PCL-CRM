// One-page client tax report: the figures and the page (pure rules, fictional data), the PDF, the screen and the message to the client.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
import {buildModel,layout,markOf,monthEnd,previousWindow,referenceFor,reviewedSales,rollsCovering,vatMonths,CTR_REFERENCE} from '../supabase/functions/staff-workspace-v12/client-tax-report-rules.mjs';
import {clientTaxReportPdf} from '../supabase/functions/staff-workspace-v12/client-tax-report-pdf.mjs';
import {createClientTaxReportUI} from '../staff-client-tax-report.mjs';
import {shareMessage} from '../staff-finance-records.mjs';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..');
const {JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const pdfLib=require(path.join(root,'supabase/functions/staff-workspace-v6/node_modules/pdf-lib'));

const line=(date,kind,code,amount,extra={})=>({journal_date:date,kind,base_kind:kind,account_code:code,debit:amount>0?amount:0,credit:amount<0?-amount:0,...extra});
const group=(vat_category,net,vat)=>({vat_category,net,vat});
const week=(starts_on,ends_on,net)=>({starts_on,ends_on,groups:[group('16%',net,net*0.16)]});
const roll=(starts_on,ends_on,opening,closing,cost,extra={})=>({activity_id:'a',vat_category:'16%',starts_on,ends_on,opening,closing,cost,provisional:false,...extra});
const facts=(o={})=>({lines:[],imports:[],rolls:[],cases:[],payments:[],dues:[],obligations:[],revenue:{40000:'16%',40020:'0%'},sells:['16%'],noStock:false,...o});
const win=(basis,starts_on,ends_on,as_of=ends_on)=>({basis,starts_on,ends_on,as_of,ytd_starts_on:'2026-01-01',fy_ends_on:'2026-12-31'});
const build=(f,w,client={})=>buildModel({client:{name:'Fictional Traders Ltd',pin:'P000000000X',legal_form:'Limited company',...client},firm:'Fictional Practice',window:w,facts:f});
const cells=(page,no,label)=>page.sections.find(s=>s.no===no).rows.find(r=>r.label===label)?.cells.map(c=>c.text);
// January: opening stock 1,000, purchases 500, closing stock 900, so cost is 600; sales 2,000 plus VAT 320.
const january=()=>[line('2026-01-01','Opening','10190',1000),line('2026-01-31','Sales','40000',-2000,{summary:true}),line('2026-01-31','Sales','21020',-320,{summary:true}),
 line('2026-01-15','Purchases','50000',500),line('2026-01-15','Purchases','10160',80),line('2026-01-31','Stock','10190',-100),line('2026-01-31','Stock','50140',100),line('2026-01-31','Adjustment','61000',400)];

test('reviewed sales: no day is counted twice, month to date wins over its weeks, and uncovered days are named',()=>{
 const r=reviewedSales([week('2026-01-01','2026-01-04',10),week('2026-01-01','2026-01-11',100),week('2026-01-05','2026-01-11',90),week('2026-01-15','2026-01-18',7),week('2026-01-19','2026-01-25',50)],'2026-01-01','2026-01-20');
 assert.equal(r.net['16%'],107);assert.deepEqual(r.gaps,[['2026-01-12','2026-01-14'],['2026-01-19','2026-01-20']]);
 assert.deepEqual(reviewedSales([],'2026-01-01','2026-01-07').gaps,[['2026-01-01','2026-01-07']]);
});
test('stock rolls support a period only when they follow on and cover it exactly',()=>{
 const list=[roll('2026-01-01','2026-01-31',1000,900,600),roll('2026-02-01','2026-02-28',900,950,700,{provisional:true})];
 assert.deepEqual(rollsCovering(list,'16%','2026-01-01','2026-02-28'),{opening:1000,closing:950,cost:1300,provisional:true});
 assert.equal(rollsCovering(list,'16%','2026-01-01','2026-03-31'),null);assert.equal(rollsCovering([list[1]],'16%','2026-01-01','2026-02-28'),null);assert.equal(rollsCovering(list,'8%','2026-01-01','2026-01-31'),null);
});
test('previous period: same length, and none before the financial year',()=>{
 assert.deepEqual(previousWindow(win('month','2026-03-01','2026-03-31')),{from:'2026-02-01',to:'2026-02-28'});
 assert.deepEqual(previousWindow(win('week','2026-03-09','2026-03-15')),{from:'2026-03-02',to:'2026-03-08'});
 assert.deepEqual(previousWindow(win('quarter','2026-04-01','2026-06-30')),{from:'2026-01-01',to:'2026-03-31'});
 assert.equal(previousWindow(win('month','2026-01-01','2026-01-31')),null);assert.equal(previousWindow(win('year','2026-01-01','2026-12-31')),null);
});
test('a whole month reads the ledger: stock, profit, a labelled 30% estimate and VAT',()=>{
 const m=build(facts({lines:january(),rolls:[roll('2026-01-01','2026-01-31',1000,900,600)]}),win('month','2026-01-01','2026-01-31')),p=layout(m);
 assert.deepEqual(cells(p,'01','Opening stock'),['1,000','0','0','0','1,000']);assert.deepEqual(cells(p,'01','Add purchases'),['500','0','0','0','500']);
 assert.deepEqual(cells(p,'01','Less sales, at cost'),['600','0','0','0','600']);assert.deepEqual(cells(p,'01','Closing stock'),['900','0','0','0','900']);
 assert.equal(m.profit.now.gross,1400);assert.equal(m.profit.now.before_tax,1000);assert.equal(cells(p,'03','Less income tax, estimated at 30%')[1],'300');assert.equal(m.profit.now.net,700);
 assert.equal(cells(p,'04','Net VAT')[0],'240');assert.equal(cells(p,'04','VAT balance in the ledger')[1],'240');
 assert.equal(m.provisional,false);assert.equal(markOf(m,true),'');assert.equal(markOf(m,false),'DRAFT');
});
test('income tax: a posted charge replaces the estimate; owners are taxed themselves; an unknown form is not guessed',()=>{
 const posted=build(facts({lines:[...january(),line('2026-01-31','Adjustment','69000',250)]}),win('month','2026-01-01','2026-01-31'));
 assert.equal(posted.tax_basis,'posted');assert.equal(posted.profit.now.before_tax,1000);assert.equal(posted.profit.now.net,750);
 const owners=build(facts({lines:january()}),win('month','2026-01-01','2026-01-31'),{legal_form:'Sole proprietor'});assert.equal(owners.tax_basis,'owners');assert.equal(owners.profit.now.net,1000);
 assert.equal(cells(layout(owners),'03','Income tax, charged on the owners')[1],'n.a.');
 const none=build(facts({lines:january()}),win('month','2026-01-01','2026-01-31'),{legal_form:null});assert.equal(none.profit.now.tax,null);
});
test('a week uses reviewed weekly sales, is Provisional, and shows no profit when stock was not counted',()=>{
 const imports=[week('2026-01-05','2026-01-11',500)],w=win('week','2026-01-05','2026-01-11');
 const m=build(facts({lines:january(),imports}),w);
 assert.equal(m.now.columns.Total.sales,500);assert.equal(m.profit.now.gross,null);assert.equal(m.profit.now.net,null);assert.equal(m.provisional,true);assert.equal(markOf(m,true),'PROVISIONAL');
 assert.equal(cells(layout(m),'03','Profit before tax')[1],'Not available');
 const counted=build(facts({lines:january(),imports,rolls:[roll('2026-01-05','2026-01-11',1000,950,150)]}),w);assert.equal(counted.profit.now.gross,350);
 const gap=build(facts({imports:[week('2026-01-05','2026-01-08',500)]}),w);assert.match(gap.provisional_reasons.join(' '),/No reviewed sales for 09 Jan 2026 to 11 Jan 2026/);
});
test('sales reviewed but not posted are named, and VAT reads the ledger together with them',()=>{
 const m=build(facts({imports:[week('2026-01-01','2026-01-31',1000)]}),win('month','2026-01-01','2026-01-31')),p=layout(m);
 assert.match(m.provisional_reasons.join(' '),/Sales for Jan 2026 are reviewed but not posted/);assert.match(p.notes.join(' '),/Sales for Jan 2026/);
 assert.equal(cells(p,'04','VAT balance, ledger plus reviewed sales')[1],'160');assert.equal(cells(p,'04','VAT balance in the ledger'),undefined);
});
test('VAT: an opening credit is used up month by month, and a submitted or locked return replaces posted amounts',()=>{
 const lines=[line('2026-01-01','Opening','10160',300),line('2026-01-31','Sales','21020',-200),line('2026-02-28','Sales','21020',-200)];
 assert.deepEqual(vatMonths(facts({lines}),'2026-01-01','2026-02-28').map(x=>x.amount),[0,100]);
 const c={case_id:'c1',kind:'VAT',starts_on:'2026-02-01',ends_on:'2026-02-28',amendment_no:0,result:{output:210,eligible_input:0,payable:110,carry_forward:0}};
 const locked=vatMonths(facts({lines,cases:[{...c,status:'Filed',filed_on:'2026-03-18'}],payments:[{case_id:'c1',amount:60,paid_on:'2026-03-19'}]}),'2026-01-01','2026-02-28')[1];
 assert.equal(locked.amount,110);assert.equal(locked.balance,50);assert.equal(locked.filed,'18 Mar 2026');assert.equal(locked.paid_text,'Part paid');
 assert.equal(vatMonths(facts({lines,cases:[{...c,status:'Draft'}]}),'2026-01-01','2026-02-28')[1].amount,100,'a draft return is not used');
});
test('VAT apportionment: input VAT and VAT to pay follow the apportioned claim on the return, not the full input VAT',()=>{
 // Fictional mixed-supply client: 80,000 taxable and 20,000 exempt sales, input VAT 5,600.03 in the source, 4,160.02 claimable at 80%.
 const lines=[line('2026-01-31','Sales','21020',-12800),line('2026-01-31','Purchases','10160',1600)],result={output:12800,eligible_input:4160.02,net:8639.98,payable:8639.98,carry_forward:0,apportionment:{ratio_applied:0.8,before_apportionment:5600.03}};
 const c={case_id:'c1',kind:'VAT',starts_on:'2026-01-01',ends_on:'2026-01-31',amendment_no:0,result};
 for(const status of ['Submitted','Locked']){const v=vatMonths(facts({lines,cases:[{...c,status}]}),'2026-01-01','2026-01-31')[0];assert.deepEqual([v.input,v.net,v.amount],[4160.02,8639.98,8639.98],status);}
 // Before the return is submitted only posted entries count: purchases waiting for the ratio are not in the ledger yet.
 const draft=vatMonths(facts({lines,cases:[{...c,status:'Draft'}]}),'2026-01-01','2026-01-31')[0];assert.equal(draft.input,1600);
 const m=build(facts({lines,waiting:2}),win('month','2026-01-01','2026-01-31'));assert.equal(m.provisional,true);assert.match(m.provisional_reasons.join(' '),/2 purchase or expense invoice\(s\) are not posted/);assert.match(layout(m).notes.join(' '),/input VAT may be incomplete/);
});
test('references are clean and unique per date',()=>{
 assert.equal(referenceFor({pin:'p000000000x',asOf:'2026-01-31',seq:1}),'CTR-P000000000X-20260131-01');
 assert.match(referenceFor({pin:'',clientId:'0a1b2c3d-0000-4000-8000-000000000000',asOf:'2026-01-31',seq:112}),CTR_REFERENCE);
});
test('VAT withheld from suppliers is shown only for a client that withholds it: withheld, paid to KRA and still to pay',()=>{
 const w=win('month','2026-02-01','2026-02-28'),plain=layout(build(facts({lines:january()}),w));assert.equal(cells(plain,'04','VAT withheld from suppliers'),undefined);
 const whtvat={held:[{month:'2025-12',withheld:5},{month:'2026-01',withheld:2000},{month:'2026-02',withheld:300}],remitted:[{month:'2026-01',amount:2000},{month:'2026-02',amount:100}],open:2},m=build(facts({lines:january(),whtvat}),w),p=layout(m);
 assert.deepEqual(['VAT withheld from suppliers','Less withheld VAT paid to KRA','Withheld VAT still to pay'].map(k=>cells(p,'04',k).slice(0,2)),[['300','2,300'],['100','2,100'],['200','205']]);
 const total=x=>Number(cells(x,'06','Total still to pay')[4].replace(/,/g,''));assert.equal(total(p)-total(plain),205);assert.match(m.provisional_reasons.join(' '),/2 withholding VAT line\(s\) are not matched/);
});
test('a full year stays on one A4 page, even with every note',async()=>{
 const lines=[],imports=[];for(let i=1;i<=12;i++){const e=monthEnd(`2026-${String(i).padStart(2,'0')}-01`);if(i%2)lines.push(line(e,'Sales','40000',-1234567890));else imports.push(week(e.slice(0,8)+'01',e,1000));lines.push(line(e,'Payroll','21600',-100));}
 lines.push(line('2026-06-30','Adjustment','21606',-900));
 const m=build(facts({lines,imports,whtvat:{held:[{month:'2026-12',withheld:9}],remitted:[],open:0},obligations:['VAT','PAYE','Housing levy','NITA','NSSF','SHIF']}),win('year','2026-01-01','2026-12-31'),{name:'Fictional Wholesale and Retail Distribution Company of East Africa Limited (Mombasa Road Branch)'});
 const page=layout(m);assert.equal(page.sections[5].rows.length,14);
 const bytes=await clientTaxReportPdf(page,pdfLib,{reference:'CTR-P000000000X-20261231-01',fingerprint:'a'.repeat(64),mark:markOf(m,false),confirmed:false,issuedAt:'2026-12-31T00:00:00Z'});
 const doc=await pdfLib.PDFDocument.load(bytes);assert.equal(doc.getPageCount(),1);const s=doc.getPage(0).getSize();assert.ok(Math.abs(s.width-595.28)<1&&Math.abs(s.height-841.89)<1);
 if(process.env.CTR_PDF_OUT)fs.writeFileSync(process.env.CTR_PDF_OUT,bytes);
});

const tick=()=>new Promise(r=>setTimeout(r,5));
function screen(over={}){
 const dom=new JSDOM('<section></section>'),host=dom.window.document.querySelector('section'),calls=[],sent=[],page=layout(build(facts({lines:january()}),win('month','2026-01-01','2026-01-31')));
 page.title='<b>Fictional</b>';
 let state={page,mark:'DRAFT',provisional:false,provisional_reasons:[],open_checks:[],current:null,register:[],can_generate:true,send_needs_confirmation:true,client_id:'c',firm_id:'f',project_id:'p',...over};
 const request=async p=>{calls.push(p);if(p.action==='ledger_ctr_read')return state;if(p.action==='ledger_ctr_confirm'){state={...state,current:{...state.current,confirmed:true,can_confirm:false}};return {confirmed:true};}return {reference:'CTR-P000000000X-20260131-01',provisional:false,base64:'',file_name:'x.pdf'};};
 const outputs={toBlob:f=>({blob:f,fileName:f.file_name}),print:()=>sent.push(['print']),download:()=>sent.push(['pdf']),canShare:()=>false,send:async(channel,r)=>sent.push([channel,r])};
 const ui=createClientTaxReportUI({request,outputs,confirmBox:()=>true});ui.mount(host,{project_id:'p',period_id:'l',basis:'month',on:'2026-01-31'});
 return {host,calls,sent,button:a=>host.querySelector(`[data-ctr="${a}"]`),press:async a=>{host.querySelector(`[data-ctr="${a}"]`).click();await tick();}};
}
const current={pack_id:'k1',reference:'CTR-P000000000X-20260131-01',confirmed:false,can_confirm:true,confirm_blocked:''};
test('screen: print is open at once; Email and WhatsApp open only after a Manager or Partner confirms',async()=>{
 const s=screen({current});await tick();
 assert.equal(s.button('print').disabled,false);assert.equal(s.button('email').disabled,true);assert.equal(s.button('whatsapp').disabled,true);assert.match(s.host.textContent,/Manager or Partner/);assert.doesNotMatch(s.host.innerHTML,/Tax Lead|<b>Fictional<\/b>|style=/);
 await s.press('print');assert.deepEqual(s.sent[0],['print']);assert.equal(s.calls.at(-1).action,'ledger_ctr_file');
 await s.press('confirm');assert.equal(s.button('email').disabled,false);
 await s.press('email');assert.equal(s.calls.at(-1).action,'ledger_ctr_send');assert.equal(s.sent.at(-1)[0],'Email');assert.equal(s.sent.at(-1)[1].messageKind,'taxreport');
 await s.press('whatsapp');assert.equal(s.sent.at(-1)[0],'WhatsApp');
});
test('screen: nothing to print or send before the report is created, and the generator is told who confirms',async()=>{
 const s=screen();await tick();assert.ok(s.button('generate'));assert.equal(s.button('print'),null);assert.equal(s.button('email'),null);
 const g=screen({current:{...current,can_confirm:false,confirm_blocked:'Someone else confirms a report you generated.'}});await tick();assert.equal(g.button('confirm'),null);assert.match(g.host.textContent,/Someone else confirms/);
});
test('screen: nobody is offered a way to confirm their own report, not even a sole Partner',async()=>{
 const s=screen({current:{...current,can_confirm:false,needs_sole_partner:true,confirm_blocked:'Someone else confirms a report you generated.'}});await tick();
 assert.equal(s.button('confirm'),null);assert.equal(s.host.querySelector('[data-ctr-sole]'),null);assert.match(s.host.textContent,/Someone else confirms/);
});
test('the message to the client names the report and dates, and says when figures are provisional',()=>{
 const x={number:'CTR-1',clientName:'Fictional Traders',firmName:'Fictional Practice',period:'Monthly, 01 Jan 2026 to 31 Jan 2026'};
 const m=shareMessage('taxreport',x);assert.match(m.body,/CTR-1/);assert.match(m.body,/31 Jan 2026/);assert.doesNotMatch(m.body,/provisional|undefined/);assert.match(shareMessage('taxreport',{...x,provisional:true}).body,/provisional/);
});
test('a whole month with no counted closing stock shows no gross profit, profit or tax, and is Provisional',()=>{
 const noCount=january().filter(l=>l.base_kind!=='Stock'),w=win('month','2026-01-01','2026-01-31');
 const m=build(facts({lines:noCount}),w),p=layout(m);
 assert.equal(m.profit.now.gross,null);assert.equal(m.profit.now.before_tax,null);assert.equal(m.profit.now.tax,null);
 assert.equal(cells(p,'03','Profit before tax')[1],'Not available');assert.equal(m.provisional,true);assert.match(m.provisional_reasons.join(' '),/Stock is not counted/);
 // A year to date that ends on an uncounted month is not available either; a counted month is.
 assert.equal(build(facts({lines:noCount}),win('year','2026-01-01','2026-12-31','2026-01-31')).profit.ytd.gross,null);
 assert.equal(build(facts({lines:january()}),w).profit.now.gross,1400);
 // A service business with no stock keeps its profit.
 assert.equal(build(facts({lines:noCount,noStock:true,sells:[]}),w).profit.now.gross!==null,true);
});
test('a filed return that differs from the ledger is shown to the cent and makes the report Provisional',()=>{
 const lines=[line('2026-01-31','Sales','21020',-12800),line('2026-01-31','Purchases','10160',1600),line('2026-01-31','Payroll','21600',-1200),line('2026-01-31','Payroll','21601',-500)];
 const vat={case_id:'v1',kind:'VAT',starts_on:'2026-01-01',ends_on:'2026-01-31',amendment_no:0,status:'Filed',filed_on:'2026-02-18',result:{output:12800,eligible_input:4160.02,net:8639.98,payable:8639.98,carry_forward:0}};
 const paye={case_id:'p1',kind:'PAYE',starts_on:'2026-01-01',ends_on:'2026-01-31',amendment_no:0,status:'Filed',filed_on:'2026-02-09',result:{payable:1300,due:1300}};
 const m=build(facts({lines,cases:[vat,paye]}),win('month','2026-01-01','2026-01-31'));
 assert.equal(m.vat[0].variance,-2560.02);assert.equal(m.vat[0].ledger_net,11200);
 assert.equal(m.provisional,true);assert.match(m.provisional_reasons.join(' '),/VAT Jan 2026: filed return 8,639.98, ledger 11,200.00, difference -2,560.02/);
 assert.match(layout(m).notes.join(' '),/Filed returns differ from the ledger/);
 assert.ok(m.payroll.flat().some(r=>r.label==='SHIF'),'SHIF is labelled SHIF');assert.equal(m.payroll.flat().find(r=>r.label==='PAYE').variance,100);assert.match(m.provisional_reasons.join(' '),/PAYE Jan 2026: filed return 1,300.00, posted 1,200.00, difference 100.00/);
 const same=build(facts({lines:[line('2026-01-31','Sales','21020',-12800),line('2026-01-31','Purchases','10160',4160.02),line('2026-01-31','Stock','10190',0)],cases:[vat]}),win('month','2026-01-01','2026-01-31'));
 assert.equal(same.vat[0].variance,0);assert.doesNotMatch(same.provisional_reasons.join(' '),/differ/);
});
