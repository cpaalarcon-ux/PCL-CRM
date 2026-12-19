import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {dndActive,dndUntil,dndLabel,callRingPrefs,loadPrefs,savePrefs,prefsKey,shouldBeep,shouldToast,shouldDesktop,createBeeper,DEFAULT_CALL_VOLUME,DEFAULT_MESSAGE_VOLUME,RINGTONES} from '../staff-messenger-alerts.mjs';
const mem=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v),has:k=>m.has(k)};};
const HOUR=3600000,at=iso=>Date.parse(iso);

test('office defaults: calls 30%, messages 50%',()=>{
 assert.equal(DEFAULT_CALL_VOLUME,0.3);assert.equal(DEFAULT_MESSAGE_VOLUME,0.5);
 const p=loadPrefs(mem(),'staff-1');assert.equal(p.ringVolume,0.3);assert.equal(p.msgVolume,0.5);assert.equal(p.dndUntil,0);
 assert.equal(RINGTONES[0][0],'soft-chime');assert.match(RINGTONES[0][1],/marimba/i);
 assert.equal(loadPrefs(mem(),'s').msgVolume,0.5);
 const s=mem();s.setItem(prefsKey('s'),JSON.stringify({msgVolume:9,ringVolume:'x'}));assert.equal(loadPrefs(s,'s').msgVolume,1);assert.equal(loadPrefs(s,'s').ringVolume,0.3);
});

test('Do Not Disturb lasts 30 minutes, an hour, or until the next 8am in Nairobi, and then ends by itself',()=>{
 const now=at('2026-12-09T18:56:00Z');// 21:56 Nairobi
 assert.equal(dndUntil('30m',now),now+30*60000);assert.equal(dndUntil('1h',now),now+HOUR);
 assert.equal(dndUntil('8am',now),at('2026-12-10T05:00:00Z'),'tomorrow 08:00 Nairobi');
 assert.equal(dndUntil('8am',at('2026-12-10T02:00:00Z')),at('2026-12-10T05:00:00Z'),'before 8am it means this morning');
 assert.equal(dndUntil('8am',at('2026-12-10T05:00:00Z')),at('2026-12-11T05:00:00Z'),'exactly 8am rolls to tomorrow');
 assert.equal(dndUntil('off',now),0);
 const p={dndUntil:now+HOUR};assert.equal(dndActive(p,now),true);assert.equal(dndActive(p,now+HOUR),false);assert.equal(dndActive({},now),false);
 assert.match(dndLabel(p,now),/^Do Not Disturb until 22:56$/);assert.equal(dndLabel({},now),'');
});

test('Do Not Disturb silences message sound, pop-ups and desktop alerts, and makes calls flash instead of ring',()=>{
 const now=Date.now(),on={sound:true,muted:{},toasts:true,desktop:true,dndUntil:now+HOUR},off={...on,dndUntil:0};
 const chats=[{channel_id:'a',unread_mentions:1}];
 assert.equal(shouldBeep(chats,off,now),true);assert.equal(shouldBeep(chats,on,now),false,'even a mention stays quiet');
 assert.equal(shouldToast(off,{now}),true);assert.equal(shouldToast(on,{now}),false);
 assert.equal(shouldDesktop(off,{permission:'granted',hidden:true,now}),true);assert.equal(shouldDesktop(on,{permission:'granted',hidden:true,now}),false);
 assert.equal(callRingPrefs(off,now).muted,false);assert.equal(callRingPrefs(on,now).muted,true);
 assert.equal(callRingPrefs({...on,dndUntil:now-1},now).muted,false,'ringing returns when it ends');
 const s=mem();savePrefs(on,s,'x');assert.equal(loadPrefs(s,'x').callsMuted,false,'Do Not Disturb is never saved as "calls muted"');assert.equal(loadPrefs(s,'x').dndUntil,on.dndUntil);
});

test('settings are kept per person on this browser, and the older shared set is the starting point',()=>{
 const s=mem();
 s.setItem(prefsKey(),JSON.stringify({sound:false,muted:{c1:true},ringVolume:0.6}));
 const first=loadPrefs(s,'anne');assert.equal(first.sound,false);assert.deepEqual(first.muted,{c1:true});assert.equal(first.ringVolume,0.6);
 savePrefs({...first,sound:true,muted:{}},s,'anne');
 assert.equal(loadPrefs(s,'anne').sound,true);
 assert.equal(loadPrefs(s,'brian').sound,false,'another person starts from the old set, not from Anne\'s choices');
 savePrefs({...loadPrefs(s,'brian'),msgVolume:0.2},s,'brian');assert.equal(loadPrefs(s,'anne').msgVolume,0.5);assert.equal(loadPrefs(s,'brian').msgVolume,0.2);
 assert.equal(s.getItem(prefsKey()).includes('"ringVolume":0.6'),true,'the old set is left alone');
 assert.equal(loadPrefs(mem()).sound,true);
});

test('the message pop is short, one-shot and follows the volume; the call chime is two low notes',()=>{
 const made=[];let peak=0;
 const Ctx=class{constructor(){this.state='running';this.currentTime=0;this.destination={};}createGain(){return {gain:{value:1,setValueAtTime(){},exponentialRampToValueAtTime(v,t){peak=Math.max(peak,v);}},connect(){}};}createOscillator(){const o={type:'',frequency:{value:0,setValueAtTime(v){this.value=v;},exponentialRampToValueAtTime(){}},connect(){},start(t){o.at=t;},stop(t){o.end=t;}};made.push(o);return o;}resume(){}};
 const b=createBeeper({AudioContext:Ctx});b.unlock();
 assert.equal(b.play(5000,false,0.5),true);assert.ok(made.every(o=>o.end<=0.5),'no longer than half a second');const half=peak;
 peak=0;assert.equal(b.play(9000,false,1),true);assert.ok(peak>half,'louder at 100% than at 50%');
 made.length=0;assert.equal(b.ring(0.3,'soft-chime'),true);
 const base=made.filter(o=>o.frequency.value<1000).map(o=>Math.round(o.frequency.value));assert.deepEqual(base,[659,523],'two gentle notes, mid-low in pitch');
});

test('the Messenger has one Sounds and alerts panel with Do Not Disturb, two volumes and the pop-up switches',()=>{
 const m=fs.readFileSync(new URL('../staff-messenger.mjs',import.meta.url),'utf8');
 for(const needle of ['aria-label="Sounds and alerts"','data-msgr="dnd"','data-msgr-ring="msgvolume"','data-msgr="msg-preview"','data-msgr-ring="volume"','data-msgr="ring-preview"','data-msgr="toasts"','data-msgr="desktop"','function adoptPrefs','savePrefs(prefs,undefined,prefsFor)','beeper.play(Date.now(),false,prefs.msgVolume)'])assert.ok(m.includes(needle),needle);
 assert.equal(/savePrefs\(prefs\)/.test(m),false,'every save goes to the signed-in person\'s own set');
 assert.match(fs.readFileSync(new URL('../staff-global-messenger.mjs',import.meta.url),'utf8'),/staff-messenger\.mjs\?v=[^']*sounds=1/);
 assert.match(fs.readFileSync(new URL('../staff-pilot.css',import.meta.url),'utf8'),/\.messenger-sounds\{/);
});

