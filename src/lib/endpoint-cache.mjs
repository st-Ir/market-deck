export function createEndpointLoader(endpoints, after, now = Date.now) {
  const cache = new Map();
  const pending = new Map();
  const retryAt = new Map();

  function refresh(name, endpoint) {
    if (!pending.has(name)) {
      const request = Promise.resolve().then(() => endpoint.live()).then(data => {
        const at = now();
        data = { ...data, refreshedAt: new Date(at).toISOString(), refreshAfterMs: endpoint.ttl };
        cache.set(name, { at, data });
        retryAt.delete(name);
        return data;
      }).catch(error => {
        retryAt.set(name, now() + Math.min(endpoint.ttl, 30000));
        console.warn('[api/' + name + '] refresh gagal:', error.message);
        return null;
      }).finally(() => pending.delete(name));
      pending.set(name, request);
    }
    return pending.get(name);
  }

  function fallback(endpoint, hit) {
    if (hit && now() - hit.at < endpoint.ttl * 4) {
      return { ...hit.data, delivery: 'stale', stale: true, lastSuccessAt: new Date(hit.at).toISOString() };
    }
    if (endpoint.archive) return endpoint.archive();
    if (endpoint.snapshot) return { ...endpoint.snapshot, delivery: 'snapshot' };
    return { schema: 1, status: 'unavailable', reason: 'Data belum tersedia' };
  }

  return async function loadEndpoint(name) {
    if (!Object.hasOwn(endpoints, name)) return null;
    const endpoint = endpoints[name];
    if (!endpoint.live) return endpoint.snapshot;
    const hit = cache.get(name);
    if (hit && now() - hit.at < endpoint.ttl) return hit.data;
    if (now() < retryAt.get(name)) return fallback(endpoint, hit);
    if (hit && !endpoint.fresh && now() - hit.at < endpoint.ttl * 4) {
      after(async () => {
        if (cache.get(name) === hit && now() >= (retryAt.get(name) ?? 0)) await refresh(name, endpoint);
      });
      return fallback(endpoint, hit);
    }
    return await refresh(name, endpoint) ?? fallback(endpoint, hit);
  };
}
