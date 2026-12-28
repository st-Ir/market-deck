import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, marketFetch, sourceState } from '../src/client/data-status.mjs';
import { macroIndicators } from '../src/lib/macro-id.js';

test('freshness transitions and exchange sessions', () => {
  const row = { key: 'idx-live', checked: 100, limit: 60 };
  assert.equal(classify(row, 100, true), 'Live');
  assert.equal(classify(row, 161, true), 'Delayed');
  assert.equal(classify(row, 221, true), 'Stale');
  assert.equal(classify(row, 100, false), 'Market Closed');
  assert.equal(classify(undefined, 100, true), 'Unavailable');
  assert.equal(classify({ ...row, failed: true }, 100, true), 'Stale');
  assert.equal(classify({ ...row, delay: 15 }, 100, true), 'Delayed');
});

test('failed update removes Live and recovery restores the feed', async t => {
  let ok = false;
  t.mock.method(globalThis, 'fetch', async () => ok
    ? Response.json({ schema: 1, delivery: 'feed', generatedAt: new Date().toISOString() })
    : new Response(null, { status: 503 }));
  for (const [success, expected] of [[false,'Unavailable'],[true,'Live'],[false,'Stale'],[true,'Live']]) {
    ok = success;
    const result = await marketFetch('/api/btc-spot');
    assert.equal(sourceState('btc-spot'), expected);
    if (ok) assert.equal((await result.json()).schema, 1);
  }
});

test('spread requires matching closing dates', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<meta name="description" content="yield rose to 7.63% on November 12, 2026">'));
  const spread = async date => (await macroIndicators({ ust10y: [{date, close:4}] })).items.find(item => item.key === 'sbn-spread');
  assert.equal(await spread('2026-11-11'), undefined);
  assert.equal(Math.round((await spread('2026-11-12')).value), 363);
});
