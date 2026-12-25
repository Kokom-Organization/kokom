import { createHash } from 'node:crypto';
import { AppError } from '../adapters/common.ts';
import type { PrismaClient } from '@prisma/client';
import type { PaginationInput } from '../adapters/common.ts';

export type NotificationRecord = {
  id: string;
  userId: string;
  groupId: string | null;
  title: string;
  body: string;
  readAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ExpenseEvent = { eventId: string; groupId: string; actorId: string; body: string };

export interface NotificationRepository {
  publishExpense(event: ExpenseEvent): Promise<{ notified: number }>;
  createMany(
    rows: Array<{ userId: string; groupId: string | null; title: string; body: string }>,
  ): Promise<number>;
  listForUser(userId: string, page: PaginationInput): Promise<NotificationRecord[]>;
  findById(id: string): Promise<NotificationRecord | null>;
  markRead(id: string, readAt: Date): Promise<NotificationRecord>;
}

export function createNotificationRepository(prisma: PrismaClient): NotificationRepository {
  return {
    async publishExpense(event) {
      const fingerprint = createHash('sha256')
        .update(JSON.stringify([event.groupId, event.actorId, event.body]))
        .digest('hex');
      return prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${event.eventId}, 0))`;
        const prior = await tx.expenseNotificationReceipt.findUnique({
          where: { eventId: event.eventId },
        });
        if (prior) {
          if (prior.fingerprint !== fingerprint)
            throw new AppError('CONFLICT', 'Event ID reused with different content');
          return { notified: prior.notified };
        }
        const group = await tx.group.findUnique({ where: { id: event.groupId } });
        if (!group) throw new AppError('NOT_FOUND', 'Group not found');
        const members = await tx.membership.findMany({
          where: { groupId: event.groupId, userId: { not: event.actorId } },
          select: { userId: true },
        });
        const result = await tx.notification.createMany({
          data: members.map(({ userId }) => ({
            userId,
            groupId: event.groupId,
            title: 'Expense update',
            body: event.body,
          })),
        });
        await tx.expenseNotificationReceipt.create({
          data: { eventId: event.eventId, fingerprint, notified: result.count },
        });
        return { notified: result.count };
      });
    },
    async createMany(rows) {
      if (rows.length === 0) return 0;
      const result = await prisma.notification.createMany({ data: rows });
      return result.count;
    },

    async listForUser(userId, page) {
      return prisma.notification.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: page.limit + 1,
        ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
      });
    },

    async findById(id) {
      return prisma.notification.findUnique({ where: { id } });
    },

    async markRead(id, readAt) {
      return prisma.notification.update({
        where: { id },
        data: { readAt },
      });
    },
  };
}
