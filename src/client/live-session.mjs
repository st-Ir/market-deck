import { sourceState } from './data-status.mjs';
import { watchBei, usableLiveTurnover } from './bei-snapshots.mjs';
// During the BEI session the NILAI TRANSAKSI card shows the live regular-market
// value from /api/idx-live instead of yesterday's end-of-day total, until BEI
// publishes the day's summary. Negotiated trades are not in the live feed.
import { flashValue } from './flash.mjs';

const trillion = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let live = null;

function overlay() {
  const card = document.querySelector('#market-snapshot[data-market="ihsg"] [data-metric="turnover"]');
  if (!card || !live) return;
  const daily = document.getElementById('turnover-period')?.dataset.period !== 'monthly';
  const eodDate = card.getAttribute('data-date');
  if (!daily || !eodDate || !usableLiveTurnover(live, eodDate)) {
    delete card.querySelector('.metric-delta').dataset.feedState;
    return;
  }
  const t = live.turnover;
  card.querySelector('.metric-value').replaceChildren(document.createTextNode(trillion.format(t.regularValue / 1e12)), Object.assign(document.createElement('span'), { textContent: ' T' }));
  flashValue(card.querySelector('.metric-value'), t.regularValue);
  const delta = card.querySelector('.metric-delta');
  const state = sourceState('idx-live');
  delta.textContent = state;
  delta.dataset.feedState = state;
  delta.style.color = '';
  delta.title = 'Nilai sesi berjalan belum sebanding dengan sesi penuh; Δ20H kembali setelah ringkasan BEI terbit.';
  const date = card.querySelector('.metric-date');
  date.textContent = live.date + ' · ' + live.time + ' WIB · reguler · ' + t.advancers + '↑ ' + t.decliners + '↓';
  date.title = 'Nilai transaksi pasar reguler sejauh ini (' + t.stocks + ' saham, ' + t.frequency.toLocaleString('id-ID') + ' transaksi). Negosiasi belum termasuk.';
}

function redraw() {
  document.dispatchEvent(new CustomEvent('market-deck:turnover-refresh'));
}
document.addEventListener('market-deck:status-idx-live', redraw);
document.addEventListener('market-deck:turnover-drawn', overlay);
document.addEventListener('market-deck:market', () => setTimeout(redraw, 0));
watchBei('idx-live', snapshot => {
  live = snapshot;
  redraw();
});
