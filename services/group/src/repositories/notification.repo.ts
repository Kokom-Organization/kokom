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

export interface NotificationRepository {
  createMany(
    rows: Array<{ userId: string; groupId: string | null; title: string; body: string }>,
  ): Promise<number>;
  listForUser(userId: string, page: PaginationInput): Promise<NotificationRecord[]>;
  findById(id: string): Promise<NotificationRecord | null>;
  markRead(id: string, readAt: Date): Promise<NotificationRecord>;
}

export function createNotificationRepository(prisma: PrismaClient): NotificationRepository {
  return {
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
