import { marketStatus } from '../client/market-hours.mjs';
import { analyse, quarter } from './smc.mjs';

const binance = 'https://data-api.binance.vision/api/v3/';
const markets = new Map();
const cache = new Map();
const cooldown = new Map();
const symbolsPerBatch = 16;
const minute = 60_000;

async function json(url, market) {
  if (Date.now() < cooldown.get(market)) throw new Error('rate');
  const response = await fetch(url, {
    cache: 'no-store', signal: AbortSignal.timeout(9000),
    headers: { 'user-agent': 'Mozilla/5.0' },
  });
  if (response.status === 429 || response.status === 418) {
    const seconds = Number(response.headers.get('retry-after')) || 60;
    cooldown.set(market, Date.now() + Math.max(60, seconds) * 1000);
    throw new Error('rate');
  }
  if (response.status === 404) throw new Error('missing');
  if (!response.ok) throw new Error('source');
  return response.json();
}

async function instruments(market) {
  if (market === 'stocks') {
    const data = await json('https://idx.id/primary/StockData/GetSecuritiesStock?start=0&length=9999', market);
    return data.data.filter(row => /^[A-Z]{4}$/.test(row.Code)).map(row => ({symbol: row.Code, name: row.Name}));
  }
  const data = await json(binance + 'exchangeInfo?permissions=SPOT', market);
  const quotes = ['USDT', 'USDC', 'BTC', 'ETH', 'BNB'];
  const rank = quote => quotes.includes(quote) ? quotes.indexOf(quote) : quotes.length;
  const pairs = new Map();
  for (const { symbol, baseAsset, quoteAsset, status, isSpotTradingAllowed } of data.symbols) {
    if (status !== 'TRADING' || !isSpotTradingAllowed) continue;
    const current = pairs.get(baseAsset);
    if (!current || rank(quoteAsset) < rank(current.quote)) {
      pairs.set(baseAsset, {symbol, name: baseAsset, quote: quoteAsset});
    }
  }
  return [...pairs.values()];
}

async function universe(market) {
  let hit = markets.get(market);
  if (!hit || hit.until <= Date.now()) {
    const request = instruments(market).then(rows => {
      if (!rows.length) throw new Error('empty');
      return rows.sort((a,b) => a.symbol.localeCompare(b.symbol));
    }).catch(error => {
      markets.delete(market);
      throw error;
    });
    hit = { until: Date.now() + 30 * minute, request };
    markets.set(market, hit);
  }
  return hit.request;
}

async function history(symbol, market, cutoff) {
  if (market === 'crypto') {
    const rows = await json(binance + 'klines?symbol=' + encodeURIComponent(symbol) +
      '&interval=15m&limit=1000&endTime=' + (cutoff - 1), market);
    return rows.map(([time, open, high, low, close]) =>
      ({time, open: Number(open), high: Number(high), low: Number(low), close: Number(close)}));
  }
  const data = await json('https://query1.finance.yahoo.com/v8/finance/chart/' + symbol + '.JK?range=1mo&interval=15m', market);
  const result = data.chart?.result?.[0];
  if (!result?.timestamp?.length) return [];
  const q = result.indicators.quote[0];
  return result.timestamp.map((t, i) => ({
    time: t * 1000, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i],
  }));
}

function sessionMinute(time) {
  return ((time / minute) + 420) % 1440;
}

function regularBar(time) {
  const minutes = sessionMinute(time);
  const friday = new Date(time).getUTCDay() === 5;
  return (minutes >= 540 && minutes < (friday ? 690 : 720)) ||
    (minutes >= (friday ? 840 : 780) && minutes < 960);
}

export function closedBars(rows, stocks, cutoff) {
  const valid = new Map();
  for (const bar of rows) {
    const { time, open, high, low, close } = bar;
    if (!Number.isFinite(time) || time % quarter !== 0 || time + quarter > cutoff || (stocks && !regularBar(time))) continue;
    if (![open, high, low, close].every(Number.isFinite) || low <= 0 ||
        low > Math.min(open, close) || high < Math.max(open, close)) continue;
    valid.set(time, bar);
  }
  return [...valid.values()].sort((a,b) => a.time - b.time);
}

// The reference follows completed trading slots across lunch, weekends and IDX holidays.
export function lastStockBar(cutoff) {
  for (let i = 0; i < 21; i++) {
    const day = Math.floor((cutoff + 420 * minute) / 86400000) * 86400000 - i * 86400000;
    if (marketStatus({}, day + 180 * minute).state !== 'open') continue;
    for (let slot = day + 525 * minute; slot >= day + 120 * minute; slot -= quarter) {
      if (slot + quarter <= cutoff && regularBar(slot)) return slot;
    }
  }
  throw new Error('session');
}

async function evaluate(symbol, market, cutoff, expected, track) {
  const stocks = market === 'stocks';
  const bars = closedBars(await history(symbol, market, cutoff), stocks, cutoff);
  const last = bars.at(-1);
  if (!last) return {symbol, reason: 'Tidak ada candle'};
  const row = {symbol, close: last.close, time: last.time + quarter};
  // Only return history for instruments with outstanding observations.
  if (track) row.closes = bars.map(bar => [bar.time + quarter, bar.close]);
  if (last.time < expected - (stocks ? 2 * quarter : 0)) return {...row, reason:'Data tertinggal'};
  if (bars.length < 48) return {...row, reason:'Riwayat kurang'};
  const models = analyse(bars, stocks, last.time + quarter);
  return { ...row, delayed: last.time < expected, models };
}

function scanOne(symbol, market, cutoff, expected, track) {
  const key = market + ':' + symbol + (track ? ':track' : '');
  const hit = cache.get(key);
  if (hit?.cutoff === cutoff && hit.until > Date.now()) return hit.request;
  const entry = { cutoff, until: cutoff + quarter };
  entry.request = evaluate(symbol, market, cutoff, expected, track).then(row => {
    if (row.reason || row.delayed) entry.until = Date.now() + minute;
    return row;
  }).catch(error => {
    if (cache.get(key) === entry) cache.delete(key);
    if (error.message === 'missing') return {symbol, reason:'Simbol tidak tersedia'};
    return { symbol, reason: error.message === 'rate' ? 'Batas sumber' : 'Sumber gagal' };
  });
  cache.set(key, entry);
  return entry.request;
}

export async function screen(params) {
  const market = params.get('market');
  if (!['stocks','crypto'].includes(market)) return null;
  const list = await universe(market);
  const cutoff = Math.floor(Date.now() / quarter) * quarter;
  if (!params.has('symbols')) {
    const asOf = market === 'stocks' ? lastStockBar(cutoff) + quarter : cutoff;
    return {list, cutoff, asOf, symbolsPerBatch};
  }
  const symbols = [...new Set(params.get('symbols').split(','))];
  const allowed = new Set(list.map(row => row.symbol));
  if (symbols.length > symbolsPerBatch || symbols.some(symbol => !allowed.has(symbol))) return null;
  const at = Number(params.get('at'));
  if (at !== cutoff && at !== cutoff - quarter) return {expired:true};
  const expected = market === 'stocks' ? lastStockBar(at) : at - quarter;
  const tracked = new Set(params.get('track')?.split(','));
  const rows = [];
  for (let i = 0; i < symbols.length; i += 8) {
    const batch = symbols.slice(i, i + 8);
    rows.push(...await Promise.all(batch.map(symbol => scanOne(symbol, market, at, expected, tracked.has(symbol)))));
  }
  return {rows, expected, observedAt:Date.now(), retryAt: cooldown.get(market) || null};
}
