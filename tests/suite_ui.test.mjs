// Optional DOM integration regression: PCL_TEST_MODULES must contain jsdom.
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {readFile} from 'node:fs/promises';
import {defaultStaffAreas} from '../staff-access-control.mjs';
const require=createRequire(import.meta.url),{JSDOM}=require(require.resolve('jsdom',{paths:[process.env.PCL_TEST_MODULES||process.cwd()]}));
const html=await readFile(new URL('../staff-pilot.html',import.meta.url),'utf8');
const dom=new JSDOM(html,{url:'https://backend-staging-foundation.pcl-crm.pages.dev/staff-pilot'});
for(const key of ['window','document','location','history','sessionStorage','localStorage','FormData','HTMLElement','AbortController'])globalThis[key]=dom.window[key];
dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
const sid='00000000-0000-4000-8000-000000000001',fid='00000000-0000-4000-8000-000000000002',cid='00000000-0000-4000-8000-000000000003',pid='00000000-0000-4000-8000-000000000004';
const suite=Object.fromEntries(['leads','tax_profiles','rates','staff_rates','budgets','invoices','payments','communications','contacts','compliance','owners','engagements','tax_cases','leave','attendance','credentials','reviews','tickets'].map(k=>[k,[]]));
const me={staff_id:sid,full_name:'Fictional Partner',category_code:'PARTNER',login_id:'qa.partner',allowed_areas:defaultStaffAreas('PARTNER')};
const data={me,firms:[{firm_id:fid,firm_code:'QA',legal_name:'Fictional QA firm'}],staff:[me],staff_firms:[{staff_id:sid,firm_id:fid}],clients:[{client_id:cid,company_name:'Fictional Client',kra_pin:null,missing_fields:['KRA PIN']}],client_firms:[{client_id:cid,firm_id:fid}],projects:[{project_id:pid,client_id:cid,handling_firm_id:fid,project_name:'Fictional Tax Project',service_code:'TAX-COMP',status:'Draft',revision:1}],assignments:[],candidates:[{...me,firm_id:fid}],tasks:[],documents:[],services:[{service_code:'TAX-COMP',service_name:'Tax compilation'}],sectors:[],schedules:[],timesheets:[],notifications:[],task_events:[],workbook_batches:[],suite};
suite.communications.push({communication_id:'00000000-0000-4000-8000-000000000010',opaque_reference:'00000000-0000-4000-8000-000000000011',reference:'COM/QA/2026/1',firm_id:fid,client_id:cid,subject:'Fictional letter',purpose:'QA',channel:'Letter',details:'No client data',communication_date:'2026-10-24',status:'Open',signatory_id:sid});
let failLetterSave=false;const calls=[];globalThis.fetch=async(url,opts)=>{const p=JSON.parse(opts.body);calls.push(p);
 if(p.action==='lead_promotion_preview'){
  const checks=[{label:'Client profile linked',ok:false}];
  if(suite.leads.find(lead=>lead.lead_id===p.lead_id)?.public_source_url)checks.push({
   label:'BRS identity verified against an official search',ok:false,pending:'Record an official BRS search reference.',
  });
  return {ok:true,json:async()=>({rows:[{key:'scope',label:'Service and scope',value:'Monthly VAT support'}],projects:[],checks})};
 }
 if(p.action==='lead_documents_read')return {ok:true,json:async()=>({lead_id:p.lead_id,types:['CR12','KRA PIN certificate','Other'],documents:[
  {lead_document_id:'00000000-0000-4000-8000-000000000020',document_type:'CR12',description:'',file_name:'cr12.pdf',file_size_bytes:2048,mime_type:'application/pdf',uploaded_at:'2026-12-10T08:00:00Z',uploaded_by_name:'Fictional Partner',copies:0}]})};
 if(p.action==='lead_archive'){
  const lead=suite.leads.find(x=>x.lead_id===p.lead_id);
  lead.archived_at='2026-12-09T15:27:00Z';
  return {ok:true,json:async()=>({lead_id:p.lead_id,archived_at:lead.archived_at})};
 }
 if(p.action==='communication_save'){
  if(p.communication_id){const existing=suite.communications.find(c=>c.communication_id===p.communication_id);Object.assign(existing,p,{revision:existing.revision+1});return {ok:true,json:async()=>({ok:true})};}
  if(failLetterSave)return {ok:false,status:400,json:async()=>({error:'Test validation failed'})};
  const record={...p,communication_id:crypto.randomUUID(),opaque_reference:crypto.randomUUID(),reference:'COM/QA/2026/2',revision:1};suite.communications.push(record);return {ok:true,json:async()=>({communication_id:record.communication_id,reference:record.reference})};
 }
 if(p.action==='communication_qr'){
  const row=suite.communications.find(c=>c.communication_id===p.communication_id);
  assert.ok(row,'build the QR for an existing letter');
  return {ok:true,json:async()=>({communication_id:row.communication_id,opaque_reference:row.opaque_reference,reference:row.reference})};
 }
 if(p.action==='communication_resolve'){
  const communication=suite.communications.find(c=>c.opaque_reference===p.opaque_reference);
  assert.ok(communication,'resolve an existing saved communication');
  return {ok:true,json:async()=>({communication})};
 }
 if(p.action==='workspace_record'&&p.kind==='invoice'){
  const record=suite.invoices.find(i=>i.invoice_id===p.record_id);
  assert.ok(record,'invoice detail requests an existing fixture');
  return {ok:true,json:async()=>({kind:p.kind,record,staff_id:sid,category_code:me.category_code,
   allowed_areas:me.allowed_areas,restricted_rights:[],firm_ids:data.firms.map(f=>f.firm_id)})};
 }
 if(p.action==='workspace')await new Promise(r=>setTimeout(r,10));
 if(p.action==='tax_calendar_read')return {ok:true,json:async()=>({month:p.month,rows:[],codes:[],totals:{due:0},page:p.page,page_size:25,total_clients:0,has_more:false,query:p.query})};
 if(p.action==='calendar_read')return {ok:true,json:async()=>({month:'2026-12',today:'2026-12-11',count:3,overdue:0,days:[{date:'2026-12-20',items:[{date:'2026-12-20',kind:'kra',label:'KRA due',title:'VAT 2026-11-01 to 2026-11-30',client:'Fictional Client',status:'Confirmed on iTax',overdue:false},{date:'2026-12-20',kind:'task',label:'Task',title:'Fictional task not about tax',client:'Fictional Client',status:'Open',overdue:false}]}]})};
const result=p.action==='login'?{access_token:'qa',refresh_token:'refresh',expires_at:Date.now()/1000+3600,session_id:'qa',idle_timeout_seconds:1800}:p.action==='workspace'?data:p.action==='statement'?{opening:0,closing:0,rows:[],currency:'KES'}:{ok:true};return {ok:true,json:async()=>result};};
const pause=()=>new Promise(r=>setTimeout(r,40));const click=async s=>{
 const b=document.querySelector(s);assert.ok(b,'Missing control '+s);b.click();await pause();
 const switchArea=document.querySelector('dialog.leave-dialog[open] [data-leave="switch"]');
 if(switchArea){switchArea.click();await pause();}
};
await import('../staff-pilot.mjs');
test('connected navigation, activation controls, tax bands and invoice form are usable',async t=>{t.after(()=>dom.window.close());
 document.querySelector('#loginForm [name=login_id]').value='qa.partner';document.querySelector('#loginForm [name=password]').value='testing';document.querySelector('#loginForm').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await pause();
 assert.equal(document.querySelector('#workspace').hidden,false);
 for(const page of ['leads','clients','projects','tax','time','documents','communications','finance','staff','firms']){await click(`[data-view="${page}"]`);assert.ok(document.querySelector('#content').textContent.trim(),page);}
 // Navigation step 2: Tax & Returns is its own page with the tax periods, KRA notices and this month's KRA dates (not tasks).
 await click('[data-view="tax"]');{const c=document.querySelector('#content');assert.match(c.querySelector('h1').textContent,/Tax & Returns/);
  assert.deepEqual([...c.querySelectorAll('#taxAreaCard .pcl-tab')].map(b=>b.textContent),['Calendar','Client tax area','Filing packs','KRA notices','Alerts','VAT reconciliation'],'one row of tabs');
  assert.ok(c.querySelector('#taxPeriodsCard [data-suite="tax-new"]')||c.querySelector('[data-suite="tax-new"]'),'a new tax period can be started');assert.equal(c.querySelector('#taxKraPane').hidden,true,'one tab is open at a time');
  assert.ok(calls.some(x=>x.action==='calendar_read'));assert.match(c.querySelector('#taxDueMonth').textContent,/VAT 2026-11-01 to 2026-11-30/);assert.doesNotMatch(c.querySelector('#taxDueMonth').textContent,/Fictional task not about tax/);
  assert.equal(document.querySelector('#sideNav [data-view="tax"]').getAttribute('aria-current'),'page');assert.ok(document.querySelector('#sideNav [data-suite="kra-open"]'),'KRA notices is the sub-link under Tax & Returns');}
 await click('[data-view="projects"]');assert.equal(document.querySelector('#taxWorkFold'),null,'no tax fold left on Projects & Tasks');
 suite.leads.push({lead_id:crypto.randomUUID(),company_name:'Fictional opportunity',firm_id:fid,service_code:'TAX-COMP',stage:'New Lead',temperature:'Cold',lead_source:'Tender',revision:1});
 await click('[data-view="leads"]');await click('a.front-link[href$="tab=Inbox"]');await click('[data-lead="new"]');assert.ok(document.querySelector('[name=temperature]'));assert.equal(document.querySelector('[name=firm_id]').required,true);document.querySelector('#editor').close();
 await click('[data-lead="public"]');assert.equal(document.querySelector('[name=public_source_url]').required,true);assert.ok(document.querySelector('[name=public_source_seen_on]'));document.querySelector('#editor').close();
 await click('[data-lead="convert"]');assert.match(document.querySelector('#editorTitle').textContent,/Promotion preview/);assert.match(document.querySelector('#editorBody').textContent,/Monthly VAT support/);assert.equal(calls.some(p=>p.action==='lead_convert'),false);document.querySelector('#editor').close();
 const publicLead={...suite.leads[0],lead_id:crypto.randomUUID(),public_source_url:'https://example.org/source',
  public_source_reference:'Public source 42',intake:{court_review:{reference:'Case 42',reported_by:crypto.randomUUID()}}};
 suite.leads.push(publicLead);
 await click('[data-lead="filter"][data-id="Inbox"]');
 const publicButton=action=>`[data-lead="${action}"][data-id="${publicLead.lead_id}"]`;
 await click(publicButton('convert'));
 assert.match(document.querySelector('#editorBody').textContent,/Record an official BRS search reference/);
 assert.equal(document.querySelector('#editorBody form'),null);
 document.querySelector('#editor').close();
 await click(publicButton('edit'));
 for(const name of ['brs_reference','confirm_brs','court_reference','court_review_reference','clear_court']){
  assert.ok(document.querySelector(`#editorBody [name="${name}"]`),name);
 }
 document.querySelector('#editor').close();
 await click(publicButton('docs'));
 assert.match(document.querySelector('#editorTitle').textContent,/Lead documents/);
 assert.match(document.querySelector('#editorBody').textContent,/cr12\.pdf/);
 assert.match(document.querySelector('#editorBody').textContent,/copied to the client’s Permanent File/);
 assert.ok(document.querySelector('#editorBody [name="document_type"]'));
 assert.equal(document.querySelector('#editorBody [name="file"]').getAttribute('accept'),'.pdf,.png,.jpg,.jpeg');
 assert.ok(document.querySelector('#editorBody [data-lead-doc-remove]'));
 document.querySelector('#editor').close();
 const linkedLead={...suite.leads[0],lead_id:crypto.randomUUID(),company_name:'Fictional linked lead',stage:'Converted',client_id:cid};
 suite.leads.push(linkedLead);
 await click('[data-front-back]');await click('a.front-link[href$="tab=Converted"]');
 await click('[data-lead="archive"]');
 assert.match(document.querySelector('#editorTitle').textContent,/Archive linked lead/);
 assert.equal(calls.some(x=>x.action==='lead_archive'),false);
 await click('#editorSave');
 assert.ok(calls.some(x=>x.action==='lead_archive'&&x.lead_id===linkedLead.lead_id));
 assert.match(document.querySelector('#content [data-lead="filter"][aria-pressed="true"]').textContent,/Archived \(1\)/);
 assert.ok(document.querySelector(`[data-lead="convert"][data-id="${linkedLead.lead_id}"]`));
 assert.equal(document.querySelector('[data-lead="archive"]'),null);
 await click('[data-front-back]');await click('a.front-link[href$="tab=All"]');
 assert.equal(document.querySelector(`[data-lead="convert"][data-id="${linkedLead.lead_id}"]`),null);
 await click('[data-view="firms"]');
 assert.equal(document.querySelector('[data-suite="rate-new"]'),null,'the first group leaves the accounting controls unloaded');
 await click('[data-suite="settings-tab"][data-id="accounting"]');await click('[data-suite="settings-item"][data-id="taxRatesCard"]');assert.match(location.hash,/tab=accounting/);
 await click('[data-suite="rate-new"]');const f=document.querySelector('#editForm');f.elements.tax_type.value='PAYE';f.elements.tax_type.dispatchEvent(new dom.window.Event('change'));await click('[data-suite="add-band"]');assert.equal(document.querySelectorAll('[data-band-row]').length,2);await click('[data-suite="remove-band"]');assert.equal(document.querySelectorAll('[data-band-row]').length,1);document.querySelector('#editor').close();
 await click('[data-view="finance"]');await click('[data-suite="invoice-new"]');const inv=document.querySelector('#editForm');inv.elements.project_id.value=pid;inv.elements.description.value='QA invoice';inv.querySelector('[data-line=description]').value='QA fee';inv.querySelector('[data-line=unit_price]').value='100';inv.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await pause();assert.ok(calls.some(p=>p.action==='invoice_save'&&p.project_id===pid&&p.lines[0].unit_price==='100'&&p.lines[0].line_type==='Fee'&&p.lines[0].vat_rate===undefined&&p.lines[0].includes_vat===undefined&&p.confirm_not_duplicate===false));
 {const invId=crypto.randomUUID();suite.invoices.push({invoice_id:invId,firm_id:fid,client_id:cid,project_id:pid,invoice_number:'INV/QA/00001',status:'Posted',invoice_date:'2026-11-01',due_date:'2026-11-15',service_from:'2026-11-01',service_to:'2026-11-30',service_months:1,brought_forward:500,paid_amount:0,total_amount:4000,net_amount:3448.28,vat_amount:551.72,lines:[{description:'Fee',quantity:1,unit_price:4000,vat_rate:16,includes_vat:true,net:3448.28,vat:551.72,total:4000}]});await click('[data-view="finance"]');await click('a.front-link[href$="tab=Invoices"]');await click(`[data-suite="invoice-view"][data-id="${invId}"]`);assert.match(document.querySelector('#editorBody').textContent,/Service period: 1 Nov 2026 to 30 Nov 2026 · 1 month/);assert.match(document.querySelector('#editorBody').textContent,/Previous balance recorded at posting Ksh\s*500\.00 \(historical snapshot\)/);assert.match(document.querySelector('#editorBody').textContent,/Invoice balanceKsh\s*4,000\.00/);assert.doesNotMatch(document.querySelector('#editorBody').textContent,/Total due Ksh\s*4,500\.00/,'the posting snapshot is not presented as the currently payable total');globalThis.URL.createObjectURL=()=>'blob:x';globalThis.URL.revokeObjectURL=()=>{};await click(`[data-suite="invoice-pdf"][data-id="${invId}"]`);assert.ok(calls.some(c=>c.action==='invoice_pdf'&&c.invoice_id===invId));for(const a of ['invoice-print','invoice-email','invoice-whatsapp'])assert.ok(document.querySelector(`#editorBody [data-suite="${a}"][data-id="${invId}"]`),'detail view offers '+a);await click(`[data-suite="invoice-whatsapp"][data-id="${invId}"]`);assert.match(document.querySelector('#editorTitle').textContent,/Send invoice INV\/QA\/00001 by WhatsApp/);assert.match(document.querySelector('#editForm').elements.message.value,/invoice INV\/QA\/00001/);document.querySelector('#editor').close();assert.ok(document.querySelector('.finance-kpis'),'summary figures above the lists');assert.ok(document.querySelector('[data-suite="finance-tab"][data-id="Credit notes"]'),'credit notes have their own tab');assert.ok(calls.some(c=>c.action==='prior_billing_list'),'previous-system billing is read for the lists');}
 await click('[data-suite="invoice-new"]');{const f2=document.querySelector('#editForm');assert.ok(f2.elements.service_from&&f2.elements.service_to&&f2.querySelector('[data-line=line_type]'),'period and line-type fields are on the form');assert.equal(f2.querySelector('[data-line=vat_rate]'),null,'no VAT dropdown or input');assert.equal(f2.querySelector('[data-line=includes_vat]'),null);assert.match(f2.querySelector('[data-vat-readout]').textContent,/VAT Rate: 16% \(Standard\)/);f2.querySelector('[data-line=unit_price]').value='1000';f2.querySelector('[data-line=unit_price]').dispatchEvent(new dom.window.Event('input',{bubbles:true}));assert.match(f2.querySelector('[data-vat-readout]').textContent,/160\.00/,'VAT shows live as the amount is typed');f2.querySelector('[data-line=line_type]').value='Disbursement';f2.querySelector('[data-line=line_type]').dispatchEvent(new dom.window.Event('change',{bubbles:true}));assert.match(f2.querySelector('[data-vat-readout]').textContent,/not VATable/);assert.match(document.querySelector('#invoiceTotals').textContent,/1,000\.00/);f2.querySelector('[data-line=line_type]').value='Fee';f2.querySelector('[data-line=unit_price]').value='';;f2.elements.project_id.value=pid;f2.elements.project_id.dispatchEvent(new dom.window.Event('change'));f2.elements.service_from.value='2026-11-01';f2.elements.service_to.value='2026-11-30';f2.elements.service_from.dispatchEvent(new dom.window.Event('change'));f2.elements.service_to.dispatchEvent(new dom.window.Event('change'));assert.equal(f2.elements.description.value,'Tax compilation 1 Month 1 Nov 2026 to 30 Nov 2026');assert.equal(f2.querySelector('[data-line=description]').value,'Tax compilation 1 Month 1 Nov 2026 to 30 Nov 2026');assert.match(document.querySelector('#invoiceClient').textContent,/Fictional Client/);document.querySelector('#editor').close();}
 await click('[data-suite="finance-tab"][data-id="Recurring fees"]');assert.match(location.hash,/tab=Recurring\+fees/,'navigation step 6: the open tab is in the address');await click('[data-suite="fee-new"]');const fee=document.querySelector('#editForm');assert.equal(fee.elements.project_id.required,true);assert.equal(fee.elements.frequency.required,true);assert.equal(fee.elements.vat_rate,undefined,'recurring fee has no VAT choice');assert.match(fee.textContent,/VAT Rate: 16% \(Standard\)/);assert.equal(fee.elements.frequency.value,'');assert.equal(fee.elements.description.value,'Tax compilation');document.querySelector('#editor').close();
 await click('[data-view="projects"]');await click('[data-wk-tab="projects"]');const sel=document.querySelector('select[name=project]');assert.ok(sel);sel.value=pid;sel.dispatchEvent(new dom.window.Event('change'));await pause();await click('[data-suite="engagement"]');assert.match(document.querySelector('#editorBody').textContent,/Activate project/);assert.match(document.querySelector('#editorBody').textContent,/Open client KYC/);assert.equal(document.querySelector('[name=eqr_reviewer_id]'),null);assert.equal(document.querySelector('[name=eqr_required]'),null);const actForm=document.querySelector('#editForm');actForm.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await pause();assert.ok(calls.some(p=>p.action==='engagement_save_activate'&&p.eqr_required===false));await click('[data-suite=engagement]');await click('[data-suite=engagement-upload]');assert.equal(document.querySelector('[name=client_id]').value,cid);assert.equal(document.querySelector('[name=project_id]').value,pid);assert.equal(document.querySelector('[name=category]').value,'Signed Engagement Letters');document.querySelector('#editor').close();
 await click('[data-v6=project-tab][data-tab="Schedule"]');await click('[data-v6=project][data-id]');assert.ok([...document.querySelector('[name=frequency]').options].some(o=>o.value==='Weekly + Monthly + Annually'));document.querySelector('#editor').close();
 await click('[data-view="tax"]');await click('[data-suite="tax-new"]');assert.ok(document.querySelector('#editForm [name=kind]'));document.querySelector('#editor').close();
 await click('[data-view="clients"]');await click('a.front-link[href$="tab=tools"]');await click('[data-suite="import-clients"]');assert.ok(document.querySelector('input[type=file]'));document.querySelector('#editor').close();
 await click('[data-view="time"]');await click('a.front-link[href$="tab=My%20HR"]');await click('[data-suite="leave-new"]');assert.match(document.querySelector('#editorBody').textContent,/Partner review/);document.querySelector('#editor').close();
 await click('[data-view="communications"]');await click('a.front-link[href$="tab=My%20Follow-ups"]');assert.ok(document.querySelector('#communicationFollowups'));await click('[data-front-back]');await click('a.front-link[href$="tab=Letters"]');await click('[data-suite="communication-qr"]');assert.ok(document.querySelector('.communication-qr svg'));assert.match(document.querySelector('#editorBody input[readonly]').value,/#communication=00000000-0000-4000-8000-000000000011$/);assert.ok(calls.some(p=>p.action==='communication_qr'));document.querySelector('#editor').close();await click('[data-suite="comms-tab"][data-id="Client Correspondence"]');await click('[data-suite="communication-new"]');assert.ok(document.querySelector('[name=meeting_link]'));document.querySelector('#editor').close();
 await click('[data-front-back]');await click('a.front-link[href$="tab=Staff%20Support"]');assert.equal(document.querySelector('[data-suite="letter-new"]'),null);await click('[data-front-back]');await click('a.front-link[href$="tab=Letters"]');
 await click('[data-suite="letter-new"]');assert.match(document.querySelector('#editorTitle').textContent,/Create letter/);
 const letter=document.querySelector('#editForm');assert.equal(letter.elements.channel.value,'Letter');assert.equal(document.querySelector('[name=meeting_link]'),null);assert.equal(letter.elements.firm_id.options.length,1);
 const cid2='00000000-0000-4000-8000-000000000021',fid2='00000000-0000-4000-8000-000000000022',contact1='00000000-0000-4000-8000-000000000023',contact2='00000000-0000-4000-8000-000000000024';
 data.firms.push({firm_id:fid2,firm_code:'OTHER',legal_name:'Other fictional firm'});data.clients.push({client_id:cid2,company_name:'Other fictional client',missing_fields:[]});data.client_firms.push({client_id:cid2,firm_id:fid2});data.projects.push({project_id:'00000000-0000-4000-8000-000000000025',client_id:cid2,handling_firm_id:fid2,project_name:'Other project'});
 suite.contacts.push({contact_id:contact1,client_id:cid,full_name:'Fictional Finance Director',job_title:'Finance Director',email_address:'fictional@example.invalid'},{contact_id:contact2,client_id:cid2,full_name:'Other contact'});
 letter.elements.client_id.value=cid;letter.elements.client_id.dispatchEvent(new dom.window.Event('change'));
 assert.equal(letter.elements.firm_id.value,fid);assert.equal([...letter.elements.firm_id.options].some(o=>o.value===fid2),false);assert.equal([...letter.elements.contact_id.options].some(o=>o.value===contact2),false);assert.equal([...letter.elements.project_id.options].filter(o=>o.value).length,1);
 letter.elements.project_id.value=pid;letter.elements.contact_id.value=contact1;letter.elements.subject.value='Tax compliance letter';letter.elements.purpose.value='Document request';letter.elements.details.value='Please provide the supporting schedules.';
 assert.match(letter.querySelector('button[type=submit]').textContent,/Save letter/);failLetterSave=true;letter.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await pause();assert.match(document.querySelector('#editorNotice').textContent,/validation failed/);assert.equal(document.querySelector('.communication-qr'),null);
 const first=calls.filter(p=>p.action==='communication_save').at(-1);failLetterSave=false;letter.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,100));
 const saved=calls.filter(p=>p.action==='communication_save').at(-1);assert.equal(saved.request_id,first.request_id,'Retry keeps one request identity');assert.equal(saved.channel,'Letter');assert.equal(saved.client_id,cid);assert.equal(saved.firm_id,fid);
 assert.ok(document.querySelector('#editor').open);assert.equal(document.querySelector('.print-report .communication-qr:not(.letter-details-qr)'),null,'the staff ERP-link QR is never printed on the letter');assert.ok(document.querySelector('.print-report .letter-details-qr svg'),'the letter carries its details QR');assert.doesNotMatch(document.querySelector('.print-report').innerHTML,/staff-pilot#communication/);assert.ok(document.querySelector('.qr-tools .communication-qr svg'));assert.match(document.querySelector('.print-report').textContent,/Fictional Finance Director/);assert.match(document.querySelector('.print-report').textContent,/COM\/QA\/2026\/2/);assert.match(document.querySelector('.print-report').textContent,/Document request/);assert.ok(document.querySelector('.qr-tools [data-suite="qr-download"]'));
 assert.ok(calls.some(p=>p.action==='communication_qr'&&p.communication_id===suite.communications.at(-1).communication_id));document.querySelector('#editor').close();
 const savedLetter=suite.communications.at(-1),reference=savedLetter.reference,opaque=savedLetter.opaque_reference;
 await click(`[data-suite="communication-edit"][data-id="${savedLetter.communication_id}"]`);assert.match(document.querySelector('#editorTitle').textContent,/Edit letter/);const edit=document.querySelector('#editForm');for(const key of ['client_id','firm_id','project_id'])assert.equal(edit.querySelector(`select[name="${key}"]`).disabled,true);edit.elements.details.value='Updated letter text.';edit.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,100));assert.match(document.querySelector('.print-report').textContent,/Updated letter text/);assert.equal(savedLetter.reference,reference);assert.equal(savedLetter.opaque_reference,opaque);document.querySelector('#editor').close();
 me.category_code='INTERN';await click('[data-view="home"]');await click('[data-view="communications"]');assert.equal(document.querySelector('[data-suite="letter-new"]'),null);assert.equal(document.querySelector('[data-suite="comms-tab"][data-id="Letters"]'),null);assert.ok(document.querySelector('[data-suite="ticket-new"]'));
 
});
