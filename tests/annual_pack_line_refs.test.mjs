import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {LINE_SECTIONS,SECTION_TITLES,lineReferences,refText,STATEMENT_SECTIONS} from '../supabase/functions/staff-workspace-v12/annual-pack-line-refs.mjs';
const root=path.resolve(import.meta.dirname,'..');
test('every statement line in the catalogue has a Section reference, and every Section used is named',()=>{
 const sql=fs.readdirSync(root+'/supabase/migrations').map(f=>fs.readFileSync(root+'/supabase/migrations/'+f,'utf8')).join('\n');
 const codes=[...new Set([...sql.matchAll(/\('((?:SFP|PL)\.[A-Z_0-9]+)','(?:Financial position|Profit or loss)'/g)].map(m=>m[1]))].filter(c=>c!=='PL.UNRESOLVED');
 assert.ok(codes.length>50,'the catalogue was found');
 for(const c of codes)assert.ok(LINE_SECTIONS[c],c+' has no Section reference');
 for(const [c,secs] of Object.entries(LINE_SECTIONS))for(const n of secs)assert.ok(SECTION_TITLES[n],`${c}: Section ${n} is not named`);
 for(const secs of Object.values(STATEMENT_SECTIONS))for(const n of secs)assert.ok(SECTION_TITLES[n]);
});
test('references are Sections only, never invented paragraph numbers',()=>{
 for(const [c,secs] of Object.entries(LINE_SECTIONS))for(const n of secs)assert.ok(Number.isInteger(n)&&n>=4&&n<=34,c);
 assert.equal(refText('SFP.PPE'),'Section 17');assert.equal(refText('PL.FIN_COSTS'),'Section 11 and Section 25');assert.equal(refText('NOPE'),'');
});
test('lines shown on the statements are listed with their Sections',()=>{
 const st={profit_or_loss:{rows:[{kind:'heading',label:'Revenue'},{kind:'line',code:'PL.REVENUE',label:'Revenue'},{kind:'total',label:'Profit'}]},financial_position:{rows:[{kind:'line',code:'SFP.PPE',label:'Property, plant and equipment'},{kind:'line',code:'SFP.CURRENT_PROFIT',label:'Profit for the year'}]}};
 assert.deepEqual(lineReferences(st).map(x=>[x.code,x.ref]),[['PL.REVENUE','Section 23'],['SFP.PPE','Section 17'],['SFP.CURRENT_PROFIT','Section 22']]);
 assert.deepEqual(lineReferences(null),[]);
});
test('the statements carry the references and the ledger screen shows them with the edition',async()=>{
 const {buildStatements}=await import('../supabase/functions/staff-workspace-v12/annual-pack-statements.mjs');
 const r=buildStatements({lineDefs:[{line_code:'SFP.PPE',statement:'Financial position',section:'Non-current assets',label:'Property, plant and equipment',sort_order:1,normal_side:'Debit'}],maps:[],tb:[],startsOn:'2026-01-01',endsOn:'2026-12-31'});
 assert.deepEqual(r.line_references,[]);
 const ui=fs.readFileSync(path.join(root,'staff-ledger.mjs'),'utf8');assert.match(ui,/Where each line sits in the standard \(\$\{esc\(d\.reporting\.edition\)\}\)/);
 assert.match(fs.readFileSync(path.join(root,'staff-workspace-v6.mjs'),'utf8'),/staff-ledger\.mjs\?v=[^']*&refs=1/);
});
