import { PrismaClient } from '@prisma/client';

import { fixtures } from '@kokom/testing/fixtures';
const ALICE_ID = fixtures.alice;
const BOB_ID = fixtures.bob;
const SHARED_GROUP_ID = fixtures.group;

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Development fixture seed must never run in production.');
  }

  const db = new PrismaClient();
  try {
    const now = new Date();

    await db.group.upsert({
      where: { id: SHARED_GROUP_ID },
      update: {},
      create: {
        id: SHARED_GROUP_ID,
        name: 'Kokom Dev Group',
        ownerId: ALICE_ID,
        updatedAt: now,
      },
    });

    await db.membership.upsert({
      where: { groupId_userId: { groupId: SHARED_GROUP_ID, userId: ALICE_ID } },
      update: {},
      create: {
        groupId: SHARED_GROUP_ID,
        userId: ALICE_ID,
        role: 'OWNER',
        joinedAt: now,
        updatedAt: now,
      },
    });

    await db.membership.upsert({
      where: { groupId_userId: { groupId: SHARED_GROUP_ID, userId: BOB_ID } },
      update: {},
      create: {
        groupId: SHARED_GROUP_ID,
        userId: BOB_ID,
        role: 'MEMBER',
        joinedAt: now,
        updatedAt: now,
      },
    });

    console.log('Seeded development group (Alice OWNER, Bob MEMBER)');
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
