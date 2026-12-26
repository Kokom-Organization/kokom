import assert from 'node:assert/strict';
import test from 'node:test';
import { createGroupService } from '../src/services/group.service.ts';

test('member names come from Identity only after authorization and expose no private profile fields', async () => {
  const requests = [];
  let allowed = true;
  const service = createGroupService({
    groupRepo: {
      async findGroupById() {
        return { id: 'group' };
      },
      async findMembership() {
        return allowed ? {} : null;
      },
      async listMembers() {
        return [
          { id: 'm1', userId: 'alice', groupId: 'group', role: 'OWNER' },
          { id: 'm2', userId: 'bob', groupId: 'group', role: 'MEMBER' },
        ];
      },
    },
    rules: {},
    identityClient: {
      async getUsers(ids, meta) {
        requests.push({ ids, meta });
        return [
          {
            id: 'alice',
            name: 'Alice Smith',
            email: 'private@example.test',
            dateOfBirth: '1995-01-01',
          },
          { id: 'bob', name: 'Bob Jones' },
        ];
      },
    },
  });
  const page = await service.listMembers({ id: 'alice' }, 'group', { limit: 1 }, 'Bearer alice');
  assert.deepEqual(requests[0], { ids: ['alice'], meta: { authorization: 'Bearer alice' } });
  assert.equal(page.items[0].name, 'Alice Smith');
  assert.equal(page.items[0].email, undefined);
  assert.equal(page.items[0].dateOfBirth, undefined);
  assert.equal(page.nextCursor, 'm1');
  allowed = false;
  await assert.rejects(
    service.listMembers({ id: 'outsider' }, 'group', { limit: 10 }, 'Bearer outsider'),
    (error) => error.code === 'FORBIDDEN',
  );
  assert.equal(requests.length, 1);
});
