import assert from 'node:assert/strict';
import * as grpc from '@grpc/grpc-js';
import { service } from 'grpc-health-check';

const base = process.env.EXPENSE_HTTP_URL ?? 'http://localhost:4005';
const token = process.env.ACCESS_TOKEN;
if (!token) throw new Error('Set ACCESS_TOKEN to a valid development bearer token');
const group = '00000000-0000-4000-8000-000000000010';
const alice = '00000000-0000-4000-8000-000000000001';
const bob = '00000000-0000-4000-8000-000000000002';
async function request(path, method = 'GET', body) {
  return fetch(base + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
assert.equal((await fetch(base + '/health')).status, 200);
const HealthClient = grpc.makeGenericClientConstructor(service, 'Health');
const healthClient = new HealthClient(
  process.env.EXPENSE_GRPC_ADDR ?? 'localhost:5005',
  grpc.credentials.createInsecure(),
);
try {
  const status = await new Promise((resolve, reject) => {
    const check = healthClient.check ?? healthClient.Check;
    check.call(
      healthClient,
      { service: 'expense' },
      { deadline: Date.now() + 2000 },
      (error, result) => (error ? reject(error) : resolve(result)),
    );
  });
  assert.ok(status.status === 'SERVING' || status.status === 1);
} finally {
  healthClient.close();
}
let id;
try {
  const response = await request('/api/groups/' + group + '/expenses', 'POST', {
    paidBy: alice,
    description: 'Smoke test expense',
    totalCents: 100,
    splitMode: 'EQUAL',
    participantIds: [alice, bob],
  });
  assert.equal(response.status, 201, await response.clone().text());
  id = (await response.json()).id;
  assert.equal((await request('/api/expenses/' + id)).status, 200);
  assert.equal((await request('/api/groups/' + group + '/balances')).status, 200);
  assert.equal((await request('/api/groups/' + group + '/balances/simplified')).status, 200);
  console.log('Expense smoke test passed');
} finally {
  if (id) assert.equal((await request('/api/expenses/' + id, 'DELETE')).status, 204);
}
