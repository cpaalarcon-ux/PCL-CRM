// Read-only page check on shared staging: an Intern opens Documents from Home several times, and a Supervisor opens a project by its link.
import {chromium} from 'playwright';
const PAGE='https://uat-staging-candidate.pcl-crm.pages.dev/staff-pilot';
const browser=await chromium.launch();let bad=0;
const session=async role=>{const page=await (await browser.newContext()).newPage();await page.goto(PAGE+'#view=home');
 await page.locator('#loginForm [name="login_id"]').fill(process.env[`UAT_${role}_LOGIN`]);await page.locator('#loginForm [name="password"]').fill(process.env[`UAT_${role}_PASSWORD`]);await page.locator('#loginForm button[type="submit"],#loginForm button:not([type])').first().click();
 await page.locator('#sideNav [data-open-workspace]').first().waitFor({timeout:60000});return page;};
const seen=[],go=async(name,f)=>{const t=performance.now();try{await f();console.log(`PASS ${name} ${Math.round(performance.now()-t)}ms`);}catch(e){bad++;console.log(`FAIL ${name} | ${e.message.split('\n')[0]} | recent ${seen.slice(-8).join(', ')}`);}};
const watch=p=>{p.on('request',r=>{if(r.url().includes('/functions/v1/')&&r.method()==='POST'){try{seen.push('> '+r.postDataJSON()?.action);}catch{}}});p.on('requestfailed',r=>seen.push('failed '+new URL(r.url()).pathname+' '+r.failure()?.errorText));p.on('pageerror',()=>seen.push('page error'));};
const intern=await session('INTERN');watch(intern);
for(let i=1;i<=6;i++)await go(`Intern opens Documents from Home, try ${i}`,async()=>{await intern.goto(PAGE+'?uat_case=docs-'+i+'#view=home');await intern.locator('#sideNav [data-open-workspace][href="#view=documents"]').click({timeout:45000});await intern.locator('nav[aria-label="Document pages"]').waitFor({timeout:45000});});
const sup=await session('SUPERVISOR');watch(sup);
await go('Supervisor opens a project by its direct link',async()=>{await sup.goto(PAGE+'?uat_case=project#project='+process.env.UAT_PROJECT_ID);await sup.locator('.project-page .pcl-tabs').waitFor({timeout:45000});});
await browser.close();process.exitCode=bad?1:0;
