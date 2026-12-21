import { Router } from 'express';
import type { PrismaClient, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import type { Access, Actor } from '../integrations/access.ts';
import { createExpense } from '../data/create-expense.ts';
import { parseSplitInput } from '../domain/parse-split-input.ts';
import { calculateSplit } from '../domain/calculate-split.ts';
import { calculateBalances } from '../domain/calculate-balances.ts';
import { suggestPayments } from '../domain/suggest-payments.ts';
import { HttpError, ValidationError } from './errors.ts';
import { jsonValue } from './json.ts';

export type BalanceCache = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  invalidate(key: string): Promise<void>;
};
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(value: unknown): string {
  if (typeof value !== 'string' || !uuidPattern.test(value))
    throw new ValidationError('ID must be a UUID');
  return value;
}
function body(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ValidationError('JSON object required');
  return value as Record<string, unknown>;
}
function text(value: unknown, name: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000)
    throw new ValidationError(name + ' is invalid');
  return value.trim();
}
function split(value: unknown) {
  try {
    return parseSplitInput(value);
  } catch (error) {
    throw new ValidationError(error instanceof Error ? error.message : 'Invalid split');
  }
}
async function locked<T>(
  db: PrismaClient,
  groupId: string,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${groupId}, 0))`;
    return action(tx);
  });
}
function page(query: Record<string, unknown>) {
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new ValidationError('limit must be 1 to 100');
  const cursor = query.cursor === undefined ? undefined : uuid(query.cursor);
  return { take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), limit };
}

export function expenseApi(
  db: PrismaClient,
  access: Access,
  cache?: BalanceCache,
  notifications?: { remember(actor: Actor): void; tick(): Promise<void> },
) {
  const router = Router();
  router.use('/api', async (request, response, next) => {
    response.locals.actor = await access.authenticate(request.get('authorization'));
    notifications?.remember(response.locals.actor as Actor);
    response.once('finish', () => {
      void notifications?.tick();
    });
    next();
  });
  const actor = (locals: Record<string, unknown>) => locals.actor as Actor;
  async function allowed(groupId: string, user: Actor, write = false) {
    await access.member(groupId, user);
    if (write) await access.feature(user);
  }
  async function changed(groupId: string) {
    await cache?.invalidate('expense:balances:' + groupId).catch(() => {});
  }
  async function outbox(
    tx: Prisma.TransactionClient,
    groupId: string,
    user: Actor,
    message: string,
  ) {
    await tx.notificationOutbox.create({
      data: {
        groupId,
        actorId: user.id,
        body: message,
      },
    });
  }
  router.post('/api/groups/:id/expenses', async (request, response) => {
    const groupId = uuid(request.params.id),
      user = actor(response.locals);
    await allowed(groupId, user, true);
    const fields = body(request.body),
      input = split(fields);
    const paidBy = uuid(fields.paidBy),
      description = text(fields.description, 'description');
    const ids = calculateSplit(input).map((row) => uuid(row.userId));
    await access.participants(groupId, [paidBy, ...ids], user);
    const saved = await locked(db, groupId, async (tx) => {
      const result = await createExpense(tx, { groupId, paidBy, description, split: input });
      await outbox(tx, groupId, user, 'An expense was added');
      return result;
    });
    await changed(groupId);
    response.status(201).json(jsonValue(saved));
  });
  router.get('/api/groups/:id/expenses', async (request, response) => {
    const groupId = uuid(request.params.id);
    await allowed(groupId, actor(response.locals));
    const { limit, ...options } = page(request.query);
    const items = await db.expense.findMany({
      where: { groupId, deletedAt: null },
      ...options,
      orderBy: { id: 'asc' },
      include: { splits: true },
    });
    response.json(
      jsonValue({
        items: items.slice(0, limit),
        nextCursor: items.length > limit ? items[limit - 1].id : null,
      }),
    );
  });
  router.get('/api/expenses/:id', async (request, response) => {
    const expense = await db.expense.findUnique({
      where: { id: uuid(request.params.id) },
      include: { splits: true, revisions: { orderBy: { createdAt: 'asc' } } },
    });
    if (!expense || expense.deletedAt) throw new HttpError(404, 'NOT_FOUND', 'Expense not found');
    await allowed(expense.groupId, actor(response.locals));
    response.json(jsonValue(expense));
  });
  for (const method of ['patch', 'delete'] as const) {
    router[method]('/api/expenses/:id', async (request, response) => {
      const id = uuid(request.params.id),
        user = actor(response.locals);
      const existing = await db.expense.findUnique({ where: { id } });
      if (!existing || existing.deletedAt)
        throw new HttpError(404, 'NOT_FOUND', 'Expense not found');
      await allowed(existing.groupId, user, true);
      // PATCH requires the full expense fields to keep split changes unambiguous.
      const fields = method === 'patch' ? body(request.body) : undefined;
      const input = fields ? split(fields) : undefined;
      const paidBy = fields ? uuid(fields.paidBy) : undefined;
      const description = fields ? text(fields.description, 'description') : undefined;
      if (input && paidBy)
        await access.participants(
          existing.groupId,
          [paidBy, ...calculateSplit(input).map((row) => uuid(row.userId))],
          user,
        );
      const saved = await locked(db, existing.groupId, async (tx) => {
        const current = await tx.expense.findUnique({ where: { id }, include: { splits: true } });
        if (!current || current.deletedAt)
          throw new HttpError(404, 'NOT_FOUND', 'Expense not found');
        await tx.expenseRevision.create({
          data: { expenseId: id, snapshot: jsonValue(current) as Prisma.InputJsonValue },
        });
        const result = await tx.expense.update({
          where: { id },
          data: input
            ? {
                paidBy,
                description,
                totalCents: BigInt(input.totalCents),
                splitMode: input.splitMode,
                splits: {
                  deleteMany: {},
                  create: calculateSplit(input).map((row) => ({
                    userId: row.userId,
                    shareCents: BigInt(row.shareCents),
                  })),
                },
              }
            : { deletedAt: new Date() },
          include: { splits: true },
        });
        await outbox(
          tx,
          existing.groupId,
          user,
          method === 'patch' ? 'An expense was edited' : 'An expense was deleted',
        );
        return result;
      });
      await changed(existing.groupId);
      if (method === 'delete') response.status(204).end();
      else response.json(jsonValue(saved));
    });
  }
  for (const suffix of ['balances', 'balances/simplified']) {
    router.get('/api/groups/:id/' + suffix, async (request, response) => {
      const groupId = uuid(request.params.id);
      await allowed(groupId, actor(response.locals));
      const key = 'expense:balances:' + groupId;
      let balances;
      const cached = await cache?.get(key).catch(() => null);
      if (cached) {
        try {
          balances = JSON.parse(cached);
        } catch {
          /* Recompute corrupt cache. */
        }
      }
      if (!balances) {
        const [expenses, settlements] = await db.$transaction(
          [
            db.expense.findMany({ where: { groupId, deletedAt: null }, include: { splits: true } }),
            db.settlement.findMany({ where: { groupId } }),
          ],
          { isolationLevel: 'RepeatableRead' },
        );
        balances = calculateBalances(
          expenses.map((row) => ({
            paidBy: row.paidBy,
            totalCents: Number(row.totalCents),
            shares: row.splits.map((s) => ({ userId: s.userId, shareCents: Number(s.shareCents) })),
          })),
          settlements.map((s) => ({
            fromUser: s.fromUser,
            toUser: s.toUser,
            amountCents: Number(s.amountCents),
          })),
        );
        await cache?.set(key, JSON.stringify(balances)).catch(() => {});
      }
      response.json({
        items: suffix.endsWith('simplified') ? suggestPayments(balances) : balances,
        nextCursor: null,
      });
    });
  }
  router.post('/api/groups/:id/settlements', async (request, response) => {
    const groupId = uuid(request.params.id),
      user = actor(response.locals);
    await allowed(groupId, user, true);
    const fields = body(request.body);
    const toUser = uuid(fields.toUser),
      fromUser = fields.fromUser === undefined ? user.id : uuid(fields.fromUser);
    if (fromUser !== user.id)
      throw new HttpError(403, 'FORBIDDEN', 'Only the sender can record a payment');
    if (
      toUser === fromUser ||
      !Number.isSafeInteger(fields.amountCents) ||
      Number(fields.amountCents) <= 0
    ) {
      throw new ValidationError('Settlement requires different users and positive integer cents');
    }
    const idempotencyKey = text(request.get('Idempotency-Key'), 'Idempotency-Key');
    if (idempotencyKey.length > 128) throw new ValidationError('Idempotency-Key is too long');
    await access.participants(groupId, [fromUser, toUser], user);
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([toUser, fields.amountCents]))
      .digest('hex');
    const saved = await locked(db, groupId, async (tx) => {
      const prior = await tx.settlement.findUnique({
        where: { groupId_fromUser_idempotencyKey: { groupId, fromUser, idempotencyKey } },
      });
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new HttpError(409, 'CONFLICT', 'Idempotency key was used for another payment');
        return { record: prior, replay: true };
      }
      const record = await tx.settlement.create({
        data: {
          groupId,
          fromUser,
          toUser,
          amountCents: BigInt(Number(fields.amountCents)),
          idempotencyKey,
          fingerprint,
        },
      });
      await outbox(tx, groupId, user, 'A settlement was recorded');
      return { record, replay: false };
    });
    await changed(groupId);
    const { idempotencyKey: _key, fingerprint: _fingerprint, ...record } = saved.record;
    response.status(saved.replay ? 200 : 201).json(jsonValue(record));
  });
  router.get('/api/groups/:id/settlements', async (request, response) => {
    const groupId = uuid(request.params.id);
    await allowed(groupId, actor(response.locals));
    const { limit, ...options } = page(request.query);
    const items = await db.settlement.findMany({
      where: { groupId },
      ...options,
      orderBy: { id: 'asc' },
    });
    response.json(
      jsonValue({
        items: items.slice(0, limit).map(({ idempotencyKey, fingerprint, ...row }) => row),
        nextCursor: items.length > limit ? items[limit - 1].id : null,
      }),
    );
  });
  return router;
}
