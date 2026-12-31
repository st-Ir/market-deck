import { marketStatus } from './market-hours.mjs';

export const states = ['Live', 'Delayed', 'Stale', 'Market Closed', 'Unavailable'];
const sources = new Map();
const versions = new Map();
const lastStates = new Map();
const names = {
  'idx-live': 'BEI intraday', 'idx-summary': 'Net asing', 'idx-turnover': 'Nilai transaksi',
  'btc-ticker': 'BTC/USDT · Binance', 'market-news': 'Berita', 'economic-calendar': 'Kalender ekonomi',
  'idx-sectors': 'Sektor BEI', 'macro-id': 'Makro Indonesia', 'context-prices': 'Komoditas',
  'ihsg-ohlc': 'IHSG 1D', 'ihsg-ohlc-5m': 'IHSG 5m', 'btc-ohlc': 'BTC 1D', 'btc-ohlc-5m': 'BTC 5m',
};
const intraday = new Set(['idx-live','ihsg-ohlc','ihsg-ohlc-5m','idx-sectors','idx-sector-stocks']);
const history = new Set(['idx-summary','idx-turnover','btc-etf','btc-etf-turnover','vix','btc-m2','treasury-curve','economic-calendar','corporate-actions','fear-greed','btc-fear-greed','macro-scores','market-news','commodity-history']);
const clock = new Intl.DateTimeFormat('id-ID', { timeZone:'Asia/Jakarta', dateStyle:'medium', timeStyle:'medium' });
const stamp = time => Number.isFinite(time) ? clock.format(time) + ' WIB' : '—';

export function classify(row, now = Date.now(), open = marketStatus().state === 'open') {
  if (!row || row.missing) return 'Unavailable';
  if (row.failed || row.stale) return 'Stale';
  if (row.key === 'economic-calendar') {
    // A planned calendar is a published schedule, not an intraday quote.
    // The stated coverage date is inclusive in the dashboard's WIB calendar.
    const through = /^\d{4}-\d{2}-\d{2}$/.test(row.coverageThrough || '')
      ? Date.parse(row.coverageThrough + 'T00:00:00+07:00') + 86400000 : NaN;
    return Number.isFinite(through) && now < through ? 'Delayed' : 'Stale';
  }
  if (now - row.checked > row.limit * 2) return 'Stale';
  if (intraday.has(row.key) && !open) return 'Market Closed';
  if (row.observed && now - row.observed > row.limit * 2) return 'Stale';
  if (row.delay || history.has(row.key) || now - row.checked > row.limit ||
      (row.observed && now - row.observed > row.limit)) return 'Delayed';
  return 'Live';
}

export function sourceReading(key, part = '') {
  const row = sources.get(key + '/' + part);
  return row ? { ...row } : undefined;
}

export function sourceState(key, part = '') {
  return classify(sources.get(key + '/' + part));
}

function render() {
  if (typeof document === 'undefined') return;
  const host = document.getElementById('source-status');
  if (!host) return;
  const counts = new Map(states.map(state => [state, 0]));
  const rows = document.createDocumentFragment();
  const now = Date.now(), open = marketStatus().state === 'open';
  const sorted = [...sources.values()].sort((a,b) => a.name.localeCompare(b.name));
  for (const row of sorted) {
    const state = classify(row, now, open);
    counts.set(state, counts.get(state) + 1);
    const tr = document.createElement('tr');
    const cells = [row.name, state, row.period || stamp(row.observed), stamp(row.success)];
    for (const [index, value] of cells.entries()) {
      const cell = document.createElement('td');
      cell.textContent = value;
      if (index === 1) cell.dataset.feedState = state;
      tr.append(cell);
    }
    rows.append(tr);
  }
  host.querySelector('tbody').replaceChildren(rows);
  const badges = host.querySelector('.source-counts');
  badges.replaceChildren();
  for (const [state,count] of counts) {
    if (!count) continue;
    const badge = document.createElement('span');
    badge.dataset.feedState = state;
    badge.textContent = count + ' ' + state;
    badges.append(badge);
  }
  const a = sources.get('idx-summary/'), b = sources.get('idx-turnover/');
  host.querySelector('output').textContent = a?.period && b?.period && a.period !== b.period
    ? 'Periode BEI berbeda · Net asing ' + a.period + ' · Nilai transaksi ' + b.period : '';
  for (const key of ['context-prices', 'macro-id', 'idx-live']) {
    const signature = sorted.filter(row => row.key === key).map(row => classify(row, now, open)).join(',');
    if (lastStates.get(key) !== signature) {
      lastStates.set(key, signature);
      document.dispatchEvent(new Event('market-deck:status-' + key));
    }
  }
}

export function recordSource(key, data) {
  const previous = [...sources.entries()].filter(([,row]) => row.key === key);
  if (!data || data.status === 'unavailable') {
    if (!previous.length) sources.set(key + '/', { key, name: names[key] || key.toUpperCase(), missing:true });
    for (const [,row] of previous) row.failed = true;
    render();
    return;
  }
  if (key === 'btc-ticker' && (!data.lastPrice || !Number.isFinite(data.closeTime))) return recordSource(key, null);
  if (key !== 'btc-ticker' && data.schema !== 1 && !data.generatedAt && !data.refreshedAt) return recordSource(key, null);
  const checked = Date.parse(data.lastSuccessAt || data.refreshedAt || data.generatedAt) || data.closeTime || Date.now();
  const parts = data.quotes && key === 'context-prices' ? Object.entries(data.quotes)
    : key === 'macro-id' ? data.items.map(item => [item.key,item])
    : key === 'macro-scores' ? Object.entries(data.models)
    : key === 'economic-calendar' ? (data.sources || []).map(item => [item.id,item]) : [];
  for (const [id] of previous) sources.delete(id);
  if (!parts.length) parts.push(['',data]);
  for (const [part,item] of parts) {
    const id = key + '/' + part;
    const prior = previous.find(([old]) => old === id)?.[1];
    const scheduled = key === 'economic-calendar';
    const stale = data.stale || data.delivery === 'stale' || (item.status === 'stale' || item.state === 'stale') ||
      (!scheduled && ['snapshot','archive'].includes(data.delivery));
    const observed = Date.parse(item.observedAt) || data.closeTime ||
      (typeof item.asOf === 'string' && item.asOf.includes('T') ? Date.parse(item.asOf) : Date.parse(item.checkedAt));
    const period = item.asOf || item.released || item.coverageThrough || item.date || data.bars?.at(-1)?.time || data.points?.at(-1)?.date;
    const unavailable = item.status === 'unavailable' || item.state === 'unavailable' || item.value === null;
    const label = item.label || item.name || part.toUpperCase() || names[key] || key.replaceAll('-',' ').toUpperCase();
    const source = item.source || data.source || data.symbol;
    sources.set(id, {
      key, name: label + (typeof source === 'string' ? ' · ' + source : ''),
      missing: unavailable,
      coverageThrough: scheduled ? item.coverageThrough : undefined,
      checked, observed, stale, delay: item.delayMinutes || item.status === 'partial' ||
        (key === 'macro-id' && !item.live) || (key.startsWith('ihsg-ohlc') && !data.liveTime),
      period: observed && !item.coverageThrough ? stamp(observed) : typeof period === 'number' ? stamp((period - 25200)*1000) : period,
      success: scheduled ? Date.parse(item.checkedAt) : unavailable ? prior?.success : stale ? Date.parse(data.lastSuccessAt || item.checkedAt) || prior?.success || Date.parse(data.generatedAt) : checked,
      limit: Math.max(key === 'idx-live' || key === 'btc-ticker' ? 60000 : 120000, data.refreshAfterMs || 0),
    });
  }
  render();
}

export function reportStream(interval, at) {
  const key = 'btc-stream-' + interval;
  const id = key + '/';
  const prior = sources.get(id);
  if (!at) {
    if (prior) prior.failed = true;
  } else {
    if (prior && !prior.failed && at - prior.checked < 1000) return;
    sources.set(id, { key, name: 'Binance WebSocket · ' + interval, checked: at, observed: at, success: at, limit: 15000 });
  }
  render();
}

export function removeStream(interval) {
  if (sources.delete('btc-stream-' + interval + '/')) render();
}

// All dashboard HTTP reads pass through this adapter. Preserve the original Response for each widget.
export async function marketFetch(url, options) {
  const key = String(url).startsWith('/api/') ? String(url).slice(5).split('?')[0]
    : String(url).includes('/ticker/24hr') ? 'btc-ticker' : null;
  if (!key) return globalThis.fetch(url, options);
  const version = (versions.get(key) || 0) + 1;
  versions.set(key, version);
  let response;
  try {
    response = await globalThis.fetch(url, options);
    const data = response.ok ? await response.clone().json() : null;
    if (version === versions.get(key)) recordSource(key, data);
  } catch (error) {
    if (version === versions.get(key) && error.name !== 'AbortError') recordSource(key, null);
    if (!response) throw error;
  }
  return response;
}

if (typeof document !== 'undefined') setInterval(render, 15000);
