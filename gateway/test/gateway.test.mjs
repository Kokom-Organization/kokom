import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { io } from 'socket.io-client';

const execute = promisify(execFile);
const root = fileURLToPath(new URL('../../', import.meta.url));
const suffix = randomUUID().slice(0, 8);
const network = `kokom-gateway-test-${suffix}`;
const backend = `gateway-backend-${suffix}`;
const containers = [];
const image = 'kokom-gateway:test';
const fixtureImage = 'kokom-gateway-backends:test';
const origin = 'http://localhost:5173';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/;
let base;

async function docker(...args) {
  const { stdout } = await execute('docker', args, {
    cwd: root,
    timeout: 240000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return stdout.trim();
}
async function eventually(check, description) {
  let error;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if (await check()) return;
    } catch (caught) {
      error = caught;
    }
    await delay(250);
  }
  throw new Error(`Timed out: ${description}`, { cause: error });
}
async function startBackend(name) {
  containers.push(name);
  await docker('run', '-d', '--name', name, '--network', network, fixtureImage);
}
async function startGateway(name, upstream = backend, overrides = {}) {
  const environment = {
    GATEWAY_IDENTITY_ADDR: `${upstream}:4001`,
    GATEWAY_LOCATION_ADDR: `${upstream}:4002`,
    GATEWAY_GROUP_ADDR: `${upstream}:4003`,
    GATEWAY_EVENT_ADDR: `${upstream}:4004`,
    GATEWAY_EXPENSE_ADDR: `${upstream}:4005`,
    GATEWAY_CALL_ADDR: `${upstream}:4006`,
    GATEWAY_API_RATE: '1000',
    GATEWAY_AUTH_RATE: '1000',
    ...overrides,
  };
  containers.push(name);
  await docker(
    'run',
    '-d',
    '--name',
    name,
    '--network',
    network,
    '-p',
    '127.0.0.1::8080',
    ...Object.entries(environment).flatMap(([key, value]) => ['-e', `${key}=${value}`]),
    image,
  );
  const address = await docker('port', name, '8080/tcp');
  const url = `http://${address}`;
  try {
    await eventually(async () => (await fetch(url + '/health')).status === 200, `${name} startup`);
  } catch (error) {
    throw new Error(`${error.message}\n${await docker('logs', name)}`, { cause: error });
  }
  return url;
}
before(async () => {
  console.log('Building gateway and isolated backend fixtures');
  await docker('build', '-f', 'gateway/Dockerfile', '-t', image, '.');
  await docker('build', '-f', 'gateway/test/Dockerfile', '-t', fixtureImage, '.');
  await docker('network', 'create', network);
  await startBackend(backend);
  base = await startGateway(`gateway-main-${suffix}`);
  await eventually(
    async () => (await fetch(base + '/api/groups')).status === 200,
    'backend readiness',
  );
});
after(async () => {
  for (const name of containers.reverse()) await docker('rm', '-f', name).catch(() => {});
  await docker('network', 'rm', network).catch(() => {});
});

test('Nginx validates the rendered configuration and exposes only gateway liveness', async () => {
  await docker('exec', `gateway-main-${suffix}`, 'nginx', '-t');
  const response = await fetch(base + '/health');
  assert.deepEqual(await response.json(), { status: 'ok', service: 'gateway' });
  assert.match(response.headers.get('x-request-id'), uuid);
  assert.equal(response.headers.get('server').includes('/'), false);
});

test('every service route follows the spec, including nested route precedence and boundaries', async () => {
  const routes = {
    identity: [
      '/.well-known/jwks.json',
      '/api/auth/me',
      '/api/auth/login',
      '/api/users/me',
      '/api/rules/effective',
      '/api/reports',
      '/api/admin/users/u/suspend',
      '/api/admin/rules/history',
      '/api/admin/reports/r',
      '/api/admin/audit',
    ],
    location: [
      '/api/groups/g/location',
      '/api/groups/g/location/share',
      '/api/groups/g/pins',
      '/api/pins/p',
    ],
    group: [
      '/api/groups',
      '/api/groups/g',
      '/api/groups/g/members/u',
      '/api/groups/g/invites',
      '/api/groups/g/photos/upload-url',
      '/api/groups/g/messages',
      '/api/groups/g/messages/voice',
      '/api/groups/g/messages/stream',
      '/api/messages/m/voice',
      '/api/invites/token/accept',
      '/api/notifications/n/read',
      '/api/photos/p/download-url',
      '/api/admin/groups/g/disband',
      '/api/groups/g/calligraphy',
      '/api/groups/g/expensesx',
    ],
    event: ['/api/groups/g/events', '/api/events/e', '/api/events/e/rsvp', '/api/events/e/call'],
    expense: [
      '/api/groups/g/expenses',
      '/api/groups/g/balances',
      '/api/groups/g/balances/simplified',
      '/api/groups/g/settlements',
      '/api/expenses/e',
    ],
    call: ['/api/groups/g/calls', '/api/calls/c/token', '/api/calls/c/leave', '/api/calls/c/end'],
  };
  for (const [service, paths] of Object.entries(routes)) {
    for (const path of paths) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200, path);
      assert.equal((await response.json()).service, service, path);
    }
  }
});

test('methods, original paths, queries, bearer tokens and idempotency keys reach the selected backend', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const path = '/api/groups/g/settlements?limit=5&cursor=test%20value';
    const response = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer gateway-fixture',
        'Idempotency-Key': 'fixture-payment',
        'X-Request-Id': 'spoofed',
        'X-Forwarded-For': '203.0.113.19',
      },
      body: JSON.stringify({ totalCents: 123 }),
    });
    const result = await response.json();
    assert.equal(result.service, 'expense');
    assert.equal(result.method, method);
    assert.equal(result.path, path);
    assert.equal(result.body, '{"totalCents":123}');
    assert.equal(result.authorization, 'Bearer gateway-fixture');
    assert.equal(result.idempotencyKey, 'fixture-payment');
    assert.equal(result.forwardedProto, 'http');
    assert.notEqual(result.forwardedFor, '203.0.113.19');
    assert.match(result.requestId, uuid);
    assert.equal(result.requestId, response.headers.get('x-request-id'));
  }
});

test('CORS uses an exact origin allowlist, handles preflight locally and replaces upstream wildcard headers', async () => {
  const preflight = await fetch(base + '/api/groups/g/expenses', {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,idempotency-key,content-type',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('x-fixture-service'), null);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  assert.match(preflight.headers.get('access-control-allow-headers'), /Idempotency-Key/);
  const response = await fetch(base + '/api/groups', { headers: { Origin: origin } });
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
  assert.match(response.headers.get('access-control-expose-headers'), /X-Request-Id/);
  assert.equal(
    (await fetch(base + '/api/groups')).headers.get('access-control-allow-origin'),
    null,
  );
  for (const forbidden of [
    'https://untrusted.test',
    'http://localhost:5173.evil.test',
    'null',
    'http://127x0x0x1:5173',
  ]) {
    const rejected = await fetch(base + '/api/groups', { headers: { Origin: forbidden } });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get('access-control-allow-origin'), null);
    assert.equal((await rejected.json()).error.code, 'FORBIDDEN');
  }
  assert.equal(
    (
      await fetch(base + '/api/groups', {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'TRACE' },
      })
    ).status,
    403,
  );
});

test('application errors pass through and gateway errors use the shared JSON envelope', async () => {
  const upstream = await fetch(base + '/api/groups/g/expenses?status=422');
  assert.equal(upstream.status, 422);
  const error = (await upstream.json()).error;
  assert.equal(error.message, 'Fixture application error');
  assert.equal(error.requestId, upstream.headers.get('x-request-id'));
  const upstreamLimit = await fetch(base + '/api/groups?status=429');
  assert.equal(upstreamLimit.status, 429);
  assert.equal(upstreamLimit.headers.get('retry-after'), '7');
  for (const path of [
    '/unknown',
    '/ready',
    '/metrics',
    '/webhooks/livekit',
    '/socket.io/',
    '/grpc.health.v1.Health',
  ]) {
    const response = await fetch(base + path, { method: 'POST' });
    assert.equal(response.status, 404, path);
    assert.equal((await response.json()).error.code, 'NOT_FOUND');
  }
  const tooLarge = await fetch(base + '/api/groups', {
    method: 'POST',
    headers: { Origin: origin },
    body: 'a'.repeat(1024 * 1024 + 1),
  });
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json()).error.code, 'VALIDATION_FAILED');
  assert.equal(tooLarge.headers.get('access-control-allow-origin'), origin);
});

test('Socket.IO polling and WebSocket upgrades work for rules and location, including auth and query payloads', async () => {
  for (const [path, service] of [
    ['/ws/rules', 'identity'],
    ['/ws/location', 'location'],
  ]) {
    for (const transport of ['polling', 'websocket']) {
      const socket = io(base, {
        path,
        transports: [transport],
        upgrade: false,
        reconnection: false,
        timeout: 5000,
        auth: { accessToken: 'fixture-socket-token' },
        query: { groupId: 'fixture-group' },
        extraHeaders: { Origin: origin, Authorization: 'Bearer websocket-fixture' },
      });
      try {
        await new Promise((resolve, reject) => {
          socket.once('connect', resolve);
          socket.once('connect_error', reject);
        });
        const result = await socket.timeout(5000).emitWithAck('echo', 'bidirectional-payload');
        assert.equal(socket.io.engine.transport.name, transport);
        assert.equal(result.service, service);
        assert.equal(result.value, 'bidirectional-payload');
        assert.equal(result.authorization, 'Bearer websocket-fixture');
        assert.equal(result.accessToken, 'fixture-socket-token');
        assert.equal(result.groupId, 'fixture-group');
        assert.match(result.requestId, uuid);
      } finally {
        socket.disconnect();
      }
    }
  }
});

test('two upstream replicas preserve Socket.IO polling affinity and upgrade for both channels', async () => {
  const second = `gateway-replica-${suffix}`;
  await startBackend(second);
  const replicated = await startGateway(`gateway-replicated-${suffix}`, backend, {
    GATEWAY_IDENTITY_ADDR: `${backend}:4001,${second}:4001`,
    GATEWAY_LOCATION_ADDR: `${backend}:4002,${second}:4002`,
  });
  const config = await docker('exec', `gateway-replicated-${suffix}`, 'nginx', '-T');
  for (const service of ['identity', 'location']) {
    assert.match(config, new RegExp(`upstream ${service} \\{[^}]*ip_hash;`));
  }
  assert.ok(config.includes(`server ${second}:4001 resolve;`));
  assert.ok(config.includes(`server ${second}:4002 resolve;`));
  // Verify both replicas are running, even though this client IP stays on one.
  for (const name of [backend, second]) {
    await docker(
      'exec',
      name,
      'node',
      '-e',
      "fetch('http://127.0.0.1:4001/health').then(r=>{if(!r.ok)process.exit(1)})",
    );
  }
  for (const path of ['/ws/rules', '/ws/location']) {
    for (const upgrade of [false, true]) {
      const socket = io(replicated, {
        path,
        transports: upgrade ? ['polling', 'websocket'] : ['polling'],
        upgrade,
        reconnection: false,
        timeout: 5000,
        auth: { accessToken: 'replica-fixture-token' },
        extraHeaders: { Origin: origin },
      });
      try {
        await new Promise((resolve, reject) => {
          socket.once('connect', resolve);
          socket.once('connect_error', reject);
        });
        const replicas = new Set();
        for (let i = 0; i < 8; i++) {
          const reply = await socket.timeout(5000).emitWithAck('echo', `message-${i}`);
          assert.equal(reply.value, `message-${i}`);
          assert.ok(reply.replica);
          replicas.add(reply.replica);
        }
        if (upgrade)
          await eventually(
            async () => socket.io.engine.transport.name === 'websocket',
            'polling to WebSocket upgrade',
          );
        else assert.equal(socket.io.engine.transport.name, 'polling');
        assert.equal(replicas.size, 1, 'all polling and upgrade requests must stay on one replica');
      } finally {
        socket.disconnect();
      }
    }
  }
});

test('API and auth rate limits return JSON 429 and cannot be bypassed with forwarded IP headers', async () => {
  const limited = await startGateway(`gateway-limited-${suffix}`, backend, {
    GATEWAY_API_RATE: '1',
    GATEWAY_API_BURST: '1',
  });
  const responses = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      fetch(limited + '/api/groups', {
        headers: { Origin: origin, 'X-Forwarded-For': `203.0.113.${i + 1}` },
      }),
    ),
  );
  const rejected = responses.find((response) => response.status === 429);
  assert.ok(rejected);
  assert.equal((await rejected.json()).error.code, 'RATE_LIMITED');
  assert.equal(rejected.headers.get('retry-after'), '60');
  assert.equal(rejected.headers.get('access-control-allow-origin'), origin);
  assert.equal((await fetch(limited + '/health')).status, 200);
  const authLimited = await startGateway(`gateway-auth-${suffix}`, backend, {
    GATEWAY_AUTH_RATE: '1',
    GATEWAY_AUTH_BURST: '1',
  });
  const login = await Promise.all(
    Array.from({ length: 6 }, () =>
      fetch(authLimited + '/api/auth/login', { method: 'POST', body: '{}' }),
    ),
  );
  assert.ok(login.some((response) => response.status === 429));
  assert.equal((await fetch(authLimited + '/api/groups')).status, 200);
});

test('gateway starts without running backends, returns safe errors and recovers when DNS appears', async () => {
  const lateBackend = `gateway-late-backend-${suffix}`;
  const recovering = await startGateway(`gateway-recover-${suffix}`, lateBackend);
  const response = await fetch(recovering + '/api/groups', { headers: { Origin: origin } });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, 'INTERNAL');
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  await startBackend(lateBackend);
  await eventually(async () => {
    const next = await fetch(recovering + '/api/groups');
    return next.status === 200 && (await next.json()).service === 'group';
  }, 'dynamic backend DNS recovery');
});

test('unsafe origin and upstream configuration are rejected at startup', async () => {
  for (const environment of [
    'GATEWAY_CORS_ORIGINS=*',
    'GATEWAY_GROUP_ADDR=host:4003;return 200',
    'GATEWAY_IDENTITY_ADDR=host:4001,host:4001;return 200',
    'GATEWAY_LOCATION_ADDR=host:4002,,other:4002',
    'GATEWAY_API_RATE=0',
  ]) {
    await assert.rejects(
      docker('run', '--rm', '-e', environment, image, 'nginx', '-t'),
      /Invalid gateway configuration/,
    );
  }
});
