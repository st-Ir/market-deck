import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeFundRow } from '../src/lib/etf-symbols.mjs';
import { btcEtfIsRecent } from '../src/legacy/btc-data.mjs';
const data = name => JSON.parse(readFileSync(new URL('../src/data/'+name+'.json',import.meta.url)));
test('ETF: ARKB lama dan TBIT bukan dua dana berbeda', () => {
  const row = normalizeFundRow({ funds:{ ARKB:11, TBIT:0 }, tradedFunds:{ ARKB:30 } });
  assert.deepEqual(row, {funds:{ TBIT:0 }, tradedFunds:{ TBIT:30 }});
});
test('ETF: tanggal unik, total sesi cocok dan data lama tidak ditampilkan sebagai baru', () => {
  const {points, asOf} = data('btc-etf');
  assert.equal(points.at(-1).date, asOf);
  assert.ok(points.every((p,i) => !i || p.date > points[i-1].date));
  const batch = points.filter(p=>p.date>'2026-11-25' && p.date<='2026-12-30');
  assert.equal(batch.length,23);
  for(const row of batch) assert.equal(Object.values(row.funds).reduce((a,b)=>a+b,0),row.net);
  assert.equal(btcEtfIsRecent('2026-12-30',Date.parse('2027-01-04T12:00Z')),false);
});
test('FRED: cadangan mingguan lengkap dan tanpa observasi masa depan',()=>{
  const {series,capturedOn}=data('macro-fred');
  assert.ok(series.WRESBAL.some(([d,v])=>d==='2026-12-23' && v===2950373));
  for(const rows of Object.values(series)) assert.ok(rows.every(([date,v],i)=>
    date<=capturedOn && Number.isFinite(v) && (!i || date>rows[i-1][0])));
});
