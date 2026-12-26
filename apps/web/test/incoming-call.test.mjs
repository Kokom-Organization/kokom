import assert from 'node:assert/strict';
import test from 'node:test';
import { matchIncomingCall } from '../src/features/calls/incoming.ts';
test('incoming alerts resolve a live call and reject stale, ended, dismissed, wrong-group and already-joined calls', () => {
  const now = Date.now(),
    n = {
      id: 'notice',
      title: 'Incoming call',
      groupId: 'g',
      readAt: null,
      createdAt: new Date(now - 500).toISOString(),
    };
  const c = {
    id: 'call',
    groupId: 'g',
    status: 'ACTIVE',
    createdAt: new Date(now - 1000).toISOString(),
    expiresAt: new Date(now + 60000).toISOString(),
    participants: [],
  };
  assert.equal(matchIncomingCall(n, [c], now, 'bob', [])?.id, 'call');
  for (const change of [
    { status: 'ENDED' },
    { groupId: 'other' },
    { expiresAt: new Date(now - 1).toISOString() },
    { createdAt: new Date(now + 5000).toISOString() },
    { participants: [{ userId: 'bob', leftAt: null }] },
  ])
    assert.equal(matchIncomingCall(n, [{ ...c, ...change }], now, 'bob', []), null);
  assert.equal(matchIncomingCall(n, [c], now, 'bob', ['call']), null);
  assert.equal(
    matchIncomingCall({ ...n, readAt: new Date().toISOString() }, [c], now, 'bob', []),
    null,
  );
  assert.equal(
    matchIncomingCall(
      { ...n, createdAt: new Date(now - 61000).toISOString() },
      [c],
      now,
      'bob',
      [],
    ),
    null,
  );
  assert.equal(matchIncomingCall({ ...n, createdAt: 'invalid' }, [c], now, 'bob', []), null);
  assert.equal(
    matchIncomingCall(
      n,
      [{ ...c, participants: [{ userId: 'bob', leftAt: new Date().toISOString() }] }],
      now,
      'bob',
      [],
    )?.id,
    'call',
  );
});
