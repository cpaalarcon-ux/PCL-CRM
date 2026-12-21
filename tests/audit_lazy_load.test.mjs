// Step 1 of the ERP speed plan: Audit & Assurance and Forensic screens are not part of the main workspace download.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {workspaceRoute} from '../staff-task-workspace.mjs';
import {landingRecordWorkspace} from '../staff-pilot-landing.mjs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
function staticGraph(entry){
 const seen=new Set(),walk=file=>{
  if(seen.has(file))return;seen.add(file);
  for(const m of read(file).matchAll(/^\s*(?:import|export)\s[^'"]*?from\s*['"]\.\/([^'"?]+)/gm))walk(m[1]);
 };
 walk(entry);return seen;
}

test('the main workspace does not statically import any Audit or Forensic screen',()=>{
 const graph=[...staticGraph('staff-pilot.mjs')];
 assert.deepEqual(graph.filter(f=>/^staff-(audit|forensic)/.test(f)&&f!=='staff-audit-lock.mjs'),[]);
 assert.ok(!graph.includes('staff-tax-area.mjs'));
});

test('Audit loads on first opening and Forensic on first forensic button',()=>{
 const pilot=read('staff-pilot.mjs'),suite=read('staff-suite.mjs');
 assert.match(pilot,/import\('\.\/staff-audit\.mjs\?/);
 assert.match(pilot,/if\(area==='audit'&&\(!audit\|\|auditActor!==data\?\.me\.staff_id\)\)/);
 assert.match(pilot,/await areaLoader\.load\(area\)/);
 assert.match(suite,/import\('\.\/staff-forensic\.mjs\?/);
 assert.match(suite,/import\('\.\/staff-tax-area\.mjs\?/);
 assert.match(suite,/if\(!String\(action\|\|''\)\.startsWith\('forensic-'\)\)return false;/);
});

test('a saved audit link opens its owning section and selected tab',()=>{
 const id='62700000-0000-4000-8000-000000000045';
 assert.equal(landingRecordWorkspace(new URLSearchParams({audit:id,tab:'Trial balance'})),'audit');
 assert.equal(landingRecordWorkspace(new URLSearchParams({view:'home'})),null);
 assert.deepEqual(workspaceRoute('#audit='+id),{view:'audit',id,auditTab:'Overview'});
 assert.deepEqual(workspaceRoute('#audit='+id+'&tab=Trial+balance'),{view:'audit',id,auditTab:'Trial balance'});
});
