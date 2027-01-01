'use client';

import { useEffect, useState } from 'react';
import MarketScan from './MarketScan';

export default function StrategyScreener() {
  const [market, setMarket] = useState('stocks');
  const [strategy, setStrategy] = useState(true);
  useEffect(() => {
    document.dispatchEvent(new Event('trading:market'));
  }, [market, strategy]);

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
        <button type="button" aria-pressed={strategy} onClick={() => setStrategy(true)}>SMC × ICT</button>
        <button type="button" aria-pressed={!strategy} onClick={() => setStrategy(false)}>TradingView</button>
      </div>
      {['stocks','crypto'].map(key =>
        <MarketScan key={key} market={key} active={strategy && key === market} />
      )}
      <div id="trading-view-panel" hidden={strategy}>
      <div className="screener-frame" id="trading-screener" aria-label="Screener saham Indonesia"><div className="screener-message" id="screener-message" role="status"><span className="loading-mark"></span><span>Memuat screener…</span></div><div id="screener-embed"></div></div>
      <footer className="trading-source"><span>TradingView · Data dapat tertunda</span><a id="screener-source" href="https://www.tradingview.com/screener/" target="_blank" rel="noopener noreferrer">Buka screener<svg aria-hidden="true"><use href="#t-arrow" /></svg></a></footer>
      </div>
    </section>
  );
}
