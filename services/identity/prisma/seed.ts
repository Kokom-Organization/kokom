import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/services/password.service.ts';
import { DEFAULT_GLOBAL_RULES } from '../src/types.ts';

import { TEST_USERS } from '@kokom/testing/fixtures';
const FIXTURES = Object.values(TEST_USERS);

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Development fixture seed must never run in production');
  }
  const db = new PrismaClient();
  try {
    const devPasswordHash = await hashPassword(process.env.SEED_DEV_PASSWORD ?? 'kokom-dev-pass');
    for (const fixture of FIXTURES) {
      await db.user.upsert({
        where: { id: fixture.id },
        update: {},
        create: {
          id: fixture.id,
          email: fixture.email,
          name: fixture.name,
          passwordHash: devPasswordHash,
          dateOfBirth: new Date(`${fixture.dateOfBirth}T00:00:00.000Z`),
          region: fixture.region,
          organization: fixture.organization,
          role: fixture.role,
          status: 'ACTIVE',
          updatedAt: new Date(),
        },
      });
    }

    for (const [key, value] of Object.entries(DEFAULT_GLOBAL_RULES)) {
      await db.rule.upsert({
        where: { key_scope_scopeValue: { key, scope: 'GLOBAL', scopeValue: '' } },
        update: {},
        create: {
          key,
          value,
          scope: 'GLOBAL',
          scopeValue: '',
          updatedAt: new Date(),
        },
      });
    }

    console.log('Seeded development Identity users and global default rules');
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
