import type { PrismaClient } from '@prisma/client';
import type { PaginationInput } from '../adapters/common.ts';

export type EventRecord = {
  id: string;
  groupId: string;
  createdBy: string;
  title: string;
  description: string | null;
  place: string | null;
  startsAt: Date;
  canceledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export interface EventRepository {
  createEventWithReminder(input: {
    groupId: string;
    createdBy: string;
    title: string;
    description: string | null;
    place: string | null;
    startsAt: Date;
    remindAt: Date | null;
  }): Promise<{ event: EventRecord; reminderId: string | null }>;
  listForGroup(groupId: string, page: PaginationInput): Promise<EventRecord[]>;
  findById(id: string): Promise<EventRecord | null>;
  updateEvent(
    id: string,
    input: {
      title?: string;
      description?: string | null;
      place?: string | null;
      startsAt?: Date;
    },
  ): Promise<EventRecord>;
  cancelEvent(id: string, canceledAt: Date): Promise<EventRecord>;
}

export function createEventRepository(prisma: PrismaClient): EventRepository {
  return {
    async createEventWithReminder(input) {
      return prisma.$transaction(async (tx) => {
        const event = await tx.event.create({
          data: {
            groupId: input.groupId,
            createdBy: input.createdBy,
            title: input.title,
            description: input.description,
            place: input.place,
            startsAt: input.startsAt,
          },
        });
        let reminderId: string | null = null;
        if (input.remindAt) {
          const reminder = await tx.reminder.create({
            data: {
              eventId: event.id,
              remindAt: input.remindAt,
            },
          });
          reminderId = reminder.id;
        }
        return { event, reminderId };
      });
    },

    async listForGroup(groupId, page) {
      return prisma.event.findMany({
        where: { groupId },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1,
        ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
      });
    },

    async findById(id) {
      return prisma.event.findUnique({ where: { id } });
    },

    async updateEvent(id, input) {
      return prisma.event.update({
        where: { id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.place !== undefined ? { place: input.place } : {}),
          ...(input.startsAt !== undefined ? { startsAt: input.startsAt } : {}),
        },
      });
    },

    async cancelEvent(id, canceledAt) {
      return prisma.event.update({
        where: { id },
        data: { canceledAt },
      });
    },
  };
}
