import assert from 'node:assert/strict';
import test from 'node:test';
import { createNoopCache } from '../src/cache/valkey.ts';
import { createInMemoryLocationRepository } from '../src/repositories/in-memory.repo.ts';
import { createLocationService } from '../src/services/location.service.ts';

const GROUP_ID = '10000000-0000-4000-8000-000000000001';
const ALICE_ID = '00000000-0000-4000-8000-000000000001';

test('M1-TST-01 location shares and pins expire cleanly and reject stale updates', async () => {
  let nowMs = Date.UTC(2026, 11, 23, 12, 0, 0);
  const repo = createInMemoryLocationRepository();
  const cache = createNoopCache();
  const groupClient = {
    async isMember() {
      return { isMember: true, role: 'OWNER' };
    },
    close() {},
  };
  const service = createLocationService(repo, cache, groupClient, {
    throttleMs: 0,
    nowFn: () => nowMs,
  });

  // Start 10-minute share, send position, create 5-minute and 20-minute pins.
  const window = await service.startSharing({
    groupId: GROUP_ID,
    userId: ALICE_ID,
    durationMinutes: 10,
  });
  await service.updatePosition({ groupId: GROUP_ID, userId: ALICE_ID, lat: 15.55, lng: 73.75 });
  const position = (await service.listPositions({ groupId: GROUP_ID, userId: ALICE_ID, limit: 20 }))
    .items[0];
  assert.equal(position.startedAt, window.startedAt);
  assert.equal(position.expiresAt, window.expiresAt);
  await service.createPin({
    groupId: GROUP_ID,
    userId: ALICE_ID,
    lat: 15.551,
    lng: 73.751,
    note: 'Short pin',
    expiresAt: new Date(nowMs + 5 * 60_000).toISOString(),
  });
  await service.createPin({
    groupId: GROUP_ID,
    userId: ALICE_ID,
    lat: 15.552,
    lng: 73.752,
    note: 'Long pin',
    expiresAt: new Date(nowMs + 20 * 60_000).toISOString(),
  });

  // t + 4m: share and both pins visible.
  nowMs += 4 * 60_000;
  assert.equal(
    (await service.listPositions({ groupId: GROUP_ID, userId: ALICE_ID, limit: 20 })).items.length,
    1,
  );
  assert.equal(
    (await service.listPins({ groupId: GROUP_ID, userId: ALICE_ID, limit: 20 })).items.length,
    2,
  );

  // t + 6m: short pin expired and cleaned; share still active.
  nowMs += 2 * 60_000;
  assert.equal(
    (await service.listPins({ groupId: GROUP_ID, userId: ALICE_ID, limit: 20 })).items.length,
    1,
  );
  assert.deepEqual(await service.cleanupExpired(), { clearedShares: 0, deletedPins: 1 });

  // t + 11m: share expired -> hidden immediately, updates rejected, cleanup clears coords.
  nowMs += 5 * 60_000;
  assert.equal(
    (await service.listPositions({ groupId: GROUP_ID, userId: ALICE_ID, limit: 20 })).items.length,
    0,
  );
  await assert.rejects(
    service.updatePosition({ groupId: GROUP_ID, userId: ALICE_ID, lat: 15.56, lng: 73.76 }),
    (err) => err.code === 'RULE_VIOLATION',
  );
  assert.deepEqual(await service.cleanupExpired(), { clearedShares: 1, deletedPins: 0 });

  // t + 21m: long pin expired and deleted.
  nowMs += 10 * 60_000;
  assert.equal(
    (await service.listPins({ groupId: GROUP_ID, userId: ALICE_ID, limit: 20 })).items.length,
    0,
  );
  assert.deepEqual(await service.cleanupExpired(), { clearedShares: 0, deletedPins: 1 });
});
