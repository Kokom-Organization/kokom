import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

let settings = {};
try {
  settings = parseEnv(readFileSync(new URL('../.local/stack.env', import.meta.url), 'utf8'));
} catch {
  /* Remote development stacks use explicit environment variables. */
}
const base =
  process.env.SMOKE_GATEWAY_URL ??
  `http://127.0.0.1:${process.env.GATEWAY_PORT ?? settings.GATEWAY_PORT ?? '8080'}`;
const adminPassword = process.env.SMOKE_ADMIN_PASSWORD ?? settings.SEED_DEV_PASSWORD;
assert.ok(adminPassword, 'Set SMOKE_ADMIN_PASSWORD or prepare the local development stack.');
const tag = randomUUID(),
  organization = `smoke-${tag}`;
async function request(path, token, method = 'GET', body, headers = {}) {
  // Retain the normal gateway authentication rate limit.
  if (/^\/api\/auth\/(signup|login)$/.test(path)) await delay(6500);
  return fetch(base + path, {
    method,
    signal: AbortSignal.timeout(15000),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function api(path, token, method = 'GET', body, expected = 200, headers) {
  const response = await request(path, token, method, body, headers);
  assert.equal(
    response.status,
    expected,
    `${method} ${path}: HTTP ${response.status}, request ${response.headers.get('x-request-id')}`,
  );
  return expected === 204 ? undefined : response.json();
}
async function eventually(check, description, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(1000);
  }
  throw new Error(`Timed out: ${description}`);
}
const users = [];
for (const name of ['Alice', 'Bob']) {
  const email = `${name.toLowerCase()}-${tag}@kokom.test`,
    password = `Smoke-${randomUUID()}`;
  await api(
    '/api/auth/signup',
    null,
    'POST',
    { name, email, password, dateOfBirth: '1995-01-01', region: 'IN', organization },
    201,
  );
  const login = await api('/api/auth/login', null, 'POST', { email, password });
  users.push({ id: login.user.id, email, token: login.accessToken });
}
const [alice, bob] = users;
const admin = await api('/api/auth/login', null, 'POST', {
  email: process.env.SMOKE_ADMIN_EMAIL ?? 'admin@kokom.test',
  password: adminPassword,
});
const group = await api('/api/groups', alice.token, 'POST', { name: `Full demo ${tag}` }, 201);
const path = `/api/groups/${group.id}`;
let pin,
  photo,
  event,
  call,
  changedRule = false;
const cleanup = [];
try {
  const invite = await api(
    path + '/invites',
    alice.token,
    'POST',
    { email: bob.email, expiresAt: new Date(Date.now() + 3600000).toISOString(), maxUses: 1 },
    201,
  );
  await api(`/api/invites/${invite.token}/accept`, bob.token, 'POST');
  assert.equal((await api(path + '/members', alice.token)).items.length, 2);
  await api(path + '/location/share', alice.token, 'POST', { durationMinutes: 5 });
  await api(path + '/location', alice.token, 'PUT', { lat: 15.55, lng: 73.75 }, 204);
  const positions = await api(path + '/location', bob.token);
  assert.ok(positions.items.some((p) => p.userId === alice.id));
  pin = await api(
    path + '/pins',
    alice.token,
    'POST',
    {
      lat: 15.55,
      lng: 73.75,
      note: 'Demo meeting point',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    },
    201,
  );
  assert.ok((await api(path + '/pins', bob.token)).items.some((p) => p.id === pin.id));

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=',
    'base64',
  );
  const upload = await api(path + '/photos/upload-url', alice.token, 'POST', {
    mimeType: 'image/png',
    sizeBytes: png.length,
  });
  const put = await fetch(upload.uploadUrl, {
    method: 'PUT',
    body: png,
    headers: { 'Content-Type': 'image/png' },
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(put.ok, 'Presigned photo upload');
  photo = await api(
    path + '/photos',
    alice.token,
    'POST',
    { objectKey: upload.objectKey, mimeType: 'image/png', sizeBytes: png.length },
    201,
  );
  await eventually(
    async () =>
      (await api(path + '/photos', bob.token)).items.some(
        (p) => p.id === photo.id && p.thumbnailKey,
      ),
    'photo thumbnail',
  );
  const link = await api(`/api/photos/${photo.id}/download-url?thumbnail=true`, bob.token);
  assert.ok(
    (await fetch(link.downloadUrl, { signal: AbortSignal.timeout(10000) })).ok,
    'Photo thumbnail download',
  );

  const expense = await api(
    path + '/expenses',
    alice.token,
    'POST',
    {
      paidBy: alice.id,
      description: 'Demo dinner',
      totalCents: 101,
      splitMode: 'EQUAL',
      participantIds: [alice.id, bob.id],
    },
    201,
  );
  assert.equal(
    expense.splits.reduce((n, s) => n + s.shareCents, 0),
    101,
  );
  const balances = (await api(path + '/balances', bob.token)).items;
  assert.equal(
    balances.reduce((n, b) => n + b.balanceCents, 0),
    0,
  );
  const owed = -balances.find((b) => b.userId === bob.id).balanceCents;
  const key = randomUUID(),
    payment = { toUser: alice.id, amountCents: owed };
  const first = await api(path + '/settlements', bob.token, 'POST', payment, 201, {
    'Idempotency-Key': key,
  });
  const replay = await api(path + '/settlements', bob.token, 'POST', payment, 200, {
    'Idempotency-Key': key,
  });
  assert.equal(first.id, replay.id);
  assert.ok((await api(path + '/balances', alice.token)).items.every((b) => b.balanceCents === 0));

  event = await api(
    path + '/events',
    alice.token,
    'POST',
    {
      title: 'Demo meetup',
      startsAt: new Date(Date.now() + 3600000).toISOString(),
      place: 'Meeting pin',
    },
    201,
  );
  await api(`/api/events/${event.id}/rsvp`, bob.token, 'PUT', { status: 'YES' });
  call = await api(`/api/events/${event.id}/call`, alice.token, 'POST', { video: true }, 201);
  const admission = await api(`/api/calls/${call.callId}/token`, bob.token, 'POST');
  assert.ok(admission.token && admission.serverUrl);
  await eventually(
    async () =>
      (await api('/api/notifications?limit=100', bob.token)).items.some(
        (n) => n.title === 'Incoming call' && n.groupId === group.id,
      ),
    'incoming call notification',
  );
  changedRule = true;
  await api('/api/admin/rules', admin.accessToken, 'PUT', {
    key: 'feature.calls',
    value: false,
    scope: 'ORGANIZATION',
    scopeValue: organization,
  });
  await eventually(
    async () =>
      (await request(`/api/calls/${call.callId}/token`, bob.token, 'POST')).status === 403,
    'live call feature-rule propagation',
  );
  console.log(
    'Full demo smoke passed: two users, invite/join, location and pin, private photo/thumbnail, balanced expense and idempotent settlement, event/RSVP, event-to-Call gRPC, ringing and live admin rule propagation.',
  );
} finally {
  const attempt = async (fn) => {
    try {
      await fn();
    } catch {
      cleanup.push('cleanup failure');
    }
  };
  if (changedRule)
    await attempt(() =>
      api('/api/admin/rules', admin.accessToken, 'PUT', {
        key: 'feature.calls',
        value: true,
        scope: 'ORGANIZATION',
        scopeValue: organization,
      }),
    );
  if (call)
    await attempt(() => api(`/api/calls/${call.callId}/end`, alice.token, 'POST', undefined, 204));
  if (event) await attempt(() => api(`/api/events/${event.id}/cancel`, alice.token, 'POST'));
  if (photo)
    await attempt(() => api(`/api/photos/${photo.id}`, alice.token, 'DELETE', undefined, 204));
  if (pin) await attempt(() => api(`/api/pins/${pin.id}`, alice.token, 'DELETE', undefined, 204));
  await attempt(() => api(path + '/location/share', alice.token, 'DELETE', undefined, 204));
  assert.equal(cleanup.length, 0, 'Demo resource cleanup must succeed');
}
