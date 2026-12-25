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
  let settleInitial: () => void;
  const initialConnection = new Promise<void>((resolve) => {
    const settle = () => {
      clearTimeout(timeout);
      client.off('ready', settle);
      client.off('error', settle);
      resolve();
    };
    const timeout = setTimeout(settle, 1500).unref();
    settleInitial = settle;
    client.once('ready', settle);
    client.once('error', settle);
  });
  void client.connect().catch(() => undefined);
  const cache: BalanceCache = {
    async get(key) {
      await initialConnection;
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
        await initialConnection;
        return client.isReady ? client.get(key) : null;
      },
      async set(key: string, value: string, ttlSeconds: number) {
        await initialConnection;
        if (!client.isReady) throw new Error('Public-key cache unavailable');
        await client.set(key, value, { EX: ttlSeconds });
      },
    },
    async close() {
      settleInitial();
      if (client.isOpen) client.destroy();
    },
  };
}
