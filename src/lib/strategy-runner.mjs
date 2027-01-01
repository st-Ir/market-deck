import { appendSignals, day, observe, pendingSymbols, signals } from './forward.mjs';
import { lastStockBar, screen } from './screener.mjs';
import { quarter } from './smc.mjs';

export function emptyLog() {
  return { version:1, updatedAt:null, markets:{}, entries:[] };
}

export function validateLog(log) {
  if (log?.version !== 1 || !Array.isArray(log.entries) || !log.markets ||
      !log.entries.every(item => item.id && item.due?.length === 4 && item.prices?.length === 4)) {
    throw new Error('Format jurnal tidak dikenali. Penulisan dibatalkan.');
  }
  return log;
}

export async function runStrategy(previous, read = screen, clock = Date.now) {
  validateLog(previous);
  let entries = previous.entries.filter(item => clock() - item.detectedAt <= 90 * day);
  const markets = { ...previous.markets };
  for (const market of ['crypto','stocks']) {
    const cutoff = Math.floor(clock() / quarter) * quarter;
    const closed = market === 'stocks' && lastStockBar(cutoff) + quarter !== cutoff;
    const tracked = new Set(pendingSymbols(entries, market, cutoff));
    const prior = markets[market];
    if (closed && (!tracked.size || (prior?.state === 'closed' && prior?.checkedAt >= cutoff - 6 * 3600000))) {
      markets[market] = { ...prior, state:'closed' };
      continue;
    }
    const status = { checkedAt:clock(), state:'unavailable', scanned:0, total:0, fresh:0, added:0 };
    markets[market] = status;
    try {
      const { list, asOf, symbolsPerBatch } = await read(new URLSearchParams({ market }));
      status.asOf = asOf;
      const queue = list.map(row => row.symbol).filter(s => !closed || tracked.has(s));
      queue.sort((a,b) => Number(tracked.has(b)) - Number(tracked.has(a)));
      status.total = queue.length;
      for (let i = 0; i < queue.length; i += symbolsPerBatch) {
        const batch = queue.slice(i, i + symbolsPerBatch);
        const data = await read(new URLSearchParams({
          market, at:cutoff, symbols:batch.join(','), track:batch.filter(s => tracked.has(s)).join(','),
        }));
        if (!data?.rows) break;
        const { rows, observedAt } = data;
        entries = observe(entries, market, rows, observedAt);
        const before = entries.length;
        if (!closed) entries = appendSignals(entries, signals(market,rows,observedAt));
        status.added += entries.length - before;
        status.scanned += rows.length;
        status.fresh += rows.filter(row => row.models && !row.delayed && row.time === asOf).length;
        if (data.retryAt > observedAt || observedAt >= cutoff + quarter) break;
      }
    } catch (error) {
      console.warn(market, 'Pemindaian terhenti.', error.message);
    }
    if (closed) status.state = 'closed';
    else if (status.fresh) status.state = status.scanned === status.total ? 'complete' : 'partial';
  }
  return {version:1, updatedAt:clock(), markets, entries};
}
