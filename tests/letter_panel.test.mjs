import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {letterStatus,defaultMode,letterPanelHtml} from '../staff-letter-panel.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today='2026-12-08',rec=o=>({record_id:'r1',reference:'EL-1',recorded_by_name:'Liz',recorded_at:'2026-12-01',...o});
test('status: nothing, pending (can / cannot confirm), confirmed, expired, pdf',()=>{
 assert.equal(letterStatus({today}).key,'none');
 const p=letterStatus({records:[rec({can_confirm:true})],today});assert.equal(p.key,'pending');assert.equal(p.canConfirm,true);
 const m=letterStatus({records:[rec({mine:true,can_confirm:false})],today});assert.equal(m.canConfirm,false);assert.match(m.text,/another Manager or Partner \(not you\)/);
 const c=letterStatus({records:[rec({confirmed_at:'2026-12-02',confirmed_by_name:'Seller',physical_location:'Cabinet 2'})],today});assert.equal(c.tone,'good');assert.match(c.text,/confirmed by Seller/);
 const x=letterStatus({records:[rec({confirmed_at:'2026-12-02',expires_on:'2026-12-01'})],today});assert.equal(x.key,'expired');assert.match(x.text,/Record the renewed letter/);
 assert.equal(letterStatus({pdf:{verified:true},today}).key,'pdf');
 assert.equal(letterStatus({pdf:{has_pdf:true},today}).key,'pdf_unverified');
 assert.equal(letterStatus({records:[rec({superseded_at:'2026-12-03'})],today}).key,'none');
});
test('default option follows what is already held',()=>{
 assert.equal(defaultMode({}),'attach');assert.equal(defaultMode({records:[rec({})]}),'physical');assert.equal(defaultMode({records:[rec({})],pdf:{has_pdf:true}}),'attach');
});
test('panel: radios carry no name (not submitted with the engagement), reference box follows the mode, confirm shown only when allowed',()=>{
 const st=letterStatus({records:[rec({can_confirm:true})],today});
 const h=letterPanelHtml({esc,status:st,mode:'physical'});
 assert.doesNotMatch(h,/name="letter_mode/);assert.match(h,/id="letterRefBox" >/);assert.match(h,/data-letter-act="confirm"/);
 const h2=letterPanelHtml({esc,status:letterStatus({today}),mode:'attach'});
 assert.match(h2,/id="letterRefBox" hidden/);assert.doesNotMatch(h2,/data-letter-act/);
 const hm=letterPanelHtml({esc,status:letterStatus({records:[rec({mine:true,can_confirm:false})],today}),mode:'physical'});
 assert.match(hm,/data-letter-act="correct"/);assert.doesNotMatch(hm,/data-letter-act="confirm"/);
 assert.match(letterPanelHtml({esc,status:{tone:'bad',key:'x',text:'<b>x</b>'},mode:'attach'}),/&lt;b&gt;x/);
});
test('the engagement screen uses the panel and the confirm and record requests',()=>{
 const s=fs.readFileSync(new URL('../staff-suite.mjs',import.meta.url),'utf8');
 for(const t of ['letterPanelHtml','letter_ref_add','letter_ref_confirm',"action:'letter_ref_list',client_id:p.client_id",'id="letterAttachBox"'])assert.ok(s.includes(t),t);
 assert.doesNotMatch(s,/confirm a physical letter by reference in Clients/);
});

test('server-confirmed reference shows even when the list is empty',()=>{assert.match(letterStatus({today,confirmedReference:'EL-9'}).text,/Confirmed physical letter on file · EL-9/);});
