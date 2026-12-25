import assert from 'node:assert/strict';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { notificationWorker } from '../../src/integrations/notifications.ts';

test('failed notifications back off and retry without a new HTTP request', async () => {
  const db = new PrismaClient();
  const actor = {
    id: randomUUID(),
    authorization: 'Bearer development-test',
    expiresAt: Date.now() + 60000,
  };
  let attempts = 0;
  const access = {
    async member() {},
    async notify() {
      if (++attempts === 1) throw new Error('Group temporarily offline');
    },
  };
  const worker = notificationWorker(db, access, 60000);
  const row = await db.notificationOutbox.create({
    data: { actorId: actor.id, groupId: randomUUID(), body: 'Retry test' },
  });
  try {
    worker.remember(actor);
    await worker.tick();
    let saved = await db.notificationOutbox.findUnique({ where: { id: row.id } });
    assert.equal(saved.attempts, 1);
    assert.equal(saved.sentAt, null);
    assert.ok(saved.nextAttemptAt.getTime() > Date.now());
    await worker.tick();
    assert.equal(attempts, 1);
    await db.notificationOutbox.update({
      where: { id: row.id },
      data: { nextAttemptAt: new Date(0) },
    });
    await worker.tick();
    saved = await db.notificationOutbox.findUnique({ where: { id: row.id } });
    assert.ok(saved.sentAt);
    assert.equal(attempts, 2);
    await worker.tick();
    assert.equal(attempts, 2);
  } finally {
    await worker.close();
    await db.notificationOutbox.delete({ where: { id: row.id } });
    await db.$disconnect();
  }
});

test('expired sessions never authorize notification delivery', async () => {
  const db = new PrismaClient();
  const worker = notificationWorker(db, {
    async member() {
      assert.fail('Expired session must not be used');
    },
    async notify() {
      assert.fail('Expired session must not be used');
    },
  });
  try {
    worker.remember({
      id: randomUUID(),
      authorization: 'Bearer expired',
      expiresAt: Date.now() - 1,
    });
    await worker.tick();
  } finally {
    await worker.close();
    await db.$disconnect();
  }
});

test('two workers cannot deliver the same locked outbox row concurrently', async () => {
  const db = new PrismaClient();
  const actor = {
    id: randomUUID(),
    authorization: 'Bearer development-test',
    expiresAt: Date.now() + 60000,
  };
  let sends = 0;
  const access = {
    async member() {},
    async notify() {
      sends++;
      await new Promise((resolve) => setTimeout(resolve, 30));
    },
  };
  const first = notificationWorker(db, access, 60000);
  const second = notificationWorker(db, access, 60000);
  const row = await db.notificationOutbox.create({
    data: { actorId: actor.id, groupId: randomUUID(), body: 'Concurrency test' },
  });
  try {
    first.remember(actor);
    second.remember(actor);
    await Promise.all([first.tick(), second.tick()]);
    assert.equal(sends, 1);
    assert.ok((await db.notificationOutbox.findUnique({ where: { id: row.id } })).sentAt);
  } finally {
    await first.close();
    await second.close();
    await db.notificationOutbox.delete({ where: { id: row.id } });
    await db.$disconnect();
  }
});

test('service delivery survives worker restart without remembering any user session', async () => {
  const db = new PrismaClient();
  const row = await db.notificationOutbox.create({
    data: { actorId: randomUUID(), groupId: randomUUID(), body: 'Restart delivery' },
  });
  let attempts = 0;
  const access = {
    async notifyEvent(event) {
      assert.equal(event.id, row.id);
      if (++attempts === 1) throw new Error('Group offline');
    },
  };
  const first = notificationWorker(db, access, 60000);
  let second;
  try {
    await first.tick();
    assert.equal(attempts, 1);
    await first.close();
    await db.notificationOutbox.update({
      where: { id: row.id },
      data: { nextAttemptAt: new Date(0) },
    });
    second = notificationWorker(db, access, 60000);
    await second.tick();
    assert.equal(attempts, 2);
    assert.ok((await db.notificationOutbox.findUnique({ where: { id: row.id } })).sentAt);
  } finally {
    await first.close();
    await second?.close();
    await db.notificationOutbox.delete({ where: { id: row.id } });
    await db.$disconnect();
  }
});
