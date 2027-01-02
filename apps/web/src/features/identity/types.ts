export type Role = 'USER' | 'ADMIN';
export type UserStatus = 'ACTIVE' | 'SUSPENDED';
export type RuleScope = 'GLOBAL' | 'REGION' | 'ORGANIZATION';
export type ReportTargetType = 'USER' | 'GROUP' | 'PHOTO';
export type ReportStatus = 'OPEN' | 'REVIEWING' | 'RESOLVED' | 'DISMISSED';

export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RULE_VIOLATION'
  | 'FEATURE_DISABLED'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export class IdentityApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, status: number, message: string) {
    super(message);
    this.name = 'IdentityApiError';
    this.code = code;
    this.status = status;
  }
}

export interface IdentityUser {
  avatarUrl?: string | null;
  bio?: string;
  id: string;
  name: string;
  email: string;
  phone: string | null;
  dateOfBirth: string; // YYYY-MM-DD
  region: string | null;
  organization: string | null;
  role: Role;
  status: UserStatus;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  user: IdentityUser;
}

export interface RuleEntry {
  id: string;
  key: string;
  value: boolean | number;
  scope: RuleScope;
  scopeValue: string;
  createdAt: string;
  updatedAt: string;
}

export interface RuleHistoryEntry {
  id: string;
  ruleId: string;
  oldValue: boolean | number | null;
  newValue: boolean | number;
  changedBy: string;
  changedAt: string;
  createdAt: string;
}

export interface ReportEntry {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  status: ReportStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
}

export interface SignupInput {
  name: string;
  email: string;
  password: string;
  dateOfBirth: string;
  phone?: string | null;
  region?: string | null;
  organization?: string | null;
}

export interface IdentityApi {
  getCurrentUser(): IdentityUser | null;
  setCurrentUser(userId: string): void;
  signup(input: SignupInput): Promise<IdentityUser>;
  login(input: { email: string; password: string }): Promise<AuthTokens>;
  logout(): Promise<void>;
  getMe(): Promise<IdentityUser>;
  updateMe(input: {
    name?: string;
    phone?: string | null;
    avatarUrl?: string | null;
    bio?: string;
  }): Promise<IdentityUser>;
  getEffectiveRules(): Promise<Record<string, boolean | number>>;
  createReport(input: {
    targetType: ReportTargetType;
    targetId: string;
    reason: string;
  }): Promise<ReportEntry>;
  listAdminUsers(): Promise<PageResult<IdentityUser>>;
  suspendUser(userId: string): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  listAdminRules(filter?: {
    scope?: RuleScope;
    scopeValue?: string;
  }): Promise<PageResult<RuleEntry>>;
  upsertRule(input: {
    key: string;
    value: boolean | number;
    scope: RuleScope;
    scopeValue: string;
  }): Promise<RuleEntry>;
  listRuleHistory(ruleId?: string): Promise<PageResult<RuleHistoryEntry>>;
  listAdminReports(status?: ReportStatus): Promise<PageResult<ReportEntry>>;
  updateReportStatus(reportId: string, status: ReportStatus): Promise<ReportEntry>;
  listAuditLogs(): Promise<PageResult<AuditLogEntry>>;
}
