import { createRemoteJWKSet, jwksCache } from 'jose';
import type { ExportedJWKSCache } from 'jose';

export type PublicKeyStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
};

export function cachedJwks(url: URL, store?: PublicKeyStore) {
  let persistedAt = 0;
  let resolver: ReturnType<typeof createRemoteJWKSet>;
  const external: Partial<ExportedJWKSCache> = {};
  const ready = (async () => {
    try {
      const raw = await store?.get('jwks:public');
      if (raw) {
        const entry = JSON.parse(raw);
        if (
          entry.url === url.href &&
          typeof entry.cache?.uat === 'number' &&
          entry.cache.uat <= Date.now() &&
          Date.now() - entry.cache.uat < 3600000 &&
          Array.isArray(entry.cache.jwks?.keys)
        ) {
          Object.assign(external, entry.cache);
          persistedAt = entry.cache.uat;
        }
      }
    } catch {
      /* A failed cache must not prevent fetching trusted Identity keys. */
    }
    resolver = createRemoteJWKSet(url, {
      [jwksCache]: external as ExportedJWKSCache,
      cacheMaxAge: 3600000,
      cooldownDuration: 2000,
      timeoutDuration: 2000,
    });
  })();
  async function persist() {
    if (store && external.uat && external.uat !== persistedAt) {
      try {
        await store.set('jwks:public', JSON.stringify({ url: url.href, cache: external }), 3600);
        persistedAt = external.uat;
      } catch {
        /* In-process keys remain usable. */
      }
    }
  }
  const resolve = async (...args: Parameters<ReturnType<typeof createRemoteJWKSet>>) => {
    await ready;
    try {
      return await resolver(...args);
    } finally {
      await persist();
    }
  };
  return Object.assign(resolve, {
    async warmup() {
      await ready;
      if (!resolver.fresh) await resolver.reload();
      await persist();
    },
  });
}
