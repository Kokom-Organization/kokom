import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { AccessToken, TokenVerifier } from 'livekit-server-sdk';
import { AppError, createLogger } from '@kokom/common';
import { createGrpcClient } from '@kokom/grpc';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.ts';
import { createLiveKit } from '../src/clients/livekit.ts';
import { buildCallGrpcServer } from '../src/grpc/server.ts';
const userId = '00000000-0000-4000-8000-000000000001',
  groupId = '00000000-0000-4000-8000-000000000010',
  callId = '00000000-0000-4000-8000-000000000020';
const config = {
  LIVEKIT_API_KEY: 'unit-test',
  LIVEKIT_API_SECRET: 'unit-test-secret-do-not-use-in-production',
  LIVEKIT_URL: 'http://localhost:7880',
  GRPC_TLS_ENABLED: false,
};
const actor = {
  id: userId,
  role: 'USER',
  region: null,
  organization: null,
  authorization: 'Bearer accepted',
};
const auth = {
  async verifyToken(value) {
    if (value !== 'Bearer accepted') throw new AppError('UNAUTHORIZED', 'Invalid token');
    return actor;
  },
  createGrpcTokenVerifier() {
    return async (value) => {
      await this.verifyToken(value);
      return actor;
    };
  },
};
test('all HTTP routes authenticate and delegate; raw signed webhooks reject tampering', async (t) => {
  const events = [];
  const media = createLiveKit(config);
  const service = {
    async start(input) {
      return { callId, roomName: 'unit-room', videoEnabled: input.video };
    },
    async token() {
      return { token: 'media-only', serverUrl: 'ws://localhost:7880' };
    },
    async leave() {},
    async end() {},
    async history() {
      return { items: [], nextCursor: null };
    },
    async webhook(event) {
      events.push(event);
    },
  };
  const server = createApp({
    service,
    media,
    auth,
    logger: createLogger('call', 'silent'),
    ready: async () => true,
  }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, body, authorization = 'Bearer accepted', method = 'POST') =>
    fetch(base + path, {
      method,
      headers: { authorization, 'Content-Type': 'application/json' },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    });
  assert.equal((await fetch(base + '/health')).status, 200);
  assert.equal((await fetch(base + '/ready')).status, 200);
  for (const [path, method] of [
    [`/api/groups/${groupId}/calls`, 'POST'],
    [`/api/groups/${groupId}/calls`, 'GET'],
    [`/api/calls/${callId}/token`, 'POST'],
    [`/api/calls/${callId}/leave`, 'POST'],
    [`/api/calls/${callId}/end`, 'POST'],
  ]) {
    assert.equal((await request(path, {}, '', method)).status, 401);
    assert.equal(
      (await request(path, {}, 'Bearer accepted', method)).status,
      path.endsWith('/leave') || path.endsWith('/end')
        ? 204
        : method === 'POST' && path.endsWith('/calls')
          ? 201
          : 200,
    );
  }
  assert.equal((await request(`/api/calls/not-uuid/token`, {})).status, 400);
  assert.equal((await request(`/api/groups/${groupId}/calls`, { video: 'yes' })).status, 400);
  const raw = JSON.stringify({
    id: 'webhook-test',
    event: 'participant_joined',
    createdAt: Math.floor(Date.now() / 1000),
    room: { name: 'unit-room', sid: 'RM_test' },
    participant: { identity: userId, sid: 'PA_test', joinedAt: Math.floor(Date.now() / 1000) },
  });
  const signer = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, { ttl: 60 });
  signer.sha256 = createHash('sha256').update(raw).digest('base64');
  const signature = await signer.toJwt();
  const webhook = (body, path = '/webhooks/livekit') =>
    fetch(base + path, {
      method: 'POST',
      headers: { authorization: signature, 'Content-Type': 'application/webhook+json' },
      body,
    });
  assert.equal((await webhook(raw)).status, 204);
  assert.equal(events[0].sessionSid, 'PA_test');
  assert.equal((await webhook(raw + ' ')).status, 401);
  assert.equal((await webhook(raw, '/api/calls/livekit/webhook')).status, 204);
  assert.equal((await webhook(raw + ' ', '/api/calls/livekit/webhook')).status, 401);
});
test('LiveKit grants enforce room, identity, duration and audio-only publishing', async () => {
  const media = createLiveKit(config);
  const verifier = new TokenVerifier(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const claims = await verifier.verify(await media.token('room', userId, false, 45));
  assert.equal(claims.sub, userId);
  assert.equal(claims.video.room, 'room');
  assert.equal(claims.video.roomJoin, true);
  assert.deepEqual(claims.video.canPublishSources, ['microphone']);
  assert.equal(claims.exp - claims.nbf, 45);
});
test('StartGroupCall preserves the Event contract and checks gRPC bearer metadata', async (t) => {
  const received = [];
  const service = {
    async start(input, actor) {
      received.push({ input, actor });
      return { callId, roomName: 'event-room' };
    },
  };
  const server = buildCallGrpcServer(service, auth, config);
  const port = await server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  const client = createGrpcClient({
    address: `127.0.0.1:${port}`,
    protoPath: fileURLToPath(new URL('../../../proto/call/v1/call.proto', import.meta.url)),
    packageName: 'kokom.call.v1',
    serviceName: 'CallService',
  });
  t.after(() => client.close());
  const input = { groupId, initiatorId: userId, eventId: '', video: true };
  await assert.rejects(client.call('startGroupCall', input), { code: 'UNAUTHORIZED' });
  assert.deepEqual(
    await client.call('startGroupCall', input, { authorization: 'Bearer accepted' }),
    { callId, roomName: 'event-room' },
  );
  assert.equal(received[0].input.eventId, undefined);
  assert.equal(received[0].actor.id, userId);
  await assert.rejects(
    client.call(
      'startGroupCall',
      { ...input, groupId: 'bad' },
      { authorization: 'Bearer accepted' },
    ),
    { code: 'VALIDATION_FAILED' },
  );
});
