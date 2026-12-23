import type { PrismaClient } from '@prisma/client';
import type { PaginationInput } from '../adapters/common.ts';

export type RsvpStatus = 'YES' | 'NO' | 'MAYBE';

export type RsvpRecord = {
  id: string;
  eventId: string;
  userId: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
};

export interface RsvpRepository {
  upsert(eventId: string, userId: string, status: RsvpStatus): Promise<RsvpRecord>;
  countByStatus(eventId: string): Promise<Record<RsvpStatus, number>>;
  listForEvent(eventId: string, page: PaginationInput, status?: RsvpStatus): Promise<RsvpRecord[]>;
}

export function createRsvpRepository(prisma: PrismaClient): RsvpRepository {
  return {
    async upsert(eventId, userId, status) {
      return prisma.rsvp.upsert({
        where: { eventId_userId: { eventId, userId } },
        update: { status },
        create: { eventId, userId, status },
      });
    },

    async countByStatus(eventId) {
      const grouped = await prisma.rsvp.groupBy({
        by: ['status'],
        where: { eventId },
        _count: { _all: true },
      });
      const counts: Record<RsvpStatus, number> = { YES: 0, NO: 0, MAYBE: 0 };
      for (const row of grouped) {
        if (row.status === 'YES' || row.status === 'NO' || row.status === 'MAYBE') {
          counts[row.status] = row._count._all;
        }
      }
      return counts;
    },

    async listForEvent(eventId, page, status) {
      return prisma.rsvp.findMany({
        where: {
          eventId,
          ...(status ? { status } : {}),
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        take: page.limit + 1,
        ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
      });
    },
  };
}
