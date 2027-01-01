// Links and projects open the right client and year: the last record clicked wins, and a 2026 project opens 2026 records after the year has changed.
import test from 'node:test';import assert from 'node:assert/strict';
import {createLatestClick,keepLinkClick} from '../staff-latest-click.mjs';
import {projectLedgerPeriod} from '../staff-project-register.mjs';
import {scheduledYear} from '../supabase/functions/staff-workspace-v12/project-register-rules.mjs';
import {createTaxAreaUI} from '../staff-tax-area.mjs';

test('the last record clicked opens, whatever was still opening',async()=>{
 let busy=false,going='';const moves=[],clicks=createLatestClick({busy:()=>busy,going:()=>going,move:async(hash,options)=>{moves.push([hash,options]);return true;}});
 assert.equal(await clicks.go('#client=a'),true);
 busy=true;going='#client=a';
 assert.equal(await clicks.go('#client=b'),false);await clicks.go('#client=c',{tab:'Work'});
 busy=false;await clicks.finished();
 assert.deepEqual(moves,[['#client=a',undefined],['#client=c',{tab:'Work'}]],'the middle click is skipped and the last one opens');
 busy=true;await clicks.go('#client=b');await clicks.go('#client=a');busy=false;
 assert.equal(clicks.finished(),null,'clicking again on the record already opening cancels the other click');
 busy=true;await clicks.go('#client=b');busy=false;
 assert.equal(clicks.finished(true),null,'a person who chose to stay on unsaved work is not moved');
 assert.equal(clicks.finished(),null);assert.equal(moves.length,2);
});

test('a menu link clicked while a page is opening is kept, and every other click is left to the browser',()=>{
 let busy=true;const kept=[],options={busy:()=>busy,isPage:hash=>hash.startsWith('#view='),go:hash=>kept.push(hash)};
 const click=(hash,event={},link={})=>{let stopped=false;const a={hash,target:'',hasAttribute:()=>false,...link};keepLinkClick({button:0,target:{closest:()=>a},preventDefault(){stopped=true;},...event},options);return stopped;};
 assert.equal(click('#view=contacts'),true);assert.deepEqual(kept,['#view=contacts']);
 assert.equal(click('#content'),false,'a link inside the page is not a page');
 for(const event of [{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true},{button:1},{defaultPrevented:true},{target:{closest:()=>null}}])assert.equal(click('#view=contacts',event),false);
 assert.equal(click('#view=contacts',{},{target:'_blank'}),false);
 busy=false;assert.equal(click('#view=contacts'),false);assert.equal(kept.length,1);
});

test('a project opens the accounting year of its own schedule',()=>{
 const client={year_end_month:12,year_end_day:31},periods=[{period_id:'27',ends_on:'2027-12-31'},{period_id:'26',ends_on:'2026-12-31'}];
 assert.equal(scheduledYear(client,{starts_on:'2026-01-01',ends_on:'2026-12-31'},'2027-01-01'),2026);
 assert.equal(scheduledYear(client,{starts_on:'2026-01-01',ends_on:'2027-12-31'},'2027-01-01'),2027,'a project that runs on opens the running year');
 assert.equal(scheduledYear({year_end_month:6,year_end_day:30},{starts_on:'2025-07-01',ends_on:'2026-06-30'},'2027-01-01'),2026);
 assert.equal(scheduledYear(client,undefined,'2027-01-01'),null);assert.equal(scheduledYear({},{starts_on:'2026-01-01'},'2027-01-01'),null);
 assert.equal(projectLedgerPeriod(periods,2026).period_id,'26');
 assert.equal(projectLedgerPeriod(periods,null).period_id,'27');assert.equal(projectLedgerPeriod(periods,2024).period_id,'27');assert.equal(projectLedgerPeriod([],2026),null);
});

test('the tax area asks for the project year, and a year the person chose is kept',async()=>{
 const clientId='62700000-0000-4000-8000-000000000031',host={innerHTML:'',querySelector:()=>null},calls=[],saved={tab:'Client tax area',itab:'Notices',clientId:'',year:'',month:''};
 const ui=createTaxAreaUI({doc:{querySelector:()=>host,addEventListener(){}},request:async p=>{calls.push(p);return {client:{company_name:'Fictional client'},financial_year:{starts_on:'2026-01-01',ends_on:'2026-12-31'},years:[2027,2026],notices:[],groups:[],itax_check:null,entries_page:{page:0,page_size:25,total:0,has_more:false}};}});
 ui.shell(clientId,saved,'p26');await ui.paint();assert.equal(calls[0].project_id,'p26');assert.ok(!('year' in calls[0]));
 ui.shell(clientId,saved,'p27');await ui.paint();assert.equal(calls[1].project_id,'p27','another project of the same client is read again');
 ui.shell(clientId,{...saved,year:'2025'},'p27');await ui.paint();assert.equal(calls[2].year,2025);assert.ok(!('project_id' in calls[2]));
 ui.shell(clientId,saved);await ui.paint();assert.ok(!('project_id' in calls[3])&&!('year' in calls[3]),'from the client, the year stays the running one');
});
