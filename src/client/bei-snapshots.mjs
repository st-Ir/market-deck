import { recordSource } from './data-status.mjs';
import { jakartaNow, marketStatus } from './market-hours.mjs';

const dailyKeys = new Set(['idx-summary', 'idx-turnover']);
const intervals = { 'idx-summary': 60000, 'idx-turnover': 60000, 'idx-live': 15000 };
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

// One accepted version per feed per tab. Views, dialogs and CSV all consume
// the same data rather than polling different serverless instances.
export function createBeiSnapshots(request, report = () => {}) {
  const entries = new Map();
  function entry(key) {
    if (!entries.has(key)) entries.set(key, { data: null, failed: false, pending: null, listeners: new Set() });
    return entries.get(key);
  }
  function subscribe(key, listener) {
    const state = entry(key);
    state.listeners.add(listener);
    listener(state.data, state.failed);
    return () => state.listeners.delete(listener);
  }
  function valid(key, data) {
    if (data?.schema !== 1 || data.status === 'unavailable') return false;
    if (dailyKeys.has(key)) return data.unit === 'IDR' && datePattern.test(data.asOf) &&
      Array.isArray(data.points) && data.points.length > 0 &&
      data.points.at(-1)?.date === data.asOf &&
      data.points.every((p, i) => datePattern.test(p.date) && (!i || p.date > data.points[i - 1].date));
    return key === 'idx-live' && datePattern.test(data.date) && data.turnover &&
      typeof data.turnover === 'object';
  }
  function refresh(key) {
    const state = entry(key);
    if (state.pending) return state.pending;
    state.pending = Promise.resolve().then(() => request(key)).then(data => {
      if (!valid(key, data)) throw new Error('Invalid BEI response');
      // A different serverless instance can return an older session even
      // after a newer one was displayed. Keep the most recent accepted day.
      if (dailyKeys.has(key) && state.data) {
        const old = state.data;
        const previousTime = Date.parse(old.refreshedAt || old.generatedAt);
        const nextTime = Date.parse(data.refreshedAt || data.generatedAt);
        if (data.asOf < old.asOf || (data.asOf === old.asOf &&
            Number.isFinite(nextTime) && Number.isFinite(previousTime) && nextTime < previousTime)) {
          throw new Error('Older BEI snapshot');
        }
      }
      state.data = data;
      state.failed = false;
      report(key, data);
    }).catch(() => {
      state.failed = true;
      // Retain the accepted EOD history but never keep a failed live overlay.
      if (!dailyKeys.has(key)) state.data = null;
      report(key, null);
    }).finally(() => {
      state.pending = null;
      // Snapshot listeners must all see the same accepted data before the
      // browser can paint the card or initiate a new CSV download.
      for (const listener of state.listeners) {
        try { listener(state.data, state.failed); }
        catch (error) { console.error('Gagal memperbarui tampilan BEI', key, error); }
      }
    });
    return state.pending;
  }
  return { subscribe, refresh };
}

const store = createBeiSnapshots(async key => {
  const response = await globalThis.fetch('/api/' + key, { signal: AbortSignal.timeout(14000) });
  if (!response.ok) throw new Error('BEI unavailable');
  return response.json();
}, recordSource);
const started = new Set();

export function watchBei(key, listener) {
  const unsubscribe = store.subscribe(key, listener);
  if (!started.has(key)) {
    started.add(key);
    store.refresh(key);
    setInterval(() => store.refresh(key), intervals[key]);
  }
  return unsubscribe;
}

export function usableLiveTurnover(feed, eodDate, ms = Date.now()) {
  const t = feed?.turnover;
  const today = jakartaNow(ms);
  const trading = marketStatus({}, ms);
  const time = /^\d{2}:\d{2}$/.test(feed?.time || '') ? Date.parse(feed.date + 'T' + feed.time + ':00+07:00') : NaN;
  return !!(t && !feed.stale && !['stale','archive','snapshot'].includes(feed.delivery) && feed.date === today.date &&
    feed.date > eodDate && trading.state !== 'holiday' && today.weekday >= 1 && today.weekday <= 5 &&
    trading.state !== 'pre' && Number.isFinite(time) && time <= ms &&
    Number.isFinite(t.regularValue) && t.regularValue > 0 &&
    Number.isFinite(t.stocks) && t.stocks > 0 &&
    Number.isFinite(t.frequency) && t.frequency > 0);
}
