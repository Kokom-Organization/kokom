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

// Self-contained consumer-contract test mirroring services/expense/src/integrations/access.ts
// so it runs cleanly in both local dev and isolated Docker/CI builds.
test('Identity JWKS, JWT claims, and gRPC GetEffectiveRules match Expense consumer contract', async (t) => {
  const keyDir = await mkdtemp(join(tmpdir(), 'kokom-compat-'));
  t.after(() => rm(keyDir, { recursive: true, force: true }));

  const repo = createInMemoryIdentityRepository(true);
  const cache = createNoopCache();
  const keys = await createSigningKeyManager(keyDir, { accessTokenTtl: '15m' });
  const rules = createRulesService(repo, cache);
  const auth = createAuthService(repo, cache, keys, rules);
  const admin = createAdminService(repo, cache);

  const aliceId = '00000000-0000-4000-8000-000000000001';
  const adminId = '00000000-0000-4000-8000-000000000099';
  await repo.createUser({
    id: aliceId,
    email: 'alice@kokom.test',
    name: 'Alice',
    passwordHash: await hashPassword('password123'),
    dateOfBirth: '1995-04-12',
    region: 'IN',
    organization: 'test',
    role: 'USER',
    status: 'ACTIVE',
  });
  await repo.createUser({
    id: adminId,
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
  const jwksUrl = new URL(`http://127.0.0.1:${server.address().port}/.well-known/jwks.json`);

  const grpc = await startGrpcServer(0, { keys: keys.keys, keyManager: keys, auth, rules });
  t.after(() => grpc.close());
  grpc.ready();

  // Confirm JWKS never exposes private key parameters ('d', 'p', 'q', etc.).
  const jwksJson = await (await fetch(jwksUrl)).json();
  assert.equal(jwksJson.keys.length, 1);
  assert.ok(jwksJson.keys.every((key) => !('d' in key) && !('p' in key) && !('q' in key)));

  // Mirror Expense's remote JWKS jwtVerify checks.
  const remoteJwks = createRemoteJWKSet(jwksUrl);
  const { accessToken } = await auth.login({
    email: 'alice@kokom.test',
    password: 'password123',
  });
  const { payload, protectedHeader } = await jwtVerify(accessToken, remoteJwks, {
    issuer: 'kokom-identity',
    algorithms: ['RS256'],
    requiredClaims: ['sub', 'exp', 'iat'],
  });
  assert.equal(protectedHeader.kid?.startsWith('expense-local-test'), false);
  assert.equal(payload.sub, aliceId);
  assert.equal(payload.role, 'USER');
  assert.equal(payload.region, 'IN');
  assert.equal(payload.org, 'test');

  // Mirror Expense's gRPC GetEffectiveRules call options and metadata.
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
        { userId: aliceId },
        metadata,
        { deadline: Date.now() + 2000 },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        },
      );
    });

  const initial = await getRules();
  assert.equal(initial.values['feature.expenses'], 'true');

  // Admin disables feature.expenses -> downstream immediately receives 'false'.
  await rules.upsertRule({
    key: 'feature.expenses',
    value: false,
    scope: 'GLOBAL',
    scopeValue: '',
    changedBy: adminId,
  });
  const updated = await getRules();
  assert.equal(updated.values['feature.expenses'], 'false');
});
