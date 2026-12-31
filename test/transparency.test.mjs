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

test('published calendars use inclusive WIB coverage, not quote age', async t => {
  const { sourceReading } = await import('../src/client/data-status.mjs');
  const { default: calendar } = await import('../src/data/economic-calendar.json', { with: { type: 'json' } });
  t.mock.method(globalThis, 'fetch', async () => Response.json(calendar));
  await marketFetch('/api/economic-calendar');
  for (const item of calendar.sources) {
    const row = sourceReading('economic-calendar', item.id);
    assert.equal(row.success, Date.parse(item.checkedAt));
    assert.equal(row.period, item.coverageThrough);
    assert.equal(classify(row, Date.parse('2027-01-05T15:00Z')), 'Delayed');
    const end = Date.parse(item.coverageThrough + 'T00:00:00+07:00') + 86400000;
    assert.equal(classify(row, end - 1), 'Delayed');
    assert.equal(classify(row, end), 'Stale');
    assert.equal(classify({ ...row, failed:true }, end - 1), 'Stale');
    assert.equal(classify({ ...row, missing:true }, end - 1), 'Unavailable');
    assert.equal(classify({ ...row, coverageThrough:null }, end - 1), 'Stale');
  }
});

test('one BEI snapshot prevents mismatched sessions and regressed cards', async () => {
  const { createBeiSnapshots } = await import('../src/client/bei-snapshots.mjs');
  let calls = 0, date = '2026-12-29', fail = false, reports = [], card, details;
  const store = createBeiSnapshots(async () => {
    calls++;
    if (fail) throw new Error('fixture');
    return { schema:1, unit:'IDR', asOf:date, points:[{date, netForeign:20}] };
  }, (...args) => reports.push(args));
  store.subscribe('idx-summary', (data, failed) => { card = [data, failed] });
  store.subscribe('idx-summary', (data, failed) => { details = [data, failed] });
  await Promise.all([store.refresh('idx-summary'),store.refresh('idx-summary')]);
  assert.equal(calls, 1);
  assert.strictEqual(card[0], details[0]);
  date = '2026-12-30';
  await store.refresh('idx-summary');
  assert.equal(card[0].points.at(-1).date, date);
  assert.strictEqual(card[0],details[0]); // CSV uses these details.
  date = '2026-12-29';
  await store.refresh('idx-summary');
  assert.equal(card[0].asOf,'2026-12-30');
  assert.strictEqual(card[0],details[0]);
  assert.equal(card[1],true);
  assert.deepEqual(reports.at(-1), ['idx-summary',null]);
  fail = true;
  await store.refresh('idx-summary');
  assert.equal(details[0].asOf,'2026-12-30');
});

test('BEI provisional turnover never overwrites EOD on a holiday or empty feed', async () => {
  const { usableLiveTurnover } = await import('../src/client/bei-snapshots.mjs');
  const feed = {date:'2026-12-30', time:'10:00', turnover:{regularValue:1e12,stocks:100,frequency:100}};
  const at = Date.parse('2026-12-30T03:05Z');
  assert.equal(usableLiveTurnover(feed, '2026-12-29', at), true);
  assert.equal(usableLiveTurnover(feed, '2026-12-30', at), false);
  assert.equal(usableLiveTurnover({...feed,stale:true}, '2026-12-29', at), false);
  assert.equal(usableLiveTurnover({...feed,turnover:{regularValue:0,stocks:0,frequency:0}}, '2026-12-29', at),false);
  assert.equal(usableLiveTurnover(feed, '2026-12-29', Date.parse('2026-12-31T03:05Z')),false);
  assert.equal(usableLiveTurnover({...feed,date:'2026-12-31'}, '2026-12-29', Date.parse('2026-12-31T03:05Z')),false);
});

test('exchange calendar includes announced 2027 dates and long closure', async () => {
  const { marketStatus, nextTradingDate } = await import('../src/client/market-hours.mjs');
  assert.equal(marketStatus({}, Date.parse('2027-02-05T03:00Z')).state,'holiday');
  assert.equal(marketStatus({}, Date.parse('2027-03-08T03:00Z')).state,'holiday');
  assert.match(marketStatus({}, Date.parse('2027-03-05T10:00Z')).label,/Selasa/);
  assert.match(marketStatus({}, Date.parse('2027-03-08T03:00Z')).label,/Selasa/);
  assert.equal(nextTradingDate('2027-03-05'),'2027-03-16');
  assert.equal(marketStatus({}, Date.parse('2027-03-16T03:00Z')).state,'open');
  assert.equal(nextTradingDate('2027-12-31'),null);
  assert.equal(nextTradingDate('2027-03-05',new Set(['2027-03-08']),'2027-03-08'),null);
});
