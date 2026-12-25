import { createClient } from 'redis';
import type { BalanceCache } from '../http/expense-api.ts';

export function createBalanceCache(url: string) {
  const client = createClient({
    url,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: 1000,
      reconnectStrategy: (retries) => Math.min(1000 * (retries + 1), 10000),
    },
  });
  client.on('error', () => {});
  void client.connect().catch(() => undefined);
  const cache: BalanceCache = {
    async get(key) {
      return client.isReady ? client.get(key) : null;
    },
    async set(key, value) {
      if (client.isReady) await client.set(key, value, { EX: 60 });
    },
    async invalidate(key) {
      if (client.isReady) await client.del(key);
    },
  };
  return {
    cache,
    async ready() {
      if (!client.isReady) throw new Error('Valkey unavailable');
      await client.ping();
    },
    keyStore: {
      async get(key: string) {
        return client.isReady ? client.get(key) : null;
      },
      async set(key: string, value: string, ttlSeconds: number) {
        if (client.isReady) await client.set(key, value, { EX: ttlSeconds });
      },
    },
    async close() {
      if (client.isOpen) client.destroy();
    },
  };
}
