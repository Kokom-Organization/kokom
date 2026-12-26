import type { PublicKeyStore } from '@kokom/auth-verify';
import type { RulesCacheStore } from '@kokom/rules';
import { createClient } from 'redis';

export const locationChannel = (groupId: string) => `location:${groupId}`;
export const LOCATION_CHANNEL_PATTERN = 'location:*';
export const locationThrottleKey = (groupId: string, userId: string) =>
  `location:throttle:${groupId}:${userId}`;

export interface LocationCache extends PublicKeyStore, RulesCacheStore {
  /**
   * Atomically acquires a throttle slot via Valkey `SET key 1 PX ttlMs NX`.
   * Returns `true` if acquired, `false` if already throttled, or `null` if Valkey is unavailable.
   */
  acquireThrottle(key: string, ttlMs: number): Promise<boolean | null>;
  publish(channel: string, message: string): Promise<void>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export function createValkeyCache(url: string): LocationCache {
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
    async del(key) {
      await ready;
      if (client.isReady) await client.del(key);
    },
    async acquireThrottle(key, ttlMs) {
      await ready;
      if (!client.isReady) return null;
      const result = await client.set(key, '1', { PX: ttlMs, NX: true });
      return result === 'OK';
    },
    async delByPrefix(prefix) {
      await ready;
      if (!client.isReady) return;
      for await (const keys of client.scanIterator({ MATCH: `${prefix}*`, COUNT: 100 })) {
        if (Array.isArray(keys) && keys.length > 0) await client.del(keys);
        else if (typeof keys === 'string') await client.del(keys);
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

export function createNoopCache(): LocationCache {
  return {
    async get() {
      return null;
    },
    async set() {},
    async del() {},
    async acquireThrottle() {
      return null;
    },
    async delByPrefix() {},
    async publish() {},
    async ping() {
      return false;
    },
    async close() {},
  };
}
