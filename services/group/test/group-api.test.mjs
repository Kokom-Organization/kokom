import { AuthVerifyError } from '@kokom/auth-verify';
import assert from 'node:assert/strict';
import test from 'node:test';
import supertest from 'supertest';
import { createApp } from '../src/app.ts';
import { createLogger } from '../src/adapters/common.ts';
import { createGroupService } from '../src/services/group.service.ts';
import { createInviteService } from '../src/services/invite.service.ts';
import { createNotificationService } from '../src/services/notification.service.ts';
import { createTestCache, createTestMailer, createTestStores } from './helpers/in-memory-repos.ts';

const ALICE = '00000000-0000-4000-8000-000000000001';
const BOB = '00000000-0000-4000-8000-000000000002';
const CHARLIE = '00000000-0000-4000-8000-000000000003';
const ADMIN = '00000000-0000-4000-8000-000000000099';

function makeAuth() {
  const users = {
    alice: {
      id: ALICE,
      role: 'USER',
      region: 'IN',
      organization: 'kokom',
    },
    bob: {
      id: BOB,
      role: 'USER',
      region: 'IN',
      organization: 'kokom',
    },
    charlie: {
      id: CHARLIE,
      role: 'USER',
      region: 'IN',
      organization: 'kokom',
    },
    admin: {
      id: ADMIN,
      role: 'ADMIN',
      region: 'IN',
      organization: 'kokom',
    },
  };
  const verifyToken = async (authorization) => {
    const key = authorization?.replace(/^Bearer /, '') ?? '';
    const user = users[key];
    if (!user) throw new AuthVerifyError('UNAUTHORIZED', 'Invalid token');
    return user;
  };
  return {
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
    requireRole(role) {
      return (request, _response, next) => {
        if (!request.user || request.user.role !== role) {
          next(new AuthVerifyError('FORBIDDEN', `Requires ${role} role`));
          return;
        }
        next();
      };
    },
    async warmup() {},
  };
}

function buildHarness(ruleOverrides = {}) {
  const stores = createTestStores();
  const cache = createTestCache();
  const mailer = createTestMailer();
  const rules = {
    async get(_user, key) {
      if (key in ruleOverrides) return ruleOverrides[key];
      const defaults = {
        'group.join.minAge': 13,
        'group.join.maxAge': 100,
        'group.minSize': 2,
        'group.maxSize': 20,
        'feature.images': true,
      };
      return defaults[key];
    },
  };
  const profiles = {
    [ALICE]: {
      id: ALICE,
      name: 'Alice',
      email: 'alice@example.com',
      phone: '',
      dateOfBirth: '1998-05-10',
      region: 'IN',
      organization: 'kokom',
      role: 'USER',
      status: 'ACTIVE',
    },
    [BOB]: {
      id: BOB,
      name: 'Bob',
      email: 'bob@example.com',
      phone: '',
      dateOfBirth: '1999-07-11',
      region: 'IN',
      organization: 'kokom',
      role: 'USER',
      status: 'ACTIVE',
    },
    [CHARLIE]: {
      id: CHARLIE,
      name: 'Charlie',
      email: 'charlie@example.com',
      phone: '',
      dateOfBirth: '2000-01-01',
      region: 'IN',
      organization: 'kokom',
      role: 'USER',
      status: 'ACTIVE',
    },
  };
  const identityClient = {
    async getUser(userId) {
      return profiles[userId];
    },
    async getUsers(ids) {
      return ids.map((id) => profiles[id]).filter(Boolean);
    },
  };
  const groupService = createGroupService({
    groupRepo: stores.groupRepo,
    cache,
    rules,
    identityClient,
  });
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
  const auth = makeAuth();
  const app = createApp({
    serviceName: 'group',
    logger: createLogger('group', 'silent'),
    auth,
    groupService,
    inviteService,
    notificationService,
    disableRateLimit: true,
  });
  return { app: supertest(app), stores, cache, mailer };
}

test('health endpoint returns ok without auth', async () => {
  const { app } = buildHarness();
  const res = await app.get('/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok', service: 'group' });
});

test('full group lifecycle: create, auth guards, invite, email, notifications, leave, transfer, admin disband', async () => {
  const { app, mailer } = buildHarness();

  // Unauthenticated rejected.
  const noAuth = await app.get('/api/groups');
  assert.equal(noAuth.status, 401);
  assert.equal(noAuth.body.error.code, 'UNAUTHORIZED');

  // Create group (Alice is owner).
  const created = await app
    .post('/api/groups')
    .set('Authorization', 'Bearer alice')
    .send({ name: 'Trip to Goa' });
  assert.equal(created.status, 201);
  const groupId = created.body.id;
  assert.equal(created.body.ownerId, ALICE);
  const memberNames = await app
    .get(`/api/groups/${groupId}/members`)
    .set('Authorization', 'Bearer alice');
  assert.equal(memberNames.status, 200);
  assert.equal(memberNames.body.items[0].name, 'Alice');
  assert.equal(memberNames.body.items[0].email, undefined);

  // Validation error on empty name.
  const badName = await app
    .post('/api/groups')
    .set('Authorization', 'Bearer alice')
    .send({ name: '' });
  assert.equal(badName.status, 400);
  assert.equal(badName.body.error.code, 'VALIDATION_FAILED');

  // Non-member cannot read group.
  const nonMember = await app.get(`/api/groups/${groupId}`).set('Authorization', 'Bearer bob');
  assert.equal(nonMember.status, 403);

  // Owner creates invite with email -> sends invite email via Mailer.
  const expiresAt = new Date(Date.now() + 86_400_000).toISOString();
  const inviteRes = await app
    .post(`/api/groups/${groupId}/invites`)
    .set('Authorization', 'Bearer alice')
    .send({ email: 'bob@example.com', expiresAt, maxUses: 2 });
  assert.equal(inviteRes.status, 201);
  const token = inviteRes.body.token;
  assert.equal(
    mailer.sent.some((m) => m.type === 'invite' && m.to === 'bob@example.com'),
    true,
  );

  // Bob previews and accepts invite.
  const preview = await app.get(`/api/invites/${token}`).set('Authorization', 'Bearer bob');
  assert.equal(preview.status, 200);
  const accept = await app.post(`/api/invites/${token}/accept`).set('Authorization', 'Bearer bob');
  assert.equal(accept.status, 200);
  assert.equal(accept.body.role, 'MEMBER');

  // Alice received an in-app notification for Bob joining and marks it read.
  const listNotif = await app.get('/api/notifications').set('Authorization', 'Bearer alice');
  assert.equal(listNotif.status, 200);
  assert.equal(listNotif.body.items.length, 1);
  const notifId = listNotif.body.items[0].id;
  const markRead = await app
    .post(`/api/notifications/${notifId}/read`)
    .set('Authorization', 'Bearer alice');
  assert.equal(markRead.status, 200);
  assert.ok(markRead.body.readAt);

  // Non-owner cannot remove a member.
  const bobRemove = await app
    .delete(`/api/groups/${groupId}/members/${ALICE}`)
    .set('Authorization', 'Bearer bob');
  assert.equal(bobRemove.status, 403);

  // Member can rename group.
  const renamed = await app
    .patch(`/api/groups/${groupId}`)
    .set('Authorization', 'Bearer bob')
    .send({ name: 'Goa 2027' });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.name, 'Goa 2027');

  // Owner cannot leave without transferring ownership.
  const ownerLeave = await app
    .post(`/api/groups/${groupId}/leave`)
    .set('Authorization', 'Bearer alice');
  assert.equal(ownerLeave.status, 422);
  assert.equal(ownerLeave.body.error.code, 'RULE_VIOLATION');

  // Owner transfers ownership to Bob, then Alice can leave.
  const transfer = await app
    .post(`/api/groups/${groupId}/transfer-ownership`)
    .set('Authorization', 'Bearer alice')
    .send({ newOwnerId: BOB });
  assert.equal(transfer.status, 200);
  assert.equal(transfer.body.ownerId, BOB);

  const aliceLeave = await app
    .post(`/api/groups/${groupId}/leave`)
    .set('Authorization', 'Bearer alice');
  assert.equal(aliceLeave.status, 204);

  // Admin routes reject non-admins.
  const userAdminList = await app.get('/api/admin/groups').set('Authorization', 'Bearer bob');
  assert.equal(userAdminList.status, 403);

  // Admin lists and disbands group.
  const adminList = await app.get('/api/admin/groups').set('Authorization', 'Bearer admin');
  assert.equal(adminList.status, 200);
  assert.equal(adminList.body.items.length, 1);

  const disbanded = await app
    .post(`/api/admin/groups/${groupId}/disband`)
    .set('Authorization', 'Bearer admin');
  assert.equal(disbanded.status, 200);
  assert.ok(disbanded.body.disbandedAt);
});

test('non-owner cannot create invites and unknown invite returns 404', async () => {
  const { app } = buildHarness();
  const created = await app
    .post('/api/groups')
    .set('Authorization', 'Bearer alice')
    .send({ name: 'Team' });
  const groupId = created.body.id;

  const forbidden = await app
    .post(`/api/groups/${groupId}/invites`)
    .set('Authorization', 'Bearer bob')
    .send({ expiresAt: new Date(Date.now() + 60_000).toISOString(), maxUses: 1 });
  assert.equal(forbidden.status, 403);

  const missing = await app.get('/api/invites/nope').set('Authorization', 'Bearer bob');
  assert.equal(missing.status, 404);
  const declineMissing = await app
    .post('/api/invites/nope/decline')
    .set('Authorization', 'Bearer bob');
  assert.equal(declineMissing.status, 404);
});
