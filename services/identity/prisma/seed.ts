import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/services/password.service.ts';
import { DEFAULT_GLOBAL_RULES } from '../src/types.ts';

// Shared fixed UUIDs aligned with services/expense/scripts/fakes.ts and docs/database/product-decisions.md.
const FIXTURES = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'alice@kokom.test',
    name: 'Alice',
    dateOfBirth: '1995-04-12',
    region: 'IN',
    organization: 'test',
    role: 'USER',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    email: 'bob@kokom.test',
    name: 'Bob',
    dateOfBirth: '1994-08-23',
    region: 'IN',
    organization: 'test',
    role: 'USER',
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    email: 'charlie@kokom.test',
    name: 'Charlie',
    dateOfBirth: '1996-11-05',
    region: 'IN',
    organization: 'test',
    role: 'USER',
  },
  {
    id: '00000000-0000-4000-8000-000000000099',
    email: 'admin@kokom.test',
    name: 'Admin',
    dateOfBirth: '1990-01-01',
    region: 'IN',
    organization: 'test',
    role: 'ADMIN',
  },
] as const;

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
