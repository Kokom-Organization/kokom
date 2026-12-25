import type { PublicKeyStore } from '@kokom/auth-verify';
import {
  effectiveRulesCacheKey,
  RULES_CACHE_TTL_SECONDS,
  RULES_UPDATED_CHANNEL,
  type RulesCacheStore,
} from '@kokom/rules';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';

export const CACHE_KEYS = {
  effectiveRules: (region: string | null, organization: string | null) =>
    effectiveRulesCacheKey(region, organization),
  jwksPublic: 'jwks:public',
} as const;

export const CACHE_TTL_SECONDS = {
  effectiveRules: RULES_CACHE_TTL_SECONDS,
  jwksPublic: 3600,
} as const;

export { RULES_UPDATED_CHANNEL };

export type ValkeyStore = {
  connect(): Promise<void>;
  ready(): Promise<void>;
  onRulesUpdated(listener: () => void | Promise<void>): () => void;
  rulesCacheStore: RulesCacheStore;
  keyStore: PublicKeyStore;
  close(): Promise<void>;
};

export function createValkeyStore(url: string, logger: Logger): ValkeyStore {
  const client = new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    commandTimeout: 2000,
    enableOfflineQueue: false,
  });
  const subscriber = new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    commandTimeout: 2000,
    enableOfflineQueue: false,
  });

  const rulesUpdatedListeners = new Set<() => void | Promise<void>>();

  client.on('error', () => {
    logger.warn({ event: 'valkey_client_error' }, 'Valkey client error');
  });
  subscriber.on('error', () => {
    logger.warn({ event: 'valkey_subscriber_error' }, 'Valkey subscriber error');
  });

  let ready = false;

  async function safeGet(key: string): Promise<string | null> {
    if (!ready) return null;
    try {
      return await client.get(key);
    } catch {
      return null;
    }
  }

  async function safeSet(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (!ready) return;
    try {
      await client.set(key, value, 'EX', ttlSeconds);
    } catch {
      // Cache writes are best-effort; reads fall back to the source of truth.
    }
  }

  async function safeDel(key: string): Promise<void> {
    if (!ready) return;
    try {
      await client.del(key);
    } catch {
      // Ignore delete failures during cache outages.
    }
  }

  async function safeDelByPrefix(prefix: string): Promise<void> {
    if (!ready) return;
    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
        cursor = nextCursor;
        if (keys.length > 0) {
          await client.del(...keys);
        }
      } while (cursor !== '0');
    } catch {
      logger.warn({ event: 'cache_prefix_invalidation_failed' }, 'Failed to invalidate cache keys');
    }
  }

  // Register handler BEFORE subscribe() so no message can be dropped in between.
  subscriber.on('message', (channel: string) => {
    if (channel !== RULES_UPDATED_CHANNEL) return;
    void (async () => {
      // Delete Valkey rules:eff:* entries FIRST before clearing L1 memory cache.
      await safeDelByPrefix('rules:eff:');
      for (const listener of rulesUpdatedListeners) {
        try {
          await listener();
        } catch {
          logger.warn(
            { event: 'rules_cache_invalidation_failed' },
            'Failed to invalidate rules cache',
          );
        }
      }
    })();
  });

  client.on('close', () => {
    ready = false;
  });
  subscriber.on('close', () => {
    ready = false;
  });
  subscriber.on('ready', () => {
    void subscriber
      .subscribe(RULES_UPDATED_CHANNEL)
      .then(async () => {
        ready = client.status === 'ready';
        await safeDelByPrefix('rules:eff:');
        for (const listener of rulesUpdatedListeners) await listener();
      })
      .catch(() => {
        ready = false;
      });
  });
  client.on('ready', () => {
    ready = subscriber.status === 'ready';
  });
  return {
    async ready() {
      if (client.status !== 'ready' || subscriber.status !== 'ready')
        throw new Error('Valkey unavailable');
      await client.ping();
    },
    async connect() {
      try {
        await Promise.all([client.connect(), subscriber.connect()]);
        await subscriber.subscribe(RULES_UPDATED_CHANNEL);
        ready = true;
      } catch {
        ready = false;
        logger.warn(
          { event: 'valkey_unavailable' },
          'Valkey unavailable; continuing without cache',
        );
      }
    },

    onRulesUpdated(listener) {
      rulesUpdatedListeners.add(listener);
      return () => {
        rulesUpdatedListeners.delete(listener);
      };
    },

    rulesCacheStore: {
      get: (key) => safeGet(key),
      set: (key, value, ttlSeconds) => safeSet(key, value, ttlSeconds),
      del: (key) => safeDel(key),
      delByPrefix: (prefix) => safeDelByPrefix(prefix),
    },

    keyStore: {
      get: (key) => safeGet(key),
      set: (key, value, ttlSeconds) => safeSet(key, value, ttlSeconds),
    },

    async close() {
      ready = false;
      rulesUpdatedListeners.clear();
      await Promise.allSettled([
        subscriber.quit().catch(() => subscriber.disconnect()),
        client.quit().catch(() => client.disconnect()),
      ]);
    },
  };
}
