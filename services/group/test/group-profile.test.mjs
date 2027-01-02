import test from 'node:test';
import assert from 'node:assert/strict';
import { createGroupService } from '../src/services/group.service.ts';
import { createTestStores } from './helpers/in-memory-repos.ts';

test('group pictures persist, can be removed, and only the owner can edit active groups', async () => {
  const stores = createTestStores();
  const service = createGroupService({
    groupRepo: stores.groupRepo,
    rules: { get: async (_user, key) => (key === 'group.minSize' ? 1 : 50) },
  });
  const alice = { id: 'alice', role: 'USER', region: null, organization: null };
  const bob = { ...alice, id: 'bob' };
  const group = await service.createGroup(alice, 'Friends');
  stores.memberships.set('bob-member', {
    id: 'bob-member',
    userId: bob.id,
    groupId: group.id,
    role: 'MEMBER',
    joinedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const picture =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRj0AAAAASUVORK5CYII=';
  await assert.rejects(service.updateProfile(bob, group.id, picture), { code: 'FORBIDDEN' });
  await service.updateProfile(alice, group.id, picture);
  assert.equal((await service.getGroup(bob, group.id)).avatarUrl, picture);
  await service.updateProfile(alice, group.id, null);
  assert.equal((await service.getGroup(alice, group.id)).avatarUrl, null);
  await stores.groupRepo.disbandGroup(group.id, new Date());
  await assert.rejects(service.updateProfile(alice, group.id, picture), { code: 'RULE_VIOLATION' });
});
