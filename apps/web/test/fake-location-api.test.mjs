import assert from 'node:assert/strict';
import test from 'node:test';
import { DUMMY_GROUP_IDS, DUMMY_USERS, DUMMY_USER_IDS } from '../src/features/groups/dummy-data.ts';
import { createFakeLocationApi } from '../src/features/location/api.ts';
import { LocationApiError } from '../src/features/location/types.ts';

function makeApi(initialUserId = DUMMY_USER_IDS.alice, throttleMs = 0) {
  let userId = initialUserId;
  const api = createFakeLocationApi({
    getCurrentUser: () => DUMMY_USERS.find((user) => user.id === userId),
    throttleMs,
  });
  return {
    api,
    setUser(id) {
      userId = id;
    },
  };
}

test('share lifecycle: start, validate coords, update, list, stop clears position', async () => {
  const { api } = makeApi(DUMMY_USER_IDS.alice);
  const groupId = DUMMY_GROUP_IDS.goaTrip;

  // Initially fake members (Bob & Charlie) are sharing.
  const initial = await api.listPositions(groupId);
  assert.ok(initial.items.some((pos) => pos.userId === DUMMY_USER_IDS.bob));
  assert.ok(initial.items.some((pos) => pos.userId === DUMMY_USER_IDS.charlie));

  // Cannot send position before starting share.
  await assert.rejects(
    api.updatePosition(groupId, { lat: 15.55, lng: 73.75 }),
    (err) => err instanceof LocationApiError && err.code === 'RULE_VIOLATION',
  );

  // Start sharing and reject out-of-range coordinates.
  const windowInfo = await api.startSharing(groupId, 30);
  assert.ok(new Date(windowInfo.expiresAt).getTime() > Date.now());
  await assert.rejects(
    api.updatePosition(groupId, { lat: 95, lng: 73.75 }),
    (err) => err instanceof LocationApiError && err.code === 'VALIDATION_FAILED',
  );

  await api.updatePosition(groupId, { lat: 15.5512, lng: 73.7544 });
  const withAlice = await api.listPositions(groupId);
  assert.ok(withAlice.items.some((pos) => pos.userId === DUMMY_USER_IDS.alice));
  const alice = withAlice.items.find((pos) => pos.userId === DUMMY_USER_IDS.alice);
  assert.equal(alice.startedAt, windowInfo.startedAt);
  assert.equal(alice.expiresAt, windowInfo.expiresAt);

  // Stopping removes Alice immediately.
  await api.stopSharing(groupId);
  const afterStop = await api.listPositions(groupId);
  assert.equal(
    afterStop.items.some((pos) => pos.userId === DUMMY_USER_IDS.alice),
    false,
  );
});

test('throttle, feature.location flag, and pin create/delete permissions', async () => {
  const { api, setUser } = makeApi(DUMMY_USER_IDS.bob, 1000);
  const groupId = DUMMY_GROUP_IDS.goaTrip;

  await api.startSharing(groupId, 15);
  await api.updatePosition(groupId, { lat: 15.55, lng: 73.75 });
  await assert.rejects(
    api.updatePosition(groupId, { lat: 15.56, lng: 73.76 }),
    (err) => err instanceof LocationApiError && err.code === 'RATE_LIMITED',
  );

  // Feature flag blocks new shares and updates.
  api.setFeatureLocation(false);
  await assert.rejects(
    api.startSharing(groupId, 15),
    (err) => err instanceof LocationApiError && err.code === 'FEATURE_DISABLED',
  );

  // Pins: create valid pin, reject expired pin, enforce creator/owner delete check.
  await assert.rejects(
    api.createPin(groupId, {
      lat: 15.55,
      lng: 73.75,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    }),
    (err) => err instanceof LocationApiError && err.code === 'VALIDATION_FAILED',
  );

  const pin = await api.createPin(groupId, {
    lat: 15.552,
    lng: 73.758,
    note: 'Taxi stand',
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  });
  assert.equal(pin.note, 'Taxi stand');

  // Charlie cannot delete Bob's pin.
  setUser(DUMMY_USER_IDS.charlie);
  await assert.rejects(
    api.deletePin(pin.id),
    (err) => err instanceof LocationApiError && err.code === 'FORBIDDEN',
  );

  // Bob can delete his own pin.
  setUser(DUMMY_USER_IDS.bob);
  await api.deletePin(pin.id);
  const remaining = await api.listPins(groupId);
  assert.equal(
    remaining.items.some((entry) => entry.id === pin.id),
    false,
  );
});
