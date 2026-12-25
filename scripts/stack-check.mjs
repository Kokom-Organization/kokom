import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const project = process.env.STACK_PROJECT ?? 'kokom-shared';
const compose = (...args) =>
  execFileSync('docker', ['compose', '--env-file', '.local/stack.env', '-p', project, ...args], {
    encoding: 'utf8',
    timeout: 60000,
  });
async function waitForLiveApis() {
  const deadline = performance.now() + 60000;
  let lastStatus = 'services starting';
  while (performance.now() < deadline) {
    try {
      const output = compose('ps', '-a', '--format', 'json').trim();
      const rows = output.startsWith('[')
        ? JSON.parse(output)
        : output
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line) => JSON.parse(line));
      const names = [
        'postgres',
        'valkey',
        'floci',
        'livekit',
        'identity',
        'location',
        'group',
        'event',
        'expense',
        'call',
        'gateway',
      ];
      const unhealthy = names.filter(
        (name) => rows.find((row) => row.Service === name)?.Health !== 'healthy',
      );
      if (unhealthy.length) lastStatus = `containers not healthy: ${unhealthy.join(', ')}`;
      else {
        // Docker health is sampled and can remain healthy after a peer replacement.
        // Fetch live readiness inside the network, without exposing private routes.
        const probes = ['identity', 'location', 'group', 'event', 'expense', 'call'].map(
          (name, i) => [name, 4001 + i, ['expense', 'call'].includes(name) ? '/ready' : '/health'],
        );
        const code = `const probes=${JSON.stringify(probes)}; console.log(JSON.stringify(await Promise.all(probes.map(async ([name,port,path])=>{try {const r=await fetch('http://'+name+':'+port+path,{signal:AbortSignal.timeout(2500)});return [name,r.status]} catch{return [name,0]}}))));`;
        const statuses = JSON.parse(
          compose('exec', '-T', 'expense', 'node', '--input-type=module', '-e', code),
        );
        const failed = statuses.filter(([, status]) => status !== 200);
        if (!failed.length) return rows;
        lastStatus = failed
          .map(([name, status]) => `${name}: ${status || 'unreachable'}`)
          .join(', ');
      }
    } catch {
      lastStatus = 'could not probe the stack';
    }
    await delay(1000);
  }
  throw new Error(
    `Stack did not become ready within 60 seconds (${lastStatus}). Check pnpm stack:logs before retrying.`,
  );
}
const rows = await waitForLiveApis();
for (const service of [
  'postgres',
  'valkey',
  'floci',
  'livekit',
  'identity',
  'location',
  'group',
  'event',
  'expense',
  'call',
  'gateway',
]) {
  const row = rows.find((item) => item.Service === service);
  assert.ok(row, `${service} container is missing`);
  assert.equal(row.Health, 'healthy', `${service} must be healthy`);
  const restarts = execFileSync('docker', ['inspect', '--format', '{{.RestartCount}}', row.ID], {
    encoding: 'utf8',
  }).trim();
  assert.equal(restarts, '0', `${service} must boot without crash loops`);
}
for (const service of [
  'floci-init',
  'key-init',
  ...['identity', 'location', 'group', 'event', 'expense', 'call'].map((name) => `migrate-${name}`),
  'seed',
]) {
  const row = rows.find((item) => item.Service === service);
  assert.ok(row, `${service} job is missing`);
  assert.equal(row.State, 'exited', `${service} must be a completed one-shot job`);
  assert.equal(row.ExitCode, 0, `${service} must succeed`);
}
const settings = Object.fromEntries(
  readFileSync('.local/stack.env', 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const at = line.indexOf('=');
      return [line.slice(0, at), line.slice(at + 1)];
    }),
);
const base = process.env.GATEWAY_URL ?? `http://127.0.0.1:${process.env.GATEWAY_PORT ?? '8080'}`;
let token;
async function api(path, method = 'GET', body, expected = 200) {
  const response = await fetch(base + path, {
    method,
    signal: AbortSignal.timeout(10000),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  // Keep credentials, tokens and signed URLs out of CI logs on failure.
  assert.equal(
    response.status,
    expected,
    `${method} ${path}: unexpected HTTP status (request ${response.headers.get('x-request-id')})`,
  );
  return expected === 204 ? undefined : response.json();
}
const login = await api('/api/auth/login', 'POST', {
  email: 'alice@kokom.test',
  password: process.env.SEED_DEV_PASSWORD ?? settings.SEED_DEV_PASSWORD,
});
token = login.accessToken;
assert.ok(token);
const user = await api('/api/auth/me');
const group = await api('/api/groups', 'POST', { name: `Startup validation ${randomUUID()}` }, 201);
const groupPath = `/api/groups/${group.id}`;
await api(groupPath + '/location');
await api(groupPath + '/events');
await waitForLiveApis();
const expense = await api(
  groupPath + '/expenses',
  'POST',
  {
    paidBy: user.id,
    description: 'Startup validation',
    totalCents: 100,
    splitMode: 'EQUAL',
    participantIds: [user.id],
  },
  201,
);
assert.ok(expense.id);
const call = await api(groupPath + '/calls', 'POST', { video: false }, 201);
try {
  const admission = await api(`/api/calls/${call.callId}/token`, 'POST', {});
  assert.ok(admission.token);
} finally {
  await api(`/api/calls/${call.callId}/end`, 'POST', {}, 204);
}
// Exercise the same browser-reachable presigned endpoint used by Group, plus
// private-object access and Floci's actual CORS response (no internal URL rewrite).
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=',
  'base64',
);
const upload = await api(groupPath + '/photos/upload-url', 'POST', {
  mimeType: 'image/png',
  sizeBytes: png.length,
});
const origin = (process.env.GATEWAY_CORS_ORIGINS ?? 'http://localhost:5173').split(',')[0];
const cors = await fetch(upload.uploadUrl, {
  method: 'OPTIONS',
  signal: AbortSignal.timeout(10000),
  headers: {
    Origin: origin,
    'Access-Control-Request-Method': 'PUT',
    'Access-Control-Request-Headers': 'content-type',
  },
});
assert.ok(cors.ok, 'Floci must allow browser upload preflight');
assert.equal(cors.headers.get('access-control-allow-origin'), origin);
const put = await fetch(upload.uploadUrl, {
  method: 'PUT',
  body: png,
  headers: { 'Content-Type': 'image/png' },
  signal: AbortSignal.timeout(10000),
});
assert.ok(put.ok, 'presigned PUT must succeed');
const privateUrl = new URL(upload.uploadUrl);
privateUrl.search = '';
const anonymous = await fetch(privateUrl, { signal: AbortSignal.timeout(10000) });
assert.equal(anonymous.status, 403, 'photo objects must not be public');
const photo = await api(
  groupPath + '/photos',
  'POST',
  { objectKey: upload.objectKey, mimeType: 'image/png', sizeBytes: png.length },
  201,
);
try {
  let thumbnailReady = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    const photos = await api(groupPath + '/photos');
    if (photos.items.some((item) => item.id === photo.id && item.thumbnailKey)) {
      thumbnailReady = true;
      break;
    }
    await delay(1000);
  }
  assert.ok(thumbnailReady, 'BullMQ photo thumbnail must finish against Floci');
  const link = await api(`/api/photos/${photo.id}/download-url?thumbnail=true`);
  const download = await fetch(link.downloadUrl, { signal: AbortSignal.timeout(10000) });
  assert.ok(download.ok, 'presigned thumbnail download must succeed');
  assert.ok((await download.arrayBuffer()).byteLength > 0);
} finally {
  await api(`/api/photos/${photo.id}`, 'DELETE', undefined, 204);
}
assert.equal((await fetch(base + '/webhooks/livekit')).status, 404);
console.log(
  'Startup checks passed: all services healthy without restarts, all init jobs completed, gateway routes reach six real APIs, LiveKit token/end, private Floci upload/CORS/thumbnail/download.',
);
