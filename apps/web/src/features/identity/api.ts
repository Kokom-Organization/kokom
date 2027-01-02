import {
  DEFAULT_DEMO_PASSWORD,
  INITIAL_AUDIT_LOGS,
  INITIAL_IDENTITY_USERS,
  INITIAL_REPORTS,
  INITIAL_RULE_DEFAULTS,
  INITIAL_RULE_HISTORY,
  INITIAL_RULES,
  RULE_KEYS,
} from './dummy-data.ts';
import { IdentityApiError } from './types.ts';
import type {
  AuditLogEntry,
  IdentityApi,
  IdentityUser,
  ReportEntry,
  RuleEntry,
  RuleHistoryEntry,
  RuleScope,
} from './types.ts';

const SCOPE_PRIORITY: Record<RuleScope, number> = {
  GLOBAL: 0,
  REGION: 1,
  ORGANIZATION: 2,
};

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(16).slice(2, 10)}-${Date.now().toString(16)}`;
}

function calculateAgeYears(dateOfBirth: string, now: Date = new Date()): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth);
  if (!match)
    throw new IdentityApiError('VALIDATION_FAILED', 400, 'dateOfBirth must be YYYY-MM-DD');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dob = new Date(Date.UTC(year, month - 1, day));
  if (
    dob.getUTCFullYear() !== year ||
    dob.getUTCMonth() !== month - 1 ||
    dob.getUTCDate() !== day
  ) {
    throw new IdentityApiError(
      'VALIDATION_FAILED',
      400,
      'dateOfBirth is not a valid calendar date',
    );
  }
  let age = now.getUTCFullYear() - year;
  const monthDiff = now.getUTCMonth() - (month - 1);
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < day)) age--;
  return age;
}

function isValidRuleValue(key: string, value: unknown): boolean {
  if (!RULE_KEYS.includes(key)) return false;
  if (key.startsWith('feature.')) return typeof value === 'boolean';
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function createFakeIdentityApi(
  options: { initialUserId?: string | null } = {},
): IdentityApi {
  const users: IdentityUser[] = INITIAL_IDENTITY_USERS.map((user) => ({ ...user }));
  const passwords = new Map<string, string>(
    users.map((user) => [user.email, DEFAULT_DEMO_PASSWORD]),
  );
  const rules: RuleEntry[] = INITIAL_RULES.map((rule) => ({ ...rule }));
  const ruleHistory: RuleHistoryEntry[] = INITIAL_RULE_HISTORY.map((entry) => ({ ...entry }));
  const reports: ReportEntry[] = INITIAL_REPORTS.map((report) => ({ ...report }));
  const auditLogs: AuditLogEntry[] = INITIAL_AUDIT_LOGS.map((entry) => ({ ...entry }));

  let currentUserId: string | null =
    options.initialUserId === undefined ? users[0].id : options.initialUserId;

  function resolveRules(
    region: string | null,
    organization: string | null,
  ): Record<string, boolean | number> {
    const applicable = rules
      .filter(
        (rule) =>
          (rule.scope === 'GLOBAL' && rule.scopeValue === '') ||
          (region !== null && rule.scope === 'REGION' && rule.scopeValue === region) ||
          (organization !== null &&
            rule.scope === 'ORGANIZATION' &&
            rule.scopeValue === organization),
      )
      .sort((a, b) => SCOPE_PRIORITY[a.scope] - SCOPE_PRIORITY[b.scope]);

    const effective: Record<string, boolean | number> = { ...INITIAL_RULE_DEFAULTS };
    for (const rule of applicable) {
      effective[rule.key] = rule.value;
    }
    return effective;
  }

  function requireSignedIn(): IdentityUser {
    if (!currentUserId) {
      throw new IdentityApiError('UNAUTHORIZED', 401, 'Please sign in first');
    }
    const user = users.find((entry) => entry.id === currentUserId);
    if (!user) throw new IdentityApiError('UNAUTHORIZED', 401, 'Account not found');
    return user;
  }

  function requireAdmin(): IdentityUser {
    const user = requireSignedIn();
    if (user.role !== 'ADMIN') {
      throw new IdentityApiError('FORBIDDEN', 403, 'Admin role required');
    }
    return user;
  }

  function addAudit(
    actorId: string,
    action: string,
    entity: string,
    entityId: string,
    details: Record<string, unknown>,
  ) {
    auditLogs.unshift({
      id: makeId('audit'),
      actorId,
      action,
      entity,
      entityId,
      details,
      createdAt: new Date().toISOString(),
    });
  }

  return {
    getCurrentUser() {
      if (!currentUserId) return null;
      const found = users.find((user) => user.id === currentUserId);
      return found ? { ...found } : null;
    },
    setCurrentUser(userId) {
      currentUserId = users.some((user) => user.id === userId) ? userId : null;
    },
    async signup(input) {
      const name = input.name.trim();
      const email = input.email.trim().toLowerCase();
      if (!name || !email.includes('@') || input.password.length < 8) {
        throw new IdentityApiError(
          'VALIDATION_FAILED',
          400,
          'Name, valid email, and password (8+ chars) are required',
        );
      }
      const region = input.region?.trim() || null;
      const organization = input.organization?.trim() || null;
      const effective = resolveRules(region, organization);
      const minAge = Number(effective['registration.minAge']);
      const maxAge = Number(effective['registration.maxAge']);
      const age = calculateAgeYears(input.dateOfBirth);
      if (age < minAge || age > maxAge) {
        throw new IdentityApiError(
          'RULE_VIOLATION',
          422,
          `Registration requires age between ${minAge} and ${maxAge}`,
        );
      }
      if (users.some((user) => user.email === email)) {
        throw new IdentityApiError('CONFLICT', 409, 'An account with this email already exists');
      }
      const newUser: IdentityUser = {
        id: makeId('user'),
        name,
        email,
        phone: input.phone?.trim() || null,
        dateOfBirth: input.dateOfBirth,
        region,
        organization,
        role: 'USER',
        status: 'ACTIVE',
      };
      users.push(newUser);
      passwords.set(email, input.password);
      return { ...newUser };
    },
    async login(input) {
      const email = input.email.trim().toLowerCase();
      const user = users.find((entry) => entry.email === email);
      if (!user || passwords.get(email) !== input.password) {
        throw new IdentityApiError('UNAUTHORIZED', 401, 'Invalid email or password');
      }
      if (user.status === 'SUSPENDED') {
        throw new IdentityApiError('FORBIDDEN', 403, 'Account is suspended');
      }
      currentUserId = user.id;
      return {
        accessToken: `dummy-access.${user.id}`,
        refreshToken: `dummy-refresh.${user.id}`,
        user: { ...user },
      };
    },
    async logout() {
      currentUserId = null;
    },
    async getMe() {
      return { ...requireSignedIn() };
    },
    async updateMe(input) {
      const user = requireSignedIn();
      if (input.name !== undefined) {
        const trimmed = input.name.trim();
        if (!trimmed) throw new IdentityApiError('VALIDATION_FAILED', 400, 'Name cannot be empty');
        user.name = trimmed;
      }
      if (input.phone !== undefined) {
        user.phone = input.phone ? input.phone.trim() : null;
      }
      if (input.avatarUrl !== undefined) user.avatarUrl = input.avatarUrl;
      if (input.bio !== undefined) {
        if (input.bio.trim().length > 280)
          throw new IdentityApiError('VALIDATION_FAILED', 400, 'Bio can be at most 280 characters');
        user.bio = input.bio.trim();
      }
      return { ...user };
    },
    async getEffectiveRules() {
      const user = requireSignedIn();
      return resolveRules(user.region, user.organization);
    },
    async createReport(input) {
      const user = requireSignedIn();
      if (input.reason.trim().length < 3 || !input.targetId.trim()) {
        throw new IdentityApiError(
          'VALIDATION_FAILED',
          400,
          'Target ID and a reason (3+ chars) are required',
        );
      }
      const now = new Date().toISOString();
      const report: ReportEntry = {
        id: makeId('report'),
        reporterId: user.id,
        targetType: input.targetType,
        targetId: input.targetId.trim(),
        reason: input.reason.trim(),
        status: 'OPEN',
        createdAt: now,
        updatedAt: now,
      };
      reports.unshift(report);
      return { ...report };
    },
    async listAdminUsers() {
      requireAdmin();
      return { items: users.map((user) => ({ ...user })), nextCursor: null };
    },
    async suspendUser(userId) {
      const admin = requireAdmin();
      const target = users.find((user) => user.id === userId);
      if (!target) throw new IdentityApiError('NOT_FOUND', 404, 'User not found');
      target.status = 'SUSPENDED';
      addAudit(admin.id, 'USER_SUSPENDED', 'user', userId, {});
    },
    async deleteUser(userId) {
      const admin = requireAdmin();
      const target = users.find((user) => user.id === userId);
      if (!target) throw new IdentityApiError('NOT_FOUND', 404, 'User not found');
      target.status = 'SUSPENDED';
      addAudit(admin.id, 'USER_DEACTIVATED', 'user', userId, {
        note: 'Pending DELETED status schema amendment approval',
      });
    },
    async listAdminRules(filter) {
      requireAdmin();
      const filtered = rules.filter((rule) => {
        if (filter?.scope && rule.scope !== filter.scope) return false;
        if (filter?.scopeValue !== undefined && rule.scopeValue !== filter.scopeValue) return false;
        return true;
      });
      return { items: filtered.map((rule) => ({ ...rule })), nextCursor: null };
    },
    async upsertRule(input) {
      const admin = requireAdmin();
      if (!isValidRuleValue(input.key, input.value)) {
        throw new IdentityApiError('VALIDATION_FAILED', 400, `Invalid value for ${input.key}`);
      }
      const scopeValue = input.scope === 'GLOBAL' ? '' : input.scopeValue.trim();
      if (input.scope !== 'GLOBAL' && !scopeValue) {
        throw new IdentityApiError(
          'VALIDATION_FAILED',
          400,
          `scopeValue is required for ${input.scope}`,
        );
      }
      const now = new Date().toISOString();
      const existing = rules.find(
        (rule) =>
          rule.key === input.key && rule.scope === input.scope && rule.scopeValue === scopeValue,
      );
      const oldValue = existing ? existing.value : null;
      let saved: RuleEntry;
      if (existing) {
        existing.value = input.value;
        existing.updatedAt = now;
        saved = existing;
      } else {
        saved = {
          id: makeId('rule'),
          key: input.key,
          value: input.value,
          scope: input.scope,
          scopeValue,
          createdAt: now,
          updatedAt: now,
        };
        rules.push(saved);
      }
      ruleHistory.unshift({
        id: makeId('hist'),
        ruleId: saved.id,
        oldValue,
        newValue: input.value,
        changedBy: admin.id,
        changedAt: now,
        createdAt: now,
      });
      addAudit(admin.id, existing ? 'RULE_UPDATED' : 'RULE_CREATED', 'rule', saved.id, {
        key: input.key,
        scope: input.scope,
        scopeValue,
        oldValue,
        newValue: input.value,
      });
      return { ...saved };
    },
    async listRuleHistory(ruleId) {
      requireAdmin();
      const items = ruleId ? ruleHistory.filter((entry) => entry.ruleId === ruleId) : ruleHistory;
      return { items: items.map((entry) => ({ ...entry })), nextCursor: null };
    },
    async listAdminReports(status) {
      requireAdmin();
      const items = status ? reports.filter((report) => report.status === status) : reports;
      return { items: items.map((report) => ({ ...report })), nextCursor: null };
    },
    async updateReportStatus(reportId, status) {
      const admin = requireAdmin();
      const report = reports.find((entry) => entry.id === reportId);
      if (!report) throw new IdentityApiError('NOT_FOUND', 404, 'Report not found');
      report.status = status;
      report.updatedAt = new Date().toISOString();
      addAudit(admin.id, 'REPORT_STATUS_UPDATED', 'report', reportId, { status });
      return { ...report };
    },
    async listAuditLogs() {
      requireAdmin();
      return { items: auditLogs.map((entry) => ({ ...entry })), nextCursor: null };
    },
  };
}
