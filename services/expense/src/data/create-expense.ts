import type { Prisma } from '@prisma/client';
import { calculateSplit } from '../domain/calculate-split.ts';
import { parseSplitInput } from '../domain/parse-split-input.ts';

export type CreateExpenseInput = {
  groupId: string;
  paidBy: string;
  description: string;
  split: unknown;
};

/**
 * Database persistence only. The caller must check authentication,
 * group membership and feature rules before invoking this function.
 */
export async function createExpense(
  db: Pick<Prisma.TransactionClient, 'expense'>,
  input: CreateExpenseInput,
) {
  for (const value of [input.groupId, input.paidBy, input.description]) {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new Error('Group, payer and description must be nonempty strings');
    }
  }
  const split = parseSplitInput(input.split);
  const shares = calculateSplit(split);

  // Prisma nested writes insert the expense and all splits atomically.
  return db.expense.create({
    data: {
      groupId: input.groupId,
      paidBy: input.paidBy,
      description: input.description.trim(),
      totalCents: BigInt(split.totalCents),
      splitMode: split.splitMode,
      splits: {
        create: shares.map(({ userId, shareCents }) => ({
          userId,
          shareCents: BigInt(shareCents),
        })),
      },
    },
    include: { splits: { orderBy: { userId: 'asc' } } },
  });
}
