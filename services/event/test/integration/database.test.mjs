import { PrismaClient } from '@prisma/client';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createEventRepository } from '../../src/repositories/event.repo.ts';
import { createReminderRepository } from '../../src/repositories/reminder.repo.ts';
import { createRsvpRepository } from '../../src/repositories/rsvp.repo.ts';

const databaseUrl = process.env.DATABASE_URL;

test('PostgreSQL persists events, RSVPs (unique upsert + counts), and unsent reminders atomically', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL is not set');
    return;
  }

  const prisma = new PrismaClient();
  await prisma.$connect();
  const eventRepo = createEventRepository(prisma);
  const rsvpRepo = createRsvpRepository(prisma);
  const reminderRepo = createReminderRepository(prisma);

  const groupId = randomUUID();
  const aliceId = randomUUID();
  const bobId = randomUUID();
  const createdEventIds = [];

  t.after(async () => {
    for (const eventId of createdEventIds) {
      await prisma.reminder.deleteMany({ where: { eventId } });
      await prisma.rsvp.deleteMany({ where: { eventId } });
      await prisma.event.deleteMany({ where: { id: eventId } });
    }
    await prisma.$disconnect();
  });

  const startsAt = new Date(Date.now() + 3_600_000);
  const remindAt = new Date(Date.now() - 1000); // Due immediately for query test.
  const { event, reminderId } = await eventRepo.createEventWithReminder({
    groupId,
    createdBy: aliceId,
    title: 'CI Event',
    description: 'Integration test event',
    place: 'CI Lab',
    startsAt,
    remindAt,
  });
  createdEventIds.push(event.id);
  assert.ok(reminderId);

  // RSVP upsert & grouped counts.
  await rsvpRepo.upsert(event.id, aliceId, 'MAYBE');
  await rsvpRepo.upsert(event.id, aliceId, 'YES');
  await rsvpRepo.upsert(event.id, bobId, 'NO');
  const counts = await rsvpRepo.countByStatus(event.id);
  assert.deepEqual(counts, { YES: 1, NO: 1, MAYBE: 0 });

  // Unsent reminder partial-index query + atomic markSent guard.
  const due = await reminderRepo.listUnsentDue(new Date());
  assert.ok(due.some((r) => r.id === reminderId));
  assert.equal(await reminderRepo.markSent(reminderId, new Date()), true);
  assert.equal(await reminderRepo.markSent(reminderId, new Date()), false);

  // Cancel persists canceledAt.
  const canceled = await eventRepo.cancelEvent(event.id, new Date());
  assert.ok(canceled.canceledAt);
});
