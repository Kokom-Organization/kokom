import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createAuthVerifier } from '@kokom/auth-verify';
import { createRulesClient } from '@kokom/rules';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { io as createSocketClient } from 'socket.io-client';
import { createApp } from '../src/app.ts';
import { createNoopCache } from '../src/cache/valkey.ts';
import { loadConfig } from '../src/config.ts';
import { createLocationGrpcServer } from '../src/grpc/server.ts';
import { createInMemoryLocationRepository } from '../src/repositories/in-memory.repo.ts';
import { createLocationService } from '../src/services/location.service.ts';
import { attachLocationSocket } from '../src/ws/location-socket.ts';

const GROUP_ID = '10000000-0000-4000-8000-000000000001';
const ALICE_ID = '00000000-0000-4000-8000-000000000001';
const BOB_ID = '00000000-0000-4000-8000-000000000002';
const OUTSIDER_ID = '00000000-0000-4000-8000-000000000077';

async function setupLocation(t, options = {}) {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'loc-test-1', alg: 'RS256', use: 'sig' };
  const auth = createAuthVerifier({
    getKey: createLocalJWKSet({ keys: [jwk] }),
    allowTestKey: false,
  });

  let featureLocation = true;
  const rules = createRulesClient({
    fetchEffectiveRules: async () => ({ 'feature.location': JSON.stringify(featureLocation) }),
  });
  t.after(() => rules.close());

  const roles = new Map([
    [ALICE_ID, 'OWNER'],
    [BOB_ID, 'MEMBER'],
  ]);
  const groupClient = {
    async isMember(groupId, userId) {
      if (groupId !== GROUP_ID || !roles.has(userId)) return { isMember: false, role: '' };
      return { isMember: true, role: roles.get(userId) };
    },
    close() {},
  };

  let currentNow = Date.now();
  const repo = createInMemoryLocationRepository();
  const cache = createNoopCache();
  const location = createLocationService(repo, cache, groupClient, {
    throttleMs: options.throttleMs ?? 1000,
    nowFn: () => currentNow,
  });

  const app = createApp({ location, auth, rules });
  const httpServer = app.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  const socketHandle = attachLocationSocket({ httpServer, location, auth, groupClient });
  t.after(async () => {
    await socketHandle.close();
    await new Promise((resolve) => httpServer.close(resolve));
  });

  const signToken = (sub) =>
    new SignJWT({ role: 'USER', region: 'IN', org: 'test' })
      .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
      .setIssuer('kokom-identity')
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey);

  return {
    baseUrl: `http://127.0.0.1:${httpServer.address().port}`,
    signToken,
    setFeatureLocation: async (enabled) => {
      featureLocation = enabled;
      await rules.invalidate();
    },
    advanceMs: (ms) => {
      currentNow += ms;
    },
    location,
    repo,
    getNow: () => currentNow,
  };
}

async function reqJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

test('config defaults and production safety guards', () => {
  const config = loadConfig({});
  assert.equal(config.HTTP_PORT, 4002);
  assert.equal(config.GRPC_PORT, 5002);
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /production requires/);
  const blank = loadConfig({ GRPC_TLS_ENABLED: 'false', GRPC_KEY_FILE: '', DATABASE_URL: '' });
  assert.equal(blank.GRPC_KEY_FILE, undefined);
});

test('health endpoint and standard gRPC health listener respond cleanly', async (t) => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const health = await reqJson(`http://127.0.0.1:${server.address().port}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(health.body, { status: 'ok', service: 'location' });

  const grpcServer = createLocationGrpcServer();
  const port = await grpcServer.listen(0, '127.0.0.1');
  t.after(() => grpcServer.close());
  assert.ok(port > 0);
});

test('share lifecycle, validation, throttle, expiry cleanup, feature flag, and pins', async (t) => {
  const env = await setupLocation(t, { throttleMs: 1000 });
  const aliceAuth = { authorization: `Bearer ${await env.signToken(ALICE_ID)}` };
  const bobAuth = { authorization: `Bearer ${await env.signToken(BOB_ID)}` };
  const outsiderAuth = { authorization: `Bearer ${await env.signToken(OUTSIDER_ID)}` };

  // Outsider is blocked from reading/sharing.
  const denied = await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/location`, {
    headers: outsiderAuth,
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, 'FORBIDDEN');

  // Cannot update before starting a share.
  const beforeShare = await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/location`, {
    method: 'PUT',
    headers: aliceAuth,
    body: JSON.stringify({ lat: 15.55, lng: 73.75 }),
  });
  assert.equal(beforeShare.status, 422);
  assert.equal(beforeShare.body.error.code, 'RULE_VIOLATION');

  // Start sharing for 10 minutes.
  const started = await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/location/share`, {
    method: 'POST',
    headers: aliceAuth,
    body: JSON.stringify({ durationMinutes: 10 }),
  });
  assert.equal(started.status, 200);

  // Reject out-of-range coordinates.
  const badCoords = await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/location`, {
    method: 'PUT',
    headers: aliceAuth,
    body: JSON.stringify({ lat: 95, lng: 73.75 }),
  });
  assert.equal(badCoords.status, 400);
  assert.equal(badCoords.body.error.code, 'VALIDATION_FAILED');

  // First update succeeds; immediate second update is throttled (429).
  const okUpdate = await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/location`, {
    method: 'PUT',
    headers: aliceAuth,
    body: JSON.stringify({ lat: 15.5512, lng: 73.7544 }),
  });
  assert.equal(okUpdate.status, 204);

  const throttled = await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/location`, {
    method: 'PUT',
    headers: aliceAuth,
    body: JSON.stringify({ lat: 15.552, lng: 73.755 }),
  });
  assert.equal(throttled.status, 429);
  assert.equal(throttled.body.error.code, 'RATE_LIMITED');

  // Bob sees Alice's latest position.
  const positions = await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/location`, {
    headers: bobAuth,
  });
  assert.equal(positions.status, 200);
  assert.equal(positions.body.items.length, 1);
  assert.equal(positions.body.items[0].userId, ALICE_ID);

  // Create a pin expiring in 5 minutes; Bob cannot delete Alice's pin (Alice is OWNER).
  const pin = await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/pins`, {
    method: 'POST',
    headers: aliceAuth,
    body: JSON.stringify({
      lat: 15.553,
      lng: 73.758,
      note: 'Beach shack',
      expiresAt: new Date(env.getNow() + 5 * 60_000).toISOString(),
    }),
  });
  assert.equal(pin.status, 201);

  const bobDeleteDenied = await reqJson(`${env.baseUrl}/api/pins/${pin.body.id}`, {
    method: 'DELETE',
    headers: bobAuth,
  });
  assert.equal(bobDeleteDenied.status, 403);

  // Advance clock 11 minutes -> share and pin both expire and cleanup clears them.
  env.advanceMs(11 * 60_000);
  const afterExpiry = await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/location`, {
    headers: bobAuth,
  });
  assert.equal(afterExpiry.body.items.length, 0);
  const cleanup = await env.location.cleanupExpired();
  assert.equal(cleanup.clearedShares, 1);
  assert.equal(cleanup.deletedPins, 1);

  // feature.location=false blocks new shares with FEATURE_DISABLED (403).
  await env.setFeatureLocation(false);
  const disabled = await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/location/share`, {
    method: 'POST',
    headers: aliceAuth,
    body: JSON.stringify({ durationMinutes: 15 }),
  });
  assert.equal(disabled.status, 403);
  assert.equal(disabled.body.error.code, 'FEATURE_DISABLED');
});

test('Socket.IO /ws/location enforces auth/membership and broadcasts updates to group members', async (t) => {
  const env = await setupLocation(t, { throttleMs: 0 });
  const aliceToken = await env.signToken(ALICE_ID);
  const bobToken = await env.signToken(BOB_ID);
  const outsiderToken = await env.signToken(OUTSIDER_ID);

  // Non-member socket rejected.
  const outsider = createSocketClient(env.baseUrl, {
    path: '/ws/location',
    query: { groupId: GROUP_ID },
    auth: { accessToken: outsiderToken },
    transports: ['websocket'],
    reconnection: false,
  });
  t.after(() => outsider.close());
  const err = await new Promise((resolve) => outsider.once('connect_error', resolve));
  assert.match(err.message, /FORBIDDEN/);

  // Two group members connect; Bob receives Alice's live position update.
  const bobSocket = createSocketClient(env.baseUrl, {
    path: '/ws/location',
    query: { groupId: GROUP_ID },
    auth: { accessToken: bobToken },
    transports: ['websocket'],
    reconnection: false,
  });
  t.after(() => bobSocket.close());
  await once(bobSocket, 'connect');

  const eventPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Timed out waiting for location.update')),
      3000,
    );
    bobSocket.once('location.update', (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

  const aliceAuth = { authorization: `Bearer ${aliceToken}` };
  await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/location/share`, {
    method: 'POST',
    headers: aliceAuth,
    body: JSON.stringify({ durationMinutes: 15 }),
  });
  const updated = await reqJson(`${env.baseUrl}/api/groups/${GROUP_ID}/location`, {
    method: 'PUT',
    headers: aliceAuth,
    body: JSON.stringify({ lat: 15.554, lng: 73.756 }),
  });
  assert.equal(updated.status, 204);

  const received = await eventPromise;
  assert.equal(received.type, 'POSITION');
  assert.equal(received.groupId, GROUP_ID);
  assert.equal(received.userId, ALICE_ID);
  assert.equal(received.lat, 15.554);
  assert.equal(received.lng, 73.756);
});
