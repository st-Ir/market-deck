import { marketFetch as fetch, sourceState } from './data-status.mjs';
// Market status in the chart header: a symbol for the BEI session state (open,
// istirahat, belum buka, tutup, libur; the full text is the tooltip) and the
// latest price with today's change. IHSG from the BEI live feed (/api/idx-live),
// Bitcoin from Binance's public 24 h ticker, both every 15 s.
import { flashValue } from './flash.mjs';
import { marketStatus } from './market-hours.mjs';

const host = document.getElementById('market-status');
const BINANCE_TICKER = 'https://data-api.binance.vision/api/v3/ticker/24hr?symbol=BTCUSDT';
const price = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const failed = { ihsg: false, bitcoin: false };
const quotes = { ihsg: null, bitcoin: null };

const bitcoinView = () => document.getElementById('market-snapshot')?.dataset.market === 'bitcoin';

function render() {
  if (!host) return;
  const bitcoin = bitcoinView();
  const key = bitcoin ? 'bitcoin' : 'ihsg';
  const status = bitcoin
    ? { state: 'open', label: 'Kripto · 24 jam · Binance live' }
    : marketStatus();
  const quote = quotes[key];
  const state = sourceState(bitcoin ? 'btc-ticker' : 'idx-live');
  if (status.state === 'open' && (state !== 'Live' || failed[key] || !quote || Date.now() - quote.at > 120000)) {
    status.state = 'break';
    status.label = quote ? (state === 'Delayed' ? 'Delayed' : 'Stale') : 'Unavailable';
  }
  if (quote) status.label += ' · ' + quote.stamp + ' WIB';
  host.dataset.state = status.state;
  host.title = status.label;
  // Open keeps the pulsing dot; the other states get their own symbol.
  host.querySelector('i').innerHTML = status.state === 'open' ? '' : '<svg aria-hidden="true"><use href="#i-st-' + status.state + '"/></svg>';
  const text = host.querySelector('span');
  if (!quote) {
    text.innerHTML = '<span class="sr-only">' + status.label + '</span>—';
    return;
  }
  text.innerHTML = '<span class="sr-only">' + status.label + ' · </span><b class="ms-price">' + price.format(quote.value) + '</b>' +
    (Number.isFinite(quote.change) ? ' <em class="' + (quote.change >= 0 ? 'up' : 'down') + '">' + pct.format(quote.change) + '%</em>' : '');
  if (status.state === 'break' && !status.label.startsWith('Istirahat')) text.append(' · ' + status.label.split(' · ')[0]);
  flashValue(text.querySelector('.ms-price'), quote.value);
}

async function load() {
  const key = bitcoinView() ? 'bitcoin' : 'ihsg';
  const signal = AbortSignal.timeout(14000);
  try {
    if (key === 'bitcoin') {
      const t = await fetch(BINANCE_TICKER, { signal }).then((r) => (r.ok ? r.json() : null));
      if (!t?.lastPrice || !Number.isFinite(t.closeTime)) throw new Error();
      const stamp = new Date(t.closeTime).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
      quotes.bitcoin = { at: t.closeTime, stamp, value: Number(t.lastPrice), change: Number(t.priceChangePercent) };
    } else {
      const live = await fetch('/api/idx-live', { signal }).then((r) => (r.ok ? r.json() : null));
      if (!live || live.stale) throw new Error();
      const c = live?.indices?.COMPOSITE;
      const at = Date.parse(live.date + 'T' + live.time + ':00+07:00');
      if (!c?.current || !Number.isFinite(at)) throw new Error();
      quotes.ihsg = { at, stamp: live.date + ' ' + live.time, value: c.current, change: c.percent };
    }
    failed[key] = false;
  } catch { failed[key] = true; }
  render();
}

document.addEventListener('market-deck:market', () => setTimeout(() => { render(); load(); }, 0));
render();
load();
setInterval(render, 20000);
setInterval(load, 15000);
