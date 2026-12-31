// Run manually from a network with access to FRED. Never relabel stale values as live.
import { readFile, writeFile } from 'node:fs/promises';
const file = new URL('../src/data/macro-fred.json', import.meta.url);
const old = JSON.parse(await readFile(file, 'utf8'));
const today = new Date().toISOString().slice(0,10);
const lines = [];
for (const [id, previous] of Object.entries(old.series)) {
  const start = previous[0][0];
  const url = new URL('https://fred.stlouisfed.org/graph/fredgraph.csv');
  url.search = new URLSearchParams({ id, cosd: start });
  const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new Error(id + ': HTTP ' + res.status);
  const [header,...rows] = (await res.text()).trim().split(/\r?\n/);
  if (header !== 'observation_date,' + id) throw new Error(id + ': header');
  const seen = new Set();
  let last = '';
  const series = rows.map(row => {
    const [date, raw] = row.split(',');
    const n = Number(raw);
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || date <= last || date > today ||
        !Number.isFinite(n) || n <= 0) throw new Error(id + ': bad row ' + date);
    last = date;
    seen.add(date);
    return [date,n];
  });
  if (previous.some(([date]) => !seen.has(date))) throw new Error(id + ': incomplete history');
  lines.push('    ' + JSON.stringify(id) + ': ' + JSON.stringify(series));
  console.log(id, series.length, last);
}
await writeFile(file, '{\n  "capturedOn": "' + today + '",\n  "series": {\n' + lines.join(',\n') + '\n  }\n}\n');
