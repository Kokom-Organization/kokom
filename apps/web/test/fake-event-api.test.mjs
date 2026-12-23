import assert from 'node:assert/strict';
import test from 'node:test';
import { createFakeEventApi } from '../src/features/events/api.ts';
import { DUMMY_EVENT_IDS } from '../src/features/events/dummy-data.ts';
import { EventApiError } from '../src/features/events/types.ts';
import { DUMMY_GROUP_IDS, DUMMY_USERS, DUMMY_USER_IDS } from '../src/features/groups/dummy-data.ts';

function makeApi(initialUserId = DUMMY_USER_IDS.alice) {
  let userId = initialUserId;
  const api = createFakeEventApi({
    getCurrentUser: () => DUMMY_USERS.find((u) => u.id === userId),
  });
  return {
    api,
    setUser(id) {
      userId = id;
    },
  };
}

test('event lifecycle: create, list, edit (creator only), RSVP, call, cancel', async () => {
  const { api, setUser } = makeApi(DUMMY_USER_IDS.alice);

  const created = await api.createEvent(DUMMY_GROUP_IDS.goaTrip, {
    title: 'Kayaking',
    place: 'Palolem Beach',
    description: 'Bring sunscreen',
    startsAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  assert.equal(created.title, 'Kayaking');
  assert.equal(created.createdBy, DUMMY_USER_IDS.alice);

  const listed = await api.listGroupEvents(DUMMY_GROUP_IDS.goaTrip);
  assert.ok(listed.items.some((e) => e.id === created.id));

  // Non-creator cannot edit or cancel.
  setUser(DUMMY_USER_IDS.bob);
  await assert.rejects(
    api.updateEvent(created.id, { title: 'Hijacked' }),
    (err) => err instanceof EventApiError && err.code === 'FORBIDDEN',
  );
  await assert.rejects(
    api.cancelEvent(created.id),
    (err) => err instanceof EventApiError && err.code === 'FORBIDDEN',
  );

  // Bob can RSVP MAYBE then change to YES; summary counts update.
  await api.putRsvp(created.id, 'MAYBE');
  await api.putRsvp(created.id, 'YES');
  const summary = await api.listRsvps(created.id, { status: 'YES' });
  assert.equal(summary.counts.YES, 2);
  assert.equal(summary.items.length, 2);

  // Call the group returns callId + roomName.
  const call = await api.startEventCall(created.id, true);
  assert.ok(call.callId);
  assert.ok(call.roomName.startsWith('kokom-event-'));

  // Creator edits and cancels; canceled event blocks further edits, RSVPs, and calls.
  setUser(DUMMY_USER_IDS.alice);
  const updated = await api.updateEvent(created.id, { title: 'Sunrise Kayaking' });
  assert.equal(updated.title, 'Sunrise Kayaking');

  const canceled = await api.cancelEvent(created.id);
  assert.ok(canceled.canceledAt);

  await assert.rejects(
    api.putRsvp(created.id, 'NO'),
    (err) => err instanceof EventApiError && err.code === 'RULE_VIOLATION',
  );
  await assert.rejects(
    api.startEventCall(created.id, false),
    (err) => err instanceof EventApiError && err.code === 'RULE_VIOLATION',
  );
});

test('feature.events and feature.calls flags fail with FEATURE_DISABLED', async () => {
  const { api } = makeApi(DUMMY_USER_IDS.alice);

  api.setFeatureCalls(false);
  await assert.rejects(
    api.startEventCall(DUMMY_EVENT_IDS.goaDinner, true),
    (err) => err instanceof EventApiError && err.code === 'FEATURE_DISABLED',
  );

  api.setFeatureEvents(false);
  await assert.rejects(
    api.listGroupEvents(DUMMY_GROUP_IDS.goaTrip),
    (err) => err instanceof EventApiError && err.code === 'FEATURE_DISABLED',
  );
});
