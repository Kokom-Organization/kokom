import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createNoopCache, createValkeyCache, locationThrottleKey } from '../src/cache/valkey.ts';
import { createInMemoryLocationRepository } from '../src/repositories/in-memory.repo.ts';
import { createLocationService } from '../src/services/location.service.ts';

const GROUP_ID = '10000000-0000-4000-8000-000000000001';
const ALICE_ID = '00000000-0000-4000-8000-000000000001';
const BOB_ID = '00000000-0000-4000-8000-000000000002';

function createSharedAtomicThrottleStore(nowFn) {
  const expiries = new Map();
  return {
    ...createNoopCache(),
    async acquireThrottle(key, ttlMs) {
      const now = nowFn();
      const expiresAt = expiries.get(key) ?? 0;
      if (expiresAt > now) return false;
      expiries.set(key, now + ttlMs);
      return true;
    },
    async del(key) {
      expiries.delete(key);
    },
  };
}

test('M1-LOC-03 distributed SET PX NX throttle works consistently across 2 location instances', async () => {
  let nowMs = Date.UTC(2026, 11, 26, 9, 0, 0);
  const sharedRepo = createInMemoryLocationRepository();
  const sharedCache = createSharedAtomicThrottleStore(() => nowMs);
  const groupClient = {
    async isMember() {
      return { isMember: true, role: 'MEMBER' };
    },
    close() {},
  };

  const replicaA = createLocationService(sharedRepo, sharedCache, groupClient, {
    throttleMs: 1000,
    nowFn: () => nowMs,
  });
  const replicaB = createLocationService(sharedRepo, sharedCache, groupClient, {
    throttleMs: 1000,
    nowFn: () => nowMs,
  });

  await replicaA.startSharing({ groupId: GROUP_ID, userId: ALICE_ID, durationMinutes: 10 });
  await replicaA.startSharing({ groupId: GROUP_ID, userId: BOB_ID, durationMinutes: 10 });

  // Alice writes on replica A -> accepted.
  await replicaA.updatePosition({ groupId: GROUP_ID, userId: ALICE_ID, lat: 15.55, lng: 73.75 });

  // 200ms later, Alice writes on replica B -> throttled (429 RATE_LIMITED).
  nowMs += 200;
  await assert.rejects(
    replicaB.updatePosition({ groupId: GROUP_ID, userId: ALICE_ID, lat: 15.56, lng: 73.76 }),
    (err) => err.code === 'RATE_LIMITED' && err.status === 429,
  );

  // Bob is unaffected on replica B (throttle is scoped per group + user).
  await replicaB.updatePosition({ groupId: GROUP_ID, userId: BOB_ID, lat: 15.57, lng: 73.77 });

  // After the 1000ms PX window expires, Alice can write again on replica B.
  nowMs += 850;
  await replicaB.updatePosition({ groupId: GROUP_ID, userId: ALICE_ID, lat: 15.58, lng: 73.78 });
});

test('M1-LOC-03 releases Valkey throttle key if position write fails (expired share)', async () => {
  let nowMs = Date.UTC(2026, 11, 26, 9, 0, 0);
  const sharedRepo = createInMemoryLocationRepository();
  const deletedKeys = [];
  const sharedCache = {
    ...createSharedAtomicThrottleStore(() => nowMs),
    async del(key) {
      deletedKeys.push(key);
    },
  };
  const groupClient = {
    async isMember() {
      return { isMember: true, role: 'MEMBER' };
    },
    close() {},
  };

  const service = createLocationService(sharedRepo, sharedCache, groupClient, {
    throttleMs: 1000,
    nowFn: () => nowMs,
  });

  await service.startSharing({ groupId: GROUP_ID, userId: ALICE_ID, durationMinutes: 1 });
  // Simulate share expiring between findActiveShare and updateSharePosition.
  const origUpdate = sharedRepo.updateSharePosition.bind(sharedRepo);
  sharedRepo.updateSharePosition = async () => null;
  await assert.rejects(
    service.updatePosition({ groupId: GROUP_ID, userId: ALICE_ID, lat: 15.55, lng: 73.75 }),
    (err) => err.code === 'RULE_VIOLATION',
  );
  sharedRepo.updateSharePosition = origUpdate;
  assert.deepEqual(deletedKeys, [locationThrottleKey(GROUP_ID, ALICE_ID)]);
});

test(
  'M1-LOC-03 real Valkey SET PX NX blocks concurrent updates across two clients',
  { skip: !process.env.VALKEY_TEST_URL },
  async (t) => {
    const url = process.env.VALKEY_TEST_URL;
    const cacheA = createValkeyCache(url);
    const cacheB = createValkeyCache(url);
    t.after(async () => {
      await cacheA.close();
      await cacheB.close();
    });

    const key = locationThrottleKey(`g-${randomUUID()}`, `u-${randomUUID()}`);
    t.after(() => cacheA.del(key));

    assert.equal(await cacheA.acquireThrottle(key, 1000), true);
    assert.equal(await cacheB.acquireThrottle(key, 1000), false);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(await cacheB.acquireThrottle(key, 1000), true);
  },
);
