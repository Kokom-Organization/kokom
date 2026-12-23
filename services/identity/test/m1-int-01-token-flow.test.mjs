import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { credentials, loadPackageDefinition, Metadata } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createApp } from '../src/app.ts';
import { createNoopCache } from '../src/cache/valkey.ts';
import { startGrpcServer } from '../src/grpc/server.ts';
import { createInMemoryIdentityRepository } from '../src/repositories/in-memory.repo.ts';
import { createAdminService } from '../src/services/admin.service.ts';
import { createAuthService } from '../src/services/auth.service.ts';
import { hashPassword } from '../src/services/password.service.ts';
import { createRulesService } from '../src/services/rules.service.ts';
import { createSigningKeyManager } from '../src/services/signing-keys.service.ts';

// Self-contained M1-INT-01 flow test: signup -> login -> remote JWKS fetch -> local RS256 verify
// -> gRPC GetEffectiveRules with forwarded Bearer token -> live admin rule update.
test('M1-INT-01 key & token flow works across Identity HTTP, JWKS and gRPC', async (t) => {
  const keyDir = await mkdtemp(join(tmpdir(), 'kokom-m1-int-'));
  t.after(() => rm(keyDir, { recursive: true, force: true }));

  const repo = createInMemoryIdentityRepository(true);
  const cache = createNoopCache();
  const keyManager = await createSigningKeyManager(keyDir, { accessTokenTtl: '15m' });
  const rulesService = createRulesService(repo, cache);
  const authService = createAuthService(repo, cache, keyManager, rulesService);
  const adminService = createAdminService(repo, cache);

  const adminId = '00000000-0000-4000-8000-000000000099';
  await repo.createUser({
    id: adminId,
    email: 'admin@kokom.test',
    name: 'Admin',
    passwordHash: await hashPassword('admin-pass-123'),
    dateOfBirth: '1990-01-01',
    region: 'IN',
    organization: 'kokom',
    role: 'ADMIN',
    status: 'ACTIVE',
  });

  const app = createApp({
    auth: authService,
    rules: rulesService,
    admin: adminService,
    keys: keyManager,
  });
  const httpServer = app.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  t.after(() => new Promise((resolve) => httpServer.close(resolve)));
  const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

  const grpc = await startGrpcServer(0, {
    keys: keyManager.keys,
    keyManager,
    auth: authService,
    rules: rulesService,
  });
  grpc.ready();
  t.after(() => grpc.close());

  // 1. Signup + login through real Identity HTTP API.
  const signup = await fetch(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Alice',
      email: 'alice@kokom.test',
      password: 'password123',
      dateOfBirth: '1998-05-10',
      region: 'IN',
      organization: 'kokom',
    }),
  });
  assert.equal(signup.status, 201);
  const created = await signup.json();

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'alice@kokom.test', password: 'password123' }),
  });
  assert.equal(login.status, 200);
  const { accessToken } = await login.json();

  // 2. Downstream service fetches public key from /.well-known/jwks.json and verifies locally.
  const jwks = createRemoteJWKSet(new URL(`${baseUrl}/.well-known/jwks.json`));
  const { payload } = await jwtVerify(accessToken, jwks, {
    issuer: 'kokom-identity',
    algorithms: ['RS256'],
    requiredClaims: ['sub', 'exp', 'iat'],
  });
  assert.equal(payload.sub, created.id);
  assert.equal(payload.role, 'USER');
  assert.equal(payload.region, 'IN');
  assert.equal(payload.org, 'kokom');

  // 3. Downstream service calls gRPC GetEffectiveRules forwarding the Bearer token.
  const protoPath = fileURLToPath(
    new URL('../../../proto/identity/v1/identity.proto', import.meta.url),
  );
  const { IdentityService } = loadPackageDefinition(
    loadSync(protoPath, { keepCase: false, defaults: true, arrays: true }),
  ).kokom.identity.v1;
  const client = new IdentityService(`127.0.0.1:${grpc.port}`, credentials.createInsecure());
  t.after(() => client.close());

  const getRules = () =>
    new Promise((resolve, reject) => {
      const metadata = new Metadata();
      metadata.set('authorization', `Bearer ${accessToken}`);
      client.getEffectiveRules(
        { userId: created.id },
        metadata,
        { deadline: Date.now() + 2000 },
        (error, result) => (error ? reject(error) : resolve(result)),
      );
    });

  const before = await getRules();
  assert.equal(before.values['feature.location'], 'true');

  // 4. Admin disables feature.location -> downstream immediately sees 'false'.
  await rulesService.upsertRule({
    key: 'feature.location',
    value: false,
    scope: 'GLOBAL',
    scopeValue: '',
    changedBy: adminId,
  });
  const after = await getRules();
  assert.equal(after.values['feature.location'], 'false');
});
