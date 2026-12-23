import assert from 'node:assert/strict';
import test from 'node:test';
import { createRulesClient, RulesError } from '@kokom/rules';
import { calculateAgeYears } from '../src/services/invite.service.ts';
import { loadConfig } from '../src/config.ts';
import { CACHE_KEYS, CACHE_TTL_SECONDS, RULES_UPDATED_CHANNEL } from '../src/cache/valkey.ts';

test('calculateAgeYears computes exact age across birthday boundaries', () => {
  const ref = new Date('2026-12-21T12:00:00Z');
  assert.equal(calculateAgeYears('2013-12-21', ref), 13);
  assert.equal(calculateAgeYears('2013-12-22', ref), 12);
  assert.equal(calculateAgeYears('1926-12-21', ref), 100);
  assert.equal(calculateAgeYears('1926-12-20', ref), 100);
  assert.equal(calculateAgeYears('1925-12-21', ref), 101);
  assert.throws(() => calculateAgeYears('2020-02-30', ref), /invalid/);
  assert.throws(() => calculateAgeYears('not-a-date', ref), /invalid/);
});

test('loadConfig validates ports and enforces production TLS and no test keys', () => {
  const dev = loadConfig({
    DATABASE_URL: 'postgresql://u:p@127.0.0.1:5433/kokom?schema=group',
    AUTH_ALLOW_TEST_KEY: 'true',
  });
  assert.equal(dev.HTTP_PORT, 4003);
  assert.equal(dev.GRPC_PORT, 5003);
  assert.equal(dev.AUTH_ALLOW_TEST_KEY, true);

  assert.throws(() => loadConfig({}), /DATABASE_URL/);
  assert.throws(
    () =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://u:p@db:5432/kokom?schema=group',
        GRPC_TLS_ENABLED: 'false',
      }),
    /GRPC_TLS_ENABLED/,
  );
  assert.throws(
    () =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://u:p@db:5432/kokom?schema=group',
        GRPC_TLS_ENABLED: 'true',
        AUTH_ALLOW_TEST_KEY: 'true',
        GRPC_KEY_FILE: '/tmp/k',
        GRPC_CERT_FILE: '/tmp/c',
      }),
    /AUTH_ALLOW_TEST_KEY/,
  );
});

test('Valkey cache keys, null scope format, TTLs, and channels match M1 and section 9 contract', () => {
  assert.equal(CACHE_KEYS.identityUser('u1'), 'identity:user:u1');
  assert.equal(CACHE_KEYS.effectiveRules('IN', 'org1'), 'rules:eff:IN:org1');
  assert.equal(CACHE_KEYS.effectiveRules(null, null), 'rules:eff::');
  assert.equal(CACHE_KEYS.groupMembers('g1'), 'group:members:g1');
  assert.equal(CACHE_KEYS.jwksPublic, 'jwks:public');
  assert.equal(RULES_UPDATED_CHANNEL, 'rules.updated');

  assert.equal(CACHE_TTL_SECONDS.identityUser, 300);
  assert.equal(CACHE_TTL_SECONDS.effectiveRules, 600);
  assert.equal(CACHE_TTL_SECONDS.groupMembers, 120);
  assert.equal(CACHE_TTL_SECONDS.jwksPublic, 3600);
});

test('@kokom/rules caches decoded JSON, fails closed on missing rules, and invalidates on update', async () => {
  const user = {
    id: 'u1',
    role: 'USER',
    region: 'IN',
    organization: 'kokom',
  };
  let fetches = 0;
  let currentMax = 5;
  const cached = new Map();
  const rules = createRulesClient({
    cacheStore: {
      async get(key) {
        return cached.get(key) ?? null;
      },
      async set(key, value) {
        cached.set(key, value);
      },
      async del(key) {
        cached.delete(key);
      },
      async delByPrefix(prefix) {
        for (const key of cached.keys()) {
          if (key.startsWith(prefix)) cached.delete(key);
        }
      },
    },
    async fetchEffectiveRules() {
      fetches += 1;
      return { 'group.maxSize': String(currentMax) };
    },
  });

  // First read fetches and caches decoded JSON matching identity-service format.
  assert.equal(await rules.get(user, 'group.maxSize', 'Bearer x'), 5);
  assert.deepEqual(JSON.parse(cached.get('rules:eff:IN:kokom')), { 'group.maxSize': 5 });

  // Second read hits cache.
  assert.equal(await rules.get(user, 'group.maxSize', 'Bearer x'), 5);
  assert.equal(fetches, 1);

  // Missing rule fails closed with RulesError INTERNAL (never silent default fallback).
  await assert.rejects(
    rules.get(user, 'group.join.minAge', 'Bearer x'),
    (error) => error instanceof RulesError && error.code === 'INTERNAL',
  );

  // Invalidating (as triggered by rules.updated pub/sub) clears both L1 and Valkey cache.
  currentMax = 10;
  await rules.invalidate();
  assert.equal(await rules.get(user, 'group.maxSize', 'Bearer x'), 10);
  assert.equal(fetches, 2);

  await rules.close();
});
