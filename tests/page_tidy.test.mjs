import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {foldInstructions} from '../staff-page-tidy.mjs';
const {JSDOM}=createRequire(import.meta.url)('jsdom');
const page=html=>new JSDOM(`<div id="r">${html}</div>`).window.document.querySelector('#r');
const LONG='Choose the client and the month, load the file, compare the totals with the file, and then send it to the reviewer to look at.';
test('long fixed guidance under a title goes behind the ? icon and stays readable there',()=>{
 const r=page(`<div class="section-head"><h2>Imports</h2><button>Add</button></div><p class="muted">${LONG}</p><table></table>`);
 assert.equal(foldInstructions(r),1);const d=r.querySelector('details.page-help');
 assert.equal(d.open,false);assert.match(d.textContent,/Choose the client/);assert.equal(d.querySelector('summary').getAttribute('aria-label'),'Instructions for Imports');
 assert.equal(r.querySelector('h2').textContent,'Imports');assert.equal(foldInstructions(r),0,'running twice changes nothing');
});
test('states, errors, counts, controls and anything updated by the page stay in view',()=>{
 for(const p of [`<p class="muted">${LONG} It is overdue.</p>`,`<p class="info" role="status">${LONG}</p>`,`<p class="muted" id="x">${LONG}</p>`,`<p class="muted">${LONG} 3 of 9.</p>`,`<p class="info">${LONG} <button>Go</button></p>`,`<p class="muted">${LONG} The client is blocked.</p>`,'<p class="muted">Short note.</p>',`<p class="warning">${LONG}</p>`]){
  const r=page(`<div class="section-head"><h2>T</h2></div>${p}`);assert.equal(foldInstructions(r),0,p);
 }
});
