import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePreferences, updatePreference } from '../src/workspace/preferences.ts';
import { createFakeGroupApi } from '../src/features/groups/api.ts';
import { createFakeChatApi, createHttpChatApi, messageId } from '../src/features/chat/api.tsx';
import { DUMMY_GROUP_IDS, DUMMY_USER_IDS } from '../src/features/groups/dummy-data.ts';

test('chat pin and local deletion survive parsing without retaining invalid timestamps', () => {
  assert.deepEqual(
    parsePreferences(
      JSON.stringify({
        one: { pinned: true, deletedAt: '2027-01-01T10:00:00.000Z' },
        two: { pinned: 'yes', deletedAt: 'invalid' },
      }),
    ),
    {
      one: {
        favourite: false,
        archived: false,
        pinned: true,
        deletedAt: '2027-01-01T10:00:00.000Z',
      },
      two: { favourite: false, archived: false },
    },
  );
});

test('preferences recover from corrupt browser storage and discard unexpected fields', () => {
  for (const raw of ['invalid', 'null', '[]', 'true', '42'])
    assert.deepEqual(parsePreferences(raw), {});
  assert.deepEqual(
    parsePreferences(
      JSON.stringify({
        one: {
          favourite: true,
          archived: false,
          seenAt: '2027-01-01T10:00:00.000Z',
          injected: 'ignored',
        },
        two: null,
        three: [],
        four: { favourite: 'yes', seenAt: 'bad-date' },
      }),
    ),
    {
      one: { favourite: true, archived: false, seenAt: '2027-01-01T10:00:00.000Z' },
      four: { favourite: false, archived: false },
    },
  );
});
test('a delayed message history cannot undo a newer read position or other preferences', () => {
  const old = {
    one: { favourite: true, seenAt: '2027-01-01T10:00:00.000Z' },
    two: { archived: true },
  };
  const updated = updatePreference(old, 'one', {
    seenAt: '2027-01-01T09:00:00.000Z',
    archived: true,
  });
  assert.equal(updated.one.seenAt, old.one.seenAt);
  assert.equal(updated.one.favourite, true);
  assert.equal(updated.one.archived, true);
  assert.equal(updated.two.archived, true);
  assert.equal(old.one.archived, undefined);
});
test('batched previews send the current bearer token and preserve the group selection', async () => {
  const calls = [];
  const api = createHttpChatApi({
    baseUrl: 'https://gateway.test',
    getAccessToken: () => 'alice',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return Response.json({ items: [] });
    },
  });
  await api.previews(['one', 'two']);
  assert.equal(calls[0].url, 'https://gateway.test/api/groups/chat/previews');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer alice');
  assert.deepEqual(JSON.parse(calls[0].init.body), { groupIds: ['one', 'two'] });
});
test('preview batches omit inaccessible groups and reflect messages after an account switch', async () => {
  const groups = createFakeGroupApi();
  const chat = createFakeChatApi(groups);
  const id = DUMMY_GROUP_IDS.goaTrip;
  await chat.send(id, { clientMessageId: messageId(), text: 'A shared plan' });
  groups.setCurrentUser(DUMMY_USER_IDS.bob);
  const previews = await chat.previews([id, 'unknown-group']);
  assert.equal(previews.items.length, 1);
  assert.equal(previews.items[0].message.text, 'A shared plan');
  groups.setCurrentUser(DUMMY_USER_IDS.young);
  assert.deepEqual((await chat.previews([id])).items, []);
});
