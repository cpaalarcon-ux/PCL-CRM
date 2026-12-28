import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {reviewTabsHtml,normaliseReviewTab,rowBarHtml,REVIEW_TABS} from '../staff-review-tabs.mjs';
const esc=s=>String(s??''),read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('the tax review window shows one part at a time and keeps every part',()=>{
 const html=reviewTabsHtml({panels:{summary:'<p>S</p>',rows:'<p>R</p>'},counts:{rows:25},active:'rows',esc});
 for(const [code] of REVIEW_TABS)assert.match(html,new RegExp(`data-review-panel="${code}"`));
 assert.equal((html.match(/ hidden>/g)||[]).length,REVIEW_TABS.length-1);
 assert.match(html,/data-review-panel="rows">/);assert.match(html,/pcl-tab-count">25</);
 assert.equal(normaliseReviewTab('unknown'),'summary');
});
test('the select-rows bar appears only when a row can be ticked',()=>{
 assert.equal(rowBarHtml(0,'x'),'');
 assert.match(rowBarHtml(1,'x'),/Select all 1 row on this page/);assert.match(rowBarHtml(25,'x'),/Select all 25 rows on this page/);
});
test('the bar follows its rows in the page, so it can never cover another section',()=>{
 const suite=read('staff-suite.mjs'),start=suite.indexOf("rows:`<h3>Source-row review"),panel=suite.slice(start,suite.indexOf('findings:`',start));
 assert.ok(start>0&&panel.indexOf('data-tax-pick')<panel.indexOf('rowBarHtml('));
 assert.match(suite,/tax-open'\)\{taxPage=0;reviewCase='';/,'a pack opened from a list starts at Summary');
});
test('window headings are pinned over the window padding and use normal button sizes',()=>{
 const css=read('staff-pilot.css');
 assert.match(css,/#editor \.modal-head\{position:sticky;top:-24px/);assert.doesNotMatch(css,/\.modal-head button\{font-size:23px/);
});
