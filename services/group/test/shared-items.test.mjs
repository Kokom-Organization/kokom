import assert from 'node:assert/strict';
import test from 'node:test';
import { createSharedItemResolver } from '../src/clients/shared-items.client.ts';

test('shared items use authorized canonical fields and reject another group or unavailable peers', async () => {
  let result = { id: 'expense', groupId: 'group', description: 'Dinner', totalCents: 1200 };
  const resolve = createSharedItemResolver({
    expenseUrl: 'http://expense:4005',
    eventUrl: 'http://event:4004',
    fetchImpl: async (url, init) => {
      assert.equal(init.headers.Authorization, 'Bearer member');
      assert.equal(init.redirect, 'error');
      assert.match(url, /^http:\/\/(expense:4005|event:4004)\/api\/(expenses|events)\//);
      return Response.json(result);
    },
  });
  assert.deepEqual(await resolve('EXPENSE', 'expense', 'group', 'Bearer member'), {
    id: 'expense',
    title: 'Dinner',
    totalCents: 1200,
  });
  await assert.rejects(
    resolve('EXPENSE', 'expense', 'other', 'Bearer member'),
    (error) => error.code === 'NOT_FOUND',
  );
  result = { id: 'event', groupId: 'group', title: 'Meet up', startsAt: '2027-01-01T12:00:00Z' };
  assert.equal((await resolve('EVENT', 'event', 'group', 'Bearer member')).title, 'Meet up');
  const broken = createSharedItemResolver({
    expenseUrl: 'http://expense:4005',
    eventUrl: 'http://event:4004',
    fetchImpl: async () => {
      throw new Error('Disconnected');
    },
  });
  await assert.rejects(
    broken('EVENT', 'event', 'group', 'Bearer member'),
    (error) => error.code === 'INTERNAL',
  );
});
