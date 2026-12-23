import * as grpc from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import type { Request, RequestHandler } from 'express';
import { fileURLToPath } from 'node:url';
import { createClient } from 'redis';
import {
  effectiveRulesCacheKey,
  isValidRuleValue,
  RULES_CACHE_TTL_SECONDS,
  RULES_UPDATED_CHANNEL,
  RulesError,
} from './types.ts';
import type { FeatureKey, RuleKey, RuleUser, RuleValues } from './types.ts';

export {
  effectiveRulesCacheKey,
  isValidRuleValue,
  RULES_CACHE_TTL_SECONDS,
  RULES_UPDATED_CHANNEL,
  RulesError,
  type FeatureKey,
  type RuleKey,
  type RuleUser,
  type RuleValues,
  type RulesErrorCode,
} from './types.ts';

export type FetchEffectiveRulesFn = (
  userId: string,
  authorization?: string,
) => Promise<Record<string, string>>;

export interface RulesCacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  delByPrefix(prefix: string): Promise<void>;
}

export interface RulesClientOptions {
  identityGrpcAddr?: string;
  protoPath?: string;
  valkeyUrl?: string;
  cacheTtlSeconds?: number;
  deadlineMs?: number;
  // Optional overrides for tests or custom @kokom/grpc / Valkey wiring.
  fetchEffectiveRules?: FetchEffectiveRulesFn;
  cacheStore?: RulesCacheStore;
}

export interface RulesClient {
  get<K extends RuleKey>(user: RuleUser, key: K, authorization?: string): Promise<RuleValues[K]>;
  getAll(user: RuleUser, authorization?: string): Promise<Record<string, unknown>>;
  requireFeature(key: FeatureKey): RequestHandler;
  invalidate(region?: string | null, organization?: string | null): Promise<void>;
  startSubscriber(): Promise<void>;
  close(): Promise<void>;
}

type AuthenticatedLikeRequest = Request & { user?: RuleUser };

interface GrpcIdentityClient extends grpc.Client {
  getEffectiveRules(
    request: { userId: string },
    metadata: grpc.Metadata,
    options: grpc.CallOptions,
    callback: (
      error: grpc.ServiceError | null,
      response?: { values?: Record<string, string> },
    ) => void,
  ): void;
}

function defaultProtoPath(): string {
  return fileURLToPath(new URL('../../../proto/identity/v1/identity.proto', import.meta.url));
}

function createGrpcFetcher(address: string, protoPath: string, deadlineMs: number) {
  const definition = loadSync(protoPath, {
    keepCase: false,
    defaults: true,
    arrays: true,
  });
  const root = grpc.loadPackageDefinition(definition) as unknown as {
    kokom: {
      identity: {
        v1: {
          IdentityService: new (addr: string, creds: grpc.ChannelCredentials) => GrpcIdentityClient;
        };
      };
    };
  };
  const client = new root.kokom.identity.v1.IdentityService(
    address,
    grpc.credentials.createInsecure(),
  );

  const fetch: FetchEffectiveRulesFn = (userId, authorization) => {
    const metadata = new grpc.Metadata();
    if (authorization) metadata.set('authorization', authorization);
    return new Promise((resolve, reject) => {
      client.getEffectiveRules(
        { userId },
        metadata,
        { deadline: Date.now() + deadlineMs },
        (error, response) => {
          if (error) {
            reject(new RulesError('INTERNAL', 'Unable to fetch effective rules from Identity'));
            return;
          }
          resolve(response?.values ?? {});
        },
      );
    });
  };

  return { fetch, close: () => client.close() };
}

export function createRulesClient(options: RulesClientOptions = {}): RulesClient {
  const ttlSeconds = options.cacheTtlSeconds ?? RULES_CACHE_TTL_SECONDS;
  const ttlMs = ttlSeconds * 1000;
  const valkeyUrl = options.valkeyUrl ?? process.env.VALKEY_URL;
  const grpcFetcher = options.fetchEffectiveRules
    ? null
    : createGrpcFetcher(
        options.identityGrpcAddr ?? process.env.IDENTITY_GRPC_ADDR ?? '127.0.0.1:5001',
        options.protoPath ?? defaultProtoPath(),
        options.deadlineMs ?? 2000,
      );
  const fetchEffectiveRules = options.fetchEffectiveRules ?? grpcFetcher!.fetch;

  // L1 in-process cache so repeated checks take sub-millisecond time.
  const memoryCache = new Map<string, { values: Record<string, unknown>; expiresAt: number }>();

  const redisClient =
    !options.cacheStore && valkeyUrl
      ? createClient({ url: valkeyUrl, socket: { connectTimeout: 1000, reconnectStrategy: false } })
      : null;
  redisClient?.on('error', () => {});
  const redisReady = redisClient ? redisClient.connect().catch(() => undefined) : Promise.resolve();

  const cacheStore: RulesCacheStore | null =
    options.cacheStore ??
    (redisClient
      ? {
          async get(key) {
            await redisReady;
            return redisClient.isReady ? redisClient.get(key) : null;
          },
          async set(key, value, ttl) {
            await redisReady;
            if (redisClient.isReady) await redisClient.set(key, value, { EX: ttl });
          },
          async del(key) {
            await redisReady;
            if (redisClient.isReady) await redisClient.del(key);
          },
          async delByPrefix(prefix) {
            await redisReady;
            if (!redisClient.isReady) return;
            for await (const keys of redisClient.scanIterator({
              MATCH: `${prefix}*`,
              COUNT: 100,
            })) {
              if (Array.isArray(keys) && keys.length > 0) await redisClient.del(keys);
              else if (typeof keys === 'string') await redisClient.del(keys);
            }
          },
        }
      : null);

  let subscriber: ReturnType<typeof createClient> | null = null;

  function decodeMap(rawValues: Record<string, string>): Record<string, unknown> {
    const decoded: Record<string, unknown> = {};
    for (const [key, encoded] of Object.entries(rawValues)) {
      try {
        decoded[key] = JSON.parse(encoded);
      } catch {
        throw new RulesError('INTERNAL', `Malformed rule value returned for "${key}"`);
      }
    }
    return decoded;
  }

  async function invalidate(region?: string | null, organization?: string | null): Promise<void> {
    if (region === undefined && organization === undefined) {
      // Clear Valkey before L1 memory so concurrent reads never re-cache stale values.
      await cacheStore?.delByPrefix('rules:eff:');
      memoryCache.clear();
      return;
    }
    const key = effectiveRulesCacheKey(region, organization);
    await cacheStore?.del(key);
    memoryCache.delete(key);
  }

  async function getAll(user: RuleUser, authorization?: string): Promise<Record<string, unknown>> {
    const cacheKey = effectiveRulesCacheKey(user.region, user.organization);
    const local = memoryCache.get(cacheKey);
    if (local && local.expiresAt > Date.now()) {
      return local.values;
    }

    const cachedRaw = await cacheStore?.get(cacheKey).catch(() => null);
    if (cachedRaw) {
      try {
        const parsed = JSON.parse(cachedRaw) as Record<string, unknown>;
        memoryCache.set(cacheKey, { values: parsed, expiresAt: Date.now() + ttlMs });
        return parsed;
      } catch {
        // Ignore corrupt cache entry and reload from Identity.
      }
    }

    let encoded: Record<string, string>;
    try {
      encoded = await fetchEffectiveRules(user.id, authorization);
    } catch (error) {
      if (error instanceof RulesError) throw error;
      throw new RulesError('INTERNAL', 'Unable to fetch effective rules from Identity');
    }
    const decoded = decodeMap(encoded);
    memoryCache.set(cacheKey, { values: decoded, expiresAt: Date.now() + ttlMs });
    await cacheStore?.set(cacheKey, JSON.stringify(decoded), ttlSeconds).catch(() => undefined);
    return decoded;
  }

  async function get<K extends RuleKey>(
    user: RuleUser,
    key: K,
    authorization?: string,
  ): Promise<RuleValues[K]> {
    const values = await getAll(user, authorization);
    if (!(key in values)) {
      throw new RulesError('INTERNAL', `Missing effective rule "${key}"`);
    }
    const value = values[key];
    if (!isValidRuleValue(key, value)) {
      throw new RulesError('INTERNAL', `Invalid effective rule value for "${key}"`);
    }
    return value;
  }

  function requireFeature(key: FeatureKey): RequestHandler {
    return async (request, _response, next) => {
      try {
        const user = (request as AuthenticatedLikeRequest).user;
        if (!user) {
          throw new RulesError('UNAUTHORIZED', 'Authentication required');
        }
        const enabled = await get(user, key, request.get('authorization'));
        if (!enabled) {
          throw new RulesError('FEATURE_DISABLED', `Feature "${key}" is disabled`);
        }
        next();
      } catch (error) {
        next(error);
      }
    };
  }

  async function startSubscriber(): Promise<void> {
    if (!valkeyUrl || subscriber) return;
    subscriber = createClient({ url: valkeyUrl, socket: { connectTimeout: 1000 } });
    subscriber.on('error', () => {});
    await subscriber.connect();
    await subscriber.subscribe(RULES_UPDATED_CHANNEL, async () => {
      // Clear cached rule snapshots immediately when Identity publishes rules.updated.
      await invalidate();
    });
  }

  async function close(): Promise<void> {
    grpcFetcher?.close();
    if (subscriber?.isOpen) {
      await subscriber.unsubscribe(RULES_UPDATED_CHANNEL).catch(() => undefined);
      subscriber.destroy();
      subscriber = null;
    }
    if (redisClient?.isOpen) redisClient.destroy();
  }

  return { get, getAll, requireFeature, invalidate, startSubscriber, close };
}

let defaultClient: RulesClient | null = null;

export function configureRulesClient(options: RulesClientOptions): RulesClient {
  defaultClient = createRulesClient(options);
  return defaultClient;
}

export const rules = {
  get<K extends RuleKey>(user: RuleUser, key: K, authorization?: string): Promise<RuleValues[K]> {
    defaultClient ??= createRulesClient();
    return defaultClient.get(user, key, authorization);
  },
};

export function requireFeature(key: FeatureKey): RequestHandler {
  defaultClient ??= createRulesClient();
  return defaultClient.requireFeature(key);
}
