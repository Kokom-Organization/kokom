import { createClient } from 'redis';

export interface IdentityCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  delByPrefix(prefix: string): Promise<void>;
  publish(channel: string, message: string): Promise<void>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export const CACHE_KEYS = {
  user: (id: string) => `identity:user:${id}`,
  effectiveRules: (region: string | null, organization: string | null) =>
    `rules:eff:${region ?? ''}:${organization ?? ''}`,
  jwksPublic: 'jwks:public',
} as const;

export const CACHE_TTL = {
  userSeconds: 300, // 5 minutes
  rulesSeconds: 600, // 10 minutes
  jwksSeconds: 3600, // 1 hour
} as const;

export const CHANNELS = {
  rulesUpdated: 'rules.updated',
} as const;

// Matches services/expense/src/integrations/cache.ts client behavior.
export function createValkeyCache(url: string): IdentityCache {
  const client = createClient({ url, socket: { connectTimeout: 1000, reconnectStrategy: false } });
  client.on('error', () => {});
  const ready = client.connect().catch(() => undefined);

  return {
    async get(key) {
      await ready;
      if (!client.isReady) return null;
      return client.get(key);
    },
    async set(key, value, ttlSeconds) {
      await ready;
      if (client.isReady) await client.set(key, value, { EX: ttlSeconds });
    },
    async del(key) {
      await ready;
      if (client.isReady) await client.del(key);
    },
    async delByPrefix(prefix) {
      await ready;
      if (!client.isReady) return;
      for await (const keys of client.scanIterator({ MATCH: `${prefix}*`, COUNT: 100 })) {
        if (Array.isArray(keys) && keys.length > 0) {
          await client.del(keys);
        } else if (typeof keys === 'string') {
          await client.del(keys);
        }
      }
    },
    async publish(channel, message) {
      await ready;
      if (client.isReady) await client.publish(channel, message);
    },
    async ping() {
      await ready;
      if (!client.isReady) return false;
      try {
        return (await client.ping()) === 'PONG';
      } catch {
        return false;
      }
    },
    async close() {
      if (client.isOpen) client.destroy();
    },
  };
}

export function createNoopCache(): IdentityCache {
  return {
    async get() {
      return null;
    },
    async set() {},
    async del() {},
    async delByPrefix() {},
    async publish() {},
    async ping() {
      return false;
    },
    async close() {},
  };
}
