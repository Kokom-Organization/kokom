import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { credentials, loadPackageDefinition, Metadata, status } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { createApp } from '../src/app.ts';
import { createNoopCache } from '../src/cache/valkey.ts';
import { startGrpcServer } from '../src/grpc/server.ts';
import { createInMemoryIdentityRepository } from '../src/repositories/in-memory.repo.ts';
import { createAdminService } from '../src/services/admin.service.ts';
import { createAuthService } from '../src/services/auth.service.ts';
import { hashPassword } from '../src/services/password.service.ts';
import { createRulesService } from '../src/services/rules.service.ts';
import { createSigningKeyManager } from '../src/services/signing-keys.service.ts';

async function setupIdentity(t) {
  const keyDir = await mkdtemp(join(tmpdir(), 'kokom-id-api-'));
  t.after(() => rm(keyDir, { recursive: true, force: true }));

  const repo = createInMemoryIdentityRepository(true);
  const published = [];
  const baseCache = createNoopCache();
  const cache = {
    ...baseCache,
    async publish(channel, message) {
      published.push({ channel, message: JSON.parse(message) });
    },
  };

  const keys = await createSigningKeyManager(keyDir, { accessTokenTtl: '15m' });
  const rules = createRulesService(repo, cache);
  const auth = createAuthService(repo, cache, keys, rules);
  const admin = createAdminService(repo, cache);

  const adminUser = await repo.createUser({
    id: '00000000-0000-4000-8000-000000000099',
    email: 'admin@kokom.test',
    name: 'Admin',
    passwordHash: await hashPassword('admin-secret-123'),
    dateOfBirth: '1990-01-01',
    region: 'IN',
    organization: 'test',
    role: 'ADMIN',
    status: 'ACTIVE',
  });

  const app = createApp({ auth, rules, admin, keys });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const grpc = await startGrpcServer(0, { keys: keys.keys, keyManager: keys, auth, rules });
  t.after(() => grpc.close());
  grpc.ready();

  return { baseUrl, grpcPort: grpc.port, adminUser, published, rules, keys };
}

async function jsonRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

test('signup enforces age rule, normalizes email, and rejects duplicates', async (t) => {
  const { baseUrl } = await setupIdentity(t);

  const underage = await jsonRequest(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Young',
      email: 'young@kokom.test',
      password: 'password123',
      dateOfBirth: '2020-01-01',
    }),
  });
  assert.equal(underage.status, 422);
  assert.equal(underage.body.error.code, 'RULE_VIOLATION');

  const ok = await jsonRequest(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Alice',
      email: '  Alice@Kokom.Test ',
      password: 'password123',
      dateOfBirth: '1995-04-12',
      region: 'IN',
      organization: 'acme',
    }),
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.email, 'alice@kokom.test');
  assert.equal(ok.body.role, 'USER');
  assert.equal('passwordHash' in ok.body, false);

  const duplicate = await jsonRequest(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Alice 2',
      email: 'alice@kokom.test',
      password: 'password123',
      dateOfBirth: '1995-04-12',
    }),
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'CONFLICT');
});

test('login, profile edit, refresh rotation, logout, and admin suspend lifecycle', async (t) => {
  const { baseUrl } = await setupIdentity(t);

  const created = await jsonRequest(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Bob',
      email: 'bob@kokom.test',
      password: 'password123',
      dateOfBirth: '1994-08-23',
    }),
  });
  assert.equal(created.status, 201);

  const login = await jsonRequest(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ email: 'bob@kokom.test', password: 'password123' }),
  });
  assert.equal(login.status, 200);
  assert.ok(login.body.accessToken);
  assert.ok(login.body.refreshToken);

  const authHeader = { authorization: `Bearer ${login.body.accessToken}` };
  const me = await jsonRequest(`${baseUrl}/api/auth/me`, { headers: authHeader });
  assert.equal(me.status, 200);
  assert.equal(me.body.id, created.body.id);

  const patched = await jsonRequest(`${baseUrl}/api/users/me`, {
    method: 'PATCH',
    headers: authHeader,
    body: JSON.stringify({
      name: 'Bobby',
      bio: 'Weekend walks and good coffee.',
      avatarUrl:
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRj0AAAAASUVORK5CYII=',
    }),
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.name, 'Bobby');
  assert.equal(patched.body.bio, 'Weekend walks and good coffee.');
  assert.ok(patched.body.avatarUrl.startsWith('data:image/png;base64,'));
  const savedProfile = await jsonRequest(`${baseUrl}/api/auth/me`, { headers: authHeader });
  assert.equal(savedProfile.body.avatarUrl, patched.body.avatarUrl);
  assert.equal(savedProfile.body.bio, patched.body.bio);
  const badPicture = await jsonRequest(`${baseUrl}/api/users/me`, {
    method: 'PATCH',
    headers: authHeader,
    body: JSON.stringify({ avatarUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }),
  });
  assert.equal(badPicture.status, 400);

  // Non-admin cannot hit admin endpoints.
  const denied = await jsonRequest(`${baseUrl}/api/admin/users`, { headers: authHeader });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, 'FORBIDDEN');

  // Refresh rotates token; old refresh token becomes invalid.
  const refreshed = await jsonRequest(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    body: JSON.stringify({ refreshToken: login.body.refreshToken }),
  });
  assert.equal(refreshed.status, 200);
  const reused = await jsonRequest(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    body: JSON.stringify({ refreshToken: login.body.refreshToken }),
  });
  assert.equal(reused.status, 401);

  // Logout revokes the rotated token.
  const loggedOut = await jsonRequest(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { authorization: `Bearer ${refreshed.body.accessToken}` },
    body: JSON.stringify({ refreshToken: refreshed.body.refreshToken }),
  });
  assert.equal(loggedOut.status, 204);
  const afterLogout = await jsonRequest(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    body: JSON.stringify({ refreshToken: refreshed.body.refreshToken }),
  });
  assert.equal(afterLogout.status, 401);

  // Admin can suspend Bob and see audit log.
  const adminLogin = await jsonRequest(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@kokom.test', password: 'admin-secret-123' }),
  });
  assert.equal(adminLogin.status, 200);
  const adminHeader = { authorization: `Bearer ${adminLogin.body.accessToken}` };

  const suspend = await jsonRequest(`${baseUrl}/api/admin/users/${created.body.id}/suspend`, {
    method: 'POST',
    headers: adminHeader,
  });
  assert.equal(suspend.status, 204);

  const bobLoginBlocked = await jsonRequest(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ email: 'bob@kokom.test', password: 'password123' }),
  });
  assert.equal(bobLoginBlocked.status, 403);

  const audit = await jsonRequest(`${baseUrl}/api/admin/audit`, { headers: adminHeader });
  assert.equal(audit.status, 200);
  assert.ok(audit.body.items.some((entry) => entry.action === 'USER_SUSPENDED'));
});

test('rules scopes, history, reports, and gRPC RPCs work with bearer metadata', async (t) => {
  const { baseUrl, grpcPort, published } = await setupIdentity(t);

  const signup = await jsonRequest(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Charlie',
      email: 'charlie@kokom.test',
      password: 'password123',
      dateOfBirth: '1996-11-05',
      region: 'IN',
      organization: 'org-a',
    }),
  });
  const userLogin = await jsonRequest(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ email: 'charlie@kokom.test', password: 'password123' }),
  });
  const adminLogin = await jsonRequest(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@kokom.test', password: 'admin-secret-123' }),
  });
  const userHeader = { authorization: `Bearer ${userLogin.body.accessToken}` };
  const adminHeader = { authorization: `Bearer ${adminLogin.body.accessToken}` };

  // Report flow.
  const report = await jsonRequest(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: userHeader,
    body: JSON.stringify({ targetType: 'USER', targetId: signup.body.id, reason: 'spam test' }),
  });
  assert.equal(report.status, 201);
  assert.equal(report.body.status, 'OPEN');

  const resolved = await jsonRequest(`${baseUrl}/api/admin/reports/${report.body.id}`, {
    method: 'PATCH',
    headers: adminHeader,
    body: JSON.stringify({ status: 'RESOLVED' }),
  });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.body.status, 'RESOLVED');

  // Rule scope precedence: ORGANIZATION > REGION > GLOBAL.
  const regionRule = await jsonRequest(`${baseUrl}/api/admin/rules`, {
    method: 'PUT',
    headers: adminHeader,
    body: JSON.stringify({
      key: 'group.maxSize',
      value: 30,
      scope: 'REGION',
      scopeValue: 'IN',
    }),
  });
  assert.equal(regionRule.status, 200);

  const orgRule = await jsonRequest(`${baseUrl}/api/admin/rules`, {
    method: 'PUT',
    headers: adminHeader,
    body: JSON.stringify({
      key: 'group.maxSize',
      value: 50,
      scope: 'ORGANIZATION',
      scopeValue: 'org-a',
    }),
  });
  assert.equal(orgRule.status, 200);
  assert.ok(published.some((event) => event.channel === 'rules.updated'));

  const eff = await jsonRequest(`${baseUrl}/api/rules/effective`, { headers: userHeader });
  assert.equal(eff.status, 200);
  assert.equal(eff.body.values['group.maxSize'], 50);

  const history = await jsonRequest(`${baseUrl}/api/admin/rules/history`, { headers: adminHeader });
  assert.equal(history.status, 200);
  assert.equal(history.body.items.length, 2);

  // gRPC calls.
  const protoPath = fileURLToPath(
    new URL('../../../proto/identity/v1/identity.proto', import.meta.url),
  );
  const { IdentityService } = loadPackageDefinition(
    loadSync(protoPath, { keepCase: false, defaults: true, arrays: true }),
  ).kokom.identity.v1;
  const client = new IdentityService(`127.0.0.1:${grpcPort}`, credentials.createInsecure());
  t.after(() => client.close());

  const rpcCall = (method, req, meta = new Metadata()) =>
    new Promise((resolve, reject) => {
      client[method](req, meta, { deadline: Date.now() + 2000 }, (error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
    });

  await assert.rejects(rpcCall('getUser', { userId: signup.body.id }), {
    code: status.UNAUTHENTICATED,
  });

  const meta = new Metadata();
  meta.set('authorization', `Bearer ${userLogin.body.accessToken}`);

  const user = await rpcCall('getUser', { userId: signup.body.id }, meta);
  assert.equal(user.email, 'charlie@kokom.test');
  assert.equal(user.organization, 'org-a');

  const users = await rpcCall('getUsers', { userIds: [signup.body.id, 'missing-id'] }, meta);
  assert.equal(users.users.length, 1);

  const rulesResp = await rpcCall('getEffectiveRules', { userId: signup.body.id }, meta);
  assert.equal(rulesResp.values['feature.expenses'], 'true');
  assert.equal(rulesResp.values['group.maxSize'], '50');
});
