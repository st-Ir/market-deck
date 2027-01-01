import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, higherBars, quarter, trend } from '../src/lib/smc.mjs';
import { closedBars, lastStockBar, screen } from '../src/lib/screener.mjs';

const candle = (open, high, low, close) => ({ open, high, low, close });
const flat = price => candle(price, price + 0.1, price - 0.1, price);
const start = Date.parse('2026-11-01T00:00:00Z');
const timed = (bars, from = start) => bars.map((bar, i) => ({ ...bar, time: from + i * quarter }));

function sequence() {
  const history = [110,115,120,105,95,90,101,111,140,118,111,96,98,99]
    .flatMap(price => Array.from({ length:16 }, () => flat(price)));
  const formation = [
    flat(102), flat(101), flat(101), candle(101,102,100,101),
    flat(102), flat(103), flat(104), flat(103), flat(102), candle(101,102,100,101),
    flat(102), flat(103), flat(104), candle(103,105,102,104), flat(103), flat(102),
    candle(102,103,99,101),   // sweep below both equal lows, body holds
    candle(101,109,100,108),  // close above 105
    candle(108,111,106,110),  // 103–106 gap
    candle(110,111,105,107),  // first retest and rejection
    candle(107,112,106,111),  // engulfing
  ];
  return timed(history.concat(formation));
}
const model = bars => analyse(bars, false, bars.at(-1).time + quarter)[4];

test('complete bullish sequence, first retest, opposite liquidity and symmetric bearish setup', () => {
  const bars = sequence();
  const buy = model(bars);
  assert.equal(buy.step, 6);
  assert.equal(buy.bias, 'bull');
  assert.ok(['EQL','SSL','MSS','FVG','RBS'].every(tag => buy.tags.includes(tag)));
  assert.deepEqual(buy.zone, {type:'FVG', low:103, high:106});
  assert.equal(buy.extreme, 99);
  assert.equal(buy.target, 140.1);
  const sell = model(bars.map(b => ({
    time:b.time, open:300-b.open, high:300-b.low, low:300-b.high, close:300-b.close,
  })));
  assert.equal(sell.step, 6);
  assert.equal(sell.bias, 'bear');
  assert.ok(['EQH','BSL','MSS','SBR'].every(tag => sell.tags.includes(tag)));
  assert.equal(sell.extreme, 201);
  assert.equal(sell.target, 159.9);
});

test('wait for a closed confirmation and ignore a previously consumed zone', () => {
  const bars = sequence();
  assert.equal(model(bars.slice(0,-4)).step, 2);
  assert.equal(model(bars.slice(0,-2)).step, 3);
  assert.equal(model(bars.slice(0,-1)).step, 4);
  assert.notEqual(model(timed([...bars,flat(112),flat(110),flat(108),...bars.slice(-2)])).step,6);
});

test('body break invalidates a sweep, wick alone cannot establish MSS', () => {
  const bars = sequence();
  bars.at(-5).close = 99.5;
  assert.ok(model(bars).step < 2);
  const wick = sequence().slice(0,-3);
  wick.at(-1).close = 104;
  assert.equal(model(wick).step,2);
});

test('Quasimodo pullback to the shoulder and invalidation below the head', () => {
  const bars = sequence();
  bars.at(-2).low = 99.8;
  assert.ok(model(bars).tags.includes('QM'));
  bars.at(-1).low = 98;
  bars.at(-1).close = 98;
  assert.ok(!model(bars).tags.includes('QM'));
  assert.notEqual(model(bars).step,6);
});

test('an order block can confirm independently of a gap, a close back below invalidates the flip', () => {
  const bars = sequence();
  bars.at(-3).low = 103;
  bars.at(-2).low = 101.5;
  const match = model(bars);
  assert.deepEqual(match.zone, { type:'OB', low:101, high:102 });
  assert.equal(match.step,6);
  assert.ok(!match.tags.includes('FVG'));
  bars.at(-2).close = 100;
  bars.at(-2).low = 99.5;
  const broken = model(bars);
  assert.ok(!broken.tags.includes('RBS'));
  assert.notEqual(broken.step,6);
});

test('confirmation without an untouched target stays off the complete list', () => {
  const bars = sequence();
  bars.at(-1).high = 145;
  const match = model(bars);
  assert.equal(match.step,5);
  assert.equal(match.target,undefined);
});

test('higher bias uses completed swings and body breaks', () => {
  const bars = [110,115,120,105,95,90,101,111,140,118,111,96,98,99].map(flat);
  assert.equal(trend(bars).bias,'bull');
  assert.equal(trend([...bars,candle(100,145,97,115)]).bos,false);
  assert.equal(trend([...bars,flat(145)]).bos,true);
  assert.equal(trend([...bars,flat(90)]).change,'CHoCH');
  assert.equal(trend(Array(15).fill(flat(90))).bias,'unknown');
});

test('exclude incomplete candles, invalid OHLC, duplicates and IDX lunch', () => {
  const at = Date.parse('2026-12-30T04:45Z');
  const bars = timed([flat(100),flat(110),flat(120),flat(130),flat(140),flat(150),flat(160)],at);
  const dirty = [...bars,bars[0],{...bars[5],low:null}];
  assert.deepEqual(closedBars(dirty,true,at + 6*quarter), [bars[0],bars[5]]);
  assert.equal(higherBars(bars,1,false,at + 4*quarter).length,0);
  assert.equal(higherBars(bars,1,false,at + 5*quarter).length,1);
  assert.equal(lastStockBar(Date.parse('2026-12-31T09:00Z')), Date.parse('2026-12-30T08:45Z'));
});

test('screener rejects unknown symbols and bounds batches to its provider list', async t => {
  let calls = 0;
  t.mock.method(globalThis,'fetch',async () => {
    calls++;
    return Response.json({data:[{Code:'BBCA',Name:'BCA'}]});
  });
  const {cutoff} = await screen(new URLSearchParams({market:'stocks'}));
  assert.equal(await screen(new URLSearchParams({market:'other'})),null);
  assert.equal(await screen(new URLSearchParams({market:'stocks',symbols:'XXXX',at:cutoff})),null);
  assert.deepEqual(await screen(new URLSearchParams({market:'stocks',symbols:'BBCA',at:0})),{expired:true});
  assert.equal(calls,1);
});
