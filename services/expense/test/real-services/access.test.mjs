import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { generateKeyPair, exportPKCS8, exportSPKI } from 'jose';
import { createExpenseServiceVerifier } from '@kokom/auth-verify';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAccess } from '../../src/integrations/access.ts';
import { createApp } from '../../../identity/src/app.ts';
import { createNoopCache } from '../../../identity/src/cache/valkey.ts';
import { startGrpcServer } from '../../../identity/src/grpc/server.ts';
import { createInMemoryIdentityRepository } from '../../../identity/src/repositories/in-memory.repo.ts';
import { createAdminService } from '../../../identity/src/services/admin.service.ts';
import { createAuthService } from '../../../identity/src/services/auth.service.ts';
import { hashPassword } from '../../../identity/src/services/password.service.ts';
import { createRulesService } from '../../../identity/src/services/rules.service.ts';
import { createSigningKeyManager } from '../../../identity/src/services/signing-keys.service.ts';
import { buildGroupGrpcServer } from '../../../group/src/grpc/server.ts';
import { createGroupService } from '../../../group/src/services/group.service.ts';
import { createNotificationService } from '../../../group/src/services/notification.service.ts';
import {
  createTestCache,
  createTestMailer,
  createTestStores,
} from '../../../group/test/helpers/in-memory-repos.ts';

// Real service logic and network transports, with in-memory persistence only.
test('Expense access works with real Identity and Group implementations', async (t) => {
  const keyDir = await mkdtemp(join(tmpdir(), 'expense-real-'));
  t.after(() => rm(keyDir, { recursive: true, force: true }));
  const serviceKeys = await generateKeyPair('RS256', { extractable: true });
  const serviceKeyPath = join(keyDir, 'expense-service.pem');
  await writeFile(serviceKeyPath, await exportPKCS8(serviceKeys.privateKey));
  const verifyExpenseService = await createExpenseServiceVerifier([
    await exportSPKI(serviceKeys.publicKey),
  ]);
  const repo = createInMemoryIdentityRepository(true);
  const cache = createNoopCache();
  const keys = await createSigningKeyManager(keyDir, { accessTokenTtl: '15m' });
  const rules = createRulesService(repo, cache);
  const auth = createAuthService(repo, cache, keys, rules);
  const alice = '00000000-0000-4000-8000-000000000001';
  const bob = '00000000-0000-4000-8000-000000000002';
  for (const [id, name] of [
    [alice, 'Alice'],
    [bob, 'Bob'],
  ]) {
    await repo.createUser({
      id,
      name,
      email: `${name.toLowerCase()}@kokom.test`,
      passwordHash: await hashPassword('password123'),
      dateOfBirth: '1995-04-12',
      region: 'IN',
      organization: 'test',
      role: 'USER',
      status: 'ACTIVE',
    });
  }
  const http = createApp({ auth, rules, admin: createAdminService(repo, cache), keys }).listen(
    0,
    '127.0.0.1',
  );
  t.after(() => new Promise((resolve) => http.close(resolve)));
  await once(http, 'listening');
  const identity = await startGrpcServer(0, { keys: keys.keys, keyManager: keys, auth, rules });
  t.after(() => identity.close());
  identity.ready();
  const stores = createTestStores();
  const group = await stores.groupRepo.createGroupWithOwner({
    name: 'Real integration',
    ownerId: alice,
    joinedAt: new Date(),
  });
  const invite = await stores.inviteRepo.createInvite({
    groupId: group.id,
    token: 'integration',
    createdBy: alice,
    expiresAt: new Date(Date.now() + 60000),
    maxUses: 5,
  });
  await stores.groupRepo.acceptInviteAtomic({
    token: invite.token,
    userId: bob,
    maxSize: 20,
    now: new Date(),
  });
  const groupServer = buildGroupGrpcServer({
    serviceName: 'group',
    verifyExpenseService,
    groupService: createGroupService({
      groupRepo: stores.groupRepo,
      cache: createTestCache(),
      rules: {
        async get() {
          return 20;
        },
      },
    }),
    notificationService: createNotificationService({
      notificationRepo: stores.notificationRepo,
      groupRepo: stores.groupRepo,
      identityClient: {
        async getUsers() {
          return [];
        },
      },
      mailer: createTestMailer(),
    }),
    auth: {
      createGrpcTokenVerifier() {
        return async (authorization) => ({
          ...(await keys.verifyAccessToken(authorization.replace(/^Bearer /, ''))),
          authorization,
        });
      },
    },
  });
  const port = await groupServer.listen(0, '127.0.0.1');
  t.after(() => groupServer.close());
  const integration = createAccess({
    NODE_ENV: 'test',
    EXPENSE_SERVICE_PRIVATE_KEY_FILE: serviceKeyPath,
    AUTH_ALLOW_TEST_KEY: 'false',
    IDENTITY_JWKS_URL: `http://127.0.0.1:${http.address().port}/.well-known/jwks.json`,
    IDENTITY_GRPC_ADDR: `127.0.0.1:${identity.port}`,
    GROUP_GRPC_ADDR: `127.0.0.1:${port}`,
  });
  t.after(() => integration.close());
  const { accessToken } = await auth.login({ email: 'alice@kokom.test', password: 'password123' });
  const actor = await integration.access.authenticate(`Bearer ${accessToken}`);
  assert.equal(actor.id, alice);
  await integration.access.feature(actor);
  await integration.access.member(group.id, actor);
  await integration.access.financial(group.id, actor, true);
  await integration.access.participants(group.id, [alice, bob], actor);
  await integration.access.notify(group.id, actor, 'Expense created');
  await assert.rejects(integration.access.participants(group.id, ['outsider'], actor), {
    code: 'RULE_VIOLATION',
  });
  const event = {
    id: randomUUID(),
    groupId: group.id,
    actorId: alice,
    body: 'Durable expense update',
  };
  const before = stores.notifications.size;
  await Promise.all([integration.access.notifyEvent(event), integration.access.notifyEvent(event)]);
  assert.equal(stores.notifications.size, before + 1);
  await assert.rejects(integration.access.notifyEvent({ ...event, body: 'changed' }), {
    code: 'CONFLICT',
  });
  await assert.rejects(verifyExpenseService(`Bearer ${accessToken}`), { code: 'UNAUTHORIZED' });
  const bobToken = (await auth.login({ email: 'bob@kokom.test', password: 'password123' }))
    .accessToken;
  const bobActor = await integration.access.authenticate(`Bearer ${bobToken}`);
  await stores.groupRepo.removeMember(group.id, bob);
  await integration.access.financial(group.id, bobActor, false);
  await assert.rejects(integration.access.financial(group.id, bobActor, true), {
    code: 'FORBIDDEN',
  });
  await stores.groupRepo.disbandGroup(group.id, new Date());
  await integration.access.financial(group.id, actor, false);
  await assert.rejects(integration.access.financial(group.id, actor, true), { code: 'FORBIDDEN' });
  // Delivery of already committed events does not depend on the author's current membership.
  await integration.access.notifyEvent({ ...event, id: randomUUID() });
  await rules.upsertRule({
    key: 'feature.expenses',
    value: false,
    scope: 'GLOBAL',
    scopeValue: '',
    changedBy: alice,
  });
  await assert.rejects(integration.access.feature(actor), { code: 'FEATURE_DISABLED' });
});
