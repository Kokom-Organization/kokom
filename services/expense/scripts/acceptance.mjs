import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const identity = process.env.IDENTITY_HTTP_URL ?? 'http://127.0.0.1:24001';
const group = process.env.GROUP_HTTP_URL ?? 'http://127.0.0.1:24003';
const expense = process.env.EXPENSE_HTTP_URL ?? 'http://127.0.0.1:24005';
const tag = randomUUID();
async function request(base, path, token, method = 'GET', body, extraHeaders = {}) {
  return fetch(base + path, {
    method,
    signal: AbortSignal.timeout(10000),
    headers: {
      // Fault checks deliberately stop peers; do not reuse a socket from an old process.
      Connection: 'close',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function json(response, status = 200) {
  const text = await response.text();
  assert.equal(response.status, status, text);
  return text ? JSON.parse(text) : undefined;
}
async function eventually(check, description = 'acceptance condition', timeoutMs = 30000) {
  const deadline = performance.now() + timeoutMs;
  let lastError;
  while (performance.now() < deadline) {
    try {
      if (await check()) return;
    } catch (error) {
      lastError = error;
    }
    await delay(1000);
  }
  throw new Error(`Timed out waiting for ${description} after ${timeoutMs}ms`, {
    cause: lastError,
  });
}
await eventually(async () => (await request(expense, '/ready')).status === 200, 'Expense startup');
const users = [];
for (const name of ['alice', 'bob', 'outsider']) {
  const email = `${name}-${tag}@kokom.test`;
  const password = `Acceptance-${randomUUID()}`;
  const user = await json(
    await request(identity, '/api/auth/signup', undefined, 'POST', {
      name,
      email,
      password,
      dateOfBirth: '1995-01-01',
      region: 'IN',
      organization: 'acceptance',
    }),
    201,
  );
  const login = await json(
    await request(identity, '/api/auth/login', undefined, 'POST', { email, password }),
  );
  users.push({ id: user.id, token: login.accessToken });
}
const [alice, bob, outsider] = users;
const createdGroup = await json(
  await request(group, '/api/groups', alice.token, 'POST', { name: `Acceptance ${tag}` }),
  201,
);
const groupId = createdGroup.id;
const groupPath = `/api/groups/${groupId}`;
const invite = await json(
  await request(group, `${groupPath}/invites`, alice.token, 'POST', {
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    maxUses: 2,
  }),
  201,
);
await json(await request(group, `/api/invites/${invite.token}/accept`, bob.token, 'POST', {}));
const input = {
  paidBy: alice.id,
  description: `Dinner ${tag}`,
  totalCents: 10000,
  splitMode: 'EQUAL',
  participantIds: [alice.id, bob.id],
};
assert.equal((await request(expense, `${groupPath}/expenses`, undefined)).status, 401);
assert.equal((await request(expense, `${groupPath}/expenses`, outsider.token)).status, 403);
const saved = await json(
  await request(expense, `${groupPath}/expenses`, alice.token, 'POST', input),
  201,
);
assert.equal(
  saved.splits.reduce((sum, row) => sum + row.shareCents, 0),
  10000,
);
await json(
  await request(expense, `/api/expenses/${saved.id}`, alice.token, 'PATCH', {
    ...input,
    totalCents: 12000,
  }),
);
const detail = await json(await request(expense, `/api/expenses/${saved.id}`, bob.token));
assert.equal(detail.revisions.length, 1);
const payments = await json(
  await request(expense, `${groupPath}/balances/simplified`, alice.token),
);
assert.deepEqual(payments.items, [{ fromUser: bob.id, toUser: alice.id, amountCents: 6000 }]);
const settlement = { fromUser: bob.id, toUser: alice.id, amountCents: 6000 };
const responses = await Promise.all(
  Array.from({ length: 4 }, () =>
    request(expense, `${groupPath}/settlements`, bob.token, 'POST', settlement, {
      'Idempotency-Key': tag,
    }),
  ),
);
assert.deepEqual(responses.map((response) => response.status).sort(), [200, 200, 200, 201]);
assert.equal(
  (
    await request(
      expense,
      `${groupPath}/settlements`,
      bob.token,
      'POST',
      { ...settlement, amountCents: 1 },
      { 'Idempotency-Key': tag },
    )
  ).status,
  409,
);
const balances = await json(await request(expense, `${groupPath}/balances`, alice.token));
assert.ok(balances.items.every((row) => row.balanceCents === 0));
await eventually(async () => {
  const notifications = await json(await request(group, '/api/notifications', bob.token));
  return (
    notifications.items.filter((row) => row.groupId === groupId && row.title === 'Expense update')
      .length === 2
  );
});
if (process.env.ACCEPTANCE_LOAD === '1') {
  const latencies = [];
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      for (let i = 0; i < 20; i++) {
        const start = performance.now();
        assert.equal((await request(expense, `${groupPath}/balances`, alice.token)).status, 200);
        latencies.push(performance.now() - start);
      }
    }),
  );
  latencies.sort((a, b) => a - b);
  console.log(
    `Local load sample: 200 balance reads, concurrency 10, p95 ${Math.round(latencies[Math.ceil(latencies.length * 0.95) - 1])}ms.`,
  );
}
if (process.env.ACCEPTANCE_FAULTS === '1') {
  async function verifyRecoveredRequests(dependency) {
    // Expense readiness includes the peers' gRPC health services, which do not
    // exercise Identity/Group's Prisma pools. PostgreSQL restart closes those
    // connections too. Retry bounded, read-only requests before resuming writes.
    await eventually(async () => {
      await json(await request(identity, '/api/auth/me', alice.token));
      await json(await request(identity, '/api/rules/effective', alice.token));
      await json(await request(group, groupPath, bob.token));
      await json(await request(expense, `/api/expenses/${saved.id}`, alice.token));
      await json(await request(expense, `${groupPath}/balances`, alice.token));
      return true;
    }, `Identity/Group/Expense requests after ${dependency} recovery`);
  }
  // Fixed to the isolated Compose project; never point this at production.
  const compose = (...args) =>
    execFileSync(
      'docker',
      [
        'compose',
        '-p',
        'kokom-expense-acceptance',
        '-f',
        'services/expense/compose.acceptance.yml',
        ...args,
      ],
      { encoding: 'utf8', timeout: 60000 },
    );
  const database = (code) =>
    compose(
      'exec',
      '-T',
      'expense',
      'node',
      '--input-type=module',
      '-e',
      `import {PrismaClient} from '@prisma/client'; const db = new PrismaClient(); try { ${code} } finally { await db.$disconnect(); }`,
    );
  const eventId = randomUUID();
  let recovered = false;
  try {
    compose('stop', 'group');
    await eventually(async () => (await request(expense, '/ready')).status === 503);
    assert.equal((await request(expense, '/health')).status, 200);
    database(
      `await db.notificationOutbox.create({data:${JSON.stringify({ id: eventId, actorId: alice.id, groupId, body: 'Restart recovery acceptance' })}});`,
    );
    await eventually(
      async () =>
        Number(
          database(
            `const r=await db.notificationOutbox.findUnique({where:{id:${JSON.stringify(eventId)}}}); console.log(r.attempts);`,
          ).trim(),
        ) > 0,
    );
    compose('restart', 'expense');
    compose('start', 'group');
    await eventually(async () => (await request(expense, '/ready')).status === 200);
    await eventually(
      async () => {
        const rows = await json(await request(group, '/api/notifications', bob.token));
        return (
          rows.items.filter(
            (r) => r.groupId === groupId && r.body === 'Restart recovery acceptance',
          ).length === 1
        );
      },
      'persisted notification delivery after Group and worker restart',
      315000,
    );
    // Replay the same persisted event as if the acknowledgement was lost after delivery.
    database(
      `await db.notificationOutbox.update({where:{id:${JSON.stringify(eventId)}},data:{sentAt:null,nextAttemptAt:new Date(0)}});`,
    );
    await eventually(
      async () =>
        database(
          `const r=await db.notificationOutbox.findUnique({where:{id:${JSON.stringify(eventId)}}}); console.log(Boolean(r.sentAt));`,
        ).trim() === 'true',
    );
    const rows = await json(await request(group, '/api/notifications', bob.token));
    assert.equal(
      rows.items.filter((r) => r.groupId === groupId && r.body === 'Restart recovery acceptance')
        .length,
      1,
    );
    for (const dependency of ['valkey', 'identity', 'postgres']) {
      compose('stop', dependency);
      await eventually(async () => (await request(expense, '/ready')).status === 503);
      assert.equal((await request(expense, '/health')).status, 200);
      compose('start', dependency);
      await eventually(async () => (await request(expense, '/ready')).status === 200);
      await verifyRecoveredRequests(dependency);
    }
    console.log(
      'Fault checks passed: Group outage, worker restart without a session, replay deduplication, and Valkey/Identity/PostgreSQL outage recovery.',
    );
    recovered = true;
  } finally {
    // Only repair an interrupted drill. Starting the whole dependency graph on
    // success reruns migration containers after recovery was already verified.
    if (!recovered) compose('start', 'postgres', 'valkey', 'identity', 'group', 'expense');
  }
}
await json(await request(group, `${groupPath}/leave`, bob.token, 'POST', {}), 204);
assert.equal((await request(expense, `${groupPath}/expenses`, bob.token)).status, 200);
assert.equal(
  (await request(expense, `${groupPath}/expenses`, bob.token, 'POST', input)).status,
  403,
);
await json(await request(expense, `/api/expenses/${saved.id}`, alice.token, 'DELETE'), 204);
assert.equal((await request(expense, `/api/expenses/${saved.id}`, alice.token)).status, 404);
assert.equal((await fetch(expense + '/metrics')).status, 401);
const metrics = await fetch(expense + '/metrics', {
  headers: {
    Authorization: `Bearer ${process.env.METRICS_TOKEN ?? 'local-acceptance-metrics-token-only'}`,
  },
});
assert.equal(metrics.status, 200);
assert.match(await metrics.text(), /expense_http_requests_total/);
console.log(
  'Real PostgreSQL/Identity/Group/Expense acceptance passed: lifecycle, balances, concurrent settlements, notifications, former-member permissions, readiness and protected metrics.',
);
