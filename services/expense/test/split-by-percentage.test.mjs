import assert from 'node:assert/strict';
import test from 'node:test';
import { splitByPercentage } from '../src/domain/split-by-percentage.ts';

test('allocates a 30/70 split', () => {
  assert.deepEqual(
    splitByPercentage(10000, [
      { userId: 'bob', percentage: 70 },
      { userId: 'alice', percentage: 30 },
    ]),
    [
      { userId: 'alice', shareCents: 3000 },
      { userId: 'bob', shareCents: 7000 },
    ],
  );
});

test('assigns leftover cents to the largest fractional share', () => {
  assert.deepEqual(
    splitByPercentage(100, [
      { userId: 'alice', percentage: 33.33 },
      { userId: 'bob', percentage: 33.33 },
      { userId: 'charlie', percentage: 33.34 },
    ]),
    [
      { userId: 'alice', shareCents: 33 },
      { userId: 'bob', shareCents: 33 },
      { userId: 'charlie', shareCents: 34 },
    ],
  );
});

test('breaks ties by ID without changing input', () => {
  const input = [
    { userId: 'bob', percentage: 50 },
    { userId: 'alice', percentage: 50 },
  ];
  assert.deepEqual(splitByPercentage(1, input), [
    { userId: 'alice', shareCents: 1 },
    { userId: 'bob', shareCents: 0 },
  ]);
  assert.equal(input[0].userId, 'bob');
});

test('rejects invalid percentages, precision and totals', () => {
  for (const percentage of [-1, 101, NaN, Infinity, 33.333]) {
    assert.throws(() => splitByPercentage(100, [{ userId: 'alice', percentage }]));
  }
  assert.throws(() => splitByPercentage(100, [{ userId: 'alice', percentage: 99 }]));
  for (const total of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => splitByPercentage(total, [{ userId: 'alice', percentage: 100 }]));
  }
});

test('rejects empty and duplicate participants', () => {
  for (const input of [
    [],
    [{ userId: ' ', percentage: 100 }],
    [
      { userId: 'alice', percentage: 50 },
      { userId: 'alice', percentage: 50 },
    ],
  ]) {
    assert.throws(() => splitByPercentage(100, input));
  }
});

test('preserves totals across percentages and safe integer boundaries', () => {
  for (const total of [1, 99, 10000, Number.MAX_SAFE_INTEGER]) {
    for (let units = 0; units <= 10000; units += 37) {
      const input = [
        { userId: 'alice', percentage: units / 100 },
        { userId: 'bob', percentage: (10000 - units) / 100 },
      ];
      const shares = splitByPercentage(total, input);
      assert.equal(
        shares.reduce((sum, row) => sum + BigInt(row.shareCents), 0n),
        BigInt(total),
      );
      assert.ok(
        shares.every(({ shareCents }) => Number.isSafeInteger(shareCents) && shareCents >= 0),
      );
      assert.deepEqual(shares, splitByPercentage(total, [...input].reverse()));
    }
  }
});
