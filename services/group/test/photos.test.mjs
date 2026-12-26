import { AuthVerifyError } from '@kokom/auth-verify';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import sharp from 'sharp';
import supertest from 'supertest';
import { AppError, createLogger } from '../src/adapters/common.ts';
import { createApp } from '../src/app.ts';
import { buildS3ClientConfig, createPhotoStorage } from '../src/clients/storage.ts';
import { loadConfig, resolveStorageConfig } from '../src/config.ts';
import { createGroupService } from '../src/services/group.service.ts';
import { processPhotoBuffer } from '../src/services/image-processor.ts';
import { createInviteService } from '../src/services/invite.service.ts';
import { createNotificationService } from '../src/services/notification.service.ts';
import { createPhotoService } from '../src/services/photo.service.ts';
import {
  deriveThumbnailKey,
  processPhotoThumbnailJob,
} from '../src/workers/photo-thumbnail.worker.ts';
import { createTestCache, createTestMailer, createTestStores } from './helpers/in-memory-repos.ts';

const ALICE = '00000000-0000-4000-8000-000000000001';
const BOB = '00000000-0000-4000-8000-000000000002';
const CHARLIE = '00000000-0000-4000-8000-000000000003';
const TEN_MB = 10_485_760;

function createInMemoryPhotoRepo(stores) {
  const photos = new Map();
  return {
    photos,
    async sumActiveBytes(groupId) {
      let sum = 0;
      for (const photo of photos.values()) {
        if (photo.groupId === groupId && !photo.deletedAt) {
          sum += photo.sizeBytes;
        }
      }
      return sum;
    },
    async createPhotoAtomic(input) {
      const group = stores.groups.get(input.groupId);
      if (!group) throw new AppError('NOT_FOUND', 'Group not found');
      if (group.disbandedAt) {
        throw new AppError('RULE_VIOLATION', 'Cannot upload photos to a disbanded group');
      }
      for (const p of photos.values()) {
        if (p.objectKey === input.objectKey) {
          throw new AppError('CONFLICT', 'Duplicate object key');
        }
      }
      const used = await this.sumActiveBytes(input.groupId);
      if (used + input.sizeBytes > input.maxGroupStorageBytes) {
        throw new AppError('RULE_VIOLATION', 'Group storage limit exceeded');
      }
      const now = new Date();
      const record = {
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
      photos.set(record.id, record);
      return record;
    },
    async listForGroup(groupId, page) {
      return [...photos.values()]
        .filter((p) => p.groupId === groupId && !p.deletedAt)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, page.limit + 1);
    },
    async findById(id) {
      return photos.get(id) ?? null;
    },
    async setProcessedMetadata(id, input) {
      const existing = photos.get(id);
      if (!existing) throw new AppError('NOT_FOUND', 'Photo not found');
      Object.assign(existing, {
        thumbnailKey: input.thumbnailKey,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        updatedAt: new Date(),
      });
      return existing;
    },
    async softDelete(id, deletedAt) {
      const existing = photos.get(id);
      if (!existing) throw new AppError('NOT_FOUND', 'Photo not found');
      existing.deletedAt = deletedAt;
      existing.updatedAt = deletedAt;
      return existing;
    },
  };
}

function createInMemoryStorage() {
  const objects = new Map();
  return {
    objects,
    configured: true,
    bucket: 'kokom-photos',
    async createPresignedUploadUrl({ objectKey }) {
      return `http://minio.local/kokom-photos/${objectKey}?put=1`;
    },
    async createPresignedDownloadUrl({ objectKey }) {
      return `http://minio.local/kokom-photos/${objectKey}?get=1`;
    },
    async headObject(objectKey) {
      const entry = objects.get(objectKey);
      return entry
        ? { exists: true, sizeBytes: entry.body.byteLength, contentType: entry.contentType }
        : { exists: false, sizeBytes: 0 };
    },
    async getObjectBuffer(objectKey) {
      const entry = objects.get(objectKey);
      if (!entry) throw new AppError('NOT_FOUND', 'Object not found');
      return entry.body;
    },
    async putObjectBuffer({ objectKey, body, contentType }) {
      objects.set(objectKey, { body, contentType });
    },
    async deleteObject(objectKey) {
      objects.delete(objectKey);
    },
    close() {},
  };
}

function buildPhotoHarness(ruleOverrides = {}) {
  const stores = createTestStores();
  const cache = createTestCache();
  const mailer = createTestMailer();
  const photoRepo = createInMemoryPhotoRepo(stores);
  const storage = createInMemoryStorage();
  const enqueued = [];
  const rules = {
    async get(_user, key) {
      if (key in ruleOverrides) return ruleOverrides[key];
      const defaults = {
        'group.minSize': 2,
        'group.maxSize': 20,
        'group.join.minAge': 13,
        'group.join.maxAge': 100,
        'feature.images': true,
        'media.maxImageBytes': TEN_MB,
        'media.maxGroupStorageBytes': 1_073_741_824,
      };
      return defaults[key];
    },
  };
  const users = {
    alice: { id: ALICE, role: 'USER', region: 'IN', organization: 'kokom' },
    bob: { id: BOB, role: 'USER', region: 'IN', organization: 'kokom' },
    charlie: { id: CHARLIE, role: 'USER', region: 'IN', organization: 'kokom' },
  };
  const verifyToken = async (authorization) => {
    const user = users[authorization?.replace(/^Bearer /, '') ?? ''];
    if (!user) throw new AuthVerifyError('UNAUTHORIZED', 'Invalid token');
    return user;
  };
  const auth = {
    verifyToken,
    createGrpcTokenVerifier() {
      return async (authorization) => ({ ...(await verifyToken(authorization)), authorization });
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
  const groupService = createGroupService({ groupRepo: stores.groupRepo, cache, rules });
  const notificationService = createNotificationService({
    notificationRepo: stores.notificationRepo,
    groupRepo: stores.groupRepo,
    identityClient: {
      async getUsers() {
        return [];
      },
    },
    mailer,
  });
  const inviteService = createInviteService({
    groupRepo: stores.groupRepo,
    inviteRepo: stores.inviteRepo,
    identityClient: {
      async getUser(id) {
        return {
          id,
          name: 'User',
          email: 'u@x.com',
          phone: '',
          dateOfBirth: '1995-01-01',
          region: 'IN',
          organization: 'kokom',
          role: 'USER',
          status: 'ACTIVE',
        };
      },
    },
    rules,
    mailer,
    notifications: notificationService,
    cache,
  });
  const photoService = createPhotoService({
    groupRepo: stores.groupRepo,
    photoRepo,
    storage,
    thumbnails: {
      async enqueue(job) {
        enqueued.push(job);
      },
    },
    rules,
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

  return { app: supertest(app), stores, photoRepo, storage, enqueued };
}

test('processPhotoBuffer strips EXIF metadata, creates <=400px WebP thumbnail, and rejects fake images', async () => {
  const withExif = await sharp({
    create: { width: 1200, height: 800, channels: 3, background: { r: 40, g: 120, b: 220 } },
  })
    .withMetadata({
      exif: { IFD0: { ImageDescription: 'Secret GPS note', Copyright: 'Alice' } },
    })
    .jpeg()
    .toBuffer();

  const beforeMeta = await sharp(withExif).metadata();
  assert.ok(beforeMeta.exif, 'Fixture should contain EXIF metadata before processing');

  const processed = await processPhotoBuffer(withExif);
  assert.equal(processed.detectedMimeType, 'image/jpeg');

  const cleanedMeta = await sharp(processed.cleanedBuffer).metadata();
  assert.equal(cleanedMeta.exif, undefined, 'EXIF metadata must be stripped from original');

  const thumbMeta = await sharp(processed.thumbnailBuffer).metadata();
  assert.equal(thumbMeta.format, 'webp');
  assert.ok((thumbMeta.width ?? 0) <= 400 && (thumbMeta.height ?? 0) <= 400);

  await assert.rejects(
    processPhotoBuffer(Buffer.from('<script>alert("xss")</script>')),
    (error) => error instanceof AppError && error.code === 'VALIDATION_FAILED',
  );
  assert.equal(deriveThumbnailKey('groups/g1/photos/abc.jpg'), 'groups/g1/thumbs/abc.webp');
});

test('photo HTTP lifecycle enforces 10 MB limit, quota, feature.images, objectKey scope, and delete permissions', async () => {
  const { app, stores, storage, enqueued } = buildPhotoHarness({
    'media.maxGroupStorageBytes': 15_000_000,
  });

  const groupRes = await app
    .post('/api/groups')
    .set('Authorization', 'Bearer alice')
    .send({ name: 'Photos Group' });
  const groupId = groupRes.body.id;

  const invite = await stores.inviteRepo.createInvite({
    groupId,
    token: 'bob-join',
    createdBy: ALICE,
    expiresAt: new Date(Date.now() + 60_000),
    maxUses: 5,
  });
  await stores.groupRepo.acceptInviteAtomic({
    token: invite.token,
    userId: BOB,
    maxSize: 10,
    now: new Date(),
  });

  // 10 MB exact upload URL succeeds (M2-GRP-03 done-when).
  const uploadUrlRes = await app
    .post(`/api/groups/${groupId}/photos/upload-url`)
    .set('Authorization', 'Bearer bob')
    .send({ mimeType: 'image/jpeg', sizeBytes: TEN_MB });
  assert.equal(uploadUrlRes.status, 200);
  const { uploadUrl, objectKey } = uploadUrlRes.body;
  assert.ok(uploadUrl.includes(objectKey));
  assert.ok(objectKey.startsWith(`groups/${groupId}/photos/`));

  // 10 MB + 1 byte rejected.
  const tooLarge = await app
    .post(`/api/groups/${groupId}/photos/upload-url`)
    .set('Authorization', 'Bearer bob')
    .send({ mimeType: 'image/jpeg', sizeBytes: TEN_MB + 1 });
  assert.equal(tooLarge.status, 422);
  assert.equal(tooLarge.body.error.code, 'RULE_VIOLATION');

  // Bad MIME type rejected.
  const badMime = await app
    .post(`/api/groups/${groupId}/photos/upload-url`)
    .set('Authorization', 'Bearer bob')
    .send({ mimeType: 'application/pdf', sizeBytes: 1000 });
  assert.equal(badMime.status, 400);

  // Cross-group objectKey rejected on confirm.
  const hijack = await app
    .post(`/api/groups/${groupId}/photos`)
    .set('Authorization', 'Bearer bob')
    .send({
      objectKey: 'groups/other-group/photos/x.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 1000,
    });
  assert.equal(hijack.status, 400);

  // Simulate MinIO upload of real 10 MB buffer, then confirm.
  const tenMbBuffer = Buffer.alloc(TEN_MB, 1);
  storage.objects.set(objectKey, { body: tenMbBuffer, contentType: 'image/jpeg' });
  const confirmRes = await app
    .post(`/api/groups/${groupId}/photos`)
    .set('Authorization', 'Bearer bob')
    .send({ objectKey, mimeType: 'image/jpeg', sizeBytes: TEN_MB });
  assert.equal(confirmRes.status, 201);
  const photoId = confirmRes.body.id;
  assert.equal(confirmRes.body.sizeBytes, TEN_MB);
  assert.equal(enqueued.length, 1);

  // Second 6 MB upload would exceed 15 MB group storage cap -> rejected.
  const overQuota = await app
    .post(`/api/groups/${groupId}/photos/upload-url`)
    .set('Authorization', 'Bearer bob')
    .send({ mimeType: 'image/jpeg', sizeBytes: 6_000_000 });
  assert.equal(overQuota.status, 422);
  assert.equal(overQuota.body.error.code, 'RULE_VIOLATION');

  // List & download URL work for member, forbidden for stranger.
  const listRes = await app
    .get(`/api/groups/${groupId}/photos`)
    .set('Authorization', 'Bearer alice');
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.items.length, 1);

  const dlRes = await app
    .get(`/api/photos/${photoId}/download-url`)
    .set('Authorization', 'Bearer alice');
  assert.equal(dlRes.status, 200);
  assert.ok(dlRes.body.downloadUrl.includes(objectKey));

  const strangerDl = await app
    .get(`/api/photos/${photoId}/download-url`)
    .set('Authorization', 'Bearer charlie');
  assert.equal(strangerDl.status, 403);

  // Owner (Alice) can delete Bob's photo and removes object from storage.
  const delRes = await app.delete(`/api/photos/${photoId}`).set('Authorization', 'Bearer alice');
  assert.equal(delRes.status, 204);
  assert.equal(storage.objects.has(objectKey), false);
});

test('feature.images=false returns 403 FEATURE_DISABLED', async () => {
  const { app } = buildPhotoHarness({ 'feature.images': false });
  const groupRes = await app
    .post('/api/groups')
    .set('Authorization', 'Bearer alice')
    .send({ name: 'No Photos' });

  const blocked = await app
    .post(`/api/groups/${groupRes.body.id}/photos/upload-url`)
    .set('Authorization', 'Bearer alice')
    .send({ mimeType: 'image/jpeg', sizeBytes: 1000 });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error.code, 'FEATURE_DISABLED');
});

test('processPhotoThumbnailJob updates thumbnail for valid image and rejects spoofed upload', async () => {
  const { stores, photoRepo, storage } = buildPhotoHarness();
  const logger = createLogger('group', 'silent');
  const group = await stores.groupRepo.createGroupWithOwner({
    name: 'Worker Test',
    ownerId: ALICE,
    joinedAt: new Date(),
  });

  // 1. Valid image with EXIF -> cleaned + WebP thumbnail saved + DB updated.
  const validKey = `groups/${group.id}/photos/valid.jpg`;
  const validBuf = await sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 20, g: 180, b: 120 } },
  })
    .withMetadata({ exif: { IFD0: { ImageDescription: 'Strip me' } } })
    .jpeg()
    .toBuffer();
  storage.objects.set(validKey, { body: validBuf, contentType: 'image/jpeg' });
  const validPhoto = await photoRepo.createPhotoAtomic({
    groupId: group.id,
    uploaderId: ALICE,
    objectKey: validKey,
    mimeType: 'image/jpeg',
    sizeBytes: validBuf.byteLength,
    maxGroupStorageBytes: 100_000_000,
  });

  const jobRes = await processPhotoThumbnailJob(
    { photoId: validPhoto.id, groupId: group.id, objectKey: validKey, mimeType: 'image/jpeg' },
    { storage, photoRepo, logger },
  );
  assert.ok(jobRes);
  assert.equal(jobRes.thumbnailKey, `groups/${group.id}/thumbs/valid.webp`);
  assert.equal(storage.objects.has(jobRes.thumbnailKey), true);
  assert.equal((await sharp(storage.objects.get(validKey).body).metadata()).exif, undefined);
  assert.equal((await photoRepo.findById(validPhoto.id)).thumbnailKey, jobRes.thumbnailKey);

  // 2. Spoofed non-image -> object deleted from MinIO & photo soft-deleted in DB.
  const badKey = `groups/${group.id}/photos/fake.jpg`;
  storage.objects.set(badKey, { body: Buffer.from('not-an-image'), contentType: 'image/jpeg' });
  const badPhoto = await photoRepo.createPhotoAtomic({
    groupId: group.id,
    uploaderId: ALICE,
    objectKey: badKey,
    mimeType: 'image/jpeg',
    sizeBytes: 12,
    maxGroupStorageBytes: 100_000_000,
  });

  const badRes = await processPhotoThumbnailJob(
    { photoId: badPhoto.id, groupId: group.id, objectKey: badKey, mimeType: 'image/jpeg' },
    { storage, photoRepo, logger },
  );
  assert.equal(badRes, null);
  assert.equal(storage.objects.has(badKey), false);
  assert.ok((await photoRepo.findById(badPhoto.id)).deletedAt);
});

test('buildS3ClientConfig and presigned URLs support Floci endpoint and AWS S3 IAM mode (M2-GRP-04)', async () => {
  // 1. Local Floci mode: explicit endpoint -> forcePathStyle true + static credentials.
  const flociCfg = buildS3ClientConfig({
    endpoint: 'http://s3.localhost.floci.io:4566',
    region: 'us-east-1',
    accessKey: 'test',
    secretKey: 'test',
    bucket: 'kokom-photos',
  });
  assert.equal(flociCfg.endpoint, 'http://s3.localhost.floci.io:4566');
  assert.equal(flociCfg.forcePathStyle, true);
  assert.deepEqual(flociCfg.credentials, { accessKeyId: 'test', secretAccessKey: 'test' });

  const flociStorage = createPhotoStorage({
    endpoint: 'http://192.168.1.20:4566',
    region: 'us-east-1',
    accessKey: 'test',
    secretKey: 'test',
    bucket: 'kokom-photos',
  });
  try {
    assert.equal(flociStorage.configured, true);
    const putUrl = await flociStorage.createPresignedUploadUrl({
      objectKey: 'groups/g1/photos/sample.jpg',
      mimeType: 'image/jpeg',
    });
    const parsedPut = new URL(putUrl);
    assert.equal(parsedPut.origin, 'http://192.168.1.20:4566');
    assert.equal(parsedPut.pathname, '/kokom-photos/groups/g1/photos/sample.jpg');
    assert.equal(parsedPut.searchParams.has('X-Amz-Signature'), true);

    const getUrl = await flociStorage.createPresignedDownloadUrl({
      objectKey: 'groups/g1/thumbs/sample.webp',
    });
    const parsedGet = new URL(getUrl);
    assert.equal(parsedGet.origin, 'http://192.168.1.20:4566');
    assert.equal(parsedGet.pathname, '/kokom-photos/groups/g1/thumbs/sample.webp');
  } finally {
    flociStorage.close();
  }

  // 2. Production AWS S3 IAM mode: no endpoint and no static credentials -> virtual-hosted style.
  const awsCfg = buildS3ClientConfig({
    region: 'ap-south-1',
    bucket: 'kokom-photos',
  });
  assert.equal('endpoint' in awsCfg, false);
  assert.equal('credentials' in awsCfg, false);
  assert.equal(awsCfg.forcePathStyle, false);
  assert.equal(awsCfg.region, 'ap-south-1');

  const awsStorage = createPhotoStorage({
    region: 'ap-south-1',
    bucket: 'kokom-photos',
  });
  try {
    assert.equal(awsStorage.configured, true);
  } finally {
    awsStorage.close();
  }

  // 3. Unconfigured (no bucket) disables storage cleanly and throws INTERNAL on use.
  const unconfigured = createPhotoStorage({});
  assert.equal(unconfigured.configured, false);
  await assert.rejects(
    unconfigured.createPresignedUploadUrl({
      objectKey: 'groups/g1/photos/a.jpg',
      mimeType: 'image/jpeg',
    }),
    (error) => error instanceof AppError && error.code === 'INTERNAL',
  );

  // 4. Partial static credentials rejected.
  assert.throws(() => buildS3ClientConfig({ accessKey: 'only-key', bucket: 'kokom-photos' }));
  assert.throws(() => buildS3ClientConfig({ secretKey: 'only-secret', bucket: 'kokom-photos' }));
});

test('loadConfig resolves AWS_* / S3_BUCKET env vars, falls back to MINIO_*, and blocks Floci in production', () => {
  const baseEnv = {
    DATABASE_URL: 'postgresql://kokom:kokom@127.0.0.1:5433/kokom?schema=group',
  };

  // Canonical AWS_* / S3_BUCKET take precedence over legacy MINIO_*.
  const awsPreferred = resolveStorageConfig(
    loadConfig({
      ...baseEnv,
      AWS_ENDPOINT_URL: 'http://s3.localhost.floci.io:4566',
      AWS_REGION: 'ap-south-1',
      AWS_ACCESS_KEY_ID: 'test',
      AWS_SECRET_ACCESS_KEY: 'test',
      S3_BUCKET: 'kokom-photos-v4',
      MINIO_ENDPOINT: 'http://127.0.0.1:9000',
      MINIO_ACCESS_KEY: 'old',
      MINIO_SECRET_KEY: 'old',
      MINIO_BUCKET: 'old-bucket',
    }),
  );
  assert.deepEqual(awsPreferred, {
    endpoint: 'http://s3.localhost.floci.io:4566',
    region: 'ap-south-1',
    accessKey: 'test',
    secretKey: 'test',
    bucket: 'kokom-photos-v4',
  });

  // Temporary fallback to legacy MINIO_* still works for shared docker-compose.yml.
  const minioFallback = resolveStorageConfig(
    loadConfig({
      ...baseEnv,
      MINIO_ENDPOINT: 'http://s3.localhost.floci.io:4566',
      MINIO_ACCESS_KEY: 'test',
      MINIO_SECRET_KEY: 'test',
      MINIO_BUCKET: 'kokom-photos',
    }),
  );
  assert.deepEqual(minioFallback, {
    endpoint: 'http://s3.localhost.floci.io:4566',
    region: 'us-east-1',
    accessKey: 'test',
    secretKey: 'test',
    bucket: 'kokom-photos',
  });

  // Production AWS S3 IAM mode works with endpoint and credentials omitted.
  const prodAws = resolveStorageConfig(
    loadConfig({
      ...baseEnv,
      NODE_ENV: 'production',
      GRPC_TLS_ENABLED: 'true',
      GRPC_KEY_FILE: '/certs/group.key',
      GRPC_CERT_FILE: '/certs/group.crt',
      AUTH_ALLOW_TEST_KEY: 'false',
      AWS_REGION: 'ap-south-1',
      S3_BUCKET: 'kokom-photos',
    }),
  );
  assert.deepEqual(prodAws, {
    endpoint: undefined,
    region: 'ap-south-1',
    accessKey: undefined,
    secretKey: undefined,
    bucket: 'kokom-photos',
  });

  // Partial static credentials rejected by loadConfig.
  assert.throws(() => loadConfig({ ...baseEnv, AWS_ACCESS_KEY_ID: 'only-key' }));

  // Floci endpoint is blocked when NODE_ENV=production.
  assert.throws(() =>
    loadConfig({
      ...baseEnv,
      NODE_ENV: 'production',
      GRPC_TLS_ENABLED: 'true',
      GRPC_KEY_FILE: '/certs/group.key',
      GRPC_CERT_FILE: '/certs/group.crt',
      AUTH_ALLOW_TEST_KEY: 'false',
      AWS_ENDPOINT_URL: 'http://s3.localhost.floci.io:4566',
      S3_BUCKET: 'kokom-photos',
    }),
  );
});
