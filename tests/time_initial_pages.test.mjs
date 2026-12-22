import test from 'node:test';
import assert from 'node:assert/strict';
import {initialTimePageRequests,timePageRequestKey} from '../staff-time-initial-pages.mjs';
const base={previous:null,role:'ASSISTANT',route:{view:'time'},tab:null,defaultTab:'My HR',firmId:'fictional',today:'2026-12-22'};
test('cold Assistant Time runs only bounded own Time and default HR pages alongside bootstrap',()=>{
 const [time,hr]=initialTimePageRequests(base);
 assert.deepEqual(time,{action:'workspace_section',section:'timesheet_register',kind:'timesheet_page',page:0,week:'2026-12-21',firm_id:'fictional',approvals:false});
 assert.deepEqual(hr,{action:'workspace_section',section:'people_registers',kind:'people_page',page:0,register:'own_leave'});
 for(const changed of [{previous:{}},{role:'INTERN'},{route:{view:'time',record:{id:'other'}}},{route:{view:'time',scope:{kind:'client'}}},{tab:'Credentials'},{route:{view:'finance'}}])assert.deepEqual(initialTimePageRequests({...base,...changed}),[]);
 for(const changed of [{page:1},{firm_id:null},{approvals:true},{week:'2026-12-14'}])assert.notEqual(timePageRequestKey(time),timePageRequestKey({...time,...changed}));
 assert.notEqual(timePageRequestKey(hr),timePageRequestKey({...hr,register:'credentials'}));
});
