import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ihsgOhlc } from '../src/lib/ihsg-ohlc.js';
import { createEndpointLoader } from '../src/lib/endpoint-cache.mjs';
import { marketStatus } from '../src/client/market-hours.mjs';
import { mergeSetup } from '../src/legacy/setup-store.mjs';
import { newsLink } from '../src/lib/news.js';
import { saveArchive, readArchive } from '../src/lib/etf-store.mjs';
import calendar from '../src/data/economic-calendar.json' with { type: 'json' };

test('IHSG hanya mengubah candle pada bucket WIB yang cocok', async t => {
  const quote = [{ open: [8000], high: [8010], low: [7990], close: [8005], volume: [100] }];
  const result = [{ timestamp: [Date.parse('2026-11-13T03:00Z') / 1000], indicators: { quote } }];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ chart: { result } }));
  const live = { date: '2026-11-13', time: '10:04', indices: { COMPOSITE: { current: 8100 } } };
  assert.equal((await ihsgOhlc('5m', live)).bars[0].close, 8100);
  for (const patch of [{time:'10:05'}, {time:'10:20'}, {time:null}, {date:'2026-11-12'}, {stale:true}]) {
    const data = await ihsgOhlc('5m', { ...live, ...patch });
    assert.equal(data.bars[0].close, 8005);
    assert.equal(data.bars[0].high, 8010);
    assert.equal(data.liveTime, null);
  }
  assert.equal((await ihsgOhlc('1d', live)).bars[0].close, 8100);
});

test('cache membatasi usia, berbagi request, lalu pulih', async () => {
  let now = 0, calls = 0, fail = false;
  const live = async () => {
    calls++;
    if (fail) throw Error('fixture');
    return { delivery: 'feed' };
  };
  const load = createEndpointLoader({ price: { live, fresh: true, ttl: 10 } }, null, () => now);
  await Promise.all([load('price'), load('price')]);
  assert.equal(calls, 1);
  now = 10;
  fail = true;
  assert.equal((await load('price')).delivery, 'stale');
  assert.equal((await load('price')).stale, true);
  assert.equal(calls, 2);
  now = 40;
  assert.equal((await load('price')).status, 'unavailable');
  now = 50;
  fail = false;
  assert.equal((await load('price')).delivery, 'feed');
});

test('refresh latar belakang pulih setelah backoff', async () => {
  let now = 0, job;
  const live = async () => {
    if (now === 10) throw Error('fixture');
    return { delivery: 'feed' };
  };
  const load = createEndpointLoader({ price: { live, ttl: 10 } }, fn => { job = fn; }, () => now);
  await load('price');
  now = 10;
  assert.equal((await load('price')).delivery, 'stale');
  await job();
  now = 21;
  await load('price');
  await job();
  assert.equal((await load('price')).delivery, 'feed');
});

test('hari libur hanya berdasarkan jadwal dan melewati libur beruntun', () => {
  const status = date => marketStatus({}, Date.parse(date + 'T03:00Z'));
  assert.equal(status('2026-12-30').state, 'open');
  assert.equal(status('2026-12-31').state, 'holiday');
  assert.match(status('2026-12-31').label, /Senin/);
  assert.equal(status('2027-01-04').state, 'open');
});

test('setup lintas tab dipertahankan dan edit lama ditolak', () => {
  const a = { id: 'a' }, b = { id: 'b' };
  assert.deepEqual(mergeSetup([a], null, b), [a,b]);
  assert.throws(() => mergeSetup([{ ...a, note:'baru' }], a, a), /conflict/);
});

test('arsip Redis per tanggal dapat dibaca kembali setelah cold start', async t => {
  const store = new Map();
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const [cmd, key, ...args] = JSON.parse(options.body);
    assert.equal(key, 'market-deck:btc-etf:v1');
    if (cmd === 'HVALS') return Response.json({ result: [...store.values()] });
    assert.equal(cmd, 'HSET');
    for (let i=0; i<args.length; i+=2) store.set(args[i],args[i+1]);
    return Response.json({ result: 1 });
  });
  const row = {date:'2026-12-01',net:100};
  await saveArchive([row]);
  await saveArchive([{...row, net:120}]);
  assert.deepEqual(await readArchive(), [{...row, net:120}]);
});

test('tautan berita hanya menuju sumber HTTPS yang diizinkan', () => {
  assert.equal(newsLink('https://news.google.com/rss/a'), 'https://news.google.com/rss/a');
  for (const url of ['invalid','http://news.google.com','https://example.org/']) assert.equal(newsLink(url), null);
});

test('jadwal 2027 unik dan cakupan sesuai per sumber', () => {
  assert.equal(new Set(calendar.events.map(e => e.id)).size, calendar.events.length);
  for (const source of calendar.sources) {
    const events = calendar.events.filter(e => e.source === source.id);
    assert.equal(events.at(-1).date, source.coverageThrough);
    assert.ok(events.some(e => e.date.startsWith('2027-01')));
  }
});

test('jumlah endpoint di README sesuai registry', () => {
  const registry = readFileSync('src/lib/market-data.js','utf8').split('const endpoints = {')[1].split('\n};')[0];
  const count = registry.match(/^  (?:'[^']+'|\w+):/gm).length;
  assert.ok(readFileSync('README.md','utf8').includes(count + ' endpoint'));
});
