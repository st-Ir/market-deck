'use client';

import { requestScan as request, recordScan } from '@/client/strategy-journal.mjs';
import { useEffect, useRef, useState } from 'react';

const patterns = [
  ['SSL','Sweep SSL'], ['BSL','Sweep BSL'], ['EQL','Equal Low'], ['EQH','Equal High'],
  ['MSS','MSS'], ['BOS','BOS'], ['CHoCH','CHoCH'], ['RBS','RBS'], ['SBR','SBR'], ['QM','Quasimodo'],
  ['OB','Order Block'], ['FVG','Fair Value Gap'],
];
const steps = ['Bias', 'Sweep', 'MSS', 'Retest OB / FVG', 'Rejection + engulfing', 'SL / TP'];
const wib = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
const stamp = ms => ms ? wib.format(ms) : '—';
const price = n => n == null ? '—' : n.toLocaleString('id-ID', { maximumFractionDigits: 12 });
const side = { bull:'Bullish', bear:'Bearish', neutral:'Sideways', unknown:'—' };

function useScan(market, active) {
  const [list, setList] = useState([]);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [recorded,setRecorded] = useState(0);
  const [logError,setLogError] = useState(false);
  const [total, setTotal] = useState(0);
  const [at, setAt] = useState(null);
  const controller = useRef(null);
  const pending = useRef(null);

  useEffect(() => {
    if (!active) return;
    const initial = new AbortController();
    if (!list.length) {
      request({market}, initial.signal).then(data => {
        if (!initial.signal.aborted && !controller.current) setList(data.list);
      }).catch(() => {
        if (!initial.signal.aborted) setError('Daftar simbol gagal dimuat. Coba pindai ulang.');
      });
    }
    return () => initial.abort();
  }, [active, market, list.length]);

  useEffect(() => {
    if (!active) controller.current?.abort();
    return () => controller.current?.abort();
  }, [active]);

  async function start(symbol, resume = false) {
    if (controller.current) return;
    const control = new AbortController();
    controller.current = control;
    setRunning(true);
    setError('');
    try {
      if (!resume) {
        pending.current = null;
        setRows([]);
        setRecorded(0);
        setLogError(false);
        setTotal(0);
        setAt(null);
        const { list, cutoff, asOf, symbolsPerBatch } = await request({market}, control.signal);
        control.signal.throwIfAborted();
        setList(list);
        const queue = symbol ? list.filter(item => item.symbol === symbol) : list;
        if (!queue.length) throw new Error('Simbol sudah tidak tersedia.');
        setTotal(queue.length);
        setAt(asOf);
        pending.current = { queue: [...queue], cutoff, symbolsPerBatch };
      }
      const job = pending.current;
      while (job.queue.length) {
        const batch = job.queue.slice(0, job.symbolsPerBatch);
        const symbols = batch.map(item => item.symbol).join(',');
        const data = await request({market, symbols, at: job.cutoff}, control.signal);
        control.signal.throwIfAborted();
        if (data.retryAt > Date.now() && data.rows.some(row => row.reason === 'Batas sumber')) {
          throw new Error('Batas permintaan sumber tercapai. Lanjutkan setelah ' + stamp(data.retryAt) + ' WIB.');
        }
        try {
          const added = await recordScan(market,data);
          if (added) setRecorded(current => current + added);
        } catch {
          setLogError(true);
        }
        job.queue.splice(0, batch.length);
        setRows(previous => previous.concat(data.rows.map((row,i) => ({ ...batch[i], ...row }))));
      }
      pending.current = null;
    } catch (err) {
      if (!control.signal.aborted) setError(err.message);
    } finally {
      controller.current = null;
      setRunning(false);
    }
  }
  return { list, rows, total, at, error, running, recorded, logError, start, pause: () => controller.current?.abort() };
}

function Details({ row, hours, stocks }) {
  const { symbol, model } = row;
  const ticker = (stocks ? 'IDX:' : 'BINANCE:') + symbol;
  const zone = model.zone;
  const range = zone ? zone.type + ' ' + price(zone.low) + ' – ' + price(zone.high) : '—';
  const stop = model.bias === 'bull' ? 'di bawah ' : 'di atas ';
  const risk = model.target ? 'SL ' + stop + price(model.extreme) + ' · TP ' + price(model.target) : '—';
  const notes = [
    'SMC × ICT · H' + hours + ' / M15 · ' + stamp(row.time) + ' WIB',
    side[model.bias] + ' · ' + model.tags.join(' + ') + ' · ' + model.step + '/6',
    'Zona ' + range + ' · ' + model.next,
    model.target && risk,
    row.delayed && 'Candle tertunda',
  ].filter(Boolean).join('\n');

  return (
    <div className="scan-detail">
      <ol>
        {steps.map((label,i) => <li key={label} data-pass={model.step > i}>
          <span>{model.step > i ? '✓' : '○'}</span> {label}
        </li>)}
      </ol>
      <dl>
        <div><dt>Struktur H{hours}</dt><dd>{model.change || side[model.bias]}</dd></div>
        <div><dt>Likuiditas → sweep</dt><dd>{model.sweep ? price(model.liquidity) + ' → ' + price(model.extreme) + ' · ' + stamp(model.sweep) : '—'}</dd></div>
        <div><dt>Level ditembus</dt><dd>{model.shift ? price(model.level) + ' · ' + stamp(model.shift) : '—'}</dd></div>
        <div><dt>Zona</dt><dd>{range}</dd></div>
        <div><dt>Retest pertama</dt><dd>{stamp(model.touch)}</dd></div>
        <div><dt>Likuiditas berikutnya</dt><dd>{risk}</dd></div>
      </dl>
      <div className="scan-actions">
        <a href={'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(ticker) + '&interval=15'} target="_blank" rel="noopener noreferrer">Chart M15 ↗</a>
        <button className="trading-button" type="button" aria-haspopup="dialog" onClick={event =>
          event.currentTarget.dispatchEvent(new CustomEvent('trading:setup', { bubbles:true, detail:{ symbol, note:notes } }))
        }>+ Setup</button>
      </div>
    </div>
  );
}

function Result({ row, hours, stocks }) {
  const { model } = row;
  return (
    <details className="scan-row">
      <summary>
        <strong>{row.symbol}<small>{stocks ? row.name : row.name + ' / ' + row.quote}</small></strong>
        <span>{price(row.close)}<small>{stamp(row.time)}{row.delayed && ' · Tertunda'}</small></span>
        <span data-bias={model?.bias}>{model ? side[model.bias] : '—'}<small>{model?.tags.join(' · ') || model?.change || '—'}</small></span>
        <span>{model && <b data-confirmed={model.step === 6 && !row.delayed}>{model.step}/6</b>} {row.reason || (row.delayed && model?.step === 6 ? 'Konfirmasi lama' : model?.next)}</span>
        <span aria-hidden="true">⌄</span>
      </summary>
      {model ? <Details row={row} hours={hours} stocks={stocks} /> :
        <p className="scan-empty">{row.reason}. Simbol ini tidak dihitung sebagai kandidat.</p>}
    </details>
  );
}

export default function MarketScan({ market, active, onResults }) {
  const scan = useScan(market, active);
  const [hours,setHours] = useState(1);
  const [direction,setDirection] = useState('');
  const [pattern,setPattern] = useState('');
  const [search,setSearch] = useState('');
  const [stage,setStage] = useState('watch');
  const [limit,setLimit] = useState(40);
  const stocks = market === 'stocks';
  const text = search.trim().toUpperCase();
  const matches = row => row.symbol.includes(text) || row.name.toUpperCase().includes(text);
  const selected = scan.list.find(row => row.symbol === text || (!stocks && row.name === text));
  const progress = scan.rows.length;
  const paused = !scan.running && progress < scan.total;
  const filtered = scan.rows.map(row => ({ ...row, model:row.models?.[hours] }))
    .filter(row => matches(row) && (!direction || row.model?.bias === direction) &&
      (!pattern || row.model?.tags.includes(pattern)))
    .sort((a,b) => (b.model?.step ?? -1) - (a.model?.step ?? -1) || a.symbol.localeCompare(b.symbol));
  const groups = {
    watch: filtered.filter(row => row.model?.step >= 2 || (row.model?.step === 1 && row.model.tags.length)),
    ready: filtered.filter(row => row.model?.step === 6 && !row.delayed),
    four: filtered.filter(row => row.model?.step >= 4 && !row.delayed),
    all: filtered,
    missing: filtered.filter(row => !row.model),
  };
  const visible = groups[stage];
  const preview = scan.list.filter(matches).slice(0,8);
  const begin = symbol => {
    setSearch('');
    setLimit(40);
    if (symbol) {
      setDirection('');
      setPattern('');
    }
    setStage(symbol || pattern === 'CHoCH' ? 'all' : 'watch');
    scan.start(symbol);
  };
  if (!active) return null;
  return (
    <div className="scan-workspace">
      <div className="scan-toolbar">
        <div>
          <h3>Sniper Entry <small>M15</small></h3>
          <p>{stocks ? 'IDX · Yahoo Finance' : 'Binance Spot · USDT diutamakan'} · Candle tertutup</p>
        </div>
        <div className="scan-actions">
          {scan.running ? <button className="scan-run" onClick={scan.pause}>Jeda</button> :
            <>
              {paused && <button className="trading-button" onClick={() => scan.start(null,true)}>Lanjutkan</button>}
              <button className="scan-run" disabled={!scan.list.length && !scan.error} onClick={() => begin()}>Pindai {scan.list.length || 'semua'} {stocks ? 'saham' : 'koin'}</button>
            </>}
        </div>
      </div>
      <div className="scan-filters">
        <label>Simbol
          <input type="search" value={search} placeholder={stocks ? 'Cari saham' : 'Cari koin'} onChange={e => setSearch(e.target.value)} />
        </label>
        <label>Bias
          <select value={hours} onChange={e => setHours(Number(e.target.value))}>
            <option value={1}>H1</option><option value={4}>H4</option>
          </select>
        </label>
        <label>Arah
          <select value={direction} onChange={e => setDirection(e.target.value)}>
            <option value="">Semua</option><option value="bull">Bullish</option><option value="bear">Bearish</option>
          </select>
        </label>
        <label>Pola
          <select value={pattern} onChange={e => {
            setPattern(e.target.value);
            if (e.target.value === 'CHoCH') {
              setStage('all');
              setDirection('');
            }
          }}>
            <option value="">Semua pola</option>
            {patterns.map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      {selected && !scan.running && scan.total > 0 && <button className="scan-single" onClick={() => begin(selected.symbol)}>Pindai hanya {selected.symbol} ↗</button>}
      {scan.logError && <p className="scan-error" role="alert">Pencatatan 4/6 gagal. Periksa penyimpanan browser.</p>}
      {scan.error && <p className="scan-error" role="alert">{scan.error}</p>}
      {(scan.total > 0 || scan.running) ? <>
        <div className="scan-progress" role="status">
          <span>{scan.running ? 'Memindai' : paused ? 'Terhenti' : 'Selesai'} · {progress}/{scan.total}</span>
          <span>Acuan M15 · {stamp(scan.at)} WIB</span>
          <progress value={progress} max={scan.total || 1} />
        </div>
        <button className="scan-single" onClick={onResults}>Hasil strategi · {scan.recorded} setup baru dari H1 dan H4 di browser ini ↗</button>
        <div className="scan-groups" role="group" aria-label="Tahap setup">
          {Object.entries({watch:'Kandidat',ready:'Lengkap 6/6',all:'Semua',missing:'Data kurang',four:'≥ 4/6'}).map(([key,label]) =>
            <button key={key} aria-pressed={stage === key} onClick={() => {setStage(key);setLimit(40);}}>{label} <b>{groups[key].length}</b></button>
          )}
        </div>
        <div className="scan-results" key={hours + stage}>
          {visible.length ? <>
            <div className="scan-columns"><span>Simbol</span><span>Close · WIB</span><span>Bias · Pola</span><span>Checklist</span></div>
            {visible.slice(0,limit).map(row => <Result key={row.symbol} row={row} hours={hours} stocks={stocks} />)}
            {visible.length > limit && <button className="scan-single" onClick={() => setLimit(limit + 40)}>Tampilkan lebih banyak</button>}
          </> : <p className="scan-empty">{scan.running ? 'Mencari kecocokan…' :
            stage === 'ready' ? 'Belum ada setup yang memenuhi keenam syarat.' : 'Belum ada hasil untuk filter ini.'}</p>}
        </div>
      </> : <div className="scan-preview">
        <p>Pindai seluruh pasar atau pilih satu simbol.</p>
        {preview.map(item => <button key={item.symbol} onClick={() => begin(item.symbol)}>
          <strong>{item.symbol}</strong><span>{item.name}</span><span>Pindai →</span>
        </button>)}
        {!preview.length && !scan.error && <p>{scan.list.length ? 'Simbol tidak ditemukan.' : 'Memuat daftar instrumen…'}</p>}
      </div>}
      <details className="scan-rules">
        <summary>Aturan pencocokan dan batas data</summary>
        <p>Bias H1 atau H4 mengikuti dua swing high dan low terakhir dengan dua candle di tiap sisi. HH + HL berarti bullish, LH + LL bearish. Sideways dan CHoCH yang membatalkan bias dilewati.</p>
        <p>Kandidat memiliki bias dan pola atau sweep dalam 32 candle M15 terakhir. Checklist kedua memerlukan sweep wick SSL atau BSL. EQH dan EQL memakai toleransi 0,15%. MSS memerlukan penutupan melewati swing M15 setelah sweep. BOS menandai kelanjutan bias H1/H4. RBS, SBR dan Quasimodo menandai bentuk pullback.</p>
        <p>Zona OB berasal dari body candle lawan terakhir dan FVG dari celah tiga candle. Body impuls minimal 1,25 kali rata-rata 14 candle. Retest harus yang pertama. Rejection dan engulfing harus terkonfirmasi pada penutupan.</p>
        <p>Setiap pemindaian mencatat setup baru mulai 4/6 untuk H1 dan H4 di browser ini, termasuk di luar filter tampilan. Hanya candle periode terbaru yang dicatat. Lihat perubahannya di Hasil strategi → Pindaian saya.</p>
        <p>Lengkap 6/6 memerlukan batas SL di luar sweep dan target likuiditas berikutnya. Candle tertunda dikecualikan dari hasil lengkap. Waktu pola menunjukkan awal candle dalam WIB, kolom Close menunjukkan penutupan. Hasil berlaku pada waktu pemindaian. Periksa kembali chart sebelum menyimpan setup.</p>
      </details>
    </div>
  );
}
