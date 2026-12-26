import {
  buildPagingQuery,
  decodeJwtUser,
  requestJson,
  type HttpClientOptions,
} from '../groups/http-client.ts';
import { GroupApiError } from '../groups/types.ts';
import { IdentityApiError } from './types.ts';
import type {
  AuditLogEntry,
  AuthTokens,
  IdentityApi,
  IdentityUser,
  PageResult,
  ReportEntry,
  RuleEntry,
  RuleHistoryEntry,
} from './types.ts';

function rethrowAsIdentityError(error: unknown): never {
  if (error instanceof GroupApiError) {
    throw new IdentityApiError(error.code, error.status, error.message);
  }
  throw error;
}

export interface HttpIdentityApiOptions extends HttpClientOptions {
  onTokensChange?: (tokens: { accessToken: string | null; refreshToken: string | null }) => void;
  getRefreshToken?: () => string | null;
}

/**
 * Real gateway/service HTTP client for identity-service (port 4001 or gateway 8080).
 * Drop-in replacement for createFakeIdentityApi() when VITE_API_MODE=real.
 */
export function createHttpIdentityApi(options: HttpIdentityApiOptions): IdentityApi {
  let cachedUser: IdentityUser | null = null;
  let refreshToken: string | null = null;

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    try {
      return await requestJson<T>(options, method, path, body);
    } catch (error) {
      rethrowAsIdentityError(error);
    }
  }

  return {
    getCurrentUser() {
      if (cachedUser) return { ...cachedUser };
      const claims = decodeJwtUser(options.getAccessToken());
      if (!claims) return null;
      return {
        id: claims.id,
        name: claims.id,
        email: '',
        phone: null,
        dateOfBirth: '',
        region: claims.region,
        organization: claims.organization || null,
        role: claims.role,
        status: 'ACTIVE',
      };
    },
    setCurrentUser() {
      // Real mode uses the active Bearer JWT rather than switching demo users.
    },
    async signup(input) {
      return call<IdentityUser>('POST', '/api/auth/signup', input);
    },
    async login(input) {
      const result = await call<AuthTokens>('POST', '/api/auth/login', input);
      cachedUser = result.user;
      refreshToken = result.refreshToken;
      options.onTokensChange?.({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      });
      return result;
    },
    async logout() {
      try {
        const currentRefreshToken = options.getRefreshToken?.() ?? refreshToken;
        if (currentRefreshToken) {
          await call<void>('POST', '/api/auth/logout', { refreshToken: currentRefreshToken });
        }
      } finally {
        cachedUser = null;
        refreshToken = null;
        options.onTokensChange?.({ accessToken: null, refreshToken: null });
      }
    },
    async getMe() {
      const user = await call<IdentityUser>('GET', '/api/auth/me');
      cachedUser = user;
      return user;
    },
    async updateMe(input) {
      const updated = await call<IdentityUser>('PATCH', '/api/users/me', input);
      cachedUser = updated;
      return updated;
    },
    async getEffectiveRules() {
      const response = await call<{ values: Record<string, boolean | number> }>(
        'GET',
        '/api/rules/effective',
      );
      return response.values;
    },
    createReport(input) {
      return call<ReportEntry>('POST', '/api/reports', input);
    },
    listAdminUsers() {
      return call<PageResult<IdentityUser>>('GET', '/api/admin/users?limit=50');
    },
    suspendUser(userId) {
      return call<void>('POST', `/api/admin/users/${encodeURIComponent(userId)}/suspend`);
    },
    deleteUser(userId) {
      return call<void>('DELETE', `/api/admin/users/${encodeURIComponent(userId)}`);
    },
    listAdminRules(filter) {
      return call<PageResult<RuleEntry>>(
        'GET',
        `/api/admin/rules${buildPagingQuery({
          limit: 50,
          scope: filter?.scope,
          scopeValue: filter?.scopeValue,
        })}`,
      );
    },
    upsertRule(input) {
      return call<RuleEntry>('PUT', '/api/admin/rules', input);
    },
    listRuleHistory(ruleId) {
      return call<PageResult<RuleHistoryEntry>>(
        'GET',
        `/api/admin/rules/history${buildPagingQuery({ limit: 50, ruleId })}`,
      );
    },
    listAdminReports(status) {
      return call<PageResult<ReportEntry>>(
        'GET',
        `/api/admin/reports${buildPagingQuery({ limit: 50, status })}`,
      );
    },
    updateReportStatus(reportId, status) {
      return call<ReportEntry>('PATCH', `/api/admin/reports/${encodeURIComponent(reportId)}`, {
        status,
      });
    },
    listAuditLogs() {
      return call<PageResult<AuditLogEntry>>('GET', '/api/admin/audit?limit=50');
    },
  };
}
