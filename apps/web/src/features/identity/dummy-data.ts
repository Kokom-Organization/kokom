import { DUMMY_GROUP_IDS, DUMMY_USER_IDS } from '../groups/dummy-data.ts';
import type {
  AuditLogEntry,
  IdentityUser,
  ReportEntry,
  RuleEntry,
  RuleHistoryEntry,
} from './types.ts';

export const DEFAULT_DEMO_PASSWORD = 'kokom-dev-pass';

// Aligned with DUMMY_USERS from M2's groups feature and Kokom v0.3 Section 9 & 16.
export const INITIAL_IDENTITY_USERS: IdentityUser[] = [
  {
    id: DUMMY_USER_IDS.alice,
    name: 'Alice',
    email: 'alice@kokom.local',
    phone: '+91-90000-00001',
    dateOfBirth: '1998-05-10',
    region: 'IN',
    organization: 'kokom',
    role: 'USER',
    status: 'ACTIVE',
  },
  {
    id: DUMMY_USER_IDS.bob,
    name: 'Bob',
    email: 'bob@kokom.local',
    phone: '+91-90000-00002',
    dateOfBirth: '1999-07-11',
    region: 'IN',
    organization: 'kokom',
    role: 'USER',
    status: 'ACTIVE',
  },
  {
    id: DUMMY_USER_IDS.charlie,
    name: 'Charlie',
    email: 'charlie@kokom.local',
    phone: null,
    dateOfBirth: '2000-01-15',
    region: 'IN',
    organization: 'kokom',
    role: 'USER',
    status: 'ACTIVE',
  },
  {
    id: DUMMY_USER_IDS.young,
    name: 'Sam (Under 13)',
    email: 'sam@kokom.local',
    phone: null,
    dateOfBirth: '2018-04-02',
    region: 'IN',
    organization: 'kokom',
    role: 'USER',
    status: 'ACTIVE',
  },
  {
    id: DUMMY_USER_IDS.admin,
    name: 'Admin',
    email: 'admin@kokom.local',
    phone: '+91-90000-00099',
    dateOfBirth: '1990-02-20',
    region: 'IN',
    organization: 'kokom',
    role: 'ADMIN',
    status: 'ACTIVE',
  },
];

// All 15 placeholder rule keys from Kokom v0.3 Section 9.
export const INITIAL_RULE_DEFAULTS: Record<string, boolean | number> = {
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

export const RULE_KEYS = Object.keys(INITIAL_RULE_DEFAULTS);

const seedTime = '2026-12-20T09:00:00.000Z';

export const INITIAL_RULES: RuleEntry[] = [
  ...Object.entries(INITIAL_RULE_DEFAULTS).map(([key, value], index) => ({
    id: `30000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    key,
    value,
    scope: 'GLOBAL' as const,
    scopeValue: '',
    createdAt: seedTime,
    updatedAt: seedTime,
  })),
  {
    id: '30000000-0000-4000-8000-000000000101',
    key: 'group.maxSize',
    value: 30,
    scope: 'REGION',
    scopeValue: 'IN',
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
  },
];

export const INITIAL_RULE_HISTORY: RuleHistoryEntry[] = [
  {
    id: '31000000-0000-4000-8000-000000000001',
    ruleId: '30000000-0000-4000-8000-000000000101',
    oldValue: 20,
    newValue: 30,
    changedBy: DUMMY_USER_IDS.admin,
    changedAt: '2026-12-21T10:00:00.000Z',
    createdAt: '2026-12-21T10:00:00.000Z',
  },
];

export const INITIAL_REPORTS: ReportEntry[] = [
  {
    id: '40000000-0000-4000-8000-000000000001',
    reporterId: DUMMY_USER_IDS.alice,
    targetType: 'USER',
    targetId: DUMMY_USER_IDS.bob,
    reason: 'Repeated spam pings inside group chat',
    status: 'OPEN',
    createdAt: '2026-12-21T14:20:00.000Z',
    updatedAt: '2026-12-21T14:20:00.000Z',
  },
  {
    id: '40000000-0000-4000-8000-000000000002',
    reporterId: DUMMY_USER_IDS.charlie,
    targetType: 'GROUP',
    targetId: DUMMY_GROUP_IDS.oldHackathon,
    reason: 'Archived group still receiving invite links',
    status: 'REVIEWING',
    createdAt: '2026-12-21T18:45:00.000Z',
    updatedAt: '2026-12-22T08:10:00.000Z',
  },
  {
    id: '40000000-0000-4000-8000-000000000003',
    reporterId: DUMMY_USER_IDS.bob,
    targetType: 'PHOTO',
    targetId: 'photo-demo-003',
    reason: 'Duplicate blurry upload',
    status: 'DISMISSED',
    createdAt: '2026-12-20T12:00:00.000Z',
    updatedAt: '2026-12-20T16:30:00.000Z',
  },
];

export const INITIAL_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: '50000000-0000-4000-8000-000000000001',
    actorId: DUMMY_USER_IDS.admin,
    action: 'RULE_CREATED',
    entity: 'rule',
    entityId: '30000000-0000-4000-8000-000000000101',
    details: { key: 'group.maxSize', scope: 'REGION', scopeValue: 'IN', newValue: 30 },
    createdAt: '2026-12-21T10:00:00.000Z',
  },
  {
    id: '50000000-0000-4000-8000-000000000002',
    actorId: DUMMY_USER_IDS.admin,
    action: 'REPORT_STATUS_UPDATED',
    entity: 'report',
    entityId: '40000000-0000-4000-8000-000000000002',
    details: { status: 'REVIEWING' },
    createdAt: '2026-12-22T08:10:00.000Z',
  },
];
