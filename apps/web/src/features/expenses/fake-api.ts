import type { GroupApi, PageResult } from '../groups/types.ts';
import type { Expense, ExpenseApi, ExpenseInput, Share, Settlement } from './types.ts';

function shares(input: ExpenseInput): Share[] {
  if (!Number.isSafeInteger(input.totalCents) || input.totalCents <= 0)
    throw new Error('Invalid total');
  if (input.splitMode === 'AMOUNT') {
    if (
      input.shares.some((s) => !Number.isSafeInteger(s.shareCents) || s.shareCents < 0) ||
      input.shares.reduce((n, s) => n + BigInt(s.shareCents), 0n) !== BigInt(input.totalCents)
    )
      throw new Error('Shares must add up to the total.');
    return input.shares;
  }
  if (input.splitMode === 'EQUAL') {
    const ids = [...input.participantIds].sort();
    if (!ids.length) throw new Error('Choose participants.');
    const base = Math.floor(input.totalCents / ids.length),
      remainder = input.totalCents % ids.length;
    return ids.map((userId, i) => ({ userId, shareCents: base + (i < remainder ? 1 : 0) }));
  }
  const participants = input.participants;
  if (
    !participants.length ||
    participants.some(
      (p) =>
        !/^\d+(\.\d{1,2})?$/.test(String(p.percentage)) || p.percentage < 0 || p.percentage > 100,
    ) ||
    participants.reduce((n, p) => n + Math.round(p.percentage * 100), 0) !== 10000
  )
    throw new Error('Percentages must add up to 100.');
  const rows = participants
    .map((p) => {
      const product = BigInt(input.totalCents) * BigInt(Math.round(p.percentage * 100));
      return {
        userId: p.userId,
        shareCents: Number(product / 10000n),
        remainder: Number(product % 10000n),
      };
    })
    .sort((a, b) => b.remainder - a.remainder || a.userId.localeCompare(b.userId));
  const remainder = input.totalCents - rows.reduce((n, s) => n + s.shareCents, 0);
  rows.forEach((r, i) => {
    if (i < remainder) r.shareCents++;
  });
  return rows.map(({ userId, shareCents }) => ({ userId, shareCents }));
}
export function createFakeExpenseApi(groups: GroupApi): ExpenseApi {
  const expenses = new Map<string, Expense>();
  const settlements = new Map<string, Settlement>();
  const retries = new Map<string, { payload: string; record: Settlement }>();
  const page = <T extends { id: string }>(items: T[], cursor?: string): PageResult<T> => {
    const start = cursor ? items.findIndex((r) => r.id === cursor) + 1 : 0;
    return {
      items: structuredClone(items.slice(start, start + 50)),
      nextCursor: items.length > start + 50 ? items[start + 49].id : null,
    };
  };
  async function allowed(id: string) {
    await groups.getGroup(id);
  }
  async function save(groupId: string, input: ExpenseInput, existing?: Expense) {
    await allowed(groupId);
    const members = (await groups.listMembers(groupId, undefined, 100)).items.map((m) => m.userId);
    const split = shares(input);
    if (
      !input.description.trim() ||
      !split.length ||
      new Set(split.map((s) => s.userId)).size !== split.length ||
      [input.paidBy, ...split.map((s) => s.userId)].some((id) => !members.includes(id))
    )
      throw new Error('Choose a payer and participants from this group.');
    const row: Expense = {
      id: existing?.id ?? crypto.randomUUID(),
      groupId,
      description: input.description,
      paidBy: input.paidBy,
      totalCents: input.totalCents,
      splitMode: input.splitMode,
      splits: split,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      revisions: existing
        ? [
            ...(existing.revisions ?? []),
            {
              id: crypto.randomUUID(),
              createdAt: new Date().toISOString(),
              snapshot: { ...existing, revisions: undefined },
            },
          ]
        : [],
    };
    expenses.set(row.id, row);
    return structuredClone(row);
  }
  const api: ExpenseApi = {
    async list(id, cursor) {
      await allowed(id);
      return page(
        [...expenses.values()].filter((e) => e.groupId === id),
        cursor,
      );
    },
    async get(id) {
      const row = expenses.get(id);
      if (!row) throw new Error('Expense not found');
      await allowed(row.groupId);
      return structuredClone(row);
    },
    create: (id, input) => save(id, input),
    async update(id, input) {
      const old = await api.get(id);
      return save(old.groupId, input, old);
    },
    async remove(id) {
      await api.get(id);
      expenses.delete(id);
    },
    async balances(id) {
      await allowed(id);
      const amounts = new Map<string, number>();
      const add = (id: string, n: number) => amounts.set(id, (amounts.get(id) ?? 0) + n);
      for (const e of expenses.values())
        if (e.groupId === id) {
          add(e.paidBy, e.totalCents);
          e.splits.forEach((s) => add(s.userId, -s.shareCents));
        }
      for (const s of settlements.values())
        if (s.groupId === id) {
          add(s.fromUser, s.amountCents);
          add(s.toUser, -s.amountCents);
        }
      return {
        items: [...amounts].map(([userId, balanceCents]) => ({ userId, balanceCents })),
        nextCursor: null,
      };
    },
    async suggestions(id) {
      const rows = (await api.balances(id)).items;
      const creditors = rows.filter((b) => b.balanceCents > 0);
      const debtors = rows.filter((b) => b.balanceCents < 0);
      const items = [];
      for (const d of debtors)
        for (const c of creditors) {
          const amountCents = Math.min(-d.balanceCents, c.balanceCents);
          if (amountCents > 0) {
            items.push({ fromUser: d.userId, toUser: c.userId, amountCents });
            d.balanceCents += amountCents;
            c.balanceCents -= amountCents;
          }
        }
      return { items, nextCursor: null };
    },
    async settlements(id, cursor) {
      await allowed(id);
      return page(
        [...settlements.values()].filter((s) => s.groupId === id),
        cursor,
      );
    },
    async settle(id, input, key) {
      await allowed(id);
      const fromUser = groups.getCurrentUser().id;
      const scoped = `${id}:${fromUser}:${key}`;
      const payload = JSON.stringify(input);
      const prior = retries.get(scoped);
      if (prior) {
        if (payload !== prior.payload) throw new Error('Payment retry details changed');
        return structuredClone(prior.record);
      }
      const members = (await groups.listMembers(id, undefined, 100)).items;
      if (
        input.toUser === fromUser ||
        !members.some((m) => m.userId === input.toUser) ||
        !Number.isSafeInteger(input.amountCents) ||
        input.amountCents <= 0
      )
        throw new Error('Choose another member and a positive payment amount.');
      const record = {
        ...input,
        id: crypto.randomUUID(),
        groupId: id,
        fromUser,
        createdAt: new Date().toISOString(),
      };
      settlements.set(record.id, record);
      retries.set(scoped, { payload, record });
      return structuredClone(record);
    },
  };
  return api;
}
