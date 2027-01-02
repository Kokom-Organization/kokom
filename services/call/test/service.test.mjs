import assert from 'node:assert/strict';
import test from 'node:test';
import { createCallService } from '../src/services/call.service.ts';
import { loadConfig } from '../src/config.ts';
const actor = {
  id: '00000000-0000-4000-8000-000000000001',
  role: 'USER',
  region: null,
  organization: null,
  authorization: 'Bearer test',
};
const input = {
  groupId: '00000000-0000-4000-8000-000000000010',
  initiatorId: actor.id,
  video: false,
};
function fixture() {
  const calls = [];
  const call = {
    id: '00000000-0000-4000-8000-000000000020',
    groupId: input.groupId,
    roomName: 'test-room',
    maxParticipants: 2,
    videoEnabled: false,
    status: 'RINGING',
    expiresAt: new Date(Date.now() + 60000),
  };
  const values = { 'feature.calls': true, 'call.maxParticipants': 2, 'call.maxDurationMinutes': 1 };
  const deps = {
    repo: {
      async create(value) {
        calls.push(value);
        return call;
      },
      async provision() {
        return call;
      },
      async ring(_id, fn) {
        await fn();
      },
      async find() {
        return call;
      },
      async admit(_id, _user, _max, _now, issue) {
        return { call, token: await issue(call, 30), expiresAt: call.expiresAt };
      },
      async end() {
        calls.push('ended');
      },
      async cleanup() {
        calls.push('cleaned');
      },
      async pending() {
        return [call];
      },
      async leave() {
        calls.push('left');
      },
      async list() {
        return [call];
      },
    },
    media: {
      async token() {
        return 'media-token';
      },
      async participants() {
        return [];
      },
    },
    rules: {
      async get(_user, key) {
        return values[key];
      },
    },
    async member() {},
    async ring() {
      calls.push('ring');
    },
    serverUrl: 'ws://test',
    warn() {},
  };
  return { deps, values, calls, call, service: createCallService(deps) };
}
test('history resolves actual attendee names after membership authorization', async () => {
  const f = fixture();
  f.call.participants = [
    { userId: actor.id, joinedAt: new Date(), leftAt: null },
    { userId: 'former-member', joinedAt: new Date(), leftAt: new Date() },
    { userId: actor.id, joinedAt: new Date(), leftAt: null },
  ];
  let lookups = 0;
  f.deps.names = async (ids, authorization) => {
    lookups++;
    assert.deepEqual(ids, [actor.id, 'former-member']);
    assert.equal(authorization, actor.authorization);
    return [
      { id: actor.id, name: 'Alice' },
      { id: 'former-member', name: 'Bob' },
    ];
  };
  const history = await f.service.history(input.groupId, actor, { limit: 20 });
  assert.deepEqual(
    history.items[0].participants.map((person) => person.name),
    ['Alice', 'Bob', 'Alice'],
  );
  f.deps.member = async () => {
    throw Object.assign(new Error('Not a member'), { code: 'FORBIDDEN' });
  };
  await assert.rejects(f.service.history(input.groupId, actor, { limit: 20 }), {
    code: 'FORBIDDEN',
  });
  assert.equal(lookups, 1);
});

test('history remains available when participant names cannot be resolved', async () => {
  const f = fixture();
  f.call.participants = [{ userId: actor.id, joinedAt: new Date(), leftAt: null }];
  f.deps.names = async () => {
    throw new Error('Identity service unavailable');
  };
  const history = await f.service.history(input.groupId, actor, { limit: 20 });
  assert.equal(history.items[0].participants[0].name, null);
});

test('start checks membership and rules and rejects initiator impersonation', async () => {
  const f = fixture();
  await assert.rejects(f.service.start({ ...input, initiatorId: 'other' }, actor), {
    code: 'FORBIDDEN',
  });
  f.values['feature.calls'] = false;
  await assert.rejects(f.service.start(input, actor), { code: 'FEATURE_DISABLED' });
  assert.equal(f.calls.length, 0);
  f.values['feature.calls'] = true;
  assert.equal((await f.service.start(input, actor)).callId, f.call.id);
  assert.equal(f.calls[0].videoEnabled, false);
  assert.equal(f.calls[1], 'ring');
  f.deps.member = async () => {
    throw Object.assign(new Error('Non-member'), { code: 'FORBIDDEN' });
  };
  await assert.rejects(f.service.token(f.call.id, actor), { code: 'FORBIDDEN' });
});
test('join returns only a room-scoped media token and validates numeric rules', async () => {
  const f = fixture();
  const result = await f.service.token(f.call.id, actor);
  assert.equal(result.token, 'media-token');
  assert.equal(result.serverUrl, 'ws://test');
  f.values['call.maxParticipants'] = 0;
  await assert.rejects(f.service.token(f.call.id, actor), { code: 'RULE_VIOLATION' });
});
test('maximum duration ends and deletes rooms, including after worker restart', async () => {
  const f = fixture();
  f.call.expiresAt = new Date(Date.now() - 1000);
  await f.service.maintain();
  assert.deepEqual(f.calls, ['ended', 'cleaned']);
});
test('call controls still work when the feature is disabled', async () => {
  const f = fixture();
  f.values['feature.calls'] = false;
  await f.service.leave(f.call.id, actor);
  await f.service.end(f.call.id, actor);
  assert.deepEqual(f.calls, ['left', 'ended', 'cleaned']);
});
test('production rejects test keys and insecure endpoints', () => {
  const config = {
    DATABASE_URL: 'postgresql://test/db',
    VALKEY_URL: 'redis://test',
    LIVEKIT_URL: 'http://test',
    LIVEKIT_API_KEY: 'test',
    LIVEKIT_API_SECRET: 'test-only-secret'.repeat(3),
  };
  assert.equal(loadConfig(config).HTTP_PORT, 4006);
  assert.throws(() => loadConfig({ ...config, NODE_ENV: 'production' }), /Production/);
});
