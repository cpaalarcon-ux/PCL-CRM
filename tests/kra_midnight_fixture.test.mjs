import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

test('the KRA progress fixture uses a non-future Nairobi time just after midnight',()=>{
  const source=fs.readFileSync(new URL('./kra_case_progress.test.mjs',import.meta.url),'utf8');
  const declaration=source.split('\n').find(line=>line.includes('const today=T0, todayAtMidnight='));
  assert.ok(declaration,'the shared fixture time exists');
  const entered=vm.runInNewContext(declaration+'; todayAtMidnight',{T0:'2026-12-24'});
  const fixture=Date.parse(entered+':00+03:00');
  for(const minute of [0,1,4,5,10,15,20]){
    const now=Date.parse(`2026-12-24T00:${String(minute).padStart(2,'0')}:00+03:00`);
    assert.ok(fixture<=now,`fixture was in the future at 00:${minute}`);
  }
  assert.equal((source.match(/(?:submitted_at|happened_at):todayAtMidnight/g)||[]).length,4);
  assert.ok(source.includes("happened_at:'2999-01-01T09:00'"),'future-contact rejection remains tested');
});
