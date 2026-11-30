import test from 'node:test';import assert from 'node:assert/strict';
import {checkSetupRows,confirmerAllowed,readMonth} from '../supabase/functions/staff-workspace-v12/setup-import-rules.mjs';
const codes=new Set(['WHL','RTL']);const r=(row,values)=>({row,values});
test('good rows pass, months and sources are normalised',()=>{
 const o=checkSetupRows([r(2,{client_name:'A',kra_pin:'p000000001a',activity_code:'whl',year_end_month:'December',confirmation_source:'iTax'}),r(3,{kra_pin:'A000000002B',year_end_month:6,confirmation_source:'BRS'}),r(4,{kra_pin:'A000000003C',activity_code:'RTL'})],codes);
 assert.equal(o.errors.length,0);assert.deepEqual(o.records.map(x=>[x.activity_code,x.year_end_month,x.confirmation_source]),[['WHL',12,'KRA'],[null,6,'BRS'],['RTL',null,null]]);
});
test('errors: bad pin, duplicate, unknown code, missing source, empty row',()=>{
 const o=checkSetupRows([r(2,{kra_pin:'X1'}),r(3,{kra_pin:'A000000002B',activity_code:'WHL'}),r(4,{kra_pin:'A000000002B',activity_code:'WHL'}),r(5,{kra_pin:'A000000004D',activity_code:'ZZZ'}),r(6,{kra_pin:'A000000005E',year_end_month:12}),r(7,{kra_pin:'A000000006F'})],codes);
 assert.equal(o.errors.length,5);assert.equal(o.records.length,1);
});
test('month reader',()=>{assert.equal(readMonth('Mar'),3);assert.ok(Number.isNaN(readMonth('13')));assert.equal(readMonth(''),null);});
test('confirmer must differ from uploader except the sole Partner',()=>{
 assert.equal(confirmerAllowed({confirmerId:'a',uploaderId:'b',confirmerCategory:'MANAGER',activePartners:2}).ok,true);
 assert.equal(confirmerAllowed({confirmerId:'a',uploaderId:'a',confirmerCategory:'MANAGER',activePartners:1}).ok,false);
 assert.equal(confirmerAllowed({confirmerId:'a',uploaderId:'a',confirmerCategory:'PARTNER',activePartners:2}).ok,false);
 assert.equal(confirmerAllowed({confirmerId:'a',uploaderId:'a',confirmerCategory:'PARTNER',activePartners:1}).ok,true);
 assert.equal(confirmerAllowed({confirmerId:'a',uploaderId:'b',confirmerCategory:'SUPERVISOR',activePartners:1}).ok,false);
});
