import assert from 'node:assert/strict';
import test from 'node:test';
import { createFakeGroupApi } from '../src/features/groups/api.ts';
import { DUMMY_GROUP_IDS, DUMMY_USER_IDS } from '../src/features/groups/dummy-data.ts';
import { createFakeExpenseApi } from '../src/features/expenses/fake-api.ts';
import { createFakeCallApi } from '../src/features/calls/fake-api.ts';

test('demo expenses preserve splits, revisions, settlement retries and balances', async () => {
  const groups = createFakeGroupApi(),
    api = createFakeExpenseApi(groups);
  const groupId = DUMMY_GROUP_IDS.goaTrip,
    paidBy = DUMMY_USER_IDS.alice;
  const ids = [paidBy, DUMMY_USER_IDS.bob];
  for (const split of [
    { splitMode: 'EQUAL', participantIds: ids },
    { splitMode: 'AMOUNT', shares: ids.map((userId) => ({ userId, shareCents: 50 })) },
    { splitMode: 'PERCENTAGE', participants: ids.map((userId) => ({ userId, percentage: 50 })) },
  ]) {
    const input = { ...split, paidBy, description: 'Dinner', totalCents: 100 };
    const expense = await api.create(groupId, input);
    assert.equal(
      expense.splits.reduce((n, s) => n + s.shareCents, 0),
      100,
    );
    await api.update(expense.id, { ...input, description: 'Updated' });
    assert.equal((await api.get(expense.id)).revisions[0].snapshot.description, 'Dinner');
    await api.remove(expense.id);
  }
  await api.create(groupId, {
    splitMode: 'EQUAL',
    participantIds: ids,
    paidBy,
    description: 'Shared meal',
    totalCents: 100,
  });
  groups.setCurrentUser(DUMMY_USER_IDS.bob);
  const payment = { toUser: paidBy, amountCents: 50 };
  const first = await api.settle(groupId, payment, 'retry');
  assert.equal((await api.settle(groupId, payment, 'retry')).id, first.id);
  assert.equal((await api.settlements(groupId)).items.length, 1);
  assert.ok((await api.balances(groupId)).items.every((b) => b.balanceCents === 0));
});
test('demo calls reuse the original mode, expose history, and end without capturing media', async () => {
  const api = createFakeCallApi(createFakeGroupApi());
  const first = await api.start(DUMMY_GROUP_IDS.goaTrip, false);
  const second = await api.start(DUMMY_GROUP_IDS.goaTrip, true);
  assert.equal(first.callId, second.callId);
  assert.equal(second.videoEnabled, false);
  assert.equal(api.preview, true);
  await assert.rejects(api.token(first.callId), /real API mode/);
  await api.end(first.callId);
  assert.equal((await api.history(DUMMY_GROUP_IDS.goaTrip)).items[0].status, 'ENDED');
});
