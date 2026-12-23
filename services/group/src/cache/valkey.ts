import type { PublicKeyStore } from '@kokom/auth-verify';
import {
  effectiveRulesCacheKey,
  RULES_CACHE_TTL_SECONDS,
  RULES_UPDATED_CHANNEL,
  type RulesCacheStore,
} from '@kokom/rules';
import { Redis } from 'ioredis';
import type { Logger } from '../adapters/common.ts';

export const CACHE_KEYS = {
  identityUser: (id: string) => `identity:user:${id}`,
  effectiveRules: (region: string | null, organization: string | null) =>
    effectiveRulesCacheKey(region, organization),
  groupMembers: (groupId: string) => `group:members:${groupId}`,
  jwksPublic: 'jwks:public',
} as const;

export const CACHE_TTL_SECONDS = {
  identityUser: 300, // 5 minutes
  effectiveRules: RULES_CACHE_TTL_SECONDS, // 10 minutes
  groupMembers: 120, // 2 minutes
  jwksPublic: 3600, // 1 hour
} as const;

export { RULES_UPDATED_CHANNEL };

export type CachedMember = { userId: string; role: string };

export type ValkeyStore = {
  connect(): Promise<void>;
  getGroupMembers(groupId: string): Promise<CachedMember[] | null>;
  setGroupMembers(groupId: string, members: CachedMember[]): Promise<void>;
  invalidateGroupMembers(groupId: string): Promise<void>;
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
    enableOfflineQueue: false,
  });
  const subscriber = new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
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
      // Ignore cache delete failures during outages.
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

  return {
    async connect() {
      try {
        await client.connect();
        await subscriber.connect();
        // Register handler BEFORE subscribe() so no message can be dropped in between.
        subscriber.on('message', (channel: string) => {
          if (channel !== RULES_UPDATED_CHANNEL) return;
          void (async () => {
            // Delete Valkey rules:eff:* entries FIRST before notifying @kokom/rules
            // listeners to clear L1 memoryCache; otherwise a concurrent rules.get()
            // could miss L1, read the stale Valkey value, and re-warm L1 for 10 min.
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

    async getGroupMembers(groupId) {
      const raw = await safeGet(CACHE_KEYS.groupMembers(groupId));
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed) ? (parsed as CachedMember[]) : null;
      } catch {
        return null;
      }
    },

    async setGroupMembers(groupId, members) {
      await safeSet(
        CACHE_KEYS.groupMembers(groupId),
        JSON.stringify(members),
        CACHE_TTL_SECONDS.groupMembers,
      );
    },

    async invalidateGroupMembers(groupId) {
      await safeDel(CACHE_KEYS.groupMembers(groupId));
    },

    onRulesUpdated(listener) {
      rulesUpdatedListeners.add(listener);
      return () => {
        rulesUpdatedListeners.delete(listener);
      };
    },

    // Shared with @kokom/rules so it reuses this single Valkey connection and
    // stores decoded rule JSON under the exact key format used by identity-service.
    rulesCacheStore: {
      get: (key) => safeGet(key),
      set: (key, value, ttlSeconds) => safeSet(key, value, ttlSeconds),
      del: (key) => safeDel(key),
      delByPrefix: (prefix) => safeDelByPrefix(prefix),
    },

    // Shared with @kokom/auth-verify using the exact jwks:public format from M1 and M3.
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
