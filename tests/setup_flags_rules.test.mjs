import test from 'node:test';import assert from 'node:assert/strict';
import {cleanFlag,readPins,cleanYearEnd,yearEndDay,FLAG_TYPES,YEAR_END_SOURCES} from '../supabase/functions/staff-workspace-v12/setup-flags-rules.mjs';
test('flags: the six kinds, a description, and a PIN list read cleanly',()=>{
 assert.equal(FLAG_TYPES.length,6);assert.equal(cleanFlag({flag_type:'pending_scope',description:'  Scope   unclear '}).value.description,'Scope unclear');
 assert.equal(cleanFlag({flag_type:'X',description:'abc'}).ok,false);assert.equal(cleanFlag({flag_type:'PENDING_REVIEW',description:'a'}).ok,false);
 assert.deepEqual(readPins('p000000001a, P000000002B;\nbad P000000001A'),{pins:['P000000001A','P000000002B'],bad:['BAD']});
});
test('year end: only a Manager or Partner, a month, a named source and a reference',()=>{
 const m={category_code:'MANAGER'},ok={year_end_month:'6',source:'brs',source_reference:'CR12 dated 2026-06-01'};
 assert.deepEqual(cleanYearEnd(ok,m).value,{year_end_month:6,source:'BRS',source_reference:'CR12 dated 2026-06-01'});
 assert.equal(cleanYearEnd(ok,{category_code:'SUPERVISOR'}).ok,false);assert.equal(cleanYearEnd(ok,null).ok,false);
 assert.equal(cleanYearEnd({...ok,source_reference:''},m).ok,false);assert.equal(cleanYearEnd({...ok,source:'OTHER'},m).ok,false);
 assert.deepEqual(YEAR_END_SOURCES,['BRS','KRA','CLIENT']);
 assert.equal(yearEndDay(2,2028),29);assert.equal(yearEndDay(2,2027),28);assert.equal(yearEndDay(6,2026),30);assert.equal(yearEndDay(12,2026),31);
});
