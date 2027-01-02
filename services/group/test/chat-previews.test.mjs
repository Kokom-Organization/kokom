import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatRepository } from '../src/repositories/chat.repo.ts';

test('preview SQL selection requires current membership and selects only the latest public message', async () => {
  let query;
  const repo = createChatRepository({
    async $queryRawUnsafe() {
      return [];
    },
    group: {
      async findMany(input) {
        query = input;
        return [{ id: 'one', chatMessages: [] }];
      },
    },
  });
  assert.deepEqual(await repo.previews('alice', ['one', 'two']), [
    { groupId: 'one', message: null },
  ]);
  assert.deepEqual(query.where, {
    id: { in: ['one', 'two'] },
    memberships: { some: { userId: 'alice' } },
  });
  assert.equal(query.select.chatMessages.take, 1);
  assert.equal(query.select.chatMessages.select.voiceData, undefined);
  assert.equal(query.select.chatMessages.select.fingerprint, undefined);
  assert.deepEqual(query.select.chatMessages.orderBy, [{ createdAt: 'desc' }, { id: 'desc' }]);
});
