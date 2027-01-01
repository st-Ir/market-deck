import test from 'node:test';
import assert from 'node:assert/strict';
import { quarter as q } from '../src/lib/smc.mjs';
import { appendSignals, movement, observationTimes, observe, pendingSymbols, signals, summarize } from '../src/lib/forward.mjs';
import { emptyLog, runStrategy, validateLog } from '../src/lib/strategy-runner.mjs';

const end = Date.parse('2027-01-01T06:45Z');
const seen = end + 100_000;
function setup(step=4, bias='bull') {
  return { step, bias, tags:['SSL','MSS','FVG'], sweep:end - q * 7, touch:end - q };
}
function row(step=4, bias='bull') {
  return {symbol:'TESTUSDT', time:end, close:100, models:{1:setup(step,bias),4:setup(step,bias)}};
}
const signal = () => signals('crypto',[row()],seen)[0];

test('4/6 starts one observation per sweep, locked to its first score and detection time', () => {
  for (const score of [4,5,6]) assert.equal(signals('crypto',[row(score)],seen)[0].step,score);
  assert.deepEqual(signals('crypto',[row(3),{...row(),delayed:true},{...row(),time:end-q}],seen),[]);
  assert.deepEqual(signals('crypto',[row()],end+q),[]);
  const first = signal();
  assert.deepEqual(first.hours,[1,4]);
  assert.deepEqual(first.prices,[null,null,null,null]);
  const next = appendSignals([first],signals('crypto',[row(6)],seen+5000));
  assert.deepEqual(next,[first]);
  assert.equal(next[0].step,4);
  assert.equal(next[0].detectedAt,seen);
  assert.equal(appendSignals(next,signals('crypto',[row(4,'bear')],seen)).length,2);
});

test('no entry at signal close, no use of future candles or substitutions, first observation wins', () => {
  const item = signal();
  assert.deepEqual(item.due,[1,2,5,17].map(n => end+n*q));
  assert.deepEqual(pendingSymbols([item],'crypto',end),[]);
  assert.deepEqual(pendingSymbols([item,item],'crypto',end+q),[item.symbol]);
  const bars = [{symbol:item.symbol,closes:[[end,100],[end+q,200],[end+2*q,210],[end+4*q,150],[end+17*q,190]]}];
  assert.deepEqual(observe([item],'crypto',bars,end+q-1),[item]);
  const partial = observe([item],'crypto',bars,end+2*q);
  assert.deepEqual(partial[0].prices,[200,210,null,null]);
  assert.equal(movement(partial[0],1),5);
  assert.equal(movement(partial[0],2),null);
  const final = observe(partial,'crypto',[{...bars[0],closes:[...bars[0].closes,[end+q,99]]}],end+17*q);
  assert.deepEqual(final[0].prices,[200,210,null,190]);
  assert.equal(movement(final[0],3),-5);
  assert.equal(movement({...final[0],bias:'bear'},3),5);
  assert.deepEqual(observe([item],'stocks',bars,end+17*q),[item]);
});

test('missing baseline and unresolved horizons are excluded, flat moves stay measured', () => {
  const sample = (...prices) => ({...signal(),prices});
  const items = [sample(null,105),sample(100,null),sample(100,110),sample(100,100),sample(100,95)];
  assert.deepEqual(summarize(items,1),{count:3,aligned:1,flat:1,opposite:1,rate:1/3*100,average:5/3});
  assert.equal(summarize(items,3).average,null);
  assert.equal(summarize([],3).rate,null);
});

test('IDX observation times skip lunch, weekends and exchange holidays', () => {
  const times = date => observationTimes('stocks', Date.parse(date)).map(t => new Date(t).toISOString().slice(0,16));
  assert.deepEqual(times('2026-12-30T08:56Z').slice(0,2),['2026-12-30T09:00','2027-01-04T02:15']);
  assert.deepEqual(times('2027-01-04T04:52Z').slice(0,2),['2027-01-04T05:00','2027-01-04T06:15']);
  assert.deepEqual(times('2027-01-08T04:29Z').slice(0,2),['2027-01-08T04:30','2027-01-08T07:15']);
  assert.equal(observationTimes('crypto',end)[0],end+q);
});

test('scheduler skips IDX on a holiday, catches up exact settled closes and never backfills entries', async () => {
  const calls = [];
  let now = seen;
  const read = async params => {
    assert.equal(params.get('market'),'crypto');
    if (!params.has('symbols')) return {list:[{symbol:'TESTUSDT'}],symbolsPerBatch:16,asOf:now};
    calls.push(params.get('track'));
    return { observedAt:now,rows:[{...row(),closes:[[end+q,110],[end+2*q,100]]}] };
  };
  const first = await runStrategy(emptyLog(),read,()=>now);
  assert.equal(first.markets.stocks.state,'closed');
  assert.equal(first.markets.crypto.added,1);
  assert.deepEqual(first.entries[0].prices,[null,null,null,null]);
  now += 2*q;
  const next = await runStrategy(first,read,()=>now);
  assert.deepEqual(calls,['','TESTUSDT']);
  assert.equal(next.entries.length,1);
  assert.equal(next.markets.crypto.added,0);
  assert.deepEqual(next.entries[0].prices,[110,100,null,null]);
  assert.equal((await runStrategy(emptyLog(),read,()=>now)).entries.length,0);
});

test('an unavailable feed cannot overwrite an outstanding observation or fabricate performance', async () => {
  const log = {...emptyLog(), entries:[signal()]};
  const result = await runStrategy(log,async () => ({list:[], symbolsPerBatch:16}),()=>seen+q);
  assert.deepEqual(result.entries,log.entries);
  assert.equal(result.markets.crypto.state,'unavailable');
  assert.throws(() => validateLog({version:1,markets:{},entries:[{}]}));
});
