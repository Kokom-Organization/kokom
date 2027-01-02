import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const models = {
  identity: 'User',
  location: 'LocationShare',
  group: 'Group',
  event: 'Event',
  expense: 'Expense',
  call: 'Call',
};

test('concurrently generated service clients retain their own models and runtime imports', async () => {
  for (const [service, expected] of Object.entries(models)) {
    const require = createRequire(new URL(`../services/${service}/package.json`, import.meta.url));
    const { Prisma, PrismaClient } = require('#prisma');
    const actual = Prisma.dmmf.datamodel.models.map((model) => model.name);
    assert.ok(actual.includes(expected), `${service} must contain ${expected}`);
    for (const other of Object.values(models).filter((model) => model !== expected))
      assert.ok(!actual.includes(other), `${service} must not contain ${other}`);
    const client = new PrismaClient({
      datasourceUrl: 'postgresql://unused:unused@127.0.0.1:1/unused',
    });
    try {
      const delegate = expected.charAt(0).toLowerCase() + expected.slice(1);
      assert.equal(typeof client[delegate].findMany, 'function');
    } finally {
      await client.$disconnect();
    }
  }
});
