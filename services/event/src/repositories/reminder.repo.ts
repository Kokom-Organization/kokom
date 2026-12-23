import type { PrismaClient } from '@prisma/client';

export type ReminderRecord = {
  id: string;
  eventId: string;
  remindAt: Date;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export interface ReminderRepository {
  findById(id: string): Promise<ReminderRecord | null>;
  listUnsentDue(now: Date, limit?: number): Promise<ReminderRecord[]>;
  rescheduleForEvent(eventId: string, remindAt: Date): Promise<ReminderRecord>;
  markSent(id: string, sentAt: Date): Promise<boolean>;
}

export function createReminderRepository(prisma: PrismaClient): ReminderRepository {
  return {
    async findById(id) {
      return prisma.reminder.findUnique({ where: { id } });
    },

    async listUnsentDue(now, limit = 50) {
      // Uses the partial index reminders_unsent_remind_at_idx WHERE sent_at IS NULL.
      return prisma.reminder.findMany({
        where: {
          sentAt: null,
          remindAt: { lte: now },
        },
        orderBy: { remindAt: 'asc' },
        take: limit,
      });
    },

    async rescheduleForEvent(eventId, remindAt) {
      return prisma.$transaction(async (tx) => {
        const existing = await tx.reminder.findFirst({
          where: { eventId, sentAt: null },
          orderBy: { remindAt: 'asc' },
        });
        if (existing) {
          return tx.reminder.update({
            where: { id: existing.id },
            data: { remindAt },
          });
        }
        return tx.reminder.create({
          data: { eventId, remindAt },
        });
      });
    },

    async markSent(id, sentAt) {
      // Atomic guard prevents duplicate delivery across concurrent workers.
      const result = await prisma.reminder.updateMany({
        where: { id, sentAt: null },
        data: { sentAt },
      });
      return result.count === 1;
    },
  };
}
