import test from 'node:test';
import assert from 'node:assert/strict';
import {roleCanOpenAreaView} from '../staff-nav.mjs';
test('Intern retains assigned project navigation but not the standalone Tax and Returns workspace',()=>{
 assert.equal(roleCanOpenAreaView('INTERN','tax'),false);
 for(const view of ['home','projects','task','documents','time','communications'])assert.equal(roleCanOpenAreaView('INTERN',view),true);
 for(const role of ['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'])assert.equal(roleCanOpenAreaView(role,'tax'),true);
});
