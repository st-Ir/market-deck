'use client';

import { useEffect, useState } from 'react';
import { readPersonal, refreshPersonal } from '@/client/strategy-journal.mjs';
import { horizons, movement, summarize } from '@/lib/forward.mjs';

const wib = new Intl.DateTimeFormat('id-ID', {
  timeZone:'Asia/Jakarta', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23',
});
const stamp = time => time ? wib.format(time) : '—';
const price = number => number == null ? '—' : number.toLocaleString('id-ID',{maximumFractionDigits:12});
const pct = value => value == null ? '—' : value.toLocaleString('id-ID',{
  signDisplay:'exceptZero',minimumFractionDigits:2,maximumFractionDigits:2,
}) + '%';
const color = n => n > 0 ? 'bull' : n < 0 ? 'bear' : undefined;
const statuses = {
  complete:'Pemindaian selesai', closed:'Pasar tutup', partial:'Pemindaian sebagian', unavailable:'Data gagal dimuat',
};

function useJournal(market, personal) {
  const [log,setLog] = useState(null);
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(true);
  const [revision,setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let timer;
    async function load() {
      setLoading(true);
      try {
        let next;
        if (personal) {
          setLog({ entries:readPersonal(), now:Date.now() });
          next = await refreshPersonal(market,signal);
        } else {
          const response = await fetch('/api/strategy',{cache:'no-store',signal});
          if (!response.ok) throw new Error('strategy');
          next = await response.json();
        }
        if (!signal.aborted) {
          setLog(next);
          setError('');
        }
      } catch {
        if (!signal.aborted) setError(personal ? 'Jurnal browser gagal diperbarui.' : 'Jurnal otomatis gagal dimuat.');
      } finally {
        if (!signal.aborted) {
          setLoading(false);
          timer = setTimeout(load, 60_000);
        }
      }
    }
    load();
    return () => { clearTimeout(timer); controller.abort(); };
  },[market,personal,revision]);
  return {log,error,loading,refresh:() => setRevision(value => value + 1)};
}

function Observation({item,index,now}) {
  const result = movement(item,index);
  const bullish = item.bias === 'bull';
  const missing = item.due[0] <= now && !item.prices[0] || item.due[index] <= now && !item.prices[index];
  const state = missing ? 'Data belum ada' : !item.prices[0] ? 'Menunggu acuan' : 'Menunggu candle';
  return (
    <details className="scan-row">
      <summary>
        <strong>{item.symbol}<small>{stamp(item.detectedAt)}</small></strong>
        <span data-bias={item.bias}>{bullish ? 'Bullish' : 'Bearish'}<small>{item.hours.map(h => 'H' + h).join(' + ')} · {item.step}/6</small></span>
        <span>{price(item.prices[0])}<small>{item.prices[0] && stamp(item.due[0])}</small></span>
        <span data-bias={color(result)}>{result == null ? state : pct(result)}
          <small>{result != null && (result > 0 ? 'Searah' : result < 0 ? 'Berlawanan' : 'Datar')}</small>
        </span>
        <span aria-hidden="true">⌄</span>
      </summary>
      <div className="scan-detail">
        <dl>
          <div><dt>Candle sinyal</dt><dd>{price(item.signalPrice)} · {stamp(item.signalAt)}</dd></div>
          <div><dt>Pola saat terdeteksi</dt><dd>{item.tags.join(' · ')}</dd></div>
          <div><dt>Harga acuan</dt><dd>{item.prices[0] ? price(item.prices[0]) + ' · ' + stamp(item.due[0]) : 'Menunggu penutupan'}</dd></div>
          {horizons.map((n,i) => i > 0 && <div key={n}>
            <dt>Setelah {n} candle M15</dt>
            <dd>{item.prices[i] ? price(item.prices[i]) + ' · ' + stamp(item.due[i]) : item.due[i] > now ? 'Menunggu' : 'Data belum ada'}</dd>
            <dd data-bias={color(movement(item,i))}>{pct(movement(item,i))}</dd>
          </div>)}
        </dl>
      </div>
    </details>
  );
}

export default function StrategyResults({market,tab,onChange}) {
  const personal = tab === 'personal';
  const {log,error,loading,refresh} = useJournal(market, personal);
  const [index,setIndex] = useState(3);
  const [score,setScore] = useState(0);
  const [bias,setBias] = useState('');
  const [search,setSearch] = useState('');
  const [limit,setLimit] = useState(40);
  const status = log?.markets?.[market];
  const stale = log?.updatedAt && log.now - log.updatedAt > 45 * 60000;
  const items = (log?.entries || []).filter(item => item.market === market && (!score || item.step === score) &&
    (!bias || item.bias === bias) && item.symbol.includes(search.trim().toUpperCase()))
    .sort((a,b) => b.detectedAt - a.detectedAt);
  const stats = summarize(items,index);
  const ready = personal ? !!log : !!log?.updatedAt;

  return (
    <div className="scan-workspace journal">
      <div className="scan-toolbar">
        <div>
          <h3>Hasil strategi <small>≥ 4/6 · M15</small></h3>
          <p>Harga penutupan aktual · {market === 'stocks' ? 'Yahoo Finance' : 'Binance Spot'} · WIB</p>
        </div>
        <button className="trading-button" disabled={loading} onClick={refresh}>{loading ? 'Memuat…' : 'Perbarui'}</button>
      </div>
      <div className="scan-groups" role="group" aria-label="Sumber hasil">
        <button aria-pressed={!personal} onClick={() => onChange('auto')}>Otomatis</button>
        <button aria-pressed={personal} onClick={() => onChange('personal')}>Pindaian saya</button>
      </div>
      <div className="journal-status" role="status">
        {error && <p className="scan-error">{error} Data yang sudah tersimpan tetap ditampilkan.</p>}
        {personal ? 'Hanya di browser ini · Harga diperbarui saat jurnal dibuka.' :
          log?.updatedAt ? <>
            <p>{stale ? 'Pembaruan terlambat' : statuses[status?.state]} · Jurnal {stamp(log.updatedAt)} WIB</p>
            {status?.state !== 'closed' && status?.total > 0 &&
              <p>{status.scanned}/{status.total} dipindai · {status.fresh} sesuai periode · {status.added} baru · Candle {stamp(status.asOf)}</p>}
          </> : !error && (loading ? 'Memuat jurnal…' : 'Menunggu pemindaian otomatis pertama.')}
      </div>
      <div className="scan-filters">
        <label>Simbol<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari simbol" /></label>
        <label>Skor awal<select value={score} onChange={e => setScore(Number(e.target.value))}>
          <option value={0}>≥ 4/6</option>{[4,5,6].map(n => <option key={n} value={n}>{n}/6</option>)}
        </select></label>
        <label>Arah<select value={bias} onChange={e => setBias(e.target.value)}>
          <option value="">Semua</option><option value="bull">Bullish</option><option value="bear">Bearish</option>
        </select></label>
        <label>Ukur setelah<select value={index} onChange={e => setIndex(Number(e.target.value))}>
          {horizons.map((n,i) => i > 0 && <option key={n} value={i}>{n} candle</option>)}
        </select></label>
      </div>
      <dl className="journal-stats">
        <div><dt>Setup</dt><dd>{ready ? items.length : '—'}</dd></div>
        <div><dt>Terukur</dt><dd>{ready ? stats.count : '—'}</dd></div>
        <div><dt>Searah</dt><dd>{stats.rate == null ? '—' : stats.rate.toFixed(1).replace('.',',') + '%'}</dd></div>
        <div><dt>Rata-rata hasil</dt><dd data-bias={color(stats.average)}>{pct(stats.average)}</dd></div>
      </dl>
      {stats.count > 0 && <p className="journal-caption">{stats.aligned} searah · {stats.opposite} berlawanan · {stats.flat} datar · {items.length - stats.count} belum terukur</p>}
      <div className="scan-results">
        {items.length ? <>
          <div className="scan-columns"><span>Simbol · WIB</span><span>Arah · Skor</span><span>Acuan</span><span>Hasil · {horizons[index]} candle</span></div>
          {items.slice(0,limit).map(item => <Observation key={item.id} item={item} index={index} now={log.now} />)}
          {items.length > limit && <button className="scan-single" onClick={() => setLimit(limit + 40)}>Tampilkan lebih banyak</button>}
        </> : ready && !loading && !error && <p className="scan-empty">Belum ada setup yang cocok. Sinyal lama tidak ditambahkan ke jurnal.</p>}
      </div>
      <p className="journal-caption">Acuan memakai penutupan M15 pertama setelah deteksi. Positif berarti harga bergerak searah bias. Hanya hasil terukur yang masuk statistik. Tidak ada order atau laba akun.</p>
      <details className="scan-rules">
        <summary>Cara kerja pencatatan otomatis</summary>
        <p>Jadwal pemindaian setiap 15 menit dapat terlambat. Pencatatan mulai saat bias, sweep, MSS dan retest zona pertama terpenuhi. Skor 4/6 masih menunggu konfirmasi. Satu sweep per simbol dan arah dicatat sekali. Skor awal tetap meski sinyal kemudian berubah.</p>
        <p>Jurnal otomatis dan pindaian pribadi terpisah. Masing-masing menampilkan 90 hari terakhir. Candle lama, data tertunda dan periode yang terlewat tidak membuat setup baru.</p>
        <p>Perubahan dihitung dari acuan ke harga penutupan setelah 1, 4 atau 16 candle perdagangan. Sesi istirahat dan hari libur IDX dilewati. Untuk bearish, tanda perubahan dibalik. Harga kosong tidak diganti candle lain. Perubahan ini belum memperhitungkan biaya atau selisih eksekusi.</p>
      </details>
    </div>
  );
}
