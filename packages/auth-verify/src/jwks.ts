import { createRemoteJWKSet, jwksCache } from 'jose';
import type { ExportedJWKSCache } from 'jose';
import { createClient } from 'redis';
import type { PublicKeyStore } from './types.ts';

export const JWKS_CACHE_KEY = 'jwks:public';
export const JWKS_CACHE_TTL_SECONDS = 3600; // 1 hour

// Compatible with services/expense/src/integrations/jwks.ts persisted format.
export function cachedJwks(
  url: URL,
  store?: PublicKeyStore,
  options: { cacheMaxAgeMs?: number; cooldownDurationMs?: number; timeoutDurationMs?: number } = {},
) {
  const cacheMaxAge = options.cacheMaxAgeMs ?? JWKS_CACHE_TTL_SECONDS * 1000;
  let persistedAt = 0;
  let resolver: ReturnType<typeof createRemoteJWKSet>;
  const external: Partial<ExportedJWKSCache> = {};

  const ready = (async () => {
    try {
      const raw = await store?.get(JWKS_CACHE_KEY);
      if (raw) {
        const entry = JSON.parse(raw) as { url?: string; cache?: Partial<ExportedJWKSCache> };
        if (
          entry.url === url.href &&
          typeof entry.cache?.uat === 'number' &&
          entry.cache.uat <= Date.now() &&
          Date.now() - entry.cache.uat < cacheMaxAge &&
          Array.isArray(entry.cache.jwks?.keys)
        ) {
          Object.assign(external, entry.cache);
          persistedAt = entry.cache.uat;
        }
      }
    } catch {
      // Cache failures must not block fetching trusted Identity keys.
    }

    resolver = createRemoteJWKSet(url, {
      [jwksCache]: external as ExportedJWKSCache,
      cacheMaxAge,
      cooldownDuration: options.cooldownDurationMs ?? 2000,
      timeoutDuration: options.timeoutDurationMs ?? 2000,
    });
  })();

  async function persist() {
    if (store && external.uat && external.uat !== persistedAt) {
      try {
        await store.set(
          JWKS_CACHE_KEY,
          JSON.stringify({ url: url.href, cache: external }),
          Math.floor(cacheMaxAge / 1000),
        );
        persistedAt = external.uat;
      } catch {
        // In-process keys remain usable if Valkey write fails.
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
    async reload() {
      await ready;
      await resolver.reload();
      await persist();
    },
  });
}

export function createValkeyKeyStore(url: string): PublicKeyStore & { close(): Promise<void> } {
  const client = createClient({ url, socket: { connectTimeout: 1000, reconnectStrategy: false } });
  client.on('error', () => {});
  const ready = client.connect().catch(() => undefined);

  return {
    async get(key) {
      await ready;
      return client.isReady ? client.get(key) : null;
    },
    async set(key, value, ttlSeconds) {
      await ready;
      if (client.isReady) await client.set(key, value, { EX: ttlSeconds });
    },
    async close() {
      if (client.isOpen) client.destroy();
    },
  };
}
