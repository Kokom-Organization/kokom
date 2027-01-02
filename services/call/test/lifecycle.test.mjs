import test from 'node:test';
import assert from 'node:assert/strict';
import { callLifecycle } from '../src/lifecycle.ts';
const date = (seconds) => new Date(Date.UTC(2027, 0, 2, 12, 0, seconds));
const call = { status: 'RINGING', createdAt: date(0), expiresAt: date(120), answeredAt: null };
const session = (userId, join, left = null) => ({
  userId,
  joinedAt: date(join),
  leftAt: left === null ? null : date(left),
});
test('unanswered calls end at 30 seconds, including when no browser is connected', () => {
  assert.equal(callLifecycle(call, [], date(29)).reason, null);
  assert.equal(callLifecycle(call, [], date(30)).reason, 'NOBODY_JOINED');
  assert.equal(callLifecycle(call, [session('caller', 1)], date(30)).reason, 'NO_ANSWER');
  assert.equal(
    callLifecycle(call, [session('caller', 1), session('caller', 5)], date(30)).reason,
    'NO_ANSWER',
  );
});
test('two distinct people answer a call; a late answer cannot revive it', () => {
  const answered = callLifecycle(call, [session('a', 1), session('b', 20)], date(31));
  assert.equal(answered.reason, null);
  assert.equal(answered.answeredAt.toISOString(), date(20).toISOString());
  assert.equal(
    callLifecycle(call, [session('a', 1), session('b', 31)], date(32)).reason,
    'NO_ANSWER',
  );
});
test('answered calls end after the reconnect grace period when fewer than two remain', () => {
  const sessions = [session('a', 1, 42), session('b', 3, 40), session('a', 44)];
  assert.equal(callLifecycle(call, sessions, date(44)).reason, null);
  assert.equal(callLifecycle(call, sessions, date(45)).reason, 'PARTICIPANTS_LEFT');
  const resumed = [...sessions, session('b', 44)];
  assert.equal(callLifecycle(call, resumed, date(50)).reason, null);
  assert.equal(callLifecycle(call, resumed, date(120)).reason, 'TIME_LIMIT');
});
test('zero-length or out-of-order attendance does not create a second live participant', () => {
  assert.equal(
    callLifecycle(call, [session('a', 1), session('b', 2, 2)], date(30)).reason,
    'NO_ANSWER',
  );
});
