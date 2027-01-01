// Live Nexus refuses styles written inside a page's own markup (style-src 'self'), so text that must keep its lines needs the keep-lines class.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const root=new URL('../',import.meta.url),read=f=>fs.readFileSync(new URL(f,root),'utf8');
test('text that keeps its lines uses the style sheet, because live pages drop inline styles',()=>{
 assert.match(read('_headers'),/style-src 'self';/);assert.match(read('staff-pilot.css'),/\.keep-lines\{white-space:pre-wrap/);
 for(const f of fs.readdirSync(root).filter(f=>/^staff-.*\.mjs$/.test(f)))assert.doesNotMatch(read(f),/style="white-space/,f);
 for(const f of ['staff-presence.mjs','staff-attendance-prompt.mjs'])assert.match(read(f),/<p class="keep-lines">\$\{esc\(noticeText\(/,f);
});
