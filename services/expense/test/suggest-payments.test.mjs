import assert from 'node:assert/strict';
import test from 'node:test';
import { suggestPayments } from '../src/domain/suggest-payments.ts';
import { calculateBalances } from '../src/domain/calculate-balances.ts';
import { splitEqually } from '../src/domain/split-equally.ts';

test('suggests payments from debtors to creditors', () => {
  assert.deepEqual(
    suggestPayments([
      { userId: 'alice', balanceCents: 80000 },
      { userId: 'bob', balanceCents: -40000 },
      { userId: 'charlie', balanceCents: -40000 },
    ]),
    [
      { fromUser: 'bob', toUser: 'alice', amountCents: 40000 },
      { fromUser: 'charlie', toUser: 'alice', amountCents: 40000 },
    ],
  );
});

test("splits one debtor's payment across creditors", () => {
  assert.deepEqual(
    suggestPayments([
      { userId: 'alice', balanceCents: 3000 },
      { userId: 'bob', balanceCents: -5000 },
      { userId: 'charlie', balanceCents: 2000 },
    ]),
    [
      { fromUser: 'bob', toUser: 'alice', amountCents: 3000 },
      { fromUser: 'bob', toUser: 'charlie', amountCents: 2000 },
    ],
  );
});

test('suggestions clear the ledger when recorded as settlements', () => {
  const expenses = [
    {
      paidBy: 'alice',
      totalCents: 10001,
      shares: splitEqually(10001, ['alice', 'bob', 'charlie']),
    },
    { paidBy: 'bob', totalCents: 4000, shares: splitEqually(4000, ['alice', 'bob', 'charlie']) },
  ];
  const balances = calculateBalances(expenses);
  const snapshot = structuredClone(balances);
  const payments = suggestPayments(balances);
  assert.ok(calculateBalances(expenses, payments).every((row) => row.balanceCents === 0));
  assert.deepEqual(balances, snapshot);
  assert.deepEqual(payments, suggestPayments([...balances].reverse()));
});

test('returns no payments when balances are zero', () => {
  assert.deepEqual(suggestPayments([]), []);
  assert.deepEqual(suggestPayments([{ userId: 'alice', balanceCents: 0 }]), []);
});

test('rejects invalid or unbalanced input', () => {
  for (const rows of [
    [{ userId: 'alice', balanceCents: 1 }],
    [{ userId: ' ', balanceCents: 0 }],
    [{ userId: 'alice', balanceCents: NaN }],
    [{ userId: 'alice', balanceCents: 0.5 }],
    [{ userId: 'alice', balanceCents: Number.MAX_SAFE_INTEGER + 1 }],
    [
      { userId: 'alice', balanceCents: 1 },
      { userId: 'alice', balanceCents: -1 },
    ],
  ])
    assert.throws(() => suggestPayments(rows));
});
