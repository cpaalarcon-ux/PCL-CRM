// The general ledger from KRA's iTax: reading the old Excel file, what each entry means, the accounts, and the page. The file is made up; no real client is in it.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {ledgerSheets} from '../supabase/functions/staff-workspace-v12/kra-ledger-reader.mjs';import * as R from '../supabase/functions/staff-workspace-v12/kra-ledger-rules.mjs';
import {bankPlans} from '../supabase/functions/staff-workspace-v12/month-journal-rules.mjs';import {requestTooLarge} from '../supabase/functions/staff-workspace-v12/request-size.mjs';
import {kraLedgerHtml,matchLines,createKraLedgerUI} from '../staff-kra-ledger.mjs';
const root=path.resolve(import.meta.dirname,'..'),bytes=new Uint8Array(fs.readFileSync(root+'/tests/fixtures/kra_ledger_fictional.xls')),Y={starts_on:'2026-01-01',ends_on:'2026-12-31'};
const ledger=R.parseKraLedger(await ledgerSheets(bytes,'ledger.xls')),pay=ref=>ledger.lines.filter(l=>l.class==='payment'&&l.txn_date>='2026'&&l.reference.endsWith(ref));
test('the old Excel file is read in full, with its long list of texts and its letters outside plain English',()=>{
 assert.deepEqual([ledger.pin,ledger.problems,ledger.lines.length,ledger.to],['P000000001T',[],323,'2026-08-08']);
 assert.equal(ledger.lines.filter(l=>l.period_start==='2023-11-01').length,300);assert.ok(ledger.lines.every((l,i)=>l.source_row===i+6));
 assert.equal(ledger.lines[299].particulars,'FICTIONAL BANK LIMITED branch 299');assert.match(ledger.lines.find(l=>l.class==='credit').particulars,/ \u2013 Fictional customer$/);assert.equal(new Set(ledger.lines.map(l=>l.line_key)).size,323);
});
test('a damaged, foreign or wrong file ends in a message',async()=>{
 for(const n of [600,5000,20000])await assert.rejects(async()=>{const r=R.parseKraLedger(await ledgerSheets(bytes.slice(0,n),'x.xls'));if(r.problems.length)throw Error(r.problems[0]);},/could not be read|not an Excel|not the KRA general ledger|no entries|check its tax/);
 const loop=bytes.slice();new DataView(loop.buffer).setUint32(48,0,true);await assert.rejects(async()=>{const r=R.parseKraLedger(await ledgerSheets(loop,'x.xls'));if(r.problems.length)throw Error('not the KRA');});
 await assert.rejects(()=>ledgerSheets(new TextEncoder().encode('<html><body>Sign in to iTax</body></html>'),'x.xls'),/web page/);await assert.rejects(()=>ledgerSheets(new Uint8Array(40),'x.pdf'),/as KRA gave it/);
 assert.match(R.parseKraLedger([{name:'S',rows:[['a','b'],['1','2']]}]).problems[0],/not the KRA general ledger/);
 assert.ok(!requestTooLarge(400000,'kra_ledger_upload')&&requestTooLarge(400000,'kra_ledger_draft'),'only the upload may be large');
});
test('payments, credits and entries that only move money are told apart',()=>{
 const of=c=>ledger.lines.filter(l=>l.class===c&&l.txn_date>='2026').length;
 assert.deepEqual([of('payment'),of('credit'),of('carry'),of('transfer'),of('interest'),of('penalty')],[10,1,2,2,1,1]);
 assert.equal(pay('015')[0].credit,700,'an advance with no debit beside it is money paid');assert.equal(pay('016').length,0,'an advance that KRA moved is not a payment');
 assert.deepEqual(['002','017','011','013','014','015'].map(r=>R.settles(pay(r)[0],Y)),['21020','21030','21600','10140','21605','21605']);
 assert.equal(R.settles({...pay('013')[0]},{starts_on:'2027-01-01',ends_on:'2027-12-31'}),'21605','an instalment of an earlier year pays the tax already owed');
 assert.deepEqual([R.creditType(ledger.lines.find(l=>l.class==='credit')),R.creditType(pay('013')[0]),R.creditType(pay('002')[0])],['WHT_VAT','INSTALMENT_TAX',null]);
 assert.equal(R.headOf('Income Tax - Rent Income (MRI)'),'mri');assert.equal(R.headOf('Excise Duty'),'other');assert.equal(R.periodOf('FEB 2024').end,'2024-02-29');assert.equal(R.periodOf('ABC 2024'),null);
 const feb=R.periodSummary(ledger.lines).find(s=>s.head==='vat'&&s.period_start==='2026-02-01');assert.deepEqual([feb.due,feb.credits,feb.charges,feb.moved,feb.paid,feb.balance],[8000,500,400,0,7900,0]);
});
test('the journal has both sides for every payment, with penalty and interest on their own accounts',()=>{
 const parts=R.suggestParts(ledger.lines);assert.deepEqual([...parts.values()],[{penalty:0,interest:400}],'shillings rounded up by KRA are not interest');
 const items=[...pay('002'),...pay('007')].map(line=>({line:{...line,line_id:line.reference},paid_from:'10020',...parts.get(line.line_key)})),g=R.groupPayments(items);
 assert.deepEqual(g.map(x=>[x.month,x.items.length,x.date]),[['2026-02',1,'2026-02-20'],['2026-03',1,'2026-03-28']]);
 const j=R.paymentLines(g[1].items,Y);assert.deepEqual(j.lines.map(l=>[l.line_no,l.account_code,l.debit,l.credit]),[[1,'21020',7500,0],[2,'21619',400,0],[3,'10020',0,7900]]);assert.equal(j.total,7900);
 assert.match(R.paymentLines([{...items[0],penalty:20000}],Y).problem,/cannot be more/);assert.match(R.paymentLines([{line:{...items[0].line,head:'other'},paid_from:'10020'}],Y).problem,/no account in Nexus/);
});
test('the bank journal waits for a line that looks like a payment already in a KRA journal',()=>{
 const rows=[{row_id:'r1',bank_account_id:'b',account_code:'21020',source_row:1,normalized:{date:'2026-02-21',debit:10001,credit:0}}],banks=[{bank_account_id:'b',gl_code:'10020',bank_name:'Fictional'}],plan=kra=>bankPlans({rows,banks,month:'2026-02',kra}).find(x=>x.bank_account_id==='b');
 assert.equal(plan([]).state,'Ready');const p=plan([{bank_row_id:'r1',paid_on:'2026-02-21',reference:'KRAPAY-2026-02-10020'}]);assert.equal(p.state,'Blocked');assert.match(p.problems[0],/looks like a tax payment that is already in a KRA payment journal/);
});
const line=(o={})=>({line_id:'l1',date:'2026-02-20',head:'vat',label:'VAT',period_start:'2026-01-01',period_end:'2026-01-31',amount:10001,reference:'REF<1>',account:'21020',penalty:0,interest:0,suspects:[],state:'To enter',journal:null,bank:null,recorded:null,...o});
const view=(payments,o={})=>({client:{},financial_year:Y,ledger:{open:true,allowed:true,project_id:'p',period_id:'y'},uploads:[{upload_id:'u',file_name:'a.xls',covers_from:'2026-01-01',covers_to:'2026-08-08',uploaded_at:'2026-09-01',uploaded_by_name:'Fictional'}],payments,credits:[],charges:[],summary:[],payroll:[],accounts:[{code:'10020',name:'Bank'}],linkable:0,by_head:[],totals:{paid:10001,open:1,look:0},...o});
test('the page asks for the account only, and compares a bank line when there is one',()=>{
 const h=kraLedgerHtml(view([line()]),{canEnter:true});assert.match(h,/data-kra="draft"/);assert.match(h,/a bank line or a bank reference is not needed/);assert.match(h,/A different Manager or Partner approves/);assert.match(h,/REF&lt;1&gt;/);assert.doesNotMatch(h,/REF<1>/);
 assert.doesNotMatch(kraLedgerHtml(view([line()]),{canEnter:false}),/data-kra="draft"|data-kra-upload|type="checkbox"/);assert.match(kraLedgerHtml(view([line()],{ledger:null}),{canEnter:true}),/no financial year in the ledger/);
 const s={bank_row_id:'b1',paid_on:'2026-02-21',amount:3000,description:'KRA'},three=['a','b','c'].map(i=>line({line_id:i,amount:1000,reference:'R',suspects:[s],state:'Looks like a bank line'}));
 assert.deepEqual(matchLines(view(three),'a','b1'),['a','b','c'],'one bank line for several entries of one payment');assert.deepEqual(matchLines(view([line({suspects:[{...s,amount:10001}]})]),'l1','b1'),['l1']);assert.match(kraLedgerHtml(view(three),{canEnter:true}),/data-kra="same"/);
 assert.match(kraLedgerHtml(view([line({state:'Draft journal',journal:{journal_id:'j',reference:'KRAPAY',status:'Draft',revision:'1',paid_from:'10020',can_change:true}})]),{canEnter:true}),/Send for approval/);
 // A browser drops a form inside a form, so the small forms in the rows would never be sent (found signed in on the test system, 30 December 2026).
 const done=line({state:'Already in the books',recorded:{record_id:'r1',reason:'Entered before',by:'A'}});
 for(const [open,list,sent] of [['not:l1:b1',[line({suspects:[s],state:'Looks like a bank line'})],'data-kra-answer="Not the same"'],['books:l1',[line()],'data-kra-answer="In the books"'],['back:r1',[done],'data-kra-withdraw="r1"']]){
  const html=kraLedgerHtml(view(list),{canEnter:true,open});assert.ok(html.includes(sent),open);let depth=0;for(const t of html.match(/<\/?form\b/g)){depth+=t==='<form'?1:-1;assert.ok(depth===0||depth===1,'no form inside a form: '+open);}
 }
 const calls=[],ui=createKraLedgerUI({request:async b=>{calls.push(b);return view([]);}});assert.match(ui.html('c',2026),/Loading/);ui.html('c',2026);assert.deepEqual(calls,[{action:'kra_ledger_read',client_id:'c',year:2026}],'one read for one client and year');
});
test('wiring: every action has a right, the twin files are the same, and the tab is reachable',()=>{
 const rd=f=>fs.readFileSync(path.join(root,f),'utf8'),fn='supabase/functions/staff-workspace-v12/',src=rd(fn+'kra-ledger-actions.ts'),actions=src.match(/const ACTIONS=\[([^\]]+)\]/)[1].match(/kra_ledger_\w+/g);assert.equal(actions.length,11);
 for(const f of ['staff-action-rights.mjs','staff-rights-catalog.mjs']){assert.equal(rd(f),rd(fn+f));}for(const a of actions)assert.ok(rd('staff-action-rights.mjs').includes(`'${a}'`),a);
 assert.match(rd(fn+'index.ts'),/kraLedgerAction\(tx,a,p/);assert.match(rd('staff-tax-area.mjs'),/itab==='KRA ledger'/);assert.doesNotMatch(src,/delete from|status='Posted'|set status='Submitted'/i,'this module never posts or deletes');
});
