import assert from 'node:assert/strict';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import { createExpense } from '../../src/data/create-expense.ts';

test('createExpense saves calculated shares for all three modes', async () => {
  const db = new PrismaClient();
  const rollback = new Error('Rollback repository test');
  try {
    await assert.rejects(
      db.$transaction(async (transaction) => {
        for (const split of [
          { splitMode: 'EQUAL', totalCents: 100, participantIds: ['alice', 'bob'] },
          {
            splitMode: 'AMOUNT',
            totalCents: 100,
            shares: [
              { userId: 'alice', shareCents: 30 },
              { userId: 'bob', shareCents: 70 },
            ],
          },
          {
            splitMode: 'PERCENTAGE',
            totalCents: 100,
            participants: [
              { userId: 'alice', percentage: 30 },
              { userId: 'bob', percentage: 70 },
            ],
          },
        ]) {
          const expense = await createExpense(transaction, {
            groupId: 'test-group',
            paidBy: 'alice',
            description: ' Dinner ',
            split,
          });
          assert.equal(expense.description, 'Dinner');
          assert.equal(expense.splitMode, split.splitMode);
          assert.deepEqual(
            expense.splits.map((row) => row.shareCents),
            split.splitMode === 'EQUAL' ? [50n, 50n] : [30n, 70n],
          );
          const saved = await transaction.expense.findUnique({
            where: { id: expense.id },
            include: { splits: true },
          });
          assert.equal(saved.splits.length, 2);
        }
        const before = await transaction.expense.count();
        await assert.rejects(
          createExpense(transaction, {
            groupId: 'test-group',
            paidBy: 'alice',
            description: 'Invalid',
            split: {
              splitMode: 'AMOUNT',
              totalCents: 100,
              shares: [{ userId: 'alice', shareCents: 99 }],
            },
          }),
          /add up/,
        );
        assert.equal(await transaction.expense.count(), before);
        throw rollback;
      }),
      (error) => error === rollback,
    );
  } finally {
    await db.$disconnect();
  }
});

test('writes expenses and splits atomically, and enforces database checks', async () => {
  const db = new PrismaClient();
  const rollback = new Error('Rollback test data');
  let createdId;
  try {
    await assert.rejects(
      db.$transaction(async (transaction) => {
        const expense = await transaction.expense.create({
          data: {
            groupId: 'test-group',
            paidBy: 'alice',
            description: 'Integration test',
            totalCents: 100n,
            splitMode: 'EQUAL',
            splits: {
              create: [
                { userId: 'alice', shareCents: 50n },
                { userId: 'bob', shareCents: 50n },
              ],
            },
          },
          include: { splits: true },
        });
        createdId = expense.id;
        assert.equal(
          expense.splits.reduce((sum, row) => sum + row.shareCents, 0n),
          100n,
        );
        throw rollback;
      }),
      (error) => error === rollback,
    );
    assert.equal(await db.expense.findUnique({ where: { id: createdId } }), null);
    await assert.rejects(
      db.settlement.create({
        data: { groupId: 'test-group', fromUser: 'alice', toUser: 'alice', amountCents: 100n },
      }),
      /settlements_users_different/,
    );
  } finally {
    await db.$disconnect();
  }
});
