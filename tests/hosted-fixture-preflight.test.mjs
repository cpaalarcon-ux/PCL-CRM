import test from 'node:test';
import assert from 'node:assert/strict';
import {checkHostedFixture} from '../scripts/hosted-fixture-preflight.mjs';

const fixture = {clientId: 'client', projectId: 'project', periodId: 'period'};
const period = {client_id: 'client', project_id: 'project', period_id: 'period', status: 'Open'};

test('reads only the configured project and accepts its matching open period', async () => {
  const calls = [];
  const result = await checkHostedFixture({...fixture, readLedger: async payload => {calls.push(payload); return {status: 200, body: {periods: [period]}};}});
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [{action: 'ledger_periods', project_id: 'project'}]);
});

test('fails closed before reading when fixture configuration is incomplete', async () => {
  let called = false;
  const result = await checkHostedFixture({...fixture, periodId: '', readLedger: async () => {called = true;}});
  assert.equal(result.ok, false);
  assert.equal(called, false);
});

test('reports a denied read without exposing the response or credentials', async () => {
  const result = await checkHostedFixture({...fixture, readLedger: async () => ({status: 403, body: {error: 'private response'}})});
  assert.equal(result.ok, false);
  assert.match(result.detail, /Assistant cannot read/);
  assert.doesNotMatch(result.detail, /private response/);
});

test('rejects mismatched or closed periods', async () => {
  for (const bad of [{...period, client_id: 'other'}, {...period, project_id: 'other'}, {...period, status: 'Closed'}, {...period, period_id: 'other'}]) {
    const result = await checkHostedFixture({...fixture, readLedger: async () => ({status: 200, body: {periods: [bad]}})});
    assert.equal(result.ok, false);
  }
});

test('reports failed or malformed responses without printing server content', async () => {
  for (const readLedger of [async () => {throw Error('private');}, async () => ({status: 500, body: {error: 'private'}}), async () => ({status: 200, body: {}})]) {
    const result = await checkHostedFixture({...fixture, readLedger});
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.detail, /private/);
  }
});
