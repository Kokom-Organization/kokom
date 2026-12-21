import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createApp } from '../src/app.ts';
import { HttpError } from '../src/http/errors.ts';

async function serve(context, dependencies) {
  const server = createApp(dependencies).listen(0, '127.0.0.1');
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return (body) =>
    fetch(`http://127.0.0.1:${server.address().port}/api/groups/test-group/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
}
const valid = {
  paidBy: 'alice',
  description: 'Dinner',
  splitMode: 'EQUAL',
  totalCents: 100,
  participantIds: ['alice', 'bob'],
};

test('requires configured dependencies', async (context) => {
  const post = await serve(context);
  assert.equal((await post(valid)).status, 503);
});

test('authenticates and authorizes before saving, then serializes cents', async (context) => {
  const steps = [];
  const post = await serve(context, {
    authenticate: async () => {
      steps.push('auth');
      return 'alice';
    },
    authorize: async (input) => {
      steps.push('authorize');
      assert.equal(input.groupId, 'test-group');
      assert.deepEqual(input.participantIds, ['alice', 'bob']);
    },
    save: async (input) => {
      steps.push('save');
      return { id: 'expense-id', totalCents: BigInt(input.split.totalCents) };
    },
  });
  const response = await post(valid);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).totalCents, 100);
  assert.deepEqual(steps, ['auth', 'authorize', 'save']);
});

test('invalid bodies never reach persistence', async (context) => {
  const post = await serve(context, {
    authenticate: async () => 'alice',
    authorize: async () => assert.fail('Must not authorize invalid data'),
    save: async () => assert.fail('Must not save invalid data'),
  });
  for (const body of [null, {}, { ...valid, totalCents: -1 }]) {
    const response = await post(body);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'VALIDATION_FAILED');
  }
});

test('denied authorization never reaches persistence', async (context) => {
  const post = await serve(context, {
    authenticate: async () => 'alice',
    authorize: async () => {
      throw new HttpError(403, 'FORBIDDEN', 'Not a member');
    },
    save: async () => assert.fail('Must not save unauthorized data'),
  });
  assert.equal((await post(valid)).status, 403);
});
