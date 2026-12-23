import assert from 'node:assert/strict';
import test from 'node:test';
import { DUMMY_USER_IDS } from '../src/features/groups/dummy-data.ts';
import { createFakeIdentityApi } from '../src/features/identity/api.ts';
import { DEFAULT_DEMO_PASSWORD } from '../src/features/identity/dummy-data.ts';
import { IdentityApiError } from '../src/features/identity/types.ts';

test('signup enforces age rule, prevents duplicate emails, and supports login/profile edit', async () => {
  const api = createFakeIdentityApi({ initialUserId: null });

  await assert.rejects(
    api.signup({
      name: 'Too Young',
      email: 'kid@kokom.local',
      password: 'password123',
      dateOfBirth: '2020-01-01',
    }),
    (err) => err instanceof IdentityApiError && err.code === 'RULE_VIOLATION',
  );

  const created = await api.signup({
    name: 'Priya',
    email: '  Priya@Kokom.Local ',
    password: 'password123',
    dateOfBirth: '1999-03-14',
    region: 'IN',
    organization: 'kokom',
  });
  assert.equal(created.email, 'priya@kokom.local');

  await assert.rejects(
    api.signup({
      name: 'Duplicate',
      email: 'priya@kokom.local',
      password: 'password123',
      dateOfBirth: '1999-03-14',
    }),
    (err) => err instanceof IdentityApiError && err.code === 'CONFLICT',
  );

  const tokens = await api.login({ email: 'priya@kokom.local', password: 'password123' });
  assert.equal(tokens.user.id, created.id);
  const updated = await api.updateMe({ name: 'Priya Nair', phone: '+91-99999-99999' });
  assert.equal(updated.name, 'Priya Nair');
  assert.equal(updated.phone, '+91-99999-99999');

  await api.logout();
  await assert.rejects(
    api.getMe(),
    (err) => err instanceof IdentityApiError && err.code === 'UNAUTHORIZED',
  );
});

test('admin routes enforce role, manage rules with history, reports queue, and suspend users', async () => {
  const api = createFakeIdentityApi({ initialUserId: DUMMY_USER_IDS.alice });

  // Non-admin blocked from admin APIs.
  await assert.rejects(
    api.listAdminUsers(),
    (err) => err instanceof IdentityApiError && err.code === 'FORBIDDEN',
  );

  // User submits a report.
  const report = await api.createReport({
    targetType: 'USER',
    targetId: DUMMY_USER_IDS.bob,
    reason: 'Spam test report',
  });
  assert.equal(report.status, 'OPEN');

  // Switch to admin.
  api.setCurrentUser(DUMMY_USER_IDS.admin);
  const updatedReport = await api.updateReportStatus(report.id, 'RESOLVED');
  assert.equal(updatedReport.status, 'RESOLVED');

  // Organization scope overrides REGION (30) and GLOBAL (20).
  const orgRule = await api.upsertRule({
    key: 'group.maxSize',
    value: 50,
    scope: 'ORGANIZATION',
    scopeValue: 'kokom',
  });
  assert.equal(orgRule.value, 50);

  const eff = await api.getEffectiveRules();
  assert.equal(eff['group.maxSize'], 50);

  const history = await api.listRuleHistory(orgRule.id);
  assert.equal(history.items.length, 1);

  // Suspend Bob and confirm login is blocked.
  await api.suspendUser(DUMMY_USER_IDS.bob);
  await assert.rejects(
    api.login({ email: 'bob@kokom.local', password: DEFAULT_DEMO_PASSWORD }),
    (err) => err instanceof IdentityApiError && err.code === 'FORBIDDEN',
  );

  const audit = await api.listAuditLogs();
  assert.ok(audit.items.some((entry) => entry.action === 'USER_SUSPENDED'));
});
