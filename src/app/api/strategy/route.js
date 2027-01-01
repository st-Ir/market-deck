import { readFile } from 'node:fs/promises';
import { emptyLog, validateLog } from '@/lib/strategy-runner.mjs';

const url = 'https://raw.githubusercontent.com/st-Ir/market-deck/strategy-data/forward.json';

async function readLog() {
  if (process.env.STRATEGY_LOCAL === '1' && !process.env.VERCEL) {
    const file = await readFile('.cache/strategy.json', 'utf8').catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    return file == null ? emptyLog() : JSON.parse(file);
  }
  const response = await fetch(url, { next:{revalidate:60}, signal:AbortSignal.timeout(10000) });
  if (response.status === 404) return emptyLog();
  if (!response.ok) throw new Error('strategy');
  return response.json();
}

export async function GET() {
  const headers = {'Cache-Control':'no-store'};
  try {
    const log = validateLog(await readLog());
    return Response.json({...log, now:Date.now()}, {headers});
  } catch {
    return Response.json({error:'Jurnal otomatis gagal dimuat.'}, {headers,status:503});
  }
}
