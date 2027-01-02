export type Role = 'USER' | 'ADMIN';
export type UserStatus = 'ACTIVE' | 'SUSPENDED';
export type RuleScope = 'GLOBAL' | 'REGION' | 'ORGANIZATION';
export type ReportTargetType = 'USER' | 'GROUP' | 'PHOTO';
export type ReportStatus = 'OPEN' | 'REVIEWING' | 'RESOLVED' | 'DISMISSED';

export interface AuthenticatedUser {
  id: string;
  role: Role;
  region: string | null;
  organization: string | null;
}

export interface UserEntity {
  avatarUrl?: string | null;
  bio?: string;
  id: string;
  email: string;
  phone: string | null;
  passwordHash: string;
  name: string;
  dateOfBirth: string; // YYYY-MM-DD
  region: string | null;
  organization: string | null;
  role: Role;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicUserDto {
  avatarUrl?: string | null;
  bio?: string;
  id: string;
  name: string;
  email: string;
  phone: string | null;
  dateOfBirth: string;
  region: string | null;
  organization: string | null;
  role: Role;
  status: UserStatus;
}

export interface RefreshTokenEntity {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SigningKeyEntity {
  id: string;
  kid: string;
  publicPem: string;
  retiredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RuleEntity {
  id: string;
  key: string;
  value: unknown;
  scope: RuleScope;
  scopeValue: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface RuleDto {
  id: string;
  key: string;
  value: unknown;
  scope: RuleScope;
  scopeValue: string;
  createdAt: string;
  updatedAt: string;
}

export interface RuleHistoryEntity {
  id: string;
  ruleId: string;
  oldValue: unknown;
  newValue: unknown;
  changedBy: string;
  changedAt: Date;
  createdAt: Date;
}

export interface RuleHistoryDto {
  id: string;
  ruleId: string;
  oldValue: unknown;
  newValue: unknown;
  changedBy: string;
  changedAt: string;
  createdAt: string;
}

export interface ReportEntity {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  status: ReportStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReportDto {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  status: ReportStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntity {
  id: string;
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string;
  details: unknown;
  createdAt: Date;
}

export interface AuditLogDto {
  id: string;
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string;
  details: unknown;
  createdAt: string;
}

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
}

export function toPublicUser(user: UserEntity): PublicUserDto {
  return {
    avatarUrl: user.avatarUrl ?? null,
    bio: user.bio ?? '',
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    dateOfBirth: user.dateOfBirth,
    region: user.region,
    organization: user.organization,
    role: user.role,
    status: user.status,
  };
}

export function toRuleDto(rule: RuleEntity): RuleDto {
  return {
    id: rule.id,
    key: rule.key,
    value: rule.value,
    scope: rule.scope,
    scopeValue: rule.scopeValue,
    createdAt: rule.createdAt.toISOString(),
    updatedAt: rule.updatedAt.toISOString(),
  };
}

export function toRuleHistoryDto(entry: RuleHistoryEntity): RuleHistoryDto {
  return {
    id: entry.id,
    ruleId: entry.ruleId,
    oldValue: entry.oldValue,
    newValue: entry.newValue,
    changedBy: entry.changedBy,
    changedAt: entry.changedAt.toISOString(),
    createdAt: entry.createdAt.toISOString(),
  };
}

export function toReportDto(report: ReportEntity): ReportDto {
  return {
    id: report.id,
    reporterId: report.reporterId,
    targetType: report.targetType,
    targetId: report.targetId,
    reason: report.reason,
    status: report.status,
    createdAt: report.createdAt.toISOString(),
    updatedAt: report.updatedAt.toISOString(),
  };
}

export function toAuditLogDto(entry: AuditLogEntity): AuditLogDto {
  return {
    id: entry.id,
    actorId: entry.actorId,
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId,
    details: entry.details,
    createdAt: entry.createdAt.toISOString(),
  };
}

// Placeholder global rule defaults from Kokom spec v0.3 Section 9.
export const DEFAULT_GLOBAL_RULES: Record<string, boolean | number> = {
  'registration.minAge': 13,
  'registration.maxAge': 100,
  'group.join.minAge': 13,
  'group.join.maxAge': 100,
  'group.minSize': 2,
  'group.maxSize': 20,
  'feature.location': true,
  'feature.calls': true,
  'feature.images': true,
  'feature.expenses': true,
  'feature.events': true,
  'media.maxImageBytes': 10485760,
  'media.maxGroupStorageBytes': 1073741824,
  'call.maxParticipants': 8,
  'call.maxDurationMinutes': 60,
};

export const RULE_KEYS = new Set(Object.keys(DEFAULT_GLOBAL_RULES));

export function isValidRuleValue(key: string, value: unknown): boolean {
  if (key.startsWith('feature.')) return typeof value === 'boolean';
  if (RULE_KEYS.has(key)) return typeof value === 'number' && Number.isInteger(value) && value >= 0;
  return false;
}
