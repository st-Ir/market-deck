'use client';

import { useEffect, useState } from 'react';
import StrategyResults from './StrategyResults';
import MarketScan from './MarketScan';

export default function StrategyScreener() {
  const [market, setMarket] = useState('stocks');
  const [tab, setTab] = useState('scan');
  useEffect(() => {
    document.dispatchEvent(new Event('trading:market'));
  }, [market, tab]);

  return (
    <section className="trading-panel screener-panel" aria-labelledby="screener-title" data-scan-market={market}>
      <header className="trading-panel-header">
        <h2 id="screener-title"><svg aria-hidden="true"><use href="#t-filter" /></svg>Screener</h2>
        <div className="trading-market-switch" role="group" aria-label="Pasar screener">
          <button type="button" data-screener-market="stocks" aria-pressed={market === 'stocks'} onClick={() => setMarket('stocks')}>Saham IDX</button>
          <button type="button" data-screener-market="crypto" aria-pressed={market === 'crypto'} onClick={() => setMarket('crypto')}>Kripto</button>
        </div>
      </header>
      <div className="scan-tabs" role="group" aria-label="Jenis screener">
        <button type="button" aria-pressed={tab === 'scan'} onClick={() => setTab('scan')}>SMC × ICT</button>
        <button type="button" aria-pressed={tab === 'auto' || tab === 'personal'} onClick={() => setTab('auto')}>Hasil strategi</button>
        <button type="button" aria-pressed={tab === 'tv'} onClick={() => setTab('tv')}>TradingView</button>
      </div>
      {['stocks','crypto'].map(key =>
        <MarketScan key={key} market={key} active={tab === 'scan' && key === market} onResults={() => setTab('personal')} />
      )}
      {(tab === 'auto' || tab === 'personal') &&
        <StrategyResults key={tab + market} market={market} tab={tab} onChange={setTab} />}
      <div id="trading-view-panel" hidden={tab !== 'tv'}>
      <div className="screener-frame" id="trading-screener" aria-label="Screener saham Indonesia"><div className="screener-message" id="screener-message" role="status"><span className="loading-mark"></span><span>Memuat screener…</span></div><div id="screener-embed"></div></div>
      <footer className="trading-source"><span>TradingView · Data dapat tertunda</span><a id="screener-source" href="https://www.tradingview.com/screener/" target="_blank" rel="noopener noreferrer">Buka screener<svg aria-hidden="true"><use href="#t-arrow" /></svg></a></footer>
      </div>
    </section>
  );
}
