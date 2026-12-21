import assert from "node:assert/strict";
import test from "node:test";
import { PrismaClient } from "@prisma/client";

test("writes expenses and splits atomically, and enforces database checks", async () => {
  const db = new PrismaClient();
  const rollback = new Error("Rollback test data");
  let createdId;
  try {
    await assert.rejects(db.$transaction(async (transaction) => {
      const expense = await transaction.expense.create({
        data: {
          groupId: "test-group",
          paidBy: "alice",
          description: "Integration test",
          totalCents: 100n,
          splitMode: "EQUAL",
          splits: { create: [
            { userId: "alice", shareCents: 50n },
            { userId: "bob", shareCents: 50n },
          ] },
        },
        include: { splits: true },
      });
      createdId = expense.id;
      assert.equal(expense.splits.reduce((sum, row) => sum + row.shareCents, 0n), 100n);
      throw rollback;
    }), (error) => error === rollback);
    assert.equal(await db.expense.findUnique({ where: { id: createdId } }), null);
    await assert.rejects(db.settlement.create({
      data: { groupId: "test-group", fromUser: "alice", toUser: "alice", amountCents: 100n },
    }), /settlements_users_different/);
  } finally {
    await db.$disconnect();
  }
});
