import assert from 'node:assert/strict';
import test from 'node:test';
import { createHttpIdentityApi } from '../src/features/identity/http-api.ts';
import { IdentityApiError } from '../src/features/identity/types.ts';
import { createHttpLocationApi } from '../src/features/location/http-api.ts';
import { LocationApiError } from '../src/features/location/types.ts';

function mockFetch(routes) {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = new URL(url).pathname + new URL(url).search;
    seen.push({ method, path, headers: init.headers ?? {}, body: init.body });
    const handler = routes[`${method} ${path}`] ?? routes[`${method} ${new URL(url).pathname}`];
    if (!handler) {
      return new Response(
        JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Missing', requestId: 'r1' } }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      );
    }
    const { status = 200, body } = handler(init);
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetchImpl, seen };
}

test('createHttpIdentityApi calls exact routes, syncs login tokens, and maps errors', async () => {
  let activeToken = null;
  const mock = mockFetch({
    'POST /api/auth/login': () => ({
      status: 200,
      body: {
        accessToken: 'jwt-123',
        refreshToken: 'ref-123',
        user: {
          id: 'u1',
          name: 'Alice',
          email: 'alice@kokom.test',
          phone: null,
          dateOfBirth: '1998-05-10',
          region: 'IN',
          organization: 'kokom',
          role: 'USER',
          status: 'ACTIVE',
        },
      },
    }),
    'GET /api/rules/effective': () => ({
      status: 200,
      body: { values: { 'feature.location': true, 'group.maxSize': 20 } },
    }),
    'GET /api/admin/users?limit=50': () => ({
      status: 403,
      body: { error: { code: 'FORBIDDEN', message: 'Admin required', requestId: 'r2' } },
    }),
    'POST /api/auth/logout': () => ({ status: 204 }),
  });

  const api = createHttpIdentityApi({
    baseUrl: 'http://localhost:4001',
    getAccessToken: () => activeToken,
    fetchImpl: mock.fetchImpl,
    onTokensChange: ({ accessToken }) => {
      activeToken = accessToken;
    },
  });

  const login = await api.login({ email: 'alice@kokom.test', password: 'password123' });
  assert.equal(login.accessToken, 'jwt-123');
  assert.equal(activeToken, 'jwt-123');

  const rules = await api.getEffectiveRules();
  assert.equal(rules['feature.location'], true);
  assert.equal(mock.seen[1].headers.Authorization, 'Bearer jwt-123');

  await assert.rejects(
    api.listAdminUsers(),
    (err) => err instanceof IdentityApiError && err.code === 'FORBIDDEN' && err.status === 403,
  );

  await api.logout();
  assert.equal(activeToken, null);
});

test('createHttpLocationApi calls exact location routes and maps error envelopes', async () => {
  const mock = mockFetch({
    'POST /api/groups/g1/location/share': () => ({
      status: 200,
      body: { startedAt: '2026-12-23T10:00:00.000Z', expiresAt: '2026-12-23T10:30:00.000Z' },
    }),
    'PUT /api/groups/g1/location': () => ({
      status: 429,
      body: { error: { code: 'RATE_LIMITED', message: 'Slow down', requestId: 'r3' } },
    }),
    'GET /api/groups/g1/pins?limit=50': () => ({
      status: 200,
      body: { items: [], nextCursor: null },
    }),
    'DELETE /api/pins/p1': () => ({ status: 204 }),
  });

  const api = createHttpLocationApi({
    baseUrl: 'http://localhost:4002',
    getAccessToken: () => 'jwt-abc',
    fetchImpl: mock.fetchImpl,
  });

  const windowInfo = await api.startSharing('g1', 30);
  assert.equal(windowInfo.expiresAt, '2026-12-23T10:30:00.000Z');
  assert.equal(mock.seen[0].headers.Authorization, 'Bearer jwt-abc');

  await assert.rejects(
    api.updatePosition('g1', { lat: 15.55, lng: 73.75 }),
    (err) => err instanceof LocationApiError && err.code === 'RATE_LIMITED' && err.status === 429,
  );

  const pins = await api.listPins('g1');
  assert.deepEqual(pins.items, []);
  await api.deletePin('p1');
});
