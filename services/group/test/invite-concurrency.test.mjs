import assert from 'node:assert/strict';
import test from 'node:test';
import supertest from 'supertest';
import { createApp } from '../src/app.ts';
import { AppError, createLogger } from '../src/adapters/common.ts';
import { createGroupService } from '../src/services/group.service.ts';
import { createInviteService } from '../src/services/invite.service.ts';
import { createNotificationService } from '../src/services/notification.service.ts';
import { createTestCache, createTestMailer, createTestStores } from './helpers/in-memory-repos.ts';

const ALICE = '00000000-0000-4000-8000-000000000001';
const BOB = '00000000-0000-4000-8000-000000000002';
const CHARLIE = '00000000-0000-4000-8000-000000000003';
const YOUNG = '00000000-0000-4000-8000-000000000004';

function buildScenario(ruleOverrides = {}) {
  const stores = createTestStores();
  const cache = createTestCache();
  const mailer = createTestMailer();
  const profiles = {
    [ALICE]: {
      id: ALICE,
      name: 'Alice',
      email: 'a@x.com',
      phone: '',
      dateOfBirth: '1995-01-01',
      region: 'IN',
      organization: 'kokom',
      role: 'USER',
      status: 'ACTIVE',
    },
    [BOB]: {
      id: BOB,
      name: 'Bob',
      email: 'b@x.com',
      phone: '',
      dateOfBirth: '1996-01-01',
      region: 'IN',
      organization: 'kokom',
      role: 'USER',
      status: 'ACTIVE',
    },
    [CHARLIE]: {
      id: CHARLIE,
      name: 'Charlie',
      email: 'c@x.com',
      phone: '',
      dateOfBirth: '1997-01-01',
      region: 'IN',
      organization: 'kokom',
      role: 'USER',
      status: 'ACTIVE',
    },
    [YOUNG]: {
      id: YOUNG,
      name: 'Young',
      email: 'y@x.com',
      phone: '',
      dateOfBirth: '2018-01-01',
      region: 'IN',
      organization: 'kokom',
      role: 'USER',
      status: 'ACTIVE',
    },
  };
  const users = {
    alice: {
      id: ALICE,
      role: 'USER',
      region: 'IN',
      organization: 'kokom',
      authorization: 'Bearer alice',
    },
    bob: {
      id: BOB,
      role: 'USER',
      region: 'IN',
      organization: 'kokom',
      authorization: 'Bearer bob',
    },
    charlie: {
      id: CHARLIE,
      role: 'USER',
      region: 'IN',
      organization: 'kokom',
      authorization: 'Bearer charlie',
    },
    young: {
      id: YOUNG,
      role: 'USER',
      region: 'IN',
      organization: 'kokom',
      authorization: 'Bearer young',
    },
  };
  const rules = {
    async get(_user, key) {
      if (key in ruleOverrides) return ruleOverrides[key];
      const defaults = {
        'group.join.minAge': 13,
        'group.join.maxAge': 100,
        'group.minSize': 2,
        'group.maxSize': 2,
        'feature.images': true,
      };
      return defaults[key];
    },
  };
  const identityClient = {
    async getUser(id) {
      return profiles[id];
    },
    async getUsers(ids) {
      return ids.map((id) => profiles[id]).filter(Boolean);
    },
  };
  const groupService = createGroupService({ groupRepo: stores.groupRepo, cache, rules });
  const notificationService = createNotificationService({
    notificationRepo: stores.notificationRepo,
    groupRepo: stores.groupRepo,
    identityClient,
    mailer,
  });
  const inviteService = createInviteService({
    groupRepo: stores.groupRepo,
    inviteRepo: stores.inviteRepo,
    identityClient,
    rules,
    mailer,
    notifications: notificationService,
    cache,
  });
  const verifyToken = async (authorization) => {
    const user = users[authorization?.replace(/^Bearer /, '') ?? ''];
    if (!user) throw new AppError('UNAUTHORIZED', 'Invalid token');
    return user;
  };
  const auth = {
    verifyToken,
    createGrpcTokenVerifier() {
      return async (authorization) => {
        const user = await verifyToken(authorization);
        return { ...user, authorization };
      };
    },
    requireAuth() {
      return (request, response, next) => {
        verifyToken(request.get('authorization'))
          .then((user) => {
            request.user = user;
            response.locals.userId = user.id;
            next();
          })
          .catch(next);
      };
    },
    requireRole() {
      return (_req, _res, next) => next();
    },
    async warmup() {},
  };
  const app = createApp({
    serviceName: 'group',
    logger: createLogger('group', 'silent'),
    auth,
    groupService,
    inviteService,
    notificationService,
    disableRateLimit: true,
  });
  return { app: supertest(app), stores, cache };
}

test('two simultaneous joins at maxSize - 1 produce exactly 1 success and 1 RULE_VIOLATION', async () => {
  // maxSize = 2, Alice is owner (1/2 full -> maxSize - 1).
  const { app, stores } = buildScenario({ 'group.maxSize': 2 });

  const created = await app
    .post('/api/groups')
    .set('Authorization', 'Bearer alice')
    .send({ name: 'Roommates' });
  assert.equal(created.status, 201);
  const groupId = created.body.id;

  const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
  const invite1 = await app
    .post(`/api/groups/${groupId}/invites`)
    .set('Authorization', 'Bearer alice')
    .send({ expiresAt, maxUses: 5 });
  const invite2 = await app
    .post(`/api/groups/${groupId}/invites`)
    .set('Authorization', 'Bearer alice')
    .send({ expiresAt, maxUses: 5 });

  // Fire Bob and Charlie simultaneously using two DIFFERENT invites.
  const [resBob, resCharlie] = await Promise.all([
    app.post(`/api/invites/${invite1.body.token}/accept`).set('Authorization', 'Bearer bob'),
    app.post(`/api/invites/${invite2.body.token}/accept`).set('Authorization', 'Bearer charlie'),
  ]);

  const statuses = [resBob.status, resCharlie.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 422]);

  const rejected = resBob.status === 422 ? resBob : resCharlie;
  assert.equal(rejected.body.error.code, 'RULE_VIOLATION');

  // Verify database never exceeded maxSize = 2.
  const members = await stores.groupRepo.listAllMembers(groupId);
  assert.equal(members.length, 2);
});

test('join rejects underage users, expired invites, revoked invites, and exhausted invites', async () => {
  const { app, stores } = buildScenario({ 'group.maxSize': 10, 'group.join.minAge': 13 });
  const created = await app
    .post('/api/groups')
    .set('Authorization', 'Bearer alice')
    .send({ name: 'Study' });
  const groupId = created.body.id;

  const invite = await app
    .post(`/api/groups/${groupId}/invites`)
    .set('Authorization', 'Bearer alice')
    .send({ expiresAt: new Date(Date.now() + 3_600_000).toISOString(), maxUses: 1 });
  const token = invite.body.token;

  // Underage user blocked by group.join.minAge.
  const youngRes = await app
    .post(`/api/invites/${token}/accept`)
    .set('Authorization', 'Bearer young');
  assert.equal(youngRes.status, 422);
  assert.equal(youngRes.body.error.code, 'RULE_VIOLATION');

  // First adult succeeds (useCount becomes 1 / maxUses 1).
  const bobRes = await app.post(`/api/invites/${token}/accept`).set('Authorization', 'Bearer bob');
  assert.equal(bobRes.status, 200);

  // Second adult blocked because maxUses reached.
  const charlieRes = await app
    .post(`/api/invites/${token}/accept`)
    .set('Authorization', 'Bearer charlie');
  assert.equal(charlieRes.status, 422);

  // Expired invite blocked.
  const expired = await stores.inviteRepo.createInvite({
    groupId,
    token: 'expired-tok',
    createdBy: ALICE,
    expiresAt: new Date(Date.now() - 10_000),
    maxUses: 5,
  });
  const expRes = await app
    .post(`/api/invites/${expired.token}/accept`)
    .set('Authorization', 'Bearer charlie');
  assert.equal(expRes.status, 422);

  // Revoked invite blocked.
  const revoked = await stores.inviteRepo.createInvite({
    groupId,
    token: 'revoked-tok',
    createdBy: ALICE,
    expiresAt: new Date(Date.now() + 3_600_000),
    maxUses: 5,
  });
  const stored = stores.invites.get(revoked.id);
  stored.revokedAt = new Date();
  const revRes = await app
    .post(`/api/invites/${revoked.token}/accept`)
    .set('Authorization', 'Bearer charlie');
  assert.equal(revRes.status, 422);
});
