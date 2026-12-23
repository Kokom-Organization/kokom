import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as grpc from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { createRulesClient, effectiveRulesCacheKey, RulesError } from '../src/index.ts';

function runMiddleware(middleware, req) {
  return new Promise((resolve) => {
    middleware(req, { locals: {} }, (err) => resolve(err));
  });
}

function createMemoryCache() {
  const map = new Map();
  return {
    map,
    async get(key) {
      return map.get(key) ?? null;
    },
    async set(key, value) {
      map.set(key, value);
    },
    async del(key) {
      map.delete(key);
    },
    async delByPrefix(prefix) {
      for (const key of map.keys()) {
        if (key.startsWith(prefix)) map.delete(key);
      }
    },
  };
}

test('caches rules per scope, invalidates on update, and fails closed on errors', async (t) => {
  let calls = 0;
  let remoteValues = {
    'feature.location': 'true',
    'group.maxSize': '20',
    'feature.calls': 'false',
  };
  const cache = createMemoryCache();
  const client = createRulesClient({
    cacheStore: cache,
    fetchEffectiveRules: async () => {
      calls++;
      return remoteValues;
    },
  });
  t.after(() => client.close());

  const user = { id: 'u-1', region: 'IN', organization: 'acme' };
  assert.equal(await client.get(user, 'group.maxSize'), 20);
  assert.equal(await client.get(user, 'feature.location'), true);
  assert.equal(calls, 1);
  assert.ok(cache.map.has(effectiveRulesCacheKey('IN', 'acme')));

  // Simulate rules.updated invalidation.
  remoteValues = { ...remoteValues, 'group.maxSize': '35' };
  await client.invalidate();
  assert.equal(await client.get(user, 'group.maxSize'), 35);
  assert.equal(calls, 2);

  // Missing or invalid rule fails closed with INTERNAL (no placeholder fallback).
  await assert.rejects(
    client.get(user, 'feature.expenses'),
    (err) => err instanceof RulesError && err.code === 'INTERNAL' && err.status === 500,
  );
  remoteValues = { 'group.maxSize': '"not-a-number"' };
  await client.invalidate();
  await assert.rejects(
    client.get(user, 'group.maxSize'),
    (err) => err instanceof RulesError && err.code === 'INTERNAL',
  );

  // requireFeature checks auth, disabled flag, and enabled flag.
  remoteValues = { 'feature.calls': 'false', 'feature.location': 'true' };
  await client.invalidate();
  const reqBase = { get: () => undefined };
  const unauth = await runMiddleware(client.requireFeature('feature.calls'), reqBase);
  assert.equal(unauth.code, 'UNAUTHORIZED');
  assert.equal(unauth.status, 401);

  const disabled = await runMiddleware(client.requireFeature('feature.calls'), {
    ...reqBase,
    user,
  });
  assert.equal(disabled.code, 'FEATURE_DISABLED');
  assert.equal(disabled.status, 403);

  const enabled = await runMiddleware(client.requireFeature('feature.location'), {
    ...reqBase,
    user,
  });
  assert.equal(enabled, undefined);
});

test('fetches effective rules over gRPC and forwards authorization metadata', async (t) => {
  const protoPath = fileURLToPath(
    new URL('../../../proto/identity/v1/identity.proto', import.meta.url),
  );
  const definition = grpc.loadPackageDefinition(
    loadSync(protoPath, { keepCase: false, defaults: true, arrays: true }),
  );
  let seenAuth = '';
  const server = new grpc.Server();
  server.addService(definition.kokom.identity.v1.IdentityService.service, {
    getEffectiveRules(call, callback) {
      seenAuth = call.metadata.get('authorization')[0] ?? '';
      callback(null, { values: { 'feature.expenses': 'true', 'group.maxSize': '25' } });
    },
  });
  const port = await new Promise((resolve, reject) => {
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (err, bound) => {
      if (err) reject(err);
      else resolve(bound);
    });
  });
  t.after(() => server.forceShutdown());

  const client = createRulesClient({ identityGrpcAddr: `127.0.0.1:${port}` });
  t.after(() => client.close());

  const value = await client.get(
    { id: 'alice', region: 'IN', organization: 'test' },
    'feature.expenses',
    'Bearer test-token',
  );
  assert.equal(value, true);
  assert.equal(seenAuth, 'Bearer test-token');
});
