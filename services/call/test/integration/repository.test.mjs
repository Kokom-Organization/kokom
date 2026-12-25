import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createCallRepository } from '../../src/repositories/call.repo.ts';
import { createLiveKit } from '../../src/clients/livekit.ts';
test('PostgreSQL serializes room creation and admissions; attendance survives duplicate and reordered webhooks', async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip('Set DATABASE_URL to the isolated Call test database');
    return;
  }
  const db = new PrismaClient();
  const repo = createCallRepository(db);
  const groupId = randomUUID(),
    userId = randomUUID();
  let call;
  t.after(async () => {
    if (call) {
      await db.callParticipant.deleteMany({ where: { callId: call.id } });
      await db.callAdmission.deleteMany({ where: { callId: call.id } });
      await db.call.delete({ where: { id: call.id } });
    }
    await db.$disconnect();
  });
  const input = {
    groupId,
    initiatorId: userId,
    videoEnabled: true,
    maxParticipants: 2,
    durationMinutes: 1,
  };
  const attempts = await Promise.all(
    Array.from({ length: 5 }, () => repo.create(input, new Date())),
  );
  call = attempts[0];
  assert.ok(attempts.every((row) => row.id === call.id));
  await repo.provision(call.id, async () => `RM_${call.id}`, new Date());
  const users = [userId, randomUUID(), randomUUID()];
  const joins = await Promise.allSettled(
    users.map((user) => repo.admit(call.id, user, 2, new Date(), async () => 'test-token')),
  );
  assert.equal(joins.filter((row) => row.status === 'fulfilled').length, 2);
  assert.equal(joins.filter((row) => row.status === 'rejected')[0].reason.code, 'RULE_VIOLATION');
  const base = {
    roomName: call.roomName,
    roomSid: `RM_${call.id}`,
    userId,
    joinedAt: new Date(),
    at: new Date(),
  };
  const sid = `PA_${randomUUID()}`;
  const join = { ...base, id: randomUUID(), sessionSid: sid, event: 'participant_joined' };
  await Promise.all([repo.webhook(join), repo.webhook(join)]);
  assert.equal(await db.callParticipant.count({ where: { callId: call.id, leftAt: null } }), 1);
  const left = {
    ...base,
    id: randomUUID(),
    sessionSid: sid,
    event: 'participant_left',
    at: new Date(Date.now() + 1000),
  };
  await repo.webhook(left);
  await repo.webhook({ ...join, id: randomUUID() });
  assert.equal(await db.callParticipant.count({ where: { callId: call.id, leftAt: null } }), 0);
  const second = `PA_${randomUUID()}`;
  await repo.webhook({
    ...base,
    id: randomUUID(),
    sessionSid: second,
    event: 'participant_joined',
    joinedAt: new Date(Date.now() + 2000),
    at: new Date(Date.now() + 2000),
  });
  assert.equal(await db.callParticipant.count({ where: { callId: call.id } }), 2);
  const third = `PA_${randomUUID()}`;
  await repo.webhook({
    ...base,
    id: randomUUID(),
    sessionSid: third,
    event: 'participant_left',
    at: new Date(Date.now() + 4000),
    joinedAt: new Date(Date.now() + 3000),
  });
  await repo.webhook({
    ...base,
    id: randomUUID(),
    sessionSid: third,
    event: 'participant_joined',
    at: new Date(Date.now() + 3000),
    joinedAt: new Date(Date.now() + 3000),
  });
  assert.ok((await db.callParticipant.findUnique({ where: { sessionSid: third } })).leftAt);
  await repo.end(call.id, new Date(Date.now() + 5000));
  await assert.rejects(
    repo.admit(call.id, userId, 2, new Date(), async () => 'never'),
    { code: 'RULE_VIOLATION' },
  );
  let deletes = 0;
  await repo.cleanup(call.id, async () => {
    deletes++;
  });
  await repo.cleanup(call.id, async () => {
    deletes++;
  });
  assert.equal(deletes, 1);
});
test('LiveKit SDK creates a real room, issues a scoped token and deletes it', async (t) => {
  if (!process.env.LIVEKIT_API_SECRET) {
    t.skip('Set LiveKit test credentials');
    return;
  }
  const media = createLiveKit({
    LIVEKIT_URL: process.env.LIVEKIT_URL ?? 'http://127.0.0.1:7880',
    LIVEKIT_API_KEY: process.env.LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET: process.env.LIVEKIT_API_SECRET,
  });
  const name = `test-${randomUUID()}`;
  try {
    assert.ok(await media.create(name, 2, 60));
    assert.deepEqual(await media.participants(name), []);
    assert.ok(await media.token(name, randomUUID(), true, 30));
  } finally {
    await media.delete(name);
  }
});
