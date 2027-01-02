import { randomUUID } from 'node:crypto';
import { AppError } from '../http/errors.ts';
import type {
  AuditLogEntity,
  PageResult,
  RefreshTokenEntity,
  ReportEntity,
  RuleEntity,
  RuleHistoryEntity,
  SigningKeyEntity,
  UserEntity,
} from '../types.ts';
import { DEFAULT_GLOBAL_RULES } from '../types.ts';
import type { IdentityRepository } from './identity.repo.ts';

function paginate<T extends { id: string }>(
  rows: T[],
  limit: number,
  cursor?: string,
): PageResult<T> {
  const start = cursor ? rows.findIndex((row) => row.id === cursor) + 1 : 0;
  const slice = rows.slice(start, start + limit + 1);
  const hasMore = slice.length > limit;
  const items = slice.slice(0, limit);
  return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
}

// Development/test in-memory repository implementing IdentityRepository without PostgreSQL.
export function createInMemoryIdentityRepository(seedDefaultRules = true): IdentityRepository {
  const users = new Map<string, UserEntity>();
  const refreshTokens = new Map<string, RefreshTokenEntity>();
  const signingKeys = new Map<string, SigningKeyEntity>();
  const rules = new Map<string, RuleEntity>();
  const ruleHistory: RuleHistoryEntity[] = [];
  const reports = new Map<string, ReportEntity>();
  const auditLogs: AuditLogEntity[] = [];

  if (seedDefaultRules) {
    const now = new Date();
    for (const [key, value] of Object.entries(DEFAULT_GLOBAL_RULES)) {
      const id = randomUUID();
      rules.set(`${key}::GLOBAL::`, {
        id,
        key,
        value,
        scope: 'GLOBAL',
        scopeValue: '',
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  return {
    async findUserById(id) {
      return users.get(id) ?? null;
    },
    async findUsersByIds(ids) {
      return ids.map((id) => users.get(id)).filter((user): user is UserEntity => Boolean(user));
    },
    async findUserByEmail(email) {
      for (const user of users.values()) {
        if (user.email === email) return user;
      }
      return null;
    },
    async createUser(input) {
      for (const existing of users.values()) {
        if (existing.email === input.email) {
          throw new AppError('CONFLICT', 'An account with this email or phone already exists');
        }
        if (input.phone && existing.phone === input.phone) {
          throw new AppError('CONFLICT', 'An account with this email or phone already exists');
        }
      }
      const now = new Date();
      const user: UserEntity = {
        id: input.id ?? randomUUID(),
        email: input.email,
        phone: input.phone ?? null,
        passwordHash: input.passwordHash,
        name: input.name,
        dateOfBirth: input.dateOfBirth,
        region: input.region ?? null,
        organization: input.organization ?? null,
        role: input.role,
        status: input.status,
        createdAt: now,
        updatedAt: now,
      };
      users.set(user.id, user);
      return user;
    },
    async updateUser(id, input) {
      const user = users.get(id);
      if (!user) throw new AppError('NOT_FOUND', 'User not found');
      if (input.phone) {
        for (const other of users.values()) {
          if (other.id !== id && other.phone === input.phone) {
            throw new AppError('CONFLICT', 'Phone number is already in use');
          }
        }
      }
      const updated: UserEntity = {
        ...user,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
        ...(input.bio !== undefined ? { bio: input.bio } : {}),
        updatedAt: new Date(),
      };
      users.set(id, updated);
      return updated;
    },
    async updateUserStatus(id, status) {
      const user = users.get(id);
      if (!user) throw new AppError('NOT_FOUND', 'User not found');
      const updated: UserEntity = { ...user, status, updatedAt: new Date() };
      users.set(id, updated);
      return updated;
    },
    async listUsers(limit, cursor) {
      const sorted = [...users.values()].sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
      );
      return paginate(sorted, limit, cursor);
    },
    async createRefreshToken(input) {
      const now = new Date();
      const token: RefreshTokenEntity = {
        id: randomUUID(),
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        revokedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      refreshTokens.set(token.tokenHash, token);
      return token;
    },
    async findRefreshTokenByHash(tokenHash) {
      return refreshTokens.get(tokenHash) ?? null;
    },
    async revokeRefreshTokenByHash(tokenHash, now) {
      const token = refreshTokens.get(tokenHash);
      if (!token) return null;
      if (token.revokedAt) return token;
      const updated: RefreshTokenEntity = { ...token, revokedAt: now, updatedAt: now };
      refreshTokens.set(tokenHash, updated);
      return updated;
    },
    async revokeAllUserRefreshTokens(userId, now) {
      let count = 0;
      for (const [hash, token] of refreshTokens.entries()) {
        if (token.userId === userId && !token.revokedAt) {
          refreshTokens.set(hash, { ...token, revokedAt: now, updatedAt: now });
          count++;
        }
      }
      return count;
    },
    async upsertSigningKey(kid, publicPem) {
      const now = new Date();
      const existing = signingKeys.get(kid);
      const entry: SigningKeyEntity = existing
        ? { ...existing, publicPem, updatedAt: now }
        : { id: randomUUID(), kid, publicPem, retiredAt: null, createdAt: now, updatedAt: now };
      signingKeys.set(kid, entry);
      return entry;
    },
    async listActiveSigningKeys() {
      return [...signingKeys.values()].filter((key) => !key.retiredAt);
    },
    async listRulesForScopes(region, organization) {
      return [...rules.values()].filter(
        (rule) =>
          (rule.scope === 'GLOBAL' && rule.scopeValue === '') ||
          (region !== null && rule.scope === 'REGION' && rule.scopeValue === region) ||
          (organization !== null &&
            rule.scope === 'ORGANIZATION' &&
            rule.scopeValue === organization),
      );
    },
    async listRules(limit, cursor, filter) {
      const filtered = [...rules.values()]
        .filter((rule) => {
          if (filter?.scope && rule.scope !== filter.scope) return false;
          if (filter?.scopeValue !== undefined && rule.scopeValue !== filter.scopeValue)
            return false;
          return true;
        })
        .sort(
          (a, b) =>
            a.key.localeCompare(b.key) ||
            a.scope.localeCompare(b.scope) ||
            a.id.localeCompare(b.id),
        );
      return paginate(filtered, limit, cursor);
    },
    async upsertRuleWithHistory(input) {
      const now = new Date();
      const compositeKey = `${input.key}::${input.scope}::${input.scopeValue}`;
      const existing = rules.get(compositeKey);
      const rule: RuleEntity = existing
        ? { ...existing, value: input.value, updatedAt: now }
        : {
            id: randomUUID(),
            key: input.key,
            value: input.value,
            scope: input.scope,
            scopeValue: input.scopeValue,
            createdAt: now,
            updatedAt: now,
          };
      rules.set(compositeKey, rule);
      const history: RuleHistoryEntity = {
        id: randomUUID(),
        ruleId: rule.id,
        oldValue: existing ? existing.value : null,
        newValue: input.value,
        changedBy: input.changedBy,
        changedAt: now,
        createdAt: now,
      };
      ruleHistory.unshift(history);
      auditLogs.unshift({
        id: randomUUID(),
        actorId: input.changedBy,
        action: existing ? 'RULE_UPDATED' : 'RULE_CREATED',
        entity: 'rule',
        entityId: rule.id,
        details: {
          key: input.key,
          scope: input.scope,
          scopeValue: input.scopeValue,
          oldValue: existing ? existing.value : null,
          newValue: input.value,
        },
        createdAt: now,
      });
      return { rule, history };
    },
    async listRuleHistory(limit, cursor, ruleId) {
      const filtered = ruleId
        ? ruleHistory.filter((entry) => entry.ruleId === ruleId)
        : ruleHistory;
      return paginate(filtered, limit, cursor);
    },
    async createReport(input) {
      const now = new Date();
      const report: ReportEntity = {
        id: randomUUID(),
        reporterId: input.reporterId,
        targetType: input.targetType,
        targetId: input.targetId,
        reason: input.reason,
        status: 'OPEN',
        createdAt: now,
        updatedAt: now,
      };
      reports.set(report.id, report);
      return report;
    },
    async listReports(limit, cursor, status) {
      const filtered = [...reports.values()]
        .filter((report) => (!status ? true : report.status === status))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
      return paginate(filtered, limit, cursor);
    },
    async updateReportStatus(id, status) {
      const existing = reports.get(id);
      if (!existing) throw new AppError('NOT_FOUND', 'Report not found');
      const updated: ReportEntity = { ...existing, status, updatedAt: new Date() };
      reports.set(id, updated);
      return updated;
    },
    async createAuditLog(input) {
      const entry: AuditLogEntity = {
        id: randomUUID(),
        actorId: input.actorId,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId,
        details: input.details,
        createdAt: new Date(),
      };
      auditLogs.unshift(entry);
      return entry;
    },
    async listAuditLogs(limit, cursor) {
      return paginate(auditLogs, limit, cursor);
    },
  };
}
