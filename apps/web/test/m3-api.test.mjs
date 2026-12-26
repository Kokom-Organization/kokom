import assert from 'node:assert/strict';
import test from 'node:test';
import { createHttpExpenseApi } from '../src/features/expenses/http-api.ts';
import { createHttpCallApi } from '../src/features/calls/http-api.ts';
import { decimalUnits } from '../src/features/expenses/money.ts';
import { createBrowserSession, createSession } from '../src/session.ts';

function memory() {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
}

test('browser login survives a fresh tab, migrates legacy tokens and stays cleared after logout', () => {
  const localStorage = memory(),
    sessionStorage = memory();
  const tokens = { accessToken: 'access', refreshToken: 'refresh' };
  sessionStorage.setItem('kokom.session', JSON.stringify(tokens));
  const first = createBrowserSession('http://gateway', { localStorage, sessionStorage });
  assert.deepEqual(first.getSnapshot(), tokens);
  assert.equal(sessionStorage.getItem('kokom.session'), null);
  const reopened = createBrowserSession('http://gateway', {
    localStorage,
    sessionStorage: memory(),
  });
  assert.deepEqual(reopened.getSnapshot(), tokens);
  reopened.set({ accessToken: null, refreshToken: null });
  assert.equal(
    createBrowserSession('http://gateway', { localStorage, sessionStorage }).getSnapshot()
      .accessToken,
    null,
  );
});
test('decimal money rejects fractional cents and unsafe amounts', () => {
  assert.equal(decimalUnits('0.29'), 29);
  assert.equal(decimalUnits('120.1'), 12010);
  assert.equal(decimalUnits('0', true), 0);
  for (const bad of ['0', '-1', '1.001', '1e3', 'Infinity', '90071992547410'])
    assert.throws(() => decimalUnits(bad));
});
test('Expense adapter preserves settlement retry keys, cursor and full PATCH split', async () => {
  const seen = [];
  const api = createHttpExpenseApi({
    baseUrl: 'http://gateway',
    getAccessToken: () => 'session',
    fetchImpl: async (url, init) => {
      seen.push({ url, ...init });
      return Response.json({ items: [], nextCursor: null });
    },
  });
  await api.list('group', 'cursor');
  const input = {
    description: 'Dinner',
    paidBy: 'alice',
    totalCents: 100,
    splitMode: 'EQUAL',
    participantIds: ['alice', 'bob'],
  };
  await api.update('expense', input);
  await api.settle('group', { toUser: 'bob', amountCents: 30 }, 'stable-key');
  assert.match(seen[0].url, /expenses\?limit=50&cursor=cursor$/);
  assert.equal(seen[1].method, 'PATCH');
  assert.deepEqual(JSON.parse(seen[1].body), input);
  assert.equal(seen[2].headers['Idempotency-Key'], 'stable-key');
  assert.equal(seen[2].headers.Authorization, 'Bearer session');
});
test('Call adapter forwards optional event reference and uses exact control routes', async () => {
  const seen = [];
  const api = createHttpCallApi({
    baseUrl: 'http://gateway',
    getAccessToken: () => 'session',
    fetchImpl: async (url, init) => {
      seen.push({ url, ...init });
      return Response.json({});
    },
  });
  await api.start('group', true, 'event');
  await api.token('call');
  await api.leave('call');
  await api.end('call');
  assert.deepEqual(JSON.parse(seen[0].body), { video: true, eventId: 'event' });
  assert.deepEqual(
    seen.slice(1).map((s) => s.url),
    [
      'http://gateway/api/calls/call/token',
      'http://gateway/api/calls/call/leave',
      'http://gateway/api/calls/call/end',
    ],
  );
});
test('concurrent unauthorized requests share one refresh and retry original bodies and keys', async () => {
  let refreshes = 0;
  const seen = [];
  const storage = memory();
  const session = createSession('http://gateway', storage, async (url, init) => {
    if (String(url).endsWith('/refresh')) {
      refreshes++;
      await new Promise((r) => setTimeout(r, 10));
      return Response.json({ accessToken: 'new', refreshToken: 'rotated' });
    }
    const headers = new Headers(init.headers);
    seen.push({
      token: headers.get('Authorization'),
      key: headers.get('Idempotency-Key'),
      body: init.body,
    });
    return new Response(null, {
      status: headers.get('Authorization') === 'Bearer new' ? 204 : 401,
    });
  });
  session.set({ accessToken: 'old', refreshToken: 'refresh' });
  const init = {
    method: 'POST',
    headers: { Authorization: 'Bearer old', 'Idempotency-Key': 'stable' },
    body: '{"amountCents":100}',
  };
  const result = await Promise.all([
    session.fetch('http://gateway/api/payments', init),
    session.fetch('http://gateway/api/payments', init),
  ]);
  assert.ok(result.every((r) => r.status === 204));
  assert.equal(refreshes, 1);
  assert.ok(seen.every((s) => s.key === 'stable' && s.body === init.body));
  assert.equal(createSession('http://gateway', storage).getSnapshot().refreshToken, 'rotated');
});
test('logout revokes the rotated refresh token when the access token expired', async () => {
  const bodies = [];
  const session = createSession('http://gateway', memory(), async (url, init) => {
    if (String(url).endsWith('/refresh'))
      return Response.json({ accessToken: 'new-access', refreshToken: 'new-refresh' });
    bodies.push(JSON.parse(init.body));
    return new Response(null, { status: bodies.length === 1 ? 401 : 204 });
  });
  session.set({ accessToken: 'old-access', refreshToken: 'old-refresh' });
  const result = await session.fetch('http://gateway/api/auth/logout', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: 'old-refresh' }),
  });
  assert.equal(result.status, 204);
  assert.deepEqual(bodies, [{ refreshToken: 'old-refresh' }, { refreshToken: 'new-refresh' }]);
});
test('logout or account switch cannot revive an old refresh or replay an old write', async () => {
  for (const next of [
    { accessToken: null, refreshToken: null },
    { accessToken: 'other', refreshToken: 'other-refresh' },
  ]) {
    let release;
    let count = 0;
    const session = createSession('http://gateway', memory(), async () => {
      count++;
      await new Promise((r) => {
        release = r;
      });
      return new Response(null, { status: 401 });
    });
    session.set({ accessToken: 'old', refreshToken: 'old-refresh' });
    const request = session.fetch('http://gateway/api/write', { method: 'POST' });
    session.set(next);
    release();
    await request;
    assert.deepEqual(session.getSnapshot(), next);
    assert.equal(count, 1);
  }
});
test('invalid refresh clears the session but a temporary server failure keeps it retryable', async () => {
  for (const status of [401, 503]) {
    const session = createSession(
      'http://gateway',
      memory(),
      async (url) =>
        new Response(null, { status: String(url).endsWith('/refresh') ? status : 401 }),
    );
    session.set({ accessToken: 'old', refreshToken: 'refresh' });
    await session.fetch('http://gateway/api/read');
    assert.equal(session.getSnapshot().accessToken, status === 401 ? null : 'old');
  }
});
