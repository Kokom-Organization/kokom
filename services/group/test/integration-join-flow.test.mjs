import { createAuthVerifier } from '@kokom/auth-verify';
import { createGrpcClient, createGrpcServer, GrpcClientError, loadProtoPackage } from '@kokom/grpc';
import { createRulesClient } from '@kokom/rules';
import assert from 'node:assert/strict';
import { createPublicKey, createSign, generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createLogger } from '../src/adapters/common.ts';
import { createApp } from '../src/app.ts';
import { createIdentityClient } from '../src/clients/identity.client.ts';
import { buildGroupGrpcServer } from '../src/grpc/server.ts';
import { createGroupService } from '../src/services/group.service.ts';
import { createInviteService } from '../src/services/invite.service.ts';
import { createNotificationService } from '../src/services/notification.service.ts';
import { createTestCache, createTestMailer, createTestStores } from './helpers/in-memory-repos.ts';

const ALICE = '00000000-0000-4000-8000-000000000001';
const BOB = '00000000-0000-4000-8000-000000000002';
const STRANGER = '00000000-0000-4000-8000-000000000009';

const identityProtoPath = fileURLToPath(
  new URL('../../../proto/identity/v1/identity.proto', import.meta.url),
);
const groupProtoPath = fileURLToPath(
  new URL('../../../proto/group/v1/group.proto', import.meta.url),
);

function signRs256Jwt(privateKeyPem, kid, claims) {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const nowSec = Math.floor(Date.now() / 1000);
  const header = b64({ alg: 'RS256', typ: 'JWT', kid });
  const payload = b64({
    iss: 'kokom-identity',
    iat: nowSec,
    exp: nowSec + 900,
    ...claims,
  });
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  return `${header}.${payload}.${signer.sign(privateKeyPem).toString('base64url')}`;
}

test('M2-INT-01: real RS256 JWKS + IdentityService gRPC + group-service HTTP/gRPC join flow completes under 2s', async (t) => {
  const kid = 'int-test-key-1';
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const jwk = {
    ...createPublicKey(publicKey).export({ format: 'jwk' }),
    kid,
    use: 'sig',
    alg: 'RS256',
  };

  // 1. Real HTTP JWKS endpoint simulating identity-service /.well-known/jwks.json.
  const jwksServer = createServer((req, res) => {
    if (req.url === '/.well-known/jwks.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => jwksServer.listen(0, '127.0.0.1', resolve));
  const jwksPort = jwksServer.address().port;

  // 2. Real IdentityService gRPC server (GetUser, GetUsers, GetEffectiveRules).
  const profiles = {
    [ALICE]: {
      id: ALICE,
      name: 'Alice',
      email: 'alice@kokom.test',
      phone: '',
      dateOfBirth: '1995-04-12',
      region: 'IN',
      organization: 'kokom',
      role: 'USER',
      status: 'ACTIVE',
    },
    [BOB]: {
      id: BOB,
      name: 'Bob',
      email: 'bob@kokom.test',
      phone: '',
      dateOfBirth: '1994-08-23',
      region: 'IN',
      organization: 'kokom',
      role: 'USER',
      status: 'ACTIVE',
    },
  };
  const identityPkg = loadProtoPackage({ protoPath: identityProtoPath });
  const identityServer = createGrpcServer({ serviceName: 'identity' });
  identityServer.addService(identityPkg.kokom.identity.v1.IdentityService.service, {
    getPublicKeys(_call, cb) {
      cb(null, { keys: [{ kid, alg: 'RS256', pem: publicKey }] });
    },
    getUser(call, cb) {
      const user = profiles[call.request.userId];
      if (!user) return cb({ code: 5, details: 'User not found' });
      cb(null, user);
    },
    getUsers(call, cb) {
      const users = (call.request.userIds ?? []).map((id) => profiles[id]).filter(Boolean);
      cb(null, { users });
    },
    getEffectiveRules(_call, cb) {
      cb(null, {
        values: {
          'group.join.minAge': '13',
          'group.join.maxAge': '100',
          'group.minSize': '2',
          'group.maxSize': '20',
          'feature.images': 'true',
        },
      });
    },
  });
  const identityPort = await identityServer.listen(0, '127.0.0.1');

  // 3. Real group-service wired with real @kokom/auth-verify, @kokom/rules, @kokom/grpc.
  const logger = createLogger('group', 'silent');
  const stores = createTestStores();
  const cache = createTestCache();
  const mailer = createTestMailer();
  const identityClient = createIdentityClient({ address: `127.0.0.1:${identityPort}` });
  const auth = createAuthVerifier({
    jwksUrl: `http://127.0.0.1:${jwksPort}/.well-known/jwks.json`,
    allowTestKey: false,
  });
  await auth.warmup();

  const rules = createRulesClient({
    fetchEffectiveRules: (userId, authorization) =>
      identityClient.getEffectiveRules(userId, { authorization: authorization ?? '' }),
  });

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

  const app = createApp({
    serviceName: 'group',
    logger,
    auth,
    groupService,
    inviteService,
    notificationService,
    disableRateLimit: true,
  });
  const httpServer = await new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
  const httpBase = `http://127.0.0.1:${httpServer.address().port}`;

  const groupGrpcServer = buildGroupGrpcServer({
    serviceName: 'group',
    groupService,
    notificationService,
    auth,
  });
  const groupGrpcPort = await groupGrpcServer.listen(0, '127.0.0.1');
  const callerClient = createGrpcClient({
    address: `127.0.0.1:${groupGrpcPort}`,
    protoPath: groupProtoPath,
    packageName: 'kokom.group.v1',
    serviceName: 'GroupService',
  });

  t.after(async () => {
    callerClient.close();
    await groupGrpcServer.close();
    await new Promise((resolve) => httpServer.close(resolve));
    await rules.close();
    identityClient.close();
    await identityServer.close();
    await new Promise((resolve) => jwksServer.close(resolve));
  });

  const aliceToken = signRs256Jwt(privateKey, kid, {
    sub: ALICE,
    role: 'USER',
    region: 'IN',
    org: 'kokom',
  });
  const bobToken = signRs256Jwt(privateKey, kid, {
    sub: BOB,
    role: 'USER',
    region: 'IN',
    org: 'kokom',
  });
  const strangerToken = signRs256Jwt(privateKey, kid, {
    sub: STRANGER,
    role: 'USER',
    region: 'IN',
    org: 'kokom',
  });

  // Step A: Alice creates group over real HTTP with RS256 JWT.
  const createGroupRes = await fetch(`${httpBase}/api/groups`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Cross-Laptop Squad' }),
  });
  assert.equal(createGroupRes.status, 201);
  const group = await createGroupRes.json();

  // Step B: Alice creates invite -> sends email via Mailer.
  const inviteRes = await fetch(`${httpBase}/api/groups/${group.id}/invites`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'bob@kokom.test',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      maxUses: 5,
    }),
  });
  assert.equal(inviteRes.status, 201);
  const invite = await inviteRes.json();
  assert.equal(
    mailer.sent.some((m) => m.type === 'invite' && m.to === 'bob@kokom.test'),
    true,
  );

  // Step C: Bob accepts invite -> measure full join latency (< 2000ms target per M2-INT-01).
  const joinStart = performance.now();
  const acceptRes = await fetch(`${httpBase}/api/invites/${invite.token}/accept`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bobToken}` },
  });
  const joinMs = performance.now() - joinStart;
  assert.equal(acceptRes.status, 200);
  assert.ok(joinMs < 2000, `Join took ${joinMs.toFixed(1)}ms (exceeds 2000ms M2-INT-01 target)`);

  // Step D: Alice sees the "New member joined" in-app notification & marks it read.
  const notifRes = await fetch(`${httpBase}/api/notifications`, {
    headers: { Authorization: `Bearer ${aliceToken}` },
  });
  assert.equal(notifRes.status, 200);
  const notifs = await notifRes.json();
  assert.ok(notifs.items.some((n) => n.title === 'New member joined'));

  // Step E: Cross-service gRPC call (simulating event-service / expense-service on another laptop).
  const isMember = await callerClient.call(
    'isMember',
    { groupId: group.id, userId: BOB },
    { authorization: `Bearer ${bobToken}` },
  );
  assert.deepEqual(isMember, { isMember: true, role: 'MEMBER' });

  const notified = await callerClient.call(
    'notifyMembers',
    {
      groupId: group.id,
      title: 'New event: Kickoff',
      body: 'Bob scheduled Kickoff',
      excludeUserIds: [BOB],
    },
    { authorization: `Bearer ${bobToken}` },
  );
  assert.deepEqual(notified, { notified: 1 });

  await assert.rejects(
    callerClient.call(
      'listMembers',
      { groupId: group.id },
      { authorization: `Bearer ${strangerToken}` },
    ),
    (error) => error instanceof GrpcClientError && error.code === 'FORBIDDEN',
  );
});
