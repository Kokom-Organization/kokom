import { createClient } from 'redis';
import type { BalanceCache } from '../http/expense-api.ts';

export function createBalanceCache(url: string) {
  const client = createClient({ url, socket: { connectTimeout: 1000, reconnectStrategy: false } });
  client.on('error', () => {});
  const ready = client.connect().catch(() => undefined);
  const cache: BalanceCache = {
    async get(key) {
      await ready;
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
    keyStore: {
      async get(key: string) {
        await ready;
        return client.isReady ? client.get(key) : null;
      },
      async set(key: string, value: string, ttlSeconds: number) {
        await ready;
        if (client.isReady) await client.set(key, value, { EX: ttlSeconds });
      },
    },
    async close() {
      if (client.isOpen) client.destroy();
    },
  };
}
