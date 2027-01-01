import { marketStatus } from '../client/market-hours.mjs';
import { quarter } from './smc.mjs';

export const horizons = [0, 1, 4, 16];
export const threshold = 4;
export const day = 86_400_000;

// These are observation times only. Never populate a price ahead of the close.
export function observationTimes(market, detectedAt) {
  let end = Math.floor(detectedAt / quarter) * quarter;
  const times = [];
  for (let i = 0; i < 30 * day / quarter && times.length <= horizons.at(-1); i++) {
    end += quarter;
    if (market === 'stocks' && marketStatus({}, end - quarter).state !== 'open') continue;
    times.push(end);
  }
  if (times.length <= horizons.at(-1)) throw new Error('Kalender perdagangan belum tersedia.');
  return horizons.map(i => times[i]);
}

export function signals(market, rows, detectedAt) {
  const fresh = Math.floor(detectedAt / quarter) * quarter;
  const events = new Map();
  for (const row of rows) {
    if (!row.models || row.reason || row.delayed || row.time !== fresh) continue;
    for (const hours of [1, 4]) {
      const model = row.models[hours];
      if (!model || !Number.isInteger(model.step) || model.step < threshold || model.step > 6 || !model.touch || !model.sweep ||
          !['bull','bear'].includes(model.bias) || model.touch >= fresh || model.sweep >= model.touch) continue;
      const id = [market, row.symbol, model.bias, model.sweep].join(':');
      const existing = events.get(id);
      if (existing) {
        existing.hours.push(hours);
        continue;
      }
      events.set(id, {
        id, market, symbol:row.symbol, bias:model.bias, hours:[hours], step:model.step,
        tags:model.tags, sweep:model.sweep, signalAt:row.time, signalPrice:row.close,
        detectedAt, due:observationTimes(market, detectedAt), prices:horizons.map(() => null),
      });
    }
  }
  return [...events.values()];
}

// Key by the liquidity sweep. Repeated scans, a later confirmation and H1/H4
// agreement never reprice a signal or improve its original score in hindsight.
export function appendSignals(entries, incoming) {
  const seen = new Set(entries.map(item => item.id));
  const additions = [];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    additions.push(item);
    seen.add(item.id);
  }
  return additions.length ? [...additions, ...entries] : entries;
}

export function pendingSymbols(entries, market, asOf) {
  const result = new Set();
  for (const item of entries) {
    if (item.market !== market || asOf - item.due.at(-1) > 9 * day) continue;
    if (item.due.some((time, i) => time <= asOf && item.prices[i] == null)) result.add(item.symbol);
  }
  return [...result];
}

export function observe(entries, market, rows, asOf) {
  const series = new Map(rows.filter(row => row.closes).map(row => [row.symbol,new Map(row.closes)]));
  return entries.map(item => {
    const closes = series.get(item.symbol);
    if (item.market !== market || !closes) return item;
    const prices = item.prices.map((saved, i) => {
      if (saved != null || item.due[i] > asOf || item.due[i] <= item.detectedAt) return saved;
      const price = closes.get(item.due[i]);
      return Number.isFinite(price) && price > 0 ? price : null;
    });
    return { ...item, prices };
  });
}

// Percent change in the direction of the setup, before fees or execution costs.
export function movement(item, index) {
  const base = item.prices[0], close = item.prices[index];
  if (!base || !close) return null;
  return (item.bias === 'bull' ? 1 : -1) * (close - base) / base * 100;
}

export function summarize(entries, index) {
  const changes = entries.map(item => movement(item,index)).filter(Number.isFinite);
  const count = changes.length;
  const aligned = changes.filter(value => value > 0).length;
  const flat = changes.filter(value => value === 0).length;
  return {
    count, aligned, flat, opposite:count - aligned - flat,
    average:count ? changes.reduce((sum, n) => sum + n, 0) / count : null,
    rate:count ? aligned / count * 100 : null,
  };
}
