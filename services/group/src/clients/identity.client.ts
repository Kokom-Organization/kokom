import { fileURLToPath } from 'node:url';
import { createGrpcClient, GrpcClientError } from '@kokom/grpc';
import { AppError } from '../adapters/common.ts';
import { CACHE_TTL_SECONDS } from '../cache/valkey.ts';

export type IdentityUser = {
  avatarUrl?: string;
  bio?: string;
  id: string;
  name: string;
  email: string;
  phone: string;
  dateOfBirth: string;
  region: string;
  organization: string;
  role: string;
  status: string;
};

export type IdentityClient = {
  getUser(
    userId: string,
    meta: { authorization: string; requestId?: string },
  ): Promise<IdentityUser>;
  getUsers(
    userIds: string[],
    meta: { authorization: string; requestId?: string },
  ): Promise<IdentityUser[]>;
  getEffectiveRules(
    userId: string,
    meta: { authorization: string; requestId?: string },
  ): Promise<Record<string, string>>;
  close(): void;
};

const identityProtoPath = fileURLToPath(
  new URL('../../../../proto/identity/v1/identity.proto', import.meta.url),
);

const DEFAULT_USER_CACHE_TTL_MS = CACHE_TTL_SECONDS.identityUser * 1000;
const DEFAULT_USER_CACHE_MAX_ENTRIES = 1000;

function mapClientError(error: unknown): never {
  if (error instanceof GrpcClientError) {
    throw new AppError(error.code, error.message);
  }
  throw new AppError('INTERNAL', 'Identity service call failed');
}

function normalizeIdentityUser(user: IdentityUser): IdentityUser {
  return {
    avatarUrl: user.avatarUrl ?? '',
    bio: user.bio ?? '',
    id: user.id,
    name: user.name ?? '',
    email: user.email ?? '',
    phone: user.phone ?? '',
    dateOfBirth: user.dateOfBirth ?? '',
    region: user.region ?? '',
    organization: user.organization ?? '',
    role: user.role ?? 'USER',
    status: user.status ?? 'ACTIVE',
  };
}

export function createIdentityClient(options: {
  address: string;
  tlsEnabled?: boolean;
  caFile?: string;
  userCacheTtlMs?: number;
  userCacheMaxEntries?: number;
}): IdentityClient {
  const client = createGrpcClient({
    address: options.address,
    protoPath: identityProtoPath,
    packageName: 'kokom.identity.v1',
    serviceName: 'IdentityService',
    tlsEnabled: options.tlsEnabled,
    caFile: options.caFile,
  });

  // Bounded in-process TTL cache for public Identity user projections.
  // Intentionally avoids writing to Valkey key `identity:user:{id}` because
  // identity-service stores its internal UserEntity (including passwordHash)
  // under that key in one-laptop shared-Valkey mode.
  const ttlMs = options.userCacheTtlMs ?? DEFAULT_USER_CACHE_TTL_MS;
  const maxEntries = options.userCacheMaxEntries ?? DEFAULT_USER_CACHE_MAX_ENTRIES;
  const userCache = new Map<string, { value: IdentityUser; expiresAt: number }>();

  function getCachedUser(userId: string): IdentityUser | null {
    const entry = userCache.get(userId);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      userCache.delete(userId);
      return null;
    }
    return entry.value;
  }

  function setCachedUser(user: IdentityUser): void {
    if (userCache.size >= maxEntries) {
      const oldestKey = userCache.keys().next().value;
      if (oldestKey !== undefined) {
        userCache.delete(oldestKey);
      }
    }
    userCache.set(user.id, { value: user, expiresAt: Date.now() + ttlMs });
  }

  return {
    async getUser(userId, meta) {
      const cached = getCachedUser(userId);
      if (cached) return cached;

      try {
        const raw = await client.call<{ userId: string }, IdentityUser>(
          'getUser',
          { userId },
          meta,
        );
        const user = normalizeIdentityUser(raw);
        setCachedUser(user);
        return user;
      } catch (error) {
        mapClientError(error);
      }
    },

    async getUsers(userIds, meta) {
      if (userIds.length === 0) return [];
      const uniqueIds = [...new Set(userIds)];
      const found: IdentityUser[] = [];
      const missedIds: string[] = [];

      for (const userId of uniqueIds) {
        const cached = getCachedUser(userId);
        if (cached) {
          found.push(cached);
        } else {
          missedIds.push(userId);
        }
      }

      if (missedIds.length > 0) {
        try {
          for (let offset = 0; offset < missedIds.length; offset += 100) {
            const result = await client.call<{ userIds: string[] }, { users: IdentityUser[] }>(
              'getUsers',
              { userIds: missedIds.slice(offset, offset + 100) },
              meta,
            );
            for (const raw of result.users ?? []) {
              const user = normalizeIdentityUser(raw);
              setCachedUser(user);
              found.push(user);
            }
          }
        } catch (error) {
          mapClientError(error);
        }
      }

      return found;
    },

    async getEffectiveRules(userId, meta) {
      try {
        const result = await client.call<{ userId: string }, { values: Record<string, string> }>(
          'getEffectiveRules',
          { userId },
          meta,
        );
        return result.values ?? {};
      } catch (error) {
        mapClientError(error);
      }
    },

    close() {
      userCache.clear();
      client.close();
    },
  };
}
