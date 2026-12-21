import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/app.ts';
import { expenseApi } from '../../src/http/expense-api.ts';
import { createAccess } from '../../src/integrations/access.ts';
import { startFakes, fixtures } from '../../scripts/fakes.ts';

test('authenticated HTTP, gRPC and PostgreSQL complete the expense lifecycle', async () => {
  const db = new PrismaClient();
  const fakes = await startFakes({ group: 0, identity: 0, jwks: 0 });
  const integration = createAccess(fakes.env);
  const server = createApp(undefined, expenseApi(db, integration.access)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const aliceToken = await fakes.token();
  const bobToken = await fakes.token(fixtures.bob);
  const tag = randomUUID();
  let expenseId;
  async function request(path, method = 'GET', body, token = aliceToken, headers = {}) {
    return fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  const groupPath = '/api/groups/' + fixtures.group;
  const expense = {
    description: tag,
    paidBy: fixtures.alice,
    splitMode: 'EQUAL',
    totalCents: 10000,
    participantIds: [fixtures.alice, fixtures.bob],
  };
  try {
    const denied = await request(groupPath + '/expenses', 'POST', expense, 'invalid');
    assert.equal(denied.status, 401);
    const invalid = await request(groupPath + '/expenses', 'POST', { ...expense, totalCents: -1 });
    assert.equal(invalid.status, 400);
    const created = await request(groupPath + '/expenses', 'POST', expense);
    assert.equal(created.status, 201, await created.clone().text());
    const saved = await created.json();
    expenseId = saved.id;
    assert.deepEqual(
      saved.splits.map((s) => s.shareCents),
      [5000, 5000],
    );
    assert.equal((await request('/api/expenses/' + expenseId)).status, 200);
    const page = await (await request(groupPath + '/expenses?limit=1')).json();
    assert.equal(page.items.length, 1);
    assert.equal((await request(groupPath + '/expenses?limit=0')).status, 400);
    const changed = await request('/api/expenses/' + expenseId, 'PATCH', {
      ...expense,
      totalCents: 12000,
    });
    assert.equal(changed.status, 200);
    const detail = await (await request('/api/expenses/' + expenseId)).json();
    assert.equal(detail.revisions.length, 1);
    assert.equal(detail.revisions[0].snapshot.totalCents, 10000);
    const balances = await (await request(groupPath + '/balances')).json();
    assert.ok(
      balances.items.some((row) => row.userId === fixtures.bob && row.balanceCents === -6000),
    );
    const simplified = await (await request(groupPath + '/balances/simplified')).json();
    assert.equal(simplified.items[0].amountCents, 6000);
    const payment = { fromUser: fixtures.bob, toUser: fixtures.alice, amountCents: 6000 };
    const headers = { 'Idempotency-Key': tag };
    const payments = await Promise.all(
      [0, 1].map(() => request(groupPath + '/settlements', 'POST', payment, bobToken, headers)),
    );
    assert.deepEqual(payments.map((row) => row.status).sort(), [200, 201]);
    const conflict = await request(
      groupPath + '/settlements',
      'POST',
      { ...payment, amountCents: 1 },
      bobToken,
      headers,
    );
    assert.equal(conflict.status, 409);
    const cleared = await (await request(groupPath + '/balances')).json();
    assert.ok(cleared.items.every((row) => row.balanceCents === 0));
    const settlements = await (await request(groupPath + '/settlements')).json();
    assert.equal(settlements.items.length, 1);
    assert.equal('fingerprint' in settlements.items[0], false);
    assert.equal((await request('/api/expenses/' + expenseId, 'DELETE')).status, 204);
    assert.equal((await request('/api/expenses/' + expenseId)).status, 404);
    assert.equal(await db.expenseRevision.count({ where: { expenseId } }), 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    // Finish request-triggered notification work before disconnecting.
    integration.close();
    await fakes.close();
    if (expenseId) {
      await db.expenseRevision.deleteMany({ where: { expenseId } });
      await db.expenseSplit.deleteMany({ where: { expenseId } });
      await db.expense.delete({ where: { id: expenseId } });
    }
    await db.settlement.deleteMany({ where: { idempotencyKey: tag } });
    await db.notificationOutbox.deleteMany({ where: { groupId: fixtures.group } });
    await db.$disconnect();
  }
});
