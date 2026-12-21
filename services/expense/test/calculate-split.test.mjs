import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateSplit } from '../src/domain/calculate-split.ts';

test('selects equal splitting', () => {
  assert.deepEqual(
    calculateSplit({
      splitMode: 'EQUAL',
      totalCents: 100,
      participantIds: ['bob', 'alice'],
    }),
    [
      { userId: 'alice', shareCents: 50 },
      { userId: 'bob', shareCents: 50 },
    ],
  );
});

test('selects exact amounts', () => {
  assert.deepEqual(
    calculateSplit({
      splitMode: 'AMOUNT',
      totalCents: 100,
      shares: [
        { userId: 'alice', shareCents: 20 },
        { userId: 'bob', shareCents: 80 },
      ],
    }),
    [
      { userId: 'alice', shareCents: 20 },
      { userId: 'bob', shareCents: 80 },
    ],
  );
});

test('selects percentage splitting', () => {
  assert.deepEqual(
    calculateSplit({
      splitMode: 'PERCENTAGE',
      totalCents: 100,
      participants: [
        { userId: 'alice', percentage: 30 },
        { userId: 'bob', percentage: 70 },
      ],
    }),
    [
      { userId: 'alice', shareCents: 30 },
      { userId: 'bob', shareCents: 70 },
    ],
  );
});

test('passes validation errors to the caller', () => {
  assert.throws(
    () =>
      calculateSplit({
        splitMode: 'AMOUNT',
        totalCents: 100,
        shares: [{ userId: 'alice', shareCents: 99 }],
      }),
    /add up/,
  );
});

test('rejects an unknown mode at runtime', () => {
  assert.throws(
    () =>
      calculateSplit({
        splitMode: 'OTHER',
        totalCents: 100,
      }),
    /Unsupported/,
  );
});
