import { appendSignals, day, observe, pendingSymbols, signals } from '../lib/forward.mjs';

const storageKey = 'market-deck:smc:observations:v1';

export async function requestScan(params, signal) {
  const response = await fetch('/api/screener?' + new URLSearchParams(params), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]), cache:'no-store',
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Gagal memuat data.');
  return result;
}

export function readPersonal() {
  const entries = JSON.parse(localStorage.getItem(storageKey) || '[]');
  if (!Array.isArray(entries) || entries.some(item => !item.id || item.due?.length !== 4 || item.prices?.length !== 4)) {
    throw new Error('Jurnal lokal rusak.');
  }
  return entries;
}

function update(updater) {
  function write() {
    const next = updater(readPersonal());
    localStorage.setItem(storageKey, JSON.stringify(next));
    return next;
  }
  return navigator.locks ? navigator.locks.request(storageKey, write) : write();
}

export async function recordScan(market, batch) {
  const incoming = signals(market, batch.rows, batch.observedAt);
  if (!incoming.length) return 0;
  let count = 0;
  await update(items => {
    const saved = items.filter(item => batch.observedAt - item.detectedAt <= 90 * day);
    const next = appendSignals(saved,incoming);
    count = next.length - saved.length;
    return next;
  });
  return count;
}

// Resolve only observations already registered by a manual scan. A read of
// the results page must never create a signal from a historical candle.
export async function refreshPersonal(market, signal) {
  let items = readPersonal();
  if (!items.some(item => item.market === market)) return {entries:items, now:Date.now()};
  const {cutoff,list,symbolsPerBatch} = await requestScan({market},signal);
  const available = new Set(list.map(row => row.symbol));
  const symbols = pendingSymbols(items,market,cutoff).filter(s => available.has(s));
  for (let i = 0; i < symbols.length; i += symbolsPerBatch) {
    const batch = symbols.slice(i,i + symbolsPerBatch).join(',');
    const {rows} = await requestScan({market, symbols:batch, track:batch, at:cutoff},signal);
    signal.throwIfAborted();
    items = await update(latest => observe(latest,market,rows,cutoff));
  }
  return { entries:items.filter(item => cutoff - item.detectedAt <= 90 * day), now:cutoff };
}
