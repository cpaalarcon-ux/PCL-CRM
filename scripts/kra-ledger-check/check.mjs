// KRA ledger tab on shared staging, signed in: a made-up client and a made-up ledger. The Assistant works in the page; a different Manager approves.
// MODE=check only reads. MODE=run uploads the file, drafts the journals and posts one of them.
import fs from 'node:fs';
import {chromium} from 'playwright';
import {call,signIn,refuse,rec,results,S} from './lib.mjs';
const CID='74c83031-0d79-4c93-9a4c-ff6aceec9dbb',PID='d7a87f8d-e0d5-4fd7-88d0-362d67ce3b90',PERIOD='de405fba-a15f-4260-8f6c-7bf58ed0f0a9';
const PAGE=process.env.M_ORIGIN+'/staff-pilot',RUN=process.env.MODE==='run';fs.mkdirSync('pictures',{recursive:true});
await signIn(['ASSISTANT','SUPERVISOR','MANAGER']);
const read=(role='ASSISTANT')=>call(role,'kra_ledger_read',{client_id:CID,year:2026});
const step=async(name,f)=>{try{rec(name,true,String(await f()??''));}catch(e){rec(name,false,e.message.split('\n').slice(0,3).join(' '));throw e;}};
const browser=await chromium.launch(),errors=[];
const page=await (await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:2,acceptDownloads:true})).newPage();
page.on('pageerror',e=>errors.push(e.message));
const card=page.locator('[data-kra-ledger]'),shot=n=>page.screenshot({path:`pictures/${n}.png`,fullPage:true}),note=re=>card.locator('.page-alert[role="status"]').filter({hasText:re}).waitFor({timeout:90000});
try{
 await step('The Assistant reads the tab of the made-up client',async()=>{const x=await read();if(x.client.company_name!=='UAT Fictional Mlima Hardware One Month Limited')throw Error('another client');if(!x.ledger?.open)throw Error('year not open');return `${x.payments.length} payments, ${x.accounts.length} accounts`;});
 await step('Sign in and open the KRA ledger tab',async()=>{
  await page.goto(PAGE+'#view=home');await page.locator('#loginForm [name="login_id"]').fill(process.env.UAT_ASSISTANT_LOGIN);await page.locator('#loginForm [name="password"]').fill(process.env.UAT_ASSISTANT_PASSWORD);
  await page.locator('#loginForm button[type="submit"],#loginForm button:not([type])').first().click();await page.locator('#sideNav [data-open-workspace]').first().waitFor({timeout:60000});
  await page.goto(PAGE+'?uat_case=kra#'+new URLSearchParams({view:'tax',taxSection:'Client tax area',taxPane:'KRA ledger',taxClient:CID,taxYear:'2026'}));
  await card.locator('[data-kra-upload]').waitFor({timeout:90000});});
 await shot('1-before');
 if(RUN){
  if(!(await read()).uploads.length)await step('Upload the file in the page',async()=>{await card.locator('input[type=file]').setInputFiles('scripts/kra-ledger-check/ledger.xls');await card.locator('[data-kra-upload] button').click();await note(/The ledger is saved/);return card.locator('.page-alert').first().innerText();});
  await shot('2-uploaded');let x=await read();
  rec('All payments of 2026 are listed',x.payments.length===11&&x.totals.paid===137601,`${x.payments.length} payments, KES ${x.totals.paid}`);
  const nov=()=>x.payments.find(p=>p.amount===58000);
  if(!nov().journal)rec('A payment of the same amount as a posted bank line is held',nov().state==='Looks like a bank line'||nov().state==='To enter',`${nov().state}, ${nov().suspects.length} bank line(s)`);
  if(!nov().journal)await refuse('It cannot be entered before someone answers','ASSISTANT','kra_ledger_draft',{client_id:CID,year:2026,payments:[{line_id:nov().line_id,paid_from:'10020',penalty:0,interest:0}]},/same payment|bank line/i);
  await refuse('The same file is refused a second time','ASSISTANT','kra_ledger_upload',{client_id:CID,file_name:'ledger.xls',content_base64:fs.readFileSync('scripts/kra-ledger-check/ledger.xls').toString('base64')},/already uploaded/);
  if(nov().suspects.length&&!nov().journal)await step('Say in the page that it is another payment',async()=>{await card.getByRole('button',{name:'Another payment'}).first().click();await card.locator('[data-kra-answer] [name=reason]').fill('The bank line pays rent, not tax');await card.locator('[data-kra-answer] button[type=submit]').click();await note(/Saved/);});
  // The payment with a penalty or interest needs accounts that are still Draft in the catalogue, so its suggestion is left for a person.
  const feb=()=>x.payments.find(p=>p.journal?.reference==='KRAPAY-2026-02-10020')?.journal;
  if(!feb())await step('Draft the payment journals in the page',async()=>{await card.locator('[data-kra-from]').selectOption('10020');
   for(const b of await card.locator('input[name=pay]').all()){const row=page.locator('tr',{has:b}),filled=await row.locator('input.kra-part').evaluateAll(l=>l.some(i=>Number(i.value)>0));if(filled)await b.uncheck();}
   await card.locator('[data-kra=draft]').click();await note(/draft journal/);return card.locator('.page-alert').first().innerText();});
  await shot('3-drafted');
  x=await read();if(feb()?.status==='Draft')await step('Send one journal for approval in the page',async()=>{await card.locator('.card',{hasText:'KRAPAY-2026-02-10020'}).locator('[data-kra=submit]').click();await note(/Sent/);});
  x=await read();const j=x.payments.find(p=>p.journal?.reference==='KRAPAY-2026-02-10020').journal;
  await refuse('The person who prepared it cannot approve it','ASSISTANT','ledger_journal_review',{project_id:PID,period_id:PERIOD,journal_id:j.journal_id,status:'Posted',review_note:'Fictional own approval',revision:j.revision},/Manager|Partner|authorised|permission/i);
  await refuse('A Manager cannot post an Assistant entry nobody checked','MANAGER','ledger_journal_review',{project_id:PID,period_id:PERIOD,journal_id:j.journal_id,status:'Posted',review_note:'Compared with the fictional KRA ledger',revision:j.revision},/must check it/);
  await step('A Supervisor checks it',async()=>{await call('SUPERVISOR','ledger_journal_check',{project_id:PID,period_id:PERIOD,journal_id:j.journal_id,outcome:'Checked',check_note:'Compared with the fictional KRA ledger',revision:j.revision});});
  await step('A different Manager approves it',async()=>{const v=(await read()).payments.find(p=>p.journal?.journal_id===j.journal_id).journal.revision,l=await call('MANAGER','ledger_journal_review',{project_id:PID,period_id:PERIOD,journal_id:j.journal_id,status:'Posted',review_note:'Compared with the fictional KRA ledger',revision:v});return l.ok??'';});
  x=await read();rec('Its payments show as posted',x.payments.filter(p=>p.journal?.journal_id===j.journal_id).every(p=>p.state==='Posted'));
  await step('Add the withheld VAT credit in the page',async()=>{await page.reload();await card.locator('[data-kra-credits] button[type=submit]').click({timeout:90000});await note(/in the register/);});
  rec('The credit waits for a second person',(await read()).credits.find(c=>c.type==='WHT_VAT').status==='PENDING');
  await step('The kept file downloads',async()=>{const [d]=await Promise.all([page.waitForEvent('download',{timeout:60000}),card.locator('[data-kra=original]').click()]);const same=fs.readFileSync(await d.path()).equals(fs.readFileSync('scripts/kra-ledger-check/ledger.xls'));if(!same)throw Error('not the same file');});
  await shot('4-end');await page.setViewportSize({width:390,height:844});await shot('5-phone');rec('No sideways scrolling on a phone',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
}catch(e){console.log('STOP',e.message.split('\n')[0]);await shot('stopped').catch(()=>{});console.log('Page says:',(await card.innerText().catch(()=>'')).slice(0,400));}
rec('The page raised no script errors',!errors.length,errors.slice(0,3).join(' | '));
await browser.close();process.exitCode=results.some(r=>!r.ok)?1:0;
