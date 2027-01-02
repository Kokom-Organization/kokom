import { createHash, randomBytes } from 'node:crypto';
import { CACHE_KEYS, CACHE_TTL } from '../cache/valkey.ts';
import type { IdentityCache } from '../cache/valkey.ts';
import { AppError } from '../http/errors.ts';
import type { IdentityRepository } from '../repositories/identity.repo.ts';
import { toPublicUser } from '../types.ts';
import type { PublicUserDto, UserEntity } from '../types.ts';
import { hashPassword, verifyPassword } from './password.service.ts';
import type { RulesService } from './rules.service.ts';
import type { SigningKeyManager } from './signing-keys.service.ts';

function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function calculateAgeYears(dateOfBirth: string, now: Date = new Date()): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth);
  if (!match) throw new AppError('VALIDATION_FAILED', 'dateOfBirth must be YYYY-MM-DD');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dob = new Date(Date.UTC(year, month - 1, day));
  if (
    dob.getUTCFullYear() !== year ||
    dob.getUTCMonth() !== month - 1 ||
    dob.getUTCDate() !== day
  ) {
    throw new AppError('VALIDATION_FAILED', 'dateOfBirth is not a valid calendar date');
  }
  let age = now.getUTCFullYear() - year;
  const monthDiff = now.getUTCMonth() - (month - 1);
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < day)) age--;
  return age;
}

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken: string;
  user: PublicUserDto;
}

export interface AuthService {
  signup(input: {
    name: string;
    email: string;
    password: string;
    dateOfBirth: string;
    phone?: string | null;
    region?: string | null;
    organization?: string | null;
  }): Promise<PublicUserDto>;
  login(input: { email: string; password: string }): Promise<AuthTokensResponse>;
  refresh(refreshToken: string): Promise<AuthTokensResponse>;
  logout(refreshToken: string): Promise<void>;
  getMe(userId: string): Promise<PublicUserDto>;
  updateMe(
    userId: string,
    input: { name?: string; phone?: string | null; avatarUrl?: string | null; bio?: string },
  ): Promise<PublicUserDto>;
  getUserEntityById(userId: string): Promise<UserEntity>;
  getUserEntitiesByIds(userIds: string[]): Promise<UserEntity[]>;
}

export function createAuthService(
  repo: IdentityRepository,
  cache: IdentityCache,
  keys: SigningKeyManager,
  rules: RulesService,
  options: { refreshTokenTtlDays?: number; accessTokenTtl?: string } = {},
): AuthService {
  const refreshTtlDays = options.refreshTokenTtlDays ?? 7;

  async function issueTokens(user: UserEntity): Promise<AuthTokensResponse> {
    const accessToken = await keys.signAccessToken(user, options.accessTokenTtl);
    const refreshToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + refreshTtlDays * 24 * 60 * 60 * 1000);
    await repo.createRefreshToken({
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt,
    });
    return { accessToken, refreshToken, user: toPublicUser(user) };
  }

  async function cacheUser(user: UserEntity): Promise<void> {
    await cache.set(
      CACHE_KEYS.user(user.id),
      JSON.stringify({
        ...user,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
      }),
      CACHE_TTL.userSeconds,
    );
  }

  async function getCachedUser(userId: string): Promise<UserEntity | null> {
    const raw = await cache.get(CACHE_KEYS.user(userId));
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as UserEntity & { createdAt: string; updatedAt: string };
        return {
          ...parsed,
          createdAt: new Date(parsed.createdAt),
          updatedAt: new Date(parsed.updatedAt),
        };
      } catch {
        // Ignore corrupt cache entry.
      }
    }
    const user = await repo.findUserById(userId);
    if (user) await cacheUser(user);
    return user;
  }

  return {
    async signup(input) {
      const age = calculateAgeYears(input.dateOfBirth);
      const effective = await rules.resolveEffectiveRules(
        input.region ?? null,
        input.organization ?? null,
      );
      const minAge = Number(effective['registration.minAge']);
      const maxAge = Number(effective['registration.maxAge']);
      if (age < minAge || age > maxAge) {
        throw new AppError(
          'RULE_VIOLATION',
          `Registration requires age between ${minAge} and ${maxAge}`,
          { rule: age < minAge ? 'registration.minAge' : 'registration.maxAge', minAge, maxAge },
        );
      }

      const email = normalizeEmail(input.email);
      const passwordHash = await hashPassword(input.password);
      const user = await repo.createUser({
        email,
        phone: input.phone ?? null,
        passwordHash,
        name: input.name.trim(),
        dateOfBirth: input.dateOfBirth,
        region: input.region?.trim() || null,
        organization: input.organization?.trim() || null,
        role: 'USER',
        status: 'ACTIVE',
      });
      await cacheUser(user);
      return toPublicUser(user);
    },
    async login(input) {
      const email = normalizeEmail(input.email);
      const user = await repo.findUserByEmail(email);
      if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
        throw new AppError('UNAUTHORIZED', 'Invalid email or password');
      }
      if (user.status === 'SUSPENDED') {
        throw new AppError('FORBIDDEN', 'Account is suspended');
      }
      return issueTokens(user);
    },
    async refresh(rawToken) {
      const tokenHash = hashRefreshToken(rawToken);
      const stored = await repo.findRefreshTokenByHash(tokenHash);
      if (!stored || stored.revokedAt || stored.expiresAt.getTime() <= Date.now()) {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired refresh token');
      }
      const user = await repo.findUserById(stored.userId);
      if (!user) throw new AppError('UNAUTHORIZED', 'Account not found');
      if (user.status === 'SUSPENDED') {
        throw new AppError('FORBIDDEN', 'Account is suspended');
      }
      await repo.revokeRefreshTokenByHash(tokenHash, new Date());
      return issueTokens(user);
    },
    async logout(rawToken) {
      await repo.revokeRefreshTokenByHash(hashRefreshToken(rawToken), new Date());
    },
    async getMe(userId) {
      const user = await getCachedUser(userId);
      if (!user) throw new AppError('NOT_FOUND', 'User not found');
      return toPublicUser(user);
    },
    async updateMe(userId, input) {
      const updated = await repo.updateUser(userId, input);
      await cache.del(CACHE_KEYS.user(userId));
      return toPublicUser(updated);
    },
    async getUserEntityById(userId) {
      const user = await getCachedUser(userId);
      if (!user) throw new AppError('NOT_FOUND', 'User not found');
      return user;
    },
    async getUserEntitiesByIds(userIds) {
      const uniqueIds = [...new Set(userIds.filter(Boolean))];
      if (uniqueIds.length === 0) return [];
      return repo.findUsersByIds(uniqueIds);
    },
  };
}
