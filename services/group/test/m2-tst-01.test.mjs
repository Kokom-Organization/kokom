import { AuthVerifyError } from '@kokom/auth-verify';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import supertest from 'supertest';
import { AppError, createLogger } from '../src/adapters/common.ts';
import { createApp } from '../src/app.ts';
import { createGroupService } from '../src/services/group.service.ts';
import { createInviteService } from '../src/services/invite.service.ts';
import { createNotificationService } from '../src/services/notification.service.ts';
import { createPhotoService } from '../src/services/photo.service.ts';
import { createTestCache, createTestMailer, createTestStores } from './helpers/in-memory-repos.ts';

const OWNER = '00000000-0000-4000-8000-000000000001';
const U2 = '00000000-0000-4000-8000-000000000002';
const U3 = '00000000-0000-4000-8000-000000000003';
const U4 = '00000000-0000-4000-8000-000000000004';
const U5 = '00000000-0000-4000-8000-000000000005';
const U6 = '00000000-0000-4000-8000-000000000006';
const ELDER = '00000000-0000-4000-8000-000000000007';
const SUSPENDED = '00000000-0000-4000-8000-000000000008';
const TEN_MB = 10_485_760;

function createMemoryPhotoRepo(stores) {
  const photos = new Map();
  return {
    photos,
    async sumActiveBytes(groupId) {
      let total = 0;
      for (const p of photos.values()) {
        if (p.groupId === groupId && !p.deletedAt) total += p.sizeBytes;
      }
      return total;
    },
    async createPhotoAtomic(input) {
      const group = stores.groups.get(input.groupId);
      if (!group) throw new AppError('NOT_FOUND', 'Group not found');
      if (group.disbandedAt) throw new AppError('RULE_VIOLATION', 'Group disbanded');
      for (const p of photos.values()) {
        if (p.objectKey === input.objectKey) throw new AppError('CONFLICT', 'Duplicate objectKey');
      }
      if (
        (await this.sumActiveBytes(input.groupId)) + input.sizeBytes >
        input.maxGroupStorageBytes
      ) {
        throw new AppError('RULE_VIOLATION', 'Storage limit exceeded');
      }
      const now = new Date();
      const row = {
        id: randomUUID(),
        groupId: input.groupId,
        uploaderId: input.uploaderId,
        objectKey: input.objectKey,
        thumbnailKey: null,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      photos.set(row.id, row);
      return row;
    },
    async listForGroup(groupId, page) {
      return [...photos.values()]
        .filter((p) => p.groupId === groupId && !p.deletedAt)
        .slice(0, page.limit + 1);
    },
    async findById(id) {
      return photos.get(id) ?? null;
    },
    async setProcessedMetadata(id, input) {
      const row = photos.get(id);
      Object.assign(row, input);
      return row;
    },
    async softDelete(id, deletedAt) {
      const row = photos.get(id);
      row.deletedAt = deletedAt;
      return row;
    },
  };
}

function buildScenario({ ruleOverrides = {}, now } = {}) {
  const stores = createTestStores();
  const cache = createTestCache();
  const mailer = createTestMailer();
  const photoRepo = createMemoryPhotoRepo(stores);
  const objects = new Map();
  const storage = {
    objects,
    configured: true,
    bucket: 'kokom-photos',
    async createPresignedUploadUrl({ objectKey }) {
      return `http://minio.local/kokom-photos/${objectKey}`;
    },
    async createPresignedDownloadUrl({ objectKey }) {
      return `http://minio.local/kokom-photos/${objectKey}?get=1`;
    },
    async headObject(objectKey) {
      const entry = objects.get(objectKey);
      return entry
        ? { exists: true, sizeBytes: entry.sizeBytes, contentType: entry.contentType }
        : { exists: false, sizeBytes: 0 };
    },
    async deleteObject(objectKey) {
      objects.delete(objectKey);
    },
  };

  const makeProfile = (id, dateOfBirth = '1995-01-01', status = 'ACTIVE') => ({
    id,
    name: id.slice(-2),
    email: `${id.slice(-2)}@kokom.test`,
    phone: '',
    dateOfBirth,
    region: 'IN',
    organization: 'kokom',
    role: 'USER',
    status,
  });
  const profiles = {
    [OWNER]: makeProfile(OWNER),
    [U2]: makeProfile(U2),
    [U3]: makeProfile(U3),
    [U4]: makeProfile(U4),
    [U5]: makeProfile(U5),
    [U6]: makeProfile(U6),
    [ELDER]: makeProfile(ELDER, '1920-01-01'), // 106 years old in 2026 (> maxAge 100)
    [SUSPENDED]: makeProfile(SUSPENDED, '1995-01-01', 'SUSPENDED'),
  };
  const tokens = {
    owner: OWNER,
    u2: U2,
    u3: U3,
    u4: U4,
    u5: U5,
    u6: U6,
    elder: ELDER,
    suspended: SUSPENDED,
  };
  const verifyToken = async (authorization) => {
    const id = tokens[authorization?.replace(/^Bearer /, '') ?? ''];
    if (!id) throw new AuthVerifyError('UNAUTHORIZED', 'Invalid token');
    return { id, role: 'USER', region: 'IN', organization: 'kokom' };
  };
  const auth = {
    verifyToken,
    createGrpcTokenVerifier() {
      return async (authorization) => ({ ...(await verifyToken(authorization)), authorization });
    },
    requireAuth() {
      return (req, res, next) => {
        verifyToken(req.get('authorization'))
          .then((user) => {
            req.user = user;
            res.locals.userId = user.id;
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
  const rules = {
    async get(_user, key) {
      if (key in ruleOverrides) return ruleOverrides[key];
      return {
        'group.minSize': 2,
        'group.maxSize': 3,
        'group.join.minAge': 13,
        'group.join.maxAge': 100,
        'feature.images': true,
        'media.maxImageBytes': TEN_MB,
        'media.maxGroupStorageBytes': 12_000_000,
      }[key];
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
  const groupService = createGroupService({ groupRepo: stores.groupRepo, cache, rules, now });
  const notificationService = createNotificationService({
    notificationRepo: stores.notificationRepo,
    groupRepo: stores.groupRepo,
    identityClient,
    mailer,
    now,
  });
  const inviteService = createInviteService({
    groupRepo: stores.groupRepo,
    inviteRepo: stores.inviteRepo,
    identityClient,
    rules,
    mailer,
    notifications: notificationService,
    cache,
    now,
  });
  const photoService = createPhotoService({
    groupRepo: stores.groupRepo,
    photoRepo,
    storage,
    thumbnails: { async enqueue() {} },
    rules,
    now,
  });
  const app = createApp({
    serviceName: 'group',
    logger: createLogger('group', 'silent'),
    auth,
    groupService,
    inviteService,
    notificationService,
    photoService,
    disableRateLimit: true,
  });
  return { app: supertest(app), stores, storage, photoRepo };
}

test('M2-TST-01 simultaneous joins: 5 users race for 2 slots at maxSize=3 and double-submit returns CONFLICT', async () => {
  const { app, stores } = buildScenario({ ruleOverrides: { 'group.maxSize': 3 } });
  const groupRes = await app
    .post('/api/groups')
    .set('Authorization', 'Bearer owner')
    .send({ name: 'Burst Group' });
  const groupId = groupRes.body.id;

  const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
  const invA = await app
    .post(`/api/groups/${groupId}/invites`)
    .set('Authorization', 'Bearer owner')
    .send({ expiresAt, maxUses: 10 });
  const invB = await app
    .post(`/api/groups/${groupId}/invites`)
    .set('Authorization', 'Bearer owner')
    .send({ expiresAt, maxUses: 10 });

  // 5 distinct users race across 2 different invites for the last 2 slots.
  const results = await Promise.all([
    app.post(`/api/invites/${invA.body.token}/accept`).set('Authorization', 'Bearer u2'),
    app.post(`/api/invites/${invB.body.token}/accept`).set('Authorization', 'Bearer u3'),
    app.post(`/api/invites/${invA.body.token}/accept`).set('Authorization', 'Bearer u4'),
    app.post(`/api/invites/${invB.body.token}/accept`).set('Authorization', 'Bearer u5'),
    app.post(`/api/invites/${invA.body.token}/accept`).set('Authorization', 'Bearer u6'),
  ]);

  const ok = results.filter((r) => r.status === 200);
  const full = results.filter((r) => r.status === 422 && r.body.error.code === 'RULE_VIOLATION');
  assert.equal(ok.length, 2);
  assert.equal(full.length, 3);
  assert.equal((await stores.groupRepo.listAllMembers(groupId)).length, 3);

  // Same-user duplicate race returns 1 success + 1 CONFLICT when room exists.
  const s2 = buildScenario({ ruleOverrides: { 'group.maxSize': 5 } });
  const g2 = await s2.app
    .post('/api/groups')
    .set('Authorization', 'Bearer owner')
    .send({ name: 'Dup Race' });
  const inv2 = await s2.app
    .post(`/api/groups/${g2.body.id}/invites`)
    .set('Authorization', 'Bearer owner')
    .send({ expiresAt, maxUses: 5 });
  const dupResults = await Promise.all([
    s2.app.post(`/api/invites/${inv2.body.token}/accept`).set('Authorization', 'Bearer u2'),
    s2.app.post(`/api/invites/${inv2.body.token}/accept`).set('Authorization', 'Bearer u2'),
  ]);
  const dupStatuses = dupResults.map((r) => r.status).sort((a, b) => a - b);
  assert.deepEqual(dupStatuses, [200, 409]);
});

test('M2-TST-01 invite expiry boundaries, maxAge, suspended user, and invalid creation', async () => {
  const fixedNow = new Date('2026-12-23T12:00:00.000Z');
  const { app, stores } = buildScenario({ now: () => fixedNow });
  const groupRes = await app
    .post('/api/groups')
    .set('Authorization', 'Bearer owner')
    .send({ name: 'Boundary Group' });
  const groupId = groupRes.body.id;

  // Reject past expiresAt and maxUses = 0 on creation.
  const pastCreate = await app
    .post(`/api/groups/${groupId}/invites`)
    .set('Authorization', 'Bearer owner')
    .send({ expiresAt: new Date(fixedNow.getTime() - 1000).toISOString(), maxUses: 1 });
  assert.equal(pastCreate.status, 400);

  const zeroUses = await app
    .post(`/api/groups/${groupId}/invites`)
    .set('Authorization', 'Bearer owner')
    .send({ expiresAt: new Date(fixedNow.getTime() + 60_000).toISOString(), maxUses: 0 });
  assert.equal(zeroUses.status, 400);

  // Exact-boundary expiry (expiresAt === now) must be rejected on both preview and accept.
  const exactInvite = await stores.inviteRepo.createInvite({
    groupId,
    token: 'exact-boundary',
    createdBy: OWNER,
    expiresAt: fixedNow,
    maxUses: 5,
  });
  const previewExact = await app
    .get(`/api/invites/${exactInvite.token}`)
    .set('Authorization', 'Bearer u2');
  assert.equal(previewExact.status, 422);
  const acceptExact = await app
    .post(`/api/invites/${exactInvite.token}/accept`)
    .set('Authorization', 'Bearer u2');
  assert.equal(acceptExact.status, 422);

  // Valid invite rejects elder (> maxAge 100) and suspended account.
  const validInvite = await app
    .post(`/api/groups/${groupId}/invites`)
    .set('Authorization', 'Bearer owner')
    .send({ expiresAt: new Date(fixedNow.getTime() + 60_000).toISOString(), maxUses: 5 });
  const elderRes = await app
    .post(`/api/invites/${validInvite.body.token}/accept`)
    .set('Authorization', 'Bearer elder');
  assert.equal(elderRes.status, 422);
  assert.equal(elderRes.body.error.code, 'RULE_VIOLATION');

  const suspendedRes = await app
    .post(`/api/invites/${validInvite.body.token}/accept`)
    .set('Authorization', 'Bearer suspended');
  assert.equal(suspendedRes.status, 403);
  assert.equal(suspendedRes.body.error.code, 'FORBIDDEN');
});

test('M2-TST-01 photo limits: HeadObject mismatch deletes oversized file, missing object 404, duplicate 409, delete frees quota', async () => {
  const { app, stores, storage } = buildScenario({
    ruleOverrides: { 'group.maxSize': 5, 'media.maxGroupStorageBytes': 12_000_000 },
  });
  const groupRes = await app
    .post('/api/groups')
    .set('Authorization', 'Bearer owner')
    .send({ name: 'Photo Limits' });
  const groupId = groupRes.body.id;

  // Add U2 and U3 so we can test non-owner/non-uploader delete denial.
  const inv = await stores.inviteRepo.createInvite({
    groupId,
    token: 'members-in',
    createdBy: OWNER,
    expiresAt: new Date(Date.now() + 60_000),
    maxUses: 5,
  });
  await stores.groupRepo.acceptInviteAtomic({
    token: inv.token,
    userId: U2,
    maxSize: 5,
    now: new Date(),
  });
  await stores.groupRepo.acceptInviteAtomic({
    token: inv.token,
    userId: U3,
    maxSize: 5,
    now: new Date(),
  });

  // 1. Missing object in storage returns 404.
  const req1 = await app
    .post(`/api/groups/${groupId}/photos/upload-url`)
    .set('Authorization', 'Bearer u2')
    .send({ mimeType: 'image/jpeg', sizeBytes: 500_000 });
  const missingConfirm = await app
    .post(`/api/groups/${groupId}/photos`)
    .set('Authorization', 'Bearer u2')
    .send({ objectKey: req1.body.objectKey, mimeType: 'image/jpeg', sizeBytes: 500_000 });
  assert.equal(missingConfirm.status, 404);

  // 2. Client claims 500 KB but actually uploads 10 MB + 1 byte -> HeadObject catches it and deletes it!
  storage.objects.set(req1.body.objectKey, {
    sizeBytes: TEN_MB + 1,
    contentType: 'image/jpeg',
  });
  const liedSize = await app
    .post(`/api/groups/${groupId}/photos`)
    .set('Authorization', 'Bearer u2')
    .send({ objectKey: req1.body.objectKey, mimeType: 'image/jpeg', sizeBytes: 500_000 });
  assert.equal(liedSize.status, 422);
  assert.equal(storage.objects.has(req1.body.objectKey), false);

  // 3. Upload 8 MB legitimately, duplicate confirm -> 409 CONFLICT.
  const req2 = await app
    .post(`/api/groups/${groupId}/photos/upload-url`)
    .set('Authorization', 'Bearer u2')
    .send({ mimeType: 'image/png', sizeBytes: 8_000_000 });
  storage.objects.set(req2.body.objectKey, { sizeBytes: 8_000_000, contentType: 'image/png' });
  const okConfirm = await app
    .post(`/api/groups/${groupId}/photos`)
    .set('Authorization', 'Bearer u2')
    .send({ objectKey: req2.body.objectKey, mimeType: 'image/png', sizeBytes: 8_000_000 });
  assert.equal(okConfirm.status, 201);
  const photoId = okConfirm.body.id;

  const dupConfirm = await app
    .post(`/api/groups/${groupId}/photos`)
    .set('Authorization', 'Bearer u2')
    .send({ objectKey: req2.body.objectKey, mimeType: 'image/png', sizeBytes: 8_000_000 });
  assert.equal(dupConfirm.status, 409);

  // 4. Another non-owner member (U3) cannot delete U2's photo -> 403 FORBIDDEN.
  const u3Delete = await app.delete(`/api/photos/${photoId}`).set('Authorization', 'Bearer u3');
  assert.equal(u3Delete.status, 403);

  // 5. Storage cap (12 MB) blocks another 5 MB upload until U2 deletes the 8 MB photo.
  const blocked = await app
    .post(`/api/groups/${groupId}/photos/upload-url`)
    .set('Authorization', 'Bearer u2')
    .send({ mimeType: 'image/webp', sizeBytes: 5_000_000 });
  assert.equal(blocked.status, 422);

  const deleted = await app.delete(`/api/photos/${photoId}`).set('Authorization', 'Bearer u2');
  assert.equal(deleted.status, 204);

  const allowedAgain = await app
    .post(`/api/groups/${groupId}/photos/upload-url`)
    .set('Authorization', 'Bearer u2')
    .send({ mimeType: 'image/webp', sizeBytes: 5_000_000 });
  assert.equal(allowedAgain.status, 200);
});
