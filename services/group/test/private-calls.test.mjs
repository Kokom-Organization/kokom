import assert from 'node:assert/strict';
import test from 'node:test';
import { createGroupService } from '../src/services/group.service.ts';
import { createNotificationService } from '../src/services/notification.service.ts';
import { allowedPushEndpoint } from '../src/services/push.service.ts';

test('private-call membership and ringing are restricted to the two conversation participants', async () => {
  const directMembers = async (id) => (id === 'private-room' ? ['alice', 'bob'] : []);
  const groupRepo = { findGroupById: async () => null };
  const groups = createGroupService({ groupRepo, directMembers, rules: { get: async () => true } });
  assert.deepEqual(await groups.isMember('private-room', 'alice'), {
    isMember: true,
    role: 'MEMBER',
  });
  assert.deepEqual(await groups.isMember('private-room', 'outsider'), {
    isMember: false,
    role: '',
  });
  assert.equal((await groups.listGroupMembersForRpc('private-room', 'bob')).members.length, 2);
  await assert.rejects(groups.listGroupMembersForRpc('private-room', 'outsider'));
  let saved = [],
    pushed = [];
  const notifications = createNotificationService({
    groupRepo,
    directMembers,
    notificationRepo: {
      async createMany(rows) {
        saved = rows;
        return rows.length;
      },
    },
    identityClient: { getUsers: async () => [] },
    mailer: {},
    push: async (users, url) => {
      pushed = [users, url];
    },
  });
  assert.deepEqual(
    await notifications.notifyMembers({
      groupId: 'private-room',
      title: 'Incoming call',
      body: 'A call is ringing',
      actor: { id: 'alice', role: 'USER' },
      authorization: 'test',
    }),
    { notified: 1 },
  );
  assert.equal(saved[0].userId, 'bob');
  assert.equal(saved[0].groupId, null);
  assert.equal(JSON.parse(saved[0].body).roomId, 'private-room');
  assert.deepEqual(pushed, [['bob'], '/secure/private-room']);
  await assert.rejects(
    notifications.notifyMembers({
      groupId: 'private-room',
      title: 'Incoming call',
      body: 'No',
      actor: { id: 'outsider', role: 'ADMIN' },
      authorization: 'test',
    }),
  );
});
test('push delivery accepts supported provider endpoints and rejects internal or ambiguous URLs', () => {
  for (const endpoint of [
    'https://fcm.googleapis.com/fcm/send/id',
    'https://updates.push.services.mozilla.com/wpush/v2/id',
    'https://web.push.apple.com/id',
  ])
    assert.equal(allowedPushEndpoint(endpoint), true);
  for (const endpoint of [
    'http://fcm.googleapis.com/id',
    'https://127.0.0.1/id',
    'https://169.254.169.254/latest/meta-data',
    'https://fcm.googleapis.com.attacker.test/id',
    'https://user:pass@fcm.googleapis.com/id',
    'https://fcm.googleapis.com:8080/id',
    'invalid',
  ])
    assert.equal(allowedPushEndpoint(endpoint), false);
});
