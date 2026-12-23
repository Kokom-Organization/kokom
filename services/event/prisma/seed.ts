import { PrismaClient } from '@prisma/client';

// Shared fixed UUIDs aligned with services/identity/prisma/seed.ts and services/group/prisma/seed.ts.
const ALICE_ID = '00000000-0000-4000-8000-000000000001';
const BOB_ID = '00000000-0000-4000-8000-000000000002';
const SHARED_GROUP_ID = '10000000-0000-4000-8000-000000000001';
const SAMPLE_EVENT_ID = '60000000-0000-4000-8000-000000000001';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Development fixture seed must never run in production.');
  }

  const db = new PrismaClient();
  try {
    const now = new Date();
    const startsAt = new Date(now.getTime() + 48 * 3_600_000);

    await db.event.upsert({
      where: { id: SAMPLE_EVENT_ID },
      update: {},
      create: {
        id: SAMPLE_EVENT_ID,
        groupId: SHARED_GROUP_ID,
        createdBy: ALICE_ID,
        title: 'Kokom Kickoff Hangout',
        description: 'Development fixture event seeded by M2.',
        place: 'Main Hall',
        startsAt,
        updatedAt: now,
      },
    });

    await db.rsvp.upsert({
      where: { eventId_userId: { eventId: SAMPLE_EVENT_ID, userId: ALICE_ID } },
      update: {},
      create: {
        eventId: SAMPLE_EVENT_ID,
        userId: ALICE_ID,
        status: 'YES',
        updatedAt: now,
      },
    });

    await db.rsvp.upsert({
      where: { eventId_userId: { eventId: SAMPLE_EVENT_ID, userId: BOB_ID } },
      update: {},
      create: {
        eventId: SAMPLE_EVENT_ID,
        userId: BOB_ID,
        status: 'MAYBE',
        updatedAt: now,
      },
    });

    console.log('Seeded development event and RSVPs (Alice YES, Bob MAYBE)');
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
