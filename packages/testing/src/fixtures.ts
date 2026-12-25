export const TEST_USERS = {
  alice: { id: '00000000-0000-4000-8000-000000000001', name: 'Alice', email: 'alice@kokom.test', dateOfBirth: '1995-04-12', role: 'USER', region: 'IN', organization: 'test' },
  bob: { id: '00000000-0000-4000-8000-000000000002', name: 'Bob', email: 'bob@kokom.test', dateOfBirth: '1994-08-23', role: 'USER', region: 'IN', organization: 'test' },
  charlie: { id: '00000000-0000-4000-8000-000000000003', name: 'Charlie', email: 'charlie@kokom.test', dateOfBirth: '1996-11-05', role: 'USER', region: 'IN', organization: 'test' },
  admin: { id: '00000000-0000-4000-8000-000000000099', name: 'Admin', email: 'admin@kokom.test', dateOfBirth: '1990-01-01', role: 'ADMIN', region: 'IN', organization: 'test' },
} as const;
export const TEST_GROUP_ID = '10000000-0000-4000-8000-000000000001';
export const fixtures = {
  alice: TEST_USERS.alice.id, bob: TEST_USERS.bob.id,
  charlie: TEST_USERS.charlie.id, admin: TEST_USERS.admin.id, group: TEST_GROUP_ID,
} as const;
export const DEFAULT_TEST_RULES: Record<string, boolean | number> = {
  'registration.minAge': 13, 'registration.maxAge': 100,
  'group.join.minAge': 13, 'group.join.maxAge': 100, 'group.minSize': 2, 'group.maxSize': 20,
  'feature.location': true, 'feature.calls': true, 'feature.images': true,
  'feature.expenses': true, 'feature.events': true,
  'media.maxImageBytes': 10485760, 'media.maxGroupStorageBytes': 1073741824,
  'call.maxParticipants': 8, 'call.maxDurationMinutes': 60,
};
