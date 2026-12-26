import assert from 'node:assert/strict';
import test from 'node:test';
import { createHttpEventApi } from '../src/features/events/http-api.ts';
import { EventApiError } from '../src/features/events/types.ts';
import { createHttpGroupApi } from '../src/features/groups/http-api.ts';
import { decodeJwtUser } from '../src/features/groups/http-client.ts';
import { GroupApiError } from '../src/features/groups/types.ts';

function createMockFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({
      url: String(url),
      method: init.method ?? 'GET',
      headers: init.headers,
      body: init.body,
    });
    return handler(String(url), init);
  };
  return { fetchImpl, calls };
}

function jsonResponse(status, body) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: status === 204 ? {} : { 'Content-Type': 'application/json' },
  });
}

test('decodeJwtUser extracts sub, role, region, org safely', () => {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const fakeJwt = `${b64({ alg: 'RS256' })}.${b64({
    sub: '00000000-0000-4000-8000-000000000001',
    role: 'ADMIN',
    region: 'IN',
    org: 'kokom',
  })}.sig`;

  assert.deepEqual(decodeJwtUser(`Bearer ${fakeJwt}`), {
    id: '00000000-0000-4000-8000-000000000001',
    role: 'ADMIN',
    region: 'IN',
    organization: 'kokom',
  });
  assert.equal(decodeJwtUser('not-a-jwt'), null);
  assert.equal(decodeJwtUser(null), null);
});

test('createHttpGroupApi sends Bearer token, calls exact contract routes, and parses errors', async () => {
  const { fetchImpl, calls } = createMockFetch((url, init) => {
    if (url.endsWith('/api/groups') && init.method === 'POST') {
      return jsonResponse(201, {
        id: 'g-1',
        name: 'Goa',
        ownerId: 'u-1',
        disbandedAt: null,
        createdAt: '2026-12-23T00:00:00.000Z',
        updatedAt: '2026-12-23T00:00:00.000Z',
      });
    }
    if (url.includes('/api/groups/g-1/members?limit=20')) {
      return jsonResponse(200, {
        items: [
          {
            id: 'm-1',
            groupId: 'g-1',
            userId: 'u-1',
            name: 'Sindhuja Sankaramoorthy',
            role: 'OWNER',
            joinedAt: '2026-12-23T00:00:00.000Z',
          },
        ],
        nextCursor: null,
      });
    }
    if (url.endsWith('/api/groups/g-1/leave')) {
      return jsonResponse(204);
    }
    return jsonResponse(422, {
      error: { code: 'RULE_VIOLATION', message: 'Group is full', requestId: 'req-123' },
    });
  });

  const api = createHttpGroupApi({
    baseUrl: 'http://localhost:8080/',
    getAccessToken: () => 'tok-123',
    fetchImpl,
  });

  const created = await api.createGroup('Goa');
  assert.equal(created.id, 'g-1');
  assert.equal(calls[0].headers.Authorization, 'Bearer tok-123');
  assert.equal(calls[0].url, 'http://localhost:8080/api/groups');

  const members = await api.listMembers('g-1');
  assert.equal(members.items.length, 1);
  assert.equal(api.getUserName('u-1'), 'Sindhuja Sankaramoorthy');
  assert.equal(api.getUserName('unknown-user'), 'Group member');
  assert.equal(api.getGroupMemberCount('g-1'), 1);

  await api.leaveGroup('g-1');

  await assert.rejects(
    api.acceptInvite('full-token'),
    (error) =>
      error instanceof GroupApiError &&
      error.code === 'RULE_VIOLATION' &&
      error.status === 422 &&
      error.requestId === 'req-123',
  );
});

test('createHttpEventApi calls exact event routes and parses errors into EventApiError', async () => {
  const { fetchImpl, calls } = createMockFetch((url, init) => {
    if (url.endsWith('/api/groups/g-1/events') && init.method === 'POST') {
      return jsonResponse(201, {
        id: 'e-1',
        groupId: 'g-1',
        createdBy: 'u-1',
        title: 'Dinner',
        description: null,
        place: 'Beach',
        startsAt: '2026-12-25T18:00:00.000Z',
        canceledAt: null,
        createdAt: '2026-12-23T00:00:00.000Z',
        updatedAt: '2026-12-23T00:00:00.000Z',
      });
    }
    if (url.includes('/api/events/e-1/rsvps')) {
      return jsonResponse(200, {
        counts: { YES: 2, NO: 0, MAYBE: 1 },
        items: [],
        nextCursor: null,
      });
    }
    if (url.endsWith('/api/events/e-1/call')) {
      return jsonResponse(201, { callId: 'c-1', roomName: 'room-1' });
    }
    return jsonResponse(403, {
      error: { code: 'FEATURE_DISABLED', message: 'Calls disabled', requestId: 'req-456' },
    });
  });

  const api = createHttpEventApi({
    baseUrl: 'http://localhost:8080',
    getAccessToken: () => 'tok-evt',
    fetchImpl,
  });

  const ev = await api.createEvent('g-1', {
    title: 'Dinner',
    place: 'Beach',
    startsAt: '2026-12-25T18:00:00.000Z',
  });
  assert.equal(ev.id, 'e-1');
  assert.equal(calls[0].headers.Authorization, 'Bearer tok-evt');

  const summary = await api.listRsvps('e-1', { status: 'YES' });
  assert.deepEqual(summary.counts, { YES: 2, NO: 0, MAYBE: 1 });
  assert.deepEqual(api.getRsvpCounts('e-1'), { YES: 2, NO: 0, MAYBE: 1 });

  const call = await api.startEventCall('e-1', true);
  assert.deepEqual(call, { callId: 'c-1', roomName: 'room-1' });

  await assert.rejects(
    api.cancelEvent('e-1'),
    (error) =>
      error instanceof EventApiError &&
      error.code === 'FEATURE_DISABLED' &&
      error.status === 403 &&
      error.requestId === 'req-456',
  );
});
