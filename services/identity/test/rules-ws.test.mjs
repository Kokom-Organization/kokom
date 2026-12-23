import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { io as createSocketClient } from 'socket.io-client';
import { createApp } from '../src/app.ts';
import { createNoopCache } from '../src/cache/valkey.ts';
import { createInMemoryIdentityRepository } from '../src/repositories/in-memory.repo.ts';
import { createAdminService } from '../src/services/admin.service.ts';
import { createAuthService } from '../src/services/auth.service.ts';
import { hashPassword } from '../src/services/password.service.ts';
import { createRulesService } from '../src/services/rules.service.ts';
import { createSigningKeyManager } from '../src/services/signing-keys.service.ts';
import { attachRulesSocket } from '../src/ws/rules-socket.ts';

test('WebSocket /ws/rules requires a valid JWT and pushes rules.updated events live', async (t) => {
  const keyDir = await mkdtemp(join(tmpdir(), 'kokom-rules-ws-'));
  t.after(() => rm(keyDir, { recursive: true, force: true }));

  const repo = createInMemoryIdentityRepository(true);
  const cache = createNoopCache();
  const keyManager = await createSigningKeyManager(keyDir, { accessTokenTtl: '15m' });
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

  const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

  // 1. Reject unauthenticated socket handshake.
  const rejected = createSocketClient(baseUrl, {
    path: '/ws/rules',
    transports: ['websocket'],
    reconnection: false,
  });
  t.after(() => rejected.close());
  const connectError = await new Promise((resolve) => {
    rejected.once('connect_error', resolve);
  });
  assert.match(connectError.message, /UNAUTHORIZED/);

  // 2. Authenticate with real RS256 accessToken and receive rules.updated on admin PUT.
  const { accessToken } = await auth.login({
    email: 'admin@kokom.test',
    password: 'admin-secret-123',
  });
  const client = createSocketClient(baseUrl, {
    path: '/ws/rules',
    transports: ['websocket'],
    auth: { accessToken },
    reconnection: false,
  });
  t.after(() => client.close());
  await once(client, 'connect');

  const eventPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for rules.updated')), 3000);
    client.once('rules.updated', (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

  const putResponse = await fetch(`${baseUrl}/api/admin/rules`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      key: 'feature.calls',
      value: false,
      scope: 'GLOBAL',
      scopeValue: '',
    }),
  });
  assert.equal(putResponse.status, 200);

  const received = await eventPromise;
  assert.equal(received.key, 'feature.calls');
  assert.equal(received.scope, 'GLOBAL');
  assert.ok(received.updatedAt);
});
