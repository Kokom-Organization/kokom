import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { credentials, loadPackageDefinition, Metadata, status } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { io as createSocketClient } from 'socket.io-client';
import { createApp } from '../src/app.ts';
import { createNoopCache } from '../src/cache/valkey.ts';
import { startGrpcServer } from '../src/grpc/server.ts';
import { createInMemoryIdentityRepository } from '../src/repositories/in-memory.repo.ts';
import { createAdminService } from '../src/services/admin.service.ts';
import { createAuthService } from '../src/services/auth.service.ts';
import { hashPassword } from '../src/services/password.service.ts';
import { createRulesService } from '../src/services/rules.service.ts';
import { createSigningKeyManager } from '../src/services/signing-keys.service.ts';
import { attachRulesSocket } from '../src/ws/rules-socket.ts';

function dobYearsAgo(years) {
  const now = new Date();
  const date = new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  );
  return date.toISOString().slice(0, 10);
}

async function createIdentityHarness(t, keyOptions = {}) {
  const keyDir = await mkdtemp(join(tmpdir(), 'kokom-m1-tst-'));
  t.after(() => rm(keyDir, { recursive: true, force: true }));

  const repo = createInMemoryIdentityRepository(true);
  const cache = createNoopCache();
  const keyManager = await createSigningKeyManager(keyDir, {
    accessTokenTtl: '15m',
    ...keyOptions,
  });
  const rules = createRulesService(repo, cache);
  const auth = createAuthService(repo, cache, keyManager, rules);
  const admin = createAdminService(repo, cache);

  const adminId = '00000000-0000-4000-8000-000000000099';
  await repo.createUser({
    id: adminId,
    email: 'admin@kokom.test',
    name: 'Admin',
    passwordHash: await hashPassword('admin-secret-123'),
    dateOfBirth: '1990-01-01',
    region: 'IN',
    organization: 'kokom',
    role: 'ADMIN',
    status: 'ACTIVE',
  });

  const app = createApp({ auth, rules, admin, keys: keyManager });
  const httpServer = app.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  const rulesSocket = attachRulesSocket({ httpServer, rules, keyManager });
  t.after(async () => {
    await rulesSocket.close();
    await new Promise((resolve) => httpServer.close(resolve));
  });

  const grpc = await startGrpcServer(0, { keys: keyManager.keys, keyManager, auth, rules });
  grpc.ready();
  t.after(() => grpc.close());

  return {
    baseUrl: `http://127.0.0.1:${httpServer.address().port}`,
    grpcPort: grpc.port,
    keyManager,
    rules,
    auth,
    repo,
    adminId,
  };
}

async function reqJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

test('M1-TST-01 age rule enforces minAge and maxAge boundaries', async (t) => {
  const { baseUrl } = await createIdentityHarness(t);

  const underMin = await reqJson(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Age 12',
      email: 'age12@kokom.test',
      password: 'password123',
      dateOfBirth: dobYearsAgo(12),
    }),
  });
  assert.equal(underMin.status, 422);
  assert.equal(underMin.body.error.code, 'RULE_VIOLATION');
  assert.equal(underMin.body.error.details.rule, 'registration.minAge');

  const overMax = await reqJson(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Age 101',
      email: 'age101@kokom.test',
      password: 'password123',
      dateOfBirth: dobYearsAgo(101),
    }),
  });
  assert.equal(overMax.status, 422);
  assert.equal(overMax.body.error.code, 'RULE_VIOLATION');
  assert.equal(overMax.body.error.details.rule, 'registration.maxAge');

  const exactMin = await reqJson(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Age 13',
      email: 'age13@kokom.test',
      password: 'password123',
      dateOfBirth: dobYearsAgo(13),
    }),
  });
  assert.equal(exactMin.status, 201);

  const exactMax = await reqJson(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Age 100',
      email: 'age100@kokom.test',
      password: 'password123',
      dateOfBirth: dobYearsAgo(100),
    }),
  });
  assert.equal(exactMax.status, 201);
});

test('M1-TST-01 expired access token is rejected on both HTTP and gRPC', async (t) => {
  const { baseUrl, grpcPort, keyManager, adminId } = await createIdentityHarness(t);
  const expiredToken = await keyManager.signAccessToken(
    { id: adminId, role: 'ADMIN', region: 'IN', organization: 'kokom' },
    '-10s',
  );

  const httpResp = await reqJson(`${baseUrl}/api/auth/me`, {
    headers: { authorization: `Bearer ${expiredToken}` },
  });
  assert.equal(httpResp.status, 401);
  assert.equal(httpResp.body.error.code, 'UNAUTHORIZED');

  const protoPath = fileURLToPath(
    new URL('../../../proto/identity/v1/identity.proto', import.meta.url),
  );
  const { IdentityService } = loadPackageDefinition(
    loadSync(protoPath, { keepCase: false, defaults: true, arrays: true }),
  ).kokom.identity.v1;
  const client = new IdentityService(`127.0.0.1:${grpcPort}`, credentials.createInsecure());
  t.after(() => client.close());

  const metadata = new Metadata();
  metadata.set('authorization', `Bearer ${expiredToken}`);
  await assert.rejects(
    new Promise((resolve, reject) => {
      client.getUser({ userId: adminId }, metadata, { deadline: Date.now() + 2000 }, (err, res) =>
        err ? reject(err) : resolve(res),
      );
    }),
    { code: status.UNAUTHENTICATED },
  );
});

test('M1-TST-01 key rotation keeps old public key valid until retired', async (t) => {
  const dirA = await mkdtemp(join(tmpdir(), 'kokom-rot-a-'));
  const dirB = await mkdtemp(join(tmpdir(), 'kokom-rot-b-'));
  t.after(async () => {
    await rm(dirA, { recursive: true, force: true });
    await rm(dirB, { recursive: true, force: true });
  });

  const user = {
    id: '00000000-0000-4000-8000-000000000001',
    role: 'USER',
    region: 'IN',
    organization: 'kokom',
  };

  // Phase 1: old key signs tokenA.
  const keyA = await createSigningKeyManager(dirA, { accessTokenTtl: '15m' });
  const tokenA = await keyA.signAccessToken(user);

  // Phase 2: rotate to keyB while still publishing keyA's public key in JWKS.
  const keyBWithOld = await createSigningKeyManager(dirB, {
    extraPublicKeys: [{ kid: keyA.kid, alg: 'RS256', pem: keyA.publicPem }],
    accessTokenTtl: '15m',
  });
  const tokenB = await keyBWithOld.signAccessToken(user);

  assert.notEqual(keyA.kid, keyBWithOld.kid);
  assert.equal(keyBWithOld.jwks.keys.length, 2);
  assert.ok(keyBWithOld.jwks.keys.every((jwk) => !('d' in jwk)));

  // Both old and new tokens verify during the overlap window.
  assert.equal((await keyBWithOld.verifyAccessToken(tokenA)).id, user.id);
  assert.equal((await keyBWithOld.verifyAccessToken(tokenB)).id, user.id);

  // Phase 3: after keyA expires/retires, remove keyA -> tokenA fails, tokenB succeeds.
  const keyBOnly = await createSigningKeyManager(dirB, { accessTokenTtl: '15m' });
  await assert.rejects(keyBOnly.verifyAccessToken(tokenA), { code: 'UNAUTHORIZED' });
  assert.equal((await keyBOnly.verifyAccessToken(tokenB)).id, user.id);
});

test('M1-TST-01 rule change applies without redeploy and pushes /ws/rules', async (t) => {
  const { baseUrl, grpcPort } = await createIdentityHarness(t);

  // 15-year-old signup succeeds under default registration.minAge = 13.
  const before = await reqJson(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Teen 1',
      email: 'teen1@kokom.test',
      password: 'password123',
      dateOfBirth: dobYearsAgo(15),
    }),
  });
  assert.equal(before.status, 201);

  // Admin logs in and connects to /ws/rules.
  const adminLogin = await reqJson(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@kokom.test', password: 'admin-secret-123' }),
  });
  const adminAuth = { authorization: `Bearer ${adminLogin.body.accessToken}` };

  const socket = createSocketClient(baseUrl, {
    path: '/ws/rules',
    transports: ['websocket'],
    auth: { accessToken: adminLogin.body.accessToken },
    reconnection: false,
  });
  t.after(() => socket.close());
  await once(socket, 'connect');

  const events = [];
  socket.on('rules.updated', (event) => events.push(event));

  // Admin raises minAge to 18 and disables feature.location without restarting.
  await reqJson(`${baseUrl}/api/admin/rules`, {
    method: 'PUT',
    headers: adminAuth,
    body: JSON.stringify({
      key: 'registration.minAge',
      value: 18,
      scope: 'GLOBAL',
      scopeValue: '',
    }),
  });
  await reqJson(`${baseUrl}/api/admin/rules`, {
    method: 'PUT',
    headers: adminAuth,
    body: JSON.stringify({
      key: 'feature.location',
      value: false,
      scope: 'GLOBAL',
      scopeValue: '',
    }),
  });

  // Wait briefly for WebSocket delivery.
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(events.some((e) => e.key === 'registration.minAge'));
  assert.ok(events.some((e) => e.key === 'feature.location'));

  // Another 15-year-old signup is now blocked immediately.
  const after = await reqJson(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Teen 2',
      email: 'teen2@kokom.test',
      password: 'password123',
      dateOfBirth: dobYearsAgo(15),
    }),
  });
  assert.equal(after.status, 422);
  assert.equal(after.body.error.code, 'RULE_VIOLATION');

  // gRPC GetEffectiveRules immediately reflects feature.location = false.
  const protoPath = fileURLToPath(
    new URL('../../../proto/identity/v1/identity.proto', import.meta.url),
  );
  const { IdentityService } = loadPackageDefinition(
    loadSync(protoPath, { keepCase: false, defaults: true, arrays: true }),
  ).kokom.identity.v1;
  const client = new IdentityService(`127.0.0.1:${grpcPort}`, credentials.createInsecure());
  t.after(() => client.close());

  const metadata = new Metadata();
  metadata.set('authorization', adminAuth.authorization);
  const rulesResp = await new Promise((resolve, reject) => {
    client.getEffectiveRules(
      { userId: adminLogin.body.user.id },
      metadata,
      { deadline: Date.now() + 2000 },
      (err, res) => (err ? reject(err) : resolve(res)),
    );
  });
  assert.equal(rulesResp.values['feature.location'], 'false');
  assert.equal(rulesResp.values['registration.minAge'], '18');
});
