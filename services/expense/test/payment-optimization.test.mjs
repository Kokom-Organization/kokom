import assert from 'node:assert/strict';
import test from 'node:test';
import { suggestPayments } from '../src/domain/suggest-payments.ts';

test('finds two payments where ID-order matching would need three', () => {
  const rows = [
    { userId: 'alice', balanceCents: 300 },
    { userId: 'bob', balanceCents: -200 },
    { userId: 'charlie', balanceCents: 200 },
    { userId: 'david', balanceCents: -300 },
  ];
  const result = suggestPayments(rows);
  assert.equal(result.length, 2);
  const remaining = new Map(rows.map((row) => [row.userId, row.balanceCents]));
  for (const payment of result) {
    remaining.set(payment.fromUser, remaining.get(payment.fromUser) + payment.amountCents);
    remaining.set(payment.toUser, remaining.get(payment.toUser) - payment.amountCents);
  }
  assert.ok([...remaining.values()].every((value) => value === 0));
  assert.deepEqual(result, suggestPayments([...rows].reverse()));
});

test('handles 20 nonzero members with exact matching', () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    userId: String(i).padStart(2, '0'),
    balanceCents: i % 2 === 0 ? i + 1 : -i,
  }));
  assert.equal(suggestPayments(rows).length, 10);
});

test('larger groups still receive a valid settlement plan', () => {
  const rows = Array.from({ length: 22 }, (_, i) => ({
    userId: String(i).padStart(2, '0'),
    balanceCents: i % 2 ? -100 : 100,
  }));
  const payments = suggestPayments(rows);
  assert.equal(
    payments.reduce((sum, row) => sum + row.amountCents, 0),
    1100,
  );
});
