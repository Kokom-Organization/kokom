import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateBalances } from '../src/domain/calculate-balances.ts';
import { splitEqually } from '../src/domain/split-equally.ts';

const expenses = [
  {
    paidBy: 'alice',
    totalCents: 10000,
    shares: splitEqually(10000, ['alice', 'bob']),
  },
];

test('a partial repayment reduces both outstanding balances', () => {
  assert.deepEqual(
    calculateBalances(expenses, [{ fromUser: 'bob', toUser: 'alice', amountCents: 2000 }]),
    [
      { userId: 'alice', balanceCents: 3000 },
      { userId: 'bob', balanceCents: -3000 },
    ],
  );
});

test('multiple repayments can settle the full debt', () => {
  assert.deepEqual(
    calculateBalances(expenses, [
      { fromUser: 'bob', toUser: 'alice', amountCents: 2000 },
      { fromUser: 'bob', toUser: 'alice', amountCents: 3000 },
    ]),
    [
      { userId: 'alice', balanceCents: 0 },
      { userId: 'bob', balanceCents: 0 },
    ],
  );
});

test('recorded overpayments reverse the balance and preserve a zero total', () => {
  assert.deepEqual(
    calculateBalances(expenses, [{ fromUser: 'bob', toUser: 'alice', amountCents: 6000 }]),
    [
      { userId: 'alice', balanceCents: -1000 },
      { userId: 'bob', balanceCents: 1000 },
    ],
  );
});

test('rejects invalid settlement amounts and identities', () => {
  for (const amountCents of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() =>
      calculateBalances(expenses, [{ fromUser: 'bob', toUser: 'alice', amountCents }]),
    );
  }
  for (const [fromUser, toUser] of [
    ['', 'alice'],
    ['bob', ' '],
    ['bob', 'bob'],
  ]) {
    assert.throws(() => calculateBalances(expenses, [{ fromUser, toUser, amountCents: 100 }]));
  }
});
