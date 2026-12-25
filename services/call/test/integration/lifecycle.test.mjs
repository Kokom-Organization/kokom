import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { AccessToken } from 'livekit-server-sdk';
import { createAuthVerifier } from '@kokom/auth-verify';
import { createRulesClient } from '@kokom/rules';
import { createLogger } from '@kokom/common';
import { createSigningKeyManager } from '../../../identity/src/services/signing-keys.service.ts';
import { createInMemoryIdentityRepository } from '../../../identity/src/repositories/in-memory.repo.ts';
import { createRulesService } from '../../../identity/src/services/rules.service.ts';
import { createNoopCache } from '../../../identity/src/cache/valkey.ts';
import { createApp as createIdentityApp } from '../../../identity/src/app.ts';
import { startGrpcServer } from '../../../identity/src/grpc/server.ts';
import {
  createTestStores,
  createTestCache,
  createTestMailer,
} from '../../../group/test/helpers/in-memory-repos.ts';
import { createGroupService } from '../../../group/src/services/group.service.ts';
import { createNotificationService } from '../../../group/src/services/notification.service.ts';
import { buildGroupGrpcServer } from '../../../group/src/grpc/server.ts';
import { createCallClient } from '../../../event/src/clients/call.client.ts';
import { createCallRepository } from '../../src/repositories/call.repo.ts';
import { createDependencies } from '../../src/clients/dependencies.ts';
import { createLiveKit } from '../../src/clients/livekit.ts';
import { createCallService } from '../../src/services/call.service.ts';
import { buildCallGrpcServer } from '../../src/grpc/server.ts';
import { createApp } from '../../src/app.ts';

test('real Identity/Group implementations and Event client complete a Call lifecycle against PostgreSQL and LiveKit', async (t) => {
  if (!process.env.DATABASE_URL || !process.env.LIVEKIT_API_SECRET) {
    t.skip('Set Call database and LiveKit test credentials');
    return;
  }
  const directory = await mkdtemp(join(tmpdir(), 'kokom-call-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const keys = await createSigningKeyManager(directory);
  const identityRepo = createInMemoryIdentityRepository(true);
  const rulesService = createRulesService(identityRepo, createNoopCache());
  const users = [];
  for (const name of ['Alice', 'Bob', 'Charlie']) {
    const id = randomUUID();
    await identityRepo.createUser({
      id,
      name,
      email: `${name.toLowerCase()}@call.test`,
      passwordHash: 'unused-test-fixture',
      dateOfBirth: '1995-01-01',
      region: 'IN',
      organization: 'call-test',
      role: 'USER',
      status: 'ACTIVE',
    });
    users.push({
      id,
      token: await keys.signAccessToken({
        id,
        role: 'USER',
        region: 'IN',
        organization: 'call-test',
      }),
    });
  }
  await rulesService.upsertRule({
    key: 'call.maxParticipants',
    value: 2,
    scope: 'GLOBAL',
    scopeValue: '',
    changedBy: users[0].id,
  });
  const identityHttp = createIdentityApp(keys.jwks).listen(0, '127.0.0.1');
  await once(identityHttp, 'listening');
  t.after(() => new Promise((resolve) => identityHttp.close(resolve)));
  const identityGrpc = await startGrpcServer(0, {
    keys: keys.keys,
    keyManager: keys,
    rules: rulesService,
  });
  identityGrpc.ready();
  t.after(() => identityGrpc.close());
  const auth = createAuthVerifier({
    jwksUrl: `http://127.0.0.1:${identityHttp.address().port}/.well-known/jwks.json`,
    allowTestKey: false,
  });
  const stores = createTestStores();
  const group = await stores.groupRepo.createGroupWithOwner({
    name: 'Call integration',
    ownerId: users[0].id,
    joinedAt: new Date(),
  });
  for (const user of users.slice(1)) {
    const invite = await stores.inviteRepo.createInvite({
      groupId: group.id,
      token: randomUUID(),
      createdBy: users[0].id,
      expiresAt: new Date(Date.now() + 60000),
      maxUses: 1,
    });
    await stores.groupRepo.acceptInviteAtomic({
      token: invite.token,
      userId: user.id,
      maxSize: 20,
      now: new Date(),
    });
  }
  const groupGrpc = buildGroupGrpcServer({
    serviceName: 'group',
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
    auth,
  });
  const groupPort = await groupGrpc.listen(0, '127.0.0.1');
  t.after(() => groupGrpc.close());
  const config = {
    GRPC_TLS_ENABLED: false,
    IDENTITY_GRPC_ADDR: `127.0.0.1:${identityGrpc.port}`,
    GROUP_GRPC_ADDR: `127.0.0.1:${groupPort}`,
    LIVEKIT_URL: process.env.LIVEKIT_URL ?? 'http://127.0.0.1:7880',
    LIVEKIT_API_KEY: process.env.LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET: process.env.LIVEKIT_API_SECRET,
  };
  const clients = createDependencies(config);
  t.after(() => clients.close());
  const rules = createRulesClient({
    cacheTtlSeconds: 0,
    fetchEffectiveRules: (id, token) => clients.rules(id, token ?? ''),
  });
  t.after(() => rules.close());
  const db = new PrismaClient();
  const repo = createCallRepository(db);
  const media = createLiveKit(config);
  let callId;
  t.after(async () => {
    if (callId) {
      const row = await repo.find(callId);
      await media.delete(row.roomName).catch(() => {});
      await db.callParticipant.deleteMany({ where: { callId } });
      await db.callAdmission.deleteMany({ where: { callId } });
      await db.call.delete({ where: { id: callId } });
    }
    await db.$disconnect();
  });
  const service = createCallService({
    repo,
    media,
    rules,
    member: clients.member,
    ring: clients.ring,
    serverUrl: 'ws://127.0.0.1:7880',
    warn() {},
  });
  const callHttp = createApp({
    service,
    media,
    auth,
    logger: createLogger('call', 'silent'),
  }).listen(0, '127.0.0.1');
  await once(callHttp, 'listening');
  t.after(() => new Promise((resolve) => callHttp.close(resolve)));
  const callGrpc = buildCallGrpcServer(service, auth, config);
  const callPort = await callGrpc.listen(0, '127.0.0.1');
  t.after(() => callGrpc.close());
  const eventClient = createCallClient({ address: `127.0.0.1:${callPort}` });
  t.after(() => eventClient.close());
  const started = await eventClient.startGroupCall(
    { groupId: group.id, initiatorId: users[0].id, eventId: randomUUID(), video: true },
    { authorization: `Bearer ${users[0].token}` },
  );
  callId = started.callId;
  assert.equal(stores.notifications.size, 2);
  const base = `http://127.0.0.1:${callHttp.address().port}`;
  const request = (path, user = users[0], body = {}, method = 'POST') =>
    fetch(base + path, {
      method,
      headers: { authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
    });
  const repeated = await (
    await request(`/api/groups/${group.id}/calls`, users[0], { video: false })
  ).json();
  assert.equal(repeated.callId, callId);
  assert.equal(repeated.videoEnabled, true);
  const tokens = await Promise.all(
    users.map((user) => request(`/api/calls/${callId}/token`, user)),
  );
  assert.deepEqual(tokens.map((r) => r.status).sort(), [200, 200, 422]);
  const raw = JSON.stringify({
    id: randomUUID(),
    event: 'participant_joined',
    createdAt: Math.floor(Date.now() / 1000),
    room: { name: started.roomName, sid: (await repo.find(callId)).roomSid },
    participant: {
      identity: users[0].id,
      sid: `PA_${randomUUID()}`,
      joinedAt: Math.floor(Date.now() / 1000),
    },
  });
  const signature = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, { ttl: 60 });
  signature.sha256 = createHash('sha256').update(raw).digest('base64');
  assert.equal(
    (
      await fetch(base + '/webhooks/livekit', {
        method: 'POST',
        headers: {
          authorization: await signature.toJwt(),
          'Content-Type': 'application/webhook+json',
        },
        body: raw,
      })
    ).status,
    204,
  );
  const history = await (
    await request(`/api/groups/${group.id}/calls`, users[0], undefined, 'GET')
  ).json();
  assert.equal(history.items[0].status, 'ACTIVE');
  assert.equal(history.items[0].participants.length, 1);
  assert.equal((await request(`/api/calls/${callId}/leave`)).status, 204);
  assert.equal((await request(`/api/calls/${callId}/end`)).status, 204);
  assert.equal((await request(`/api/calls/${callId}/token`)).status, 422);
  await stores.groupRepo.disbandGroup(group.id, new Date());
  assert.equal((await request(`/api/groups/${group.id}/calls`)).status, 403);
});
