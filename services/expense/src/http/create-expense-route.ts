import { Router } from 'express';
import { parseSplitInput } from '../domain/parse-split-input.ts';
import { calculateSplit } from '../domain/calculate-split.ts';
import type { CreateExpenseInput } from '../data/create-expense.ts';
import { HttpError, ValidationError } from './errors.ts';

export type ExpenseRouteDependencies = {
  authenticate: (authorization: string | undefined) => Promise<string>;
  authorize: (input: {
    groupId: string;
    actorId: string;
    paidBy: string;
    participantIds: string[];
  }) => Promise<void>;
  save: (input: CreateExpenseInput) => Promise<unknown>;
};

export function createExpenseRouter(dependencies?: ExpenseRouteDependencies) {
  const router = Router();
  router.post('/api/groups/:id/expenses', async (request, response) => {
    if (!dependencies) {
      throw new HttpError(503, 'INTERNAL', 'Expense creation is not configured');
    }
    const actorId = await dependencies.authenticate(request.get('authorization'));
    const body: unknown = request.body;
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new ValidationError('Expense body must be an object');
    }
    const fields = body as Record<string, unknown>;
    if (
      typeof fields.paidBy !== 'string' ||
      !fields.paidBy.trim() ||
      typeof fields.description !== 'string' ||
      !fields.description.trim()
    ) {
      throw new ValidationError('Payer and description are required');
    }
    let split;
    try {
      split = parseSplitInput(body);
    } catch (error) {
      throw new ValidationError(error instanceof Error ? error.message : 'Invalid split');
    }
    const groupId = String(request.params.id);
    await dependencies.authorize({
      groupId,
      actorId,
      paidBy: fields.paidBy,
      participantIds: calculateSplit(split).map((share) => share.userId),
    });
    const saved = await dependencies.save({
      groupId,
      paidBy: fields.paidBy,
      description: fields.description,
      split,
    });
    const json = JSON.stringify(saved, (_key, value) => {
      if (typeof value !== 'bigint') return value;
      const number = Number(value);
      if (!Number.isSafeInteger(number)) throw new Error('Unsafe monetary value');
      return number;
    });
    response.status(201).type('json').send(json);
  });
  return router;
}
