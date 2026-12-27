const key = 'market-deck:btc-etf:v1';

async function command(args) {
  const response = await fetch(process.env.UPSTASH_REDIS_REST_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.UPSTASH_REDIS_REST_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('ETF storage HTTP ' + response.status);
  const body = await response.json();
  if (body.error) throw new Error('ETF storage gagal');
  return body.result;
}

export function persistentStoreEnabled() {
  return !!(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

export async function readArchive() {
  const rows = await command(['HVALS', key]);
  return rows.map(row => JSON.parse(row)).filter(row => row?.date && Number.isFinite(row.net));
}

export async function saveArchive(points) {
  if (!points.length) return;
  await command(['HSET', key, ...points.flatMap(point => [point.date, JSON.stringify(point)])]);
}
