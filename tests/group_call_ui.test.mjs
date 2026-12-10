import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {tileModel,initials,callEnded,createGroupCalls,BEAT_MS} from '../staff-group-call.mjs';
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');

test('tiles: one per person in the call, me first and called You, then by seat number, with camera state',()=>{
 const people=[{uid:3,name:'Sarah Arotini'},{uid:1,name:'Cpa Alarcon'},{uid:2,name:'Liz Otundo'}];
 const t=tileModel(people,2,new Set([3]));
 assert.deepEqual(t.map(x=>[x.uid,x.name,x.video]),[[2,'You',false],[1,'Cpa Alarcon',false],[3,'Sarah Arotini',true]]);
 assert.deepEqual(tileModel(null,1),[]);assert.equal(initials('Sarah Arotini'),'SA');assert.equal(initials(''),'?');assert.equal(BEAT_MS,20000);
 assert.equal(callEnded({live:false,me_in:false}),true);assert.equal(callEnded({live:true,me_in:true}),false);assert.equal(callEnded({live:false,me_in:true}),false);
});

// A tiny fake browser: enough to run a whole call through the module without a screen.
function fakeDoc(){
 const mk=()=>({children:[],classList:{toggle(){}},attrs:{},listeners:{},setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,f){this.listeners[k]=f;},appendChild(c){this.children.push(c);c.parentNode=this;},
  remove(){this.removed=true;},querySelector(){return null;},querySelectorAll(){return [];},innerHTML:''});
 return {body:mk(),createElement:mk};
}
test('a call runs end to end: join, token, publish, check-in, and leaving tells the server',async()=>{
 const calls=[],doc=fakeDoc(),handlers={},timers=[];
 const track=()=>({enabled:true,play(){},close(){this.closed=true;},setEnabled(v){this.enabled=v;return Promise.resolve();}});
 const sdk={createClient:()=>({on:(e,f)=>{handlers[e]=f;},join:async(...a)=>{calls.push(['join',...a]);},publish:async t=>{calls.push(['publish',t.length]);},leave:async()=>{calls.push(['leave']);},removeAllListeners(){},renewToken:async t=>{calls.push(['renew',t]);},subscribe:async()=>{}}),
  createMicrophoneAudioTrack:async()=>track(),createCameraVideoTrack:async()=>track()};
 const request=async p=>{calls.push([p.action]);
  if(p.action==='discussion_call_group_start')return {call_id:'c1'};
  if(p.action==='discussion_call_group_join')return {call_id:'c1',uid:2};
  if(p.action==='discussion_call_group_token')return {app_id:'app',channel:'pclg-c1',uid:2,token:'tok'};
  if(p.action==='discussion_call_group_beat')return {live:true,me_in:true,participants:[{uid:1,name:'A'},{uid:2,name:'B'}]};
  return {ok:true};};
 const win={setInterval:(f,ms)=>{timers.push(ms);return 7;},clearInterval(){},addEventListener(){},removeEventListener(){}};
 const g=createGroupCalls({request,notice:()=>{},esc:x=>String(x),win,doc,loadAgora:async()=>sdk});
 await g.start('chan','video','Chev Energies Team');
 assert.equal(g.active(),true);
 assert.deepEqual(calls.map(c=>c[0]),['discussion_call_group_start','discussion_call_group_join','discussion_call_group_token','join','publish','discussion_call_group_beat']);
 assert.deepEqual(calls.find(c=>c[0]==='join').slice(1),['app','pclg-c1','tok',2]);assert.deepEqual(timers,[20000]);
 await g.start('chan','audio','again');assert.equal(calls.filter(c=>c[0]==='discussion_call_group_start').length,1,'a second call cannot start while one is open');
 await g.leave();
 assert.equal(g.active(),false);assert.deepEqual(calls.slice(-2).map(c=>c[0]),['leave','discussion_call_group_leave']);
});
test('a failed start cleans up and still tells the server I am not in the call',async()=>{
 const calls=[],doc=fakeDoc(),msgs=[];
 const request=async p=>{calls.push(p.action);if(p.action==='discussion_call_group_start')return {call_id:'c2'};if(p.action==='discussion_call_group_join')return {uid:1};if(p.action==='discussion_call_group_token')throw new Error('Group calls need Agora, which is not available in this workspace.');return {ok:true};};
 const g=createGroupCalls({request,notice:m=>msgs.push(m),esc:String,win:{setInterval(){},clearInterval(){},addEventListener(){},removeEventListener(){}},doc,loadAgora:async()=>({createClient:()=>({on(){}})})});
 await g.start('chan','audio','Team');
 assert.equal(g.active(),false);assert.match(msgs[0],/not available in this workspace/);assert.equal(calls.at(-1),'discussion_call_group_leave');
});
test('the messenger shows group call buttons on group chats, a Join Call button while the call is live, and keeps the panel inside the open messenger',()=>{
 const m=read('staff-messenger.mjs'),css=read('staff-pilot.css');
 assert.match(m,/data-msgr="group-call-video"/);assert.match(m,/c\.kind==='Group'&&!state\.thread\?\.read_only&&callsSupported/);
 assert.match(m,/m\.group_call\?\.live&&!state\.thread\?\.read_only/);assert.match(m,/data-msgr="group-join"/);
 assert.match(m,/groupCalls\.start\(c\.channel_id/);assert.match(m,/groupCalls\.join\(id/);assert.match(m,/calls\.place\(\);groupCalls\.place\(\);/);
 assert.match(css,/\.gcall-grid/);assert.match(read('staff-pilot.html'),/gcall=1/);
});
