import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const gateway = process.env.LAN_GATEWAY_URL ?? 'http://127.0.0.1:8080';
const m1 = process.env.M1_HTTP_HOST ?? '10.162.244.48';
const m2 = process.env.M2_HTTP_HOST ?? '10.162.244.125';
const tag = randomUUID();
const results = [],
  users = [];
let group,
  call,
  event,
  expense,
  photo,
  pin,
  sharing = false;
mkdirSync('.local', { recursive: true });
async function step(name, action, required = true) {
  if (!required) {
    results.push({ name, status: 'SKIP', detail: 'A prerequisite did not pass' });
    console.log(`SKIP ${name}`);
    return;
  }
  try {
    const result = await action();
    results.push({ name, status: 'PASS' });
    console.log(`PASS ${name}`);
    return result;
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Check failed';
    results.push({ name, status: 'FAIL', detail });
    console.log(`FAIL ${name}: ${detail}`);
  }
}
async function request(path, user, method = 'GET', body, expected = 200, headers = {}) {
  const auth = /^\/api\/auth\/(signup|login)$/.test(path);
  if (auth) await delay(6500);
  let response;
  for (let attempt = 0; attempt < 3; attempt++) {
    response = await fetch(gateway + path, {
      method,
      signal: AbortSignal.timeout(12000),
      headers: {
        'Content-Type': 'application/json',
        ...(user ? { Authorization: `Bearer ${user.token}` } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!auth || response.status !== 429 || attempt === 2) break;
    await response.arrayBuffer();
    await delay(6500);
  }
  if (response.status !== expected) {
    let error;
    try {
      error = (await response.json()).error;
    } catch {
      /* Preserve HTTP status. */
    }
    throw new Error(
      `${method} ${path}: HTTP ${response.status}${error?.code ? ` ${error.code}` : ''}${error?.message ? ` — ${error.message}` : ''} (request ${response.headers.get('x-request-id') ?? 'unknown'})`,
    );
  }
  return expected === 204 ? undefined : response.json();
}
for (const [name, host, port] of [
  ['Identity / M1', m1, 4001],
  ['Location / M1', m1, 4002],
  ['Group / M2', m2, 4003],
  ['Event / M2', m2, 4004],
  ['Expense / M3', '127.0.0.1', 4005],
  ['Call / M3', '127.0.0.1', 4006],
]) {
  await step(`${name} health`, async () => {
    const response = await fetch(`http://${host}:${port}/health`, {
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200);
  });
}
await step('Gateway uses M1 public keys', async () => {
  const direct = await (
    await fetch(`http://${m1}:4001/.well-known/jwks.json`, { signal: AbortSignal.timeout(5000) })
  ).json();
  const routed = await request('/.well-known/jwks.json');
  assert.deepEqual(routed.keys, direct.keys);
});
for (const name of ['Alice', 'Bob']) {
  await step(`${name} signup/login on M1 through gateway`, async () => {
    const email = `lan-${name.toLowerCase()}-${tag}@kokom.test`,
      password = `Lan-${randomUUID()}`;
    const created = await request(
      '/api/auth/signup',
      null,
      'POST',
      {
        name: `LAN ${name}`,
        email,
        password,
        dateOfBirth: '1995-01-01',
        region: 'IN',
        organization: `lan-${tag}`,
      },
      201,
    );
    const session = await request('/api/auth/login', null, 'POST', { email, password });
    assert.equal(session.user.id, created.id);
    users.push({ id: created.id, name, email, password, token: session.accessToken });
    writeFileSync(
      '.local/m3-lan-accounts.json',
      JSON.stringify(
        users.map(({ token: _token, ...user }) => user),
        null,
        2,
      ),
      { mode: 0o600 },
    );
  });
}
const alice = users.find((u) => u.name === 'Alice'),
  bob = users.find((u) => u.name === 'Bob');
await step(
  'Identity effective rules',
  async () => {
    const rules = await request('/api/rules/effective', alice);
    assert.equal(typeof rules.values['feature.expenses'], 'boolean');
  },
  Boolean(alice),
);
await step(
  'Group creation on M2',
  async () => {
    group = await request(
      '/api/groups',
      alice,
      'POST',
      { name: `Three-laptop integration ${tag.slice(0, 8)}` },
      201,
    );
  },
  Boolean(alice),
);
let joined = false;
await step(
  'M2 invite/join with M1 user lookup',
  async () => {
    const invite = await request(
      `/api/groups/${group.id}/invites`,
      alice,
      'POST',
      { email: bob.email, expiresAt: new Date(Date.now() + 3600000).toISOString(), maxUses: 1 },
      201,
    );
    await request(`/api/invites/${invite.token}/accept`, bob, 'POST');
    const members = await request(`/api/groups/${group.id}/members`, alice);
    assert.ok(members.items.some((m) => m.userId === bob.id));
    joined = true;
  },
  Boolean(group && bob),
);
await step(
  'M1 location sharing with M2 membership',
  async () => {
    const path = `/api/groups/${group.id}/location`;
    await request(path + '/share', alice, 'POST', { durationMinutes: 5 });
    sharing = true;
    await request(path, alice, 'PUT', { lat: 15.55, lng: 73.75 }, 204);
    const positions = await request(path, bob);
    assert.ok(positions.items.some((p) => p.userId === alice.id));
  },
  joined,
);
await step(
  'M1 meeting pins through gateway',
  async () => {
    pin = await request(
      `/api/groups/${group.id}/pins`,
      alice,
      'POST',
      {
        lat: 15.55,
        lng: 73.75,
        note: 'LAN integration test position',
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
      201,
    );
    assert.ok(
      (await request(`/api/groups/${group.id}/pins`, bob)).items.some((p) => p.id === pin.id),
    );
  },
  joined,
);
await step(
  'M3 expense with M1 auth/rules and M2 financial access',
  async () => {
    expense = await request(
      `/api/groups/${group.id}/expenses`,
      alice,
      'POST',
      {
        description: 'Three-laptop test dinner',
        paidBy: alice.id,
        totalCents: 1200,
        splitMode: 'EQUAL',
        participantIds: [alice.id, bob.id],
      },
      201,
    );
    assert.equal(
      expense.splits.reduce((n, s) => n + s.shareCents, 0),
      1200,
    );
    const balances = await request(`/api/groups/${group.id}/balances`, bob);
    assert.equal(
      balances.items.reduce((n, b) => n + b.balanceCents, 0),
      0,
    );
  },
  joined,
);
await step(
  'Settlement replay records one payment',
  async () => {
    const path = `/api/groups/${group.id}/settlements`,
      key = randomUUID(),
      body = { toUser: alice.id, amountCents: 600 };
    const first = await request(path, bob, 'POST', body, 201, { 'Idempotency-Key': key });
    const replay = await request(path, bob, 'POST', body, 200, { 'Idempotency-Key': key });
    assert.equal(first.id, replay.id);
    assert.ok(
      (await request(`/api/groups/${group.id}/balances`, alice)).items.every(
        (b) => b.balanceCents === 0,
      ),
    );
  },
  Boolean(expense),
);
await step(
  'Direct M3 Call token and LiveKit room lifecycle',
  async () => {
    call = await request(`/api/groups/${group.id}/calls`, alice, 'POST', { video: true }, 201);
    const token = await request(`/api/calls/${call.callId}/token`, bob, 'POST');
    assert.equal(token.serverUrl, 'ws://10.162.244.174:7880');
    assert.ok(token.token);
    await request(`/api/calls/${call.callId}/end`, alice, 'POST', undefined, 204);
    call = undefined;
  },
  joined,
);
await step(
  'M2 Event creation/RSVP with M1 auth and M2 Group',
  async () => {
    event = await request(
      `/api/groups/${group.id}/events`,
      alice,
      'POST',
      {
        title: 'Three-laptop meetup',
        startsAt: new Date(Date.now() + 3600000).toISOString(),
        place: 'Integration test',
      },
      201,
    );
    await request(`/api/events/${event.id}/rsvp`, bob, 'PUT', { status: 'YES' });
  },
  joined,
);
await step(
  'M2 Event → M3 StartGroupCall gRPC',
  async () => {
    call = await request(`/api/events/${event.id}/call`, alice, 'POST', { video: true }, 201);
    assert.ok(call.callId);
    await request(`/api/calls/${call.callId}/token`, bob, 'POST');
  },
  Boolean(event),
);
await step(
  'M2 ringing notification',
  async () => {
    const items = (await request('/api/notifications?limit=100', bob)).items;
    assert.ok(
      items.some((n) => n.groupId === group.id && n.title === 'Incoming call'),
      'No incoming-call notification reached Bob',
    );
  },
  joined,
);
await step(
  'M2 private photo upload/thumbnail/download',
  async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=',
      'base64',
    );
    const path = `/api/groups/${group.id}/photos`;
    const upload = await request(path + '/upload-url', alice, 'POST', {
      mimeType: 'image/png',
      sizeBytes: png.length,
    });
    const url = new URL(upload.uploadUrl);
    assert.ok(
      !['localhost', '127.0.0.1', 'floci', 's3.localhost.floci.io'].includes(url.hostname) &&
        !url.hostname.endsWith('.localhost.floci.io'),
      `M2 returned a laptop-local storage hostname (${url.hostname}); configure its browser-reachable AWS_ENDPOINT_URL and Floci binding`,
    );
    const cors = await fetch(upload.uploadUrl, {
      method: 'OPTIONS',
      signal: AbortSignal.timeout(10000),
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'PUT',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    assert.ok(cors.ok, 'Storage CORS preflight failed');
    assert.equal(cors.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    assert.ok(
      (
        await fetch(upload.uploadUrl, {
          method: 'PUT',
          body: png,
          headers: { 'Content-Type': 'image/png' },
          signal: AbortSignal.timeout(10000),
        })
      ).ok,
      'Presigned upload failed',
    );
    photo = await request(
      path,
      alice,
      'POST',
      { objectKey: upload.objectKey, mimeType: 'image/png', sizeBytes: png.length },
      201,
    );
    let ready = false;
    for (let i = 0; i < 20; i++) {
      ready = (await request(path, bob)).items.some((p) => p.id === photo.id && p.thumbnailKey);
      if (ready) break;
      await delay(1000);
    }
    assert.ok(ready, 'M2 thumbnail did not complete');
    const link = await request(`/api/photos/${photo.id}/download-url?thumbnail=true`, bob);
    assert.ok(
      (await fetch(link.downloadUrl, { signal: AbortSignal.timeout(10000) })).ok,
      'Presigned thumbnail download failed',
    );
  },
  joined,
);
await step(
  'Durable Expense → M2 notification delivery',
  async () => {
    const until = Date.now() + 12000;
    while (Date.now() < until) {
      const items = (await request('/api/notifications?limit=100', bob)).items;
      if (items.some((n) => n.groupId === group.id && n.body === 'An expense was added')) return;
      await delay(1500);
    }
    throw new Error(
      'Expense delivery is pending; verify M2 trusts .local/m3-lan-keys/expense-public.pem via EXPENSE_SERVICE_PUBLIC_KEY_FILES',
    );
  },
  Boolean(expense),
);
for (const [name, action, needed] of [
  [
    'End test call',
    () => request(`/api/calls/${call.callId}/end`, alice, 'POST', undefined, 204),
    Boolean(call),
  ],
  [
    'Cancel test event',
    () => request(`/api/events/${event.id}/cancel`, alice, 'POST'),
    Boolean(event),
  ],
  [
    'Delete test photo',
    () => request(`/api/photos/${photo.id}`, alice, 'DELETE', undefined, 204),
    Boolean(photo),
  ],
  [
    'Delete test pin',
    () => request(`/api/pins/${pin.id}`, alice, 'DELETE', undefined, 204),
    Boolean(pin),
  ],
  [
    'Stop test location sharing',
    () => request(`/api/groups/${group.id}/location/share`, alice, 'DELETE', undefined, 204),
    sharing,
  ],
]) {
  if (needed) await step(name, action);
}
writeFileSync(
  '.local/m3-lan-report.json',
  JSON.stringify(
    { checkedAt: new Date().toISOString(), gateway, groupId: group?.id, results },
    null,
    2,
  ),
);
console.log(
  `LAN integration: ${results.filter((r) => r.status === 'PASS').length} passed, ${results.filter((r) => r.status === 'FAIL').length} failed, ${results.filter((r) => r.status === 'SKIP').length} skipped. Report: .local/m3-lan-report.json`,
);
if (results.some((r) => r.status === 'FAIL')) process.exitCode = 1;
