import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import express from 'express';
import supertest from 'supertest';
import { AuthVerifyError } from '@kokom/auth-verify';
import { createChatService } from '../src/services/chat.service.ts';
import { createChatRoutes } from '../src/http/routes/chat.routes.ts';
import { AppError, createErrorHandler, createLogger } from '../src/adapters/common.ts';

function harness() {
  const groupId = randomUUID(),
    records = [],
    photos = new Map(),
    members = new Set(['alice', 'bob']);
  const group = { id: groupId, disbandedAt: null };
  const repo = {
    async list(id, before, limit, kind) {
      const all = records
        .filter((row) => row.groupId === id && (!kind || row.kind === kind))
        .slice()
        .reverse();
      const index = before ? all.findIndex((row) => row.id === before) : -1;
      if (before && index < 0) throw new AppError('VALIDATION_FAILED', 'Unknown chat cursor');
      return all.slice(index + 1, index + limit + 2);
    },
    async find(id) {
      return records.find((row) => row.id === id);
    },
    async latestId() {
      return records.at(-1)?.id ?? null;
    },
    async create(input) {
      const existing = records.find(
        (row) =>
          row.groupId === input.groupId &&
          row.senderId === input.senderId &&
          row.clientMessageId === input.clientMessageId,
      );
      if (existing) {
        if (existing.fingerprint !== input.fingerprint)
          throw new AppError('CONFLICT', 'Message retry details changed');
        return { record: existing, replay: true };
      }
      const record = {
        id: randomUUID(),
        sharedData: null,
        text: null,
        voiceData: null,
        voiceMimeType: null,
        voiceDurationMs: null,
        voiceSizeBytes: null,
        createdAt: new Date(),
        ...input,
      };
      records.push(record);
      return { record, replay: false };
    },
  };
  const chat = createChatService({
    repo,
    groups: {
      async findGroupById(id) {
        return id === groupId ? group : null;
      },
      async findMembership(_id, userId) {
        return members.has(userId) ? { userId } : null;
      },
    },
    photos: {
      async findById(id) {
        return photos.get(id) ?? null;
      },
    },
    resolveShared: async (_kind, id, actualGroup) => ({
      id,
      title: 'Verified item',
      totalCents: 1250,
    }),
    identity: {
      async getUser(id) {
        return { name: id.toUpperCase(), status: 'ACTIVE' };
      },
    },
  });
  const auth = {
    async verifyToken(header) {
      const id = header?.replace('Bearer ', '');
      if (!id || !['alice', 'bob', 'outsider'].includes(id))
        throw new AuthVerifyError('UNAUTHORIZED', 'Invalid token');
      return { id, role: 'USER' };
    },
    requireAuth() {
      return (req, _res, next) => {
        auth
          .verifyToken(req.get('authorization'))
          .then((user) => {
            req.user = user;
            next();
          })
          .catch(next);
      };
    },
  };
  const app = express();
  app.use(express.json());
  app.use(createChatRoutes(chat, auth));
  app.use(createErrorHandler(createLogger('chat-test', 'silent')));
  return { api: supertest(app), groupId, group, records, members, photos, chat };
}
test('chat authenticates members, persists plain text, pages history and deduplicates retries', async () => {
  const h = harness(),
    path = `/api/groups/${h.groupId}/messages`;
  await h.api.get(path).expect(401);
  await h.api.get(path).set('Authorization', 'Bearer outsider').expect(403);
  const body = { clientMessageId: randomUUID(), text: '  <script>hello</script>  ' };
  const first = await h.api.post(path).set('Authorization', 'Bearer alice').send(body).expect(201);
  assert.equal(first.body.text, '<script>hello</script>');
  assert.equal(first.body.senderName, 'ALICE');
  assert.equal(first.body.senderId, 'alice');
  assert.equal(first.body.fingerprint, undefined);
  const retry = await h.api.post(path).set('Authorization', 'Bearer alice').send(body).expect(200);
  assert.equal(retry.body.id, first.body.id);
  await h.api
    .post(path)
    .set('Authorization', 'Bearer alice')
    .send({ ...body, text: 'Changed' })
    .expect(409);
  await h.api
    .post(path)
    .set('Authorization', 'Bearer bob')
    .send({ clientMessageId: randomUUID(), text: 'Reply' })
    .expect(201);
  const page = await h.api
    .get(path + '?limit=1')
    .set('Authorization', 'Bearer bob')
    .expect(200);
  assert.equal(page.body.items[0].text, 'Reply');
  assert.ok(page.body.nextCursor);
  const older = await h.api
    .get(path + '?before=' + page.body.nextCursor)
    .set('Authorization', 'Bearer bob')
    .expect(200);
  assert.equal(older.body.items[0].id, first.body.id);
  await h.api
    .post(path)
    .set('Authorization', 'Bearer bob')
    .send({ clientMessageId: randomUUID(), text: '  ' })
    .expect(400);
  h.members.delete('bob');
  await h.api.get(path).set('Authorization', 'Bearer bob').expect(403);
  h.group.disbandedAt = new Date();
  await h.api
    .post(path)
    .set('Authorization', 'Bearer alice')
    .send({ clientMessageId: randomUUID(), text: 'Closed' })
    .expect(422);
  await h.api.get(path).set('Authorization', 'Bearer alice').expect(200);
});
test('voice validates format and bounds; private audio checks current membership', async () => {
  const h = harness(),
    path = `/api/groups/${h.groupId}/messages/voice`;
  await h.api
    .post(path)
    .set('Authorization', 'Bearer alice')
    .set('Content-Type', 'audio/webm')
    .set('Idempotency-Key', randomUUID())
    .set('X-Voice-Duration-Ms', '1000')
    .send(Buffer.from('not audio'))
    .expect(400);
  await h.api
    .post(path)
    .set('Authorization', 'Bearer alice')
    .set('Content-Type', 'audio/webm')
    .send(Buffer.alloc(1000001))
    .expect(400);
  await h.api
    .post(path)
    .set('Authorization', 'Bearer alice')
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.alloc(1))
    .expect(400);
  const id = randomUUID(),
    data = Buffer.from('OggS\x00\x02' + '\x00'.repeat(22) + '\x01\x08OpusHead', 'binary');
  h.records.push({
    id,
    groupId: h.groupId,
    senderId: 'alice',
    senderName: 'Alice',
    kind: 'VOICE',
    voiceData: data,
    voiceMimeType: 'audio/ogg',
  });
  const result = await h.api
    .get(`/api/messages/${id}/voice`)
    .set('Authorization', 'Bearer bob')
    .expect(200);
  assert.equal(result.headers['content-type'], 'audio/ogg');
  assert.equal(result.headers['cache-control'], 'private, no-store');
  assert.deepEqual(result.body, data);
  h.members.delete('bob');
  await h.api.get(`/api/messages/${id}/voice`).set('Authorization', 'Bearer bob').expect(403);
  await h.api.get(`/api/messages/${id}/voice`).expect(401);
});

test('shared photos are group scoped, replay safely, filter through full history and never persist coordinates', async () => {
  const h = harness(),
    photoId = randomUUID(),
    other = randomUUID();
  h.photos.set(photoId, {
    id: photoId,
    groupId: h.groupId,
    mimeType: 'image/png',
    sizeBytes: 100,
    deletedAt: null,
  });
  h.photos.set(other, {
    id: other,
    groupId: randomUUID(),
    mimeType: 'image/png',
    sizeBytes: 100,
    deletedAt: null,
  });
  const path = `/api/groups/${h.groupId}/messages/shared`;
  const input = { clientMessageId: randomUUID(), kind: 'PHOTO', id: photoId };
  await h.api.post(path).send(input).expect(401);
  await h.api.post(path).set('Authorization', 'Bearer outsider').send(input).expect(403);
  await h.api
    .post(path)
    .set('Authorization', 'Bearer alice')
    .send({ ...input, id: other })
    .expect(404);
  await h.api
    .post(path)
    .set('Authorization', 'Bearer alice')
    .send({ ...input, title: 'Forged title' })
    .expect(400);
  const first = await h.api.post(path).set('Authorization', 'Bearer alice').send(input).expect(201);
  assert.deepEqual(first.body.shared, {
    id: photoId,
    title: 'Photo',
    mimeType: 'image/png',
    sizeBytes: 100,
  });
  const retry = await h.api.post(path).set('Authorization', 'Bearer alice').send(input).expect(200);
  assert.equal(retry.body.id, first.body.id);
  await h.api
    .post(path)
    .set('Authorization', 'Bearer alice')
    .send({ ...input, kind: 'LOCATION', id: h.groupId })
    .expect(409);
  const map = await h.api
    .post(path)
    .set('Authorization', 'Bearer alice')
    .send({ clientMessageId: randomUUID(), kind: 'LOCATION', id: h.groupId })
    .expect(201);
  assert.deepEqual(Object.keys(map.body.shared).sort(), ['id', 'title']);
  await h.api
    .post(path)
    .set('Authorization', 'Bearer alice')
    .send({ clientMessageId: randomUUID(), kind: 'LOCATION', id: other })
    .expect(400);
  const history = await h.api
    .get(`/api/groups/${h.groupId}/messages?kind=PHOTO`)
    .set('Authorization', 'Bearer bob')
    .expect(200);
  assert.equal(history.body.items.length, 1);
  assert.equal(history.body.items[0].id, first.body.id);
  await h.api
    .get(`/api/groups/${h.groupId}/messages?kind=BAD`)
    .set('Authorization', 'Bearer bob')
    .expect(400);
  h.members.delete('bob');
  await h.api
    .get(`/api/groups/${h.groupId}/messages?kind=PHOTO`)
    .set('Authorization', 'Bearer bob')
    .expect(403);
  h.photos.get(photoId).deletedAt = new Date();
  await h.api
    .post(path)
    .set('Authorization', 'Bearer alice')
    .send({ ...input, clientMessageId: randomUUID() })
    .expect(404);
});
