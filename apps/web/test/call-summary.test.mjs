import test from 'node:test';
import assert from 'node:assert/strict';
import { callSummary, callAttendees } from '../src/features/calls/summary.ts';

const call = {
  startedAt: '2027-01-01T10:00:00Z',
  endedAt: '2027-01-01T10:02:30Z',
  status: 'ENDED',
  participants: [
    { userId: 'alice', joinedAt: '2027-01-01T10:00:00Z' },
    { userId: 'bob', joinedAt: '2027-01-01T10:00:05Z' },
    { userId: 'alice', joinedAt: '2027-01-01T10:01:00Z' },
  ],
};
test('attendance groups rejoined sessions by person and preserves join and departure times', () => {
  const people = callAttendees({
    ...call,
    participants: [
      { userId: 'alice', name: 'Alice', joinedAt: '2027-01-01T10:01:00Z', leftAt: null },
      {
        userId: 'bob',
        name: 'Bob',
        joinedAt: '2027-01-01T10:00:05Z',
        leftAt: '2027-01-01T10:02:00Z',
      },
      { userId: 'alice', name: 'Alice', joinedAt: call.startedAt, leftAt: '2027-01-01T10:00:30Z' },
    ],
  });
  assert.equal(people.length, 2);
  assert.equal(people[0].name, 'Alice');
  assert.equal(people[0].sessions, 2);
  assert.equal(people[0].joinedAt, call.startedAt);
  assert.equal(people[0].leftAt, call.endedAt);
  assert.equal(people[0].present, false);
  assert.equal(people[1].name, 'Bob');
  const live = callAttendees({
    ...call,
    status: 'ACTIVE',
    endedAt: null,
    participants: [{ userId: 'alice', name: 'Alice', joinedAt: call.startedAt, leftAt: null }],
  });
  assert.equal(live[0].present, true);
});
test('call summary counts unique people, preserves recorded start, and shows fractional minutes', () => {
  const summary = callSummary(call);
  assert.equal(summary.joined, 2);
  assert.equal(summary.duration, '2.5 min');
  assert.equal(summary.started, new Date(call.startedAt).toLocaleString());
  assert.equal(summary.ongoing, false);
});
test('live calls use elapsed minutes, while unstarted calls show no invented start time', () => {
  const now = Date.parse('2027-01-01T10:03:00Z');
  assert.equal(callSummary({ ...call, endedAt: null, status: 'ACTIVE' }, now).duration, '3 min');
  assert.equal(callSummary({ ...call, endedAt: null, status: 'ACTIVE' }, now).ongoing, true);
  const ringing = callSummary(
    { ...call, startedAt: null, endedAt: null, status: 'RINGING', participants: [] },
    now,
  );
  assert.equal(ringing.started, 'Not started');
  assert.equal(ringing.duration, '0 min');
  assert.equal(ringing.joined, 0);
  assert.equal(callSummary({ ...call, endedAt: '2027-01-01T09:59:00Z' }).duration, '0 min');
});
