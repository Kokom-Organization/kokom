import type { Prisma, PrismaClient } from '#prisma';
import { AppError } from '../http/errors.ts';
import type {
  AuditLogEntity,
  PageResult,
  RefreshTokenEntity,
  ReportEntity,
  ReportStatus,
  ReportTargetType,
  Role,
  RuleEntity,
  RuleHistoryEntity,
  RuleScope,
  SigningKeyEntity,
  UserEntity,
  UserStatus,
} from '../types.ts';

export interface CreateUserInput {
  id?: string;
  email: string;
  phone?: string | null;
  passwordHash: string;
  name: string;
  dateOfBirth: string;
  region?: string | null;
  organization?: string | null;
  role: Role;
  status: UserStatus;
}

export interface UpdateUserInput {
  avatarUrl?: string | null;
  bio?: string;
  name?: string;
  phone?: string | null;
}

export interface UpsertRuleInput {
  key: string;
  value: unknown;
  scope: RuleScope;
  scopeValue: string;
  changedBy: string;
}

export interface CreateReportInput {
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
}

export interface CreateAuditLogInput {
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string;
  details: Record<string, unknown>;
}

export interface IdentityRepository {
  // Users
  findUserById(id: string): Promise<UserEntity | null>;
  findUsersByIds(ids: string[]): Promise<UserEntity[]>;
  findUserByEmail(email: string): Promise<UserEntity | null>;
  createUser(input: CreateUserInput): Promise<UserEntity>;
  updateUser(id: string, input: UpdateUserInput): Promise<UserEntity>;
  updateUserStatus(id: string, status: UserStatus): Promise<UserEntity>;
  listUsers(limit: number, cursor?: string): Promise<PageResult<UserEntity>>;

  // Refresh tokens
  createRefreshToken(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<RefreshTokenEntity>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenEntity | null>;
  revokeRefreshTokenByHash(tokenHash: string, now: Date): Promise<RefreshTokenEntity | null>;
  revokeAllUserRefreshTokens(userId: string, now: Date): Promise<number>;

  // Signing keys
  upsertSigningKey(kid: string, publicPem: string): Promise<SigningKeyEntity>;
  listActiveSigningKeys(): Promise<SigningKeyEntity[]>;

  // Rules & history
  listRulesForScopes(region: string | null, organization: string | null): Promise<RuleEntity[]>;
  listRules(
    limit: number,
    cursor?: string,
    filter?: { scope?: RuleScope; scopeValue?: string },
  ): Promise<PageResult<RuleEntity>>;
  upsertRuleWithHistory(
    input: UpsertRuleInput,
  ): Promise<{ rule: RuleEntity; history: RuleHistoryEntity }>;
  listRuleHistory(
    limit: number,
    cursor?: string,
    ruleId?: string,
  ): Promise<PageResult<RuleHistoryEntity>>;

  // Reports
  createReport(input: CreateReportInput): Promise<ReportEntity>;
  listReports(
    limit: number,
    cursor?: string,
    status?: ReportStatus,
  ): Promise<PageResult<ReportEntity>>;
  updateReportStatus(id: string, status: ReportStatus): Promise<ReportEntity>;

  // Audit logs
  createAuditLog(input: CreateAuditLogInput): Promise<AuditLogEntity>;
  listAuditLogs(limit: number, cursor?: string): Promise<PageResult<AuditLogEntity>>;
}

function toDateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function mapUser(row: {
  avatarUrl?: string | null;
  bio?: string;
  id: string;
  email: string;
  phone: string | null;
  passwordHash: string;
  name: string;
  dateOfBirth: Date;
  region: string | null;
  organization: string | null;
  role: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}): UserEntity {
  return {
    avatarUrl: row.avatarUrl ?? null,
    bio: row.bio ?? '',
    id: row.id,
    email: row.email,
    phone: row.phone,
    passwordHash: row.passwordHash,
    name: row.name,
    dateOfBirth: toDateOnly(row.dateOfBirth),
    region: row.region,
    organization: row.organization,
    role: row.role as Role,
    status: row.status as UserStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapRule(row: {
  id: string;
  key: string;
  value: unknown;
  scope: string;
  scopeValue: string;
  createdAt: Date;
  updatedAt: Date;
}): RuleEntity {
  return {
    id: row.id,
    key: row.key,
    value: row.value,
    scope: row.scope as RuleScope,
    scopeValue: row.scopeValue,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapReport(row: {
  id: string;
  reporterId: string;
  targetType: string;
  targetId: string;
  reason: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}): ReportEntity {
  return {
    id: row.id,
    reporterId: row.reporterId,
    targetType: row.targetType as ReportTargetType,
    targetId: row.targetId,
    reason: row.reason,
    status: row.status as ReportStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002'
  );
}

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2025'
  );
}

export function createPrismaIdentityRepository(db: PrismaClient): IdentityRepository {
  return {
    async findUserById(id) {
      const row = await db.user.findUnique({ where: { id } });
      return row ? mapUser(row) : null;
    },
    async findUsersByIds(ids) {
      if (ids.length === 0) return [];
      const rows = await db.user.findMany({ where: { id: { in: ids } } });
      return rows.map(mapUser);
    },
    async findUserByEmail(email) {
      const row = await db.user.findUnique({ where: { email } });
      return row ? mapUser(row) : null;
    },
    async createUser(input) {
      try {
        const row = await db.user.create({
          data: {
            ...(input.id ? { id: input.id } : {}),
            email: input.email,
            phone: input.phone ?? null,
            passwordHash: input.passwordHash,
            name: input.name,
            dateOfBirth: parseDateOnly(input.dateOfBirth),
            region: input.region ?? null,
            organization: input.organization ?? null,
            role: input.role,
            status: input.status,
            updatedAt: new Date(),
          },
        });
        return mapUser(row);
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new AppError('CONFLICT', 'An account with this email or phone already exists');
        }
        throw error;
      }
    },
    async updateUser(id, input) {
      try {
        const row = await db.user.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.phone !== undefined ? { phone: input.phone } : {}),
            ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
            ...(input.bio !== undefined ? { bio: input.bio } : {}),
            updatedAt: new Date(),
          },
        });
        return mapUser(row);
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new AppError('CONFLICT', 'Phone number is already in use');
        }
        if (isNotFoundError(error)) {
          throw new AppError('NOT_FOUND', 'User not found');
        }
        throw error;
      }
    },
    async updateUserStatus(id, status) {
      try {
        const row = await db.user.update({
          where: { id },
          data: { status, updatedAt: new Date() },
        });
        return mapUser(row);
      } catch (error) {
        if (isNotFoundError(error)) {
          throw new AppError('NOT_FOUND', 'User not found');
        }
        throw error;
      }
    },
    async listUsers(limit, cursor) {
      const rows = await db.user.findMany({
        take: limit + 1,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit).map(mapUser);
      return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
    },
    async createRefreshToken(input) {
      return db.refreshToken.create({
        data: {
          userId: input.userId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
          updatedAt: new Date(),
        },
      });
    },
    async findRefreshTokenByHash(tokenHash) {
      return db.refreshToken.findUnique({ where: { tokenHash } });
    },
    async revokeRefreshTokenByHash(tokenHash, now) {
      const existing = await db.refreshToken.findUnique({ where: { tokenHash } });
      if (!existing) return null;
      if (existing.revokedAt) return existing;
      return db.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: now, updatedAt: now },
      });
    },
    async revokeAllUserRefreshTokens(userId, now) {
      const result = await db.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now, updatedAt: now },
      });
      return result.count;
    },
    async upsertSigningKey(kid, publicPem) {
      return db.signingKey.upsert({
        where: { kid },
        update: { publicPem, updatedAt: new Date() },
        create: { kid, publicPem, updatedAt: new Date() },
      });
    },
    async listActiveSigningKeys() {
      return db.signingKey.findMany({
        where: { retiredAt: null },
        orderBy: { createdAt: 'desc' },
      });
    },
    async listRulesForScopes(region, organization) {
      const orClauses: Prisma.RuleWhereInput[] = [{ scope: 'GLOBAL', scopeValue: '' }];
      if (region) orClauses.push({ scope: 'REGION', scopeValue: region });
      if (organization) orClauses.push({ scope: 'ORGANIZATION', scopeValue: organization });
      const rows = await db.rule.findMany({ where: { OR: orClauses } });
      return rows.map(mapRule);
    },
    async listRules(limit, cursor, filter) {
      const where: Prisma.RuleWhereInput = {};
      if (filter?.scope) where.scope = filter.scope;
      if (filter?.scopeValue !== undefined) where.scopeValue = filter.scopeValue;
      const rows = await db.rule.findMany({
        where,
        take: limit + 1,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        orderBy: [{ key: 'asc' }, { scope: 'asc' }, { id: 'asc' }],
      });
      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit).map(mapRule);
      return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
    },
    async upsertRuleWithHistory(input) {
      const now = new Date();
      return db.$transaction(async (tx) => {
        const existing = await tx.rule.findUnique({
          where: {
            key_scope_scopeValue: {
              key: input.key,
              scope: input.scope,
              scopeValue: input.scopeValue,
            },
          },
        });
        const savedRule = existing
          ? await tx.rule.update({
              where: { id: existing.id },
              data: { value: input.value as Prisma.InputJsonValue, updatedAt: now },
            })
          : await tx.rule.create({
              data: {
                key: input.key,
                scope: input.scope,
                scopeValue: input.scopeValue,
                value: input.value as Prisma.InputJsonValue,
                updatedAt: now,
              },
            });
        const history = await tx.ruleHistory.create({
          data: {
            ruleId: savedRule.id,
            oldValue: existing ? (existing.value as Prisma.InputJsonValue) : undefined,
            newValue: input.value as Prisma.InputJsonValue,
            changedBy: input.changedBy,
            changedAt: now,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: input.changedBy,
            action: existing ? 'RULE_UPDATED' : 'RULE_CREATED',
            entity: 'rule',
            entityId: savedRule.id,
            details: {
              key: input.key,
              scope: input.scope,
              scopeValue: input.scopeValue,
              oldValue: existing ? existing.value : null,
              newValue: input.value,
            } as Prisma.InputJsonValue,
          },
        });
        return { rule: mapRule(savedRule), history };
      });
    },
    async listRuleHistory(limit, cursor, ruleId) {
      const rows = await db.ruleHistory.findMany({
        ...(ruleId ? { where: { ruleId } } : {}),
        take: limit + 1,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
      });
      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit);
      return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
    },
    async createReport(input) {
      const row = await db.report.create({
        data: {
          reporterId: input.reporterId,
          targetType: input.targetType,
          targetId: input.targetId,
          reason: input.reason,
          status: 'OPEN',
          updatedAt: new Date(),
        },
      });
      return mapReport(row);
    },
    async listReports(limit, cursor, status) {
      const rows = await db.report.findMany({
        ...(status ? { where: { status } } : {}),
        take: limit + 1,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit).map(mapReport);
      return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
    },
    async updateReportStatus(id, status) {
      try {
        const row = await db.report.update({
          where: { id },
          data: { status, updatedAt: new Date() },
        });
        return mapReport(row);
      } catch (error) {
        if (isNotFoundError(error)) {
          throw new AppError('NOT_FOUND', 'Report not found');
        }
        throw error;
      }
    },
    async createAuditLog(input) {
      return db.auditLog.create({
        data: {
          actorId: input.actorId,
          action: input.action,
          entity: input.entity,
          entityId: input.entityId,
          details: input.details as Prisma.InputJsonValue,
        },
      });
    },
    async listAuditLogs(limit, cursor) {
      const rows = await db.auditLog.findMany({
        take: limit + 1,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit);
      return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
    },
  };
}
