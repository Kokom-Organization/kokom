import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateBalances } from '../src/domain/calculate-balances.ts';
import { splitEqually } from '../src/domain/split-equally.ts';

test("credits the payer and debits each participant's share", () => {
  assert.deepEqual(
    calculateBalances([
      {
        paidBy: 'alice',
        totalCents: 120000,
        shares: splitEqually(120000, ['alice', 'bob', 'charlie']),
      },
    ]),
    [
      { userId: 'alice', balanceCents: 80000 },
      { userId: 'bob', balanceCents: -40000 },
      { userId: 'charlie', balanceCents: -40000 },
    ],
  );
});

test('combines expenses paid by different members', () => {
  const expenses = [
    { paidBy: 'alice', totalCents: 10000, shares: splitEqually(10000, ['alice', 'bob']) },
    { paidBy: 'bob', totalCents: 6000, shares: splitEqually(6000, ['alice', 'bob']) },
  ];
  const balances = calculateBalances(expenses);
  assert.deepEqual(balances, [
    { userId: 'alice', balanceCents: 2000 },
    { userId: 'bob', balanceCents: -2000 },
  ]);
  assert.equal(
    balances.reduce((sum, row) => sum + row.balanceCents, 0),
    0,
  );
  assert.deepEqual(balances, calculateBalances([...expenses].reverse()));
});

test('supports a payer who paid entirely for someone else', () => {
  assert.deepEqual(
    calculateBalances([
      {
        paidBy: 'alice',
        totalCents: 100,
        shares: [{ userId: 'bob', shareCents: 100 }],
      },
    ]),
    [
      { userId: 'alice', balanceCents: 100 },
      { userId: 'bob', balanceCents: -100 },
    ],
  );
});

test('returns no balances for no expenses', () => {
  assert.deepEqual(calculateBalances([]), []);
});

test('rejects an invalid payer or mismatched shares', () => {
  assert.throws(
    () =>
      calculateBalances([
        {
          paidBy: ' ',
          totalCents: 100,
          shares: [{ userId: 'bob', shareCents: 100 }],
        },
      ]),
    /Payer/,
  );
  assert.throws(
    () =>
      calculateBalances([
        {
          paidBy: 'alice',
          totalCents: 100,
          shares: [{ userId: 'bob', shareCents: 99 }],
        },
      ]),
    /add up/,
  );
});

test('rejects accumulated balances beyond the safe integer range', () => {
  const expense = {
    paidBy: 'alice',
    totalCents: Number.MAX_SAFE_INTEGER,
    shares: [{ userId: 'bob', shareCents: Number.MAX_SAFE_INTEGER }],
  };
  assert.throws(() => calculateBalances([expense, expense]), /safe integer/);
});
