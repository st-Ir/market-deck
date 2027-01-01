import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { emptyLog, runStrategy } from '../src/lib/strategy-runner.mjs';

const path = '.cache/strategy.json';
await mkdir('.cache', {recursive:true});
let log;
try {
  log = JSON.parse(await readFile(path, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  log = emptyLog();
}

const next = await runStrategy(log);
await writeFile(path + '.tmp', JSON.stringify(next));
await rename(path + '.tmp', path);
console.log(new Date(next.updatedAt).toISOString(), next.markets, 'Jumlah setup', next.entries.length);
if (Object.values(next.markets).some(m => m.state === 'unavailable' || m.state === 'partial')) {
  console.warn('::warning::Sebagian sumber pasar tidak tersedia atau pemindaian tertunda.');
}
