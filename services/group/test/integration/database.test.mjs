import { createRulesClient } from '@kokom/rules';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createLogger } from '../../src/adapters/common.ts';
import { CACHE_KEYS, createValkeyStore, RULES_UPDATED_CHANNEL } from '../../src/cache/valkey.ts';
import { createGroupRepository } from '../../src/repositories/group.repo.ts';
import { createInviteRepository } from '../../src/repositories/invite.repo.ts';
import { createNotificationRepository } from '../../src/repositories/notification.repo.ts';
import { createPhotoRepository } from '../../src/repositories/photo.repo.ts';

const databaseUrl = process.env.DATABASE_URL;
const valkeyUrl = process.env.VALKEY_TEST_URL ?? process.env.VALKEY_URL;

test('PostgreSQL enforces atomic maxSize locking, unique owner transfer, and invite checks', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL is not set');
    return;
  }

  const prisma = new PrismaClient();
  await prisma.$connect();
  const groupRepo = createGroupRepository(prisma);
  const inviteRepo = createInviteRepository(prisma);
  const notificationRepo = createNotificationRepository(prisma);
  const photoRepo = createPhotoRepository(prisma);

  const ownerId = randomUUID();
  const bobId = randomUUID();
  const charlieId = randomUUID();
  const createdGroupIds = [];

  t.after(async () => {
    for (const groupId of createdGroupIds) {
      await prisma.photo.deleteMany({ where: { groupId } });
      await prisma.notification.deleteMany({ where: { groupId } });
      await prisma.invite.deleteMany({ where: { groupId } });
      await prisma.membership.deleteMany({ where: { groupId } });
      await prisma.group.deleteMany({ where: { id: groupId } });
    }
    await prisma.$disconnect();
  });

  // 1. Create group with owner (member #1).
  const group = await groupRepo.createGroupWithOwner({
    name: 'CI Concurrency Group',
    ownerId,
    joinedAt: new Date(),
  });
  createdGroupIds.push(group.id);

  // 2. Two simultaneous joins via DIFFERENT invites at maxSize = 2 -> exactly 1 succeeds, 1 RULE_VIOLATION.
  const expiresAt = new Date(Date.now() + 3_600_000);
  const invite1 = await inviteRepo.createInvite({
    groupId: group.id,
    token: `ci-inv-1-${randomUUID()}`,
    createdBy: ownerId,
    expiresAt,
    maxUses: 5,
  });
  const invite2 = await inviteRepo.createInvite({
    groupId: group.id,
    token: `ci-inv-2-${randomUUID()}`,
    createdBy: ownerId,
    expiresAt,
    maxUses: 5,
  });

  const now = new Date();
  const results = await Promise.allSettled([
    groupRepo.acceptInviteAtomic({
      token: invite1.token,
      userId: bobId,
      maxSize: 2,
      now,
    }),
    groupRepo.acceptInviteAtomic({
      token: invite2.token,
      userId: charlieId,
      maxSize: 2,
      now,
    }),
  ]);

  const fulfilled = results.filter((result) => result.status === 'fulfilled');
  const rejected = results.filter((result) => result.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, 'RULE_VIOLATION');

  const membersAfterJoin = await groupRepo.listAllMembers(group.id);
  assert.equal(membersAfterJoin.length, 2);

  // 3. Ownership transfer swaps OWNER atomically without violating partial unique index.
  const winnerId = membersAfterJoin.find((member) => member.userId !== ownerId).userId;
  const transferred = await groupRepo.transferOwnership({
    groupId: group.id,
    currentOwnerId: ownerId,
    newOwnerId: winnerId,
  });
  assert.equal(transferred.ownerId, winnerId);

  const membersAfterTransfer = await groupRepo.listAllMembers(group.id);
  const owners = membersAfterTransfer.filter((member) => member.role === 'OWNER');
  assert.equal(owners.length, 1);
  assert.equal(owners[0].userId, winnerId);

  // 4. Notifications persist and can be marked read.
  const createdCount = await notificationRepo.createMany([
    {
      userId: winnerId,
      groupId: group.id,
      title: 'Welcome',
      body: 'Joined via CI test',
    },
  ]);
  assert.equal(createdCount, 1);
  const listed = await notificationRepo.listForUser(winnerId, { limit: 10 });
  assert.equal(listed.length, 1);
  const read = await notificationRepo.markRead(listed[0].id, new Date());
  assert.ok(read.readAt);

  // 5. Photo storage quota enforced atomically inside PostgreSQL transaction.
  const photo1 = await photoRepo.createPhotoAtomic({
    groupId: group.id,
    uploaderId: winnerId,
    objectKey: `groups/${group.id}/photos/${randomUUID()}.jpg`,
    mimeType: 'image/jpeg',
    sizeBytes: 10_485_760,
    maxGroupStorageBytes: 15_000_000,
  });
  assert.equal(photo1.sizeBytes, 10_485_760);
  await assert.rejects(
    photoRepo.createPhotoAtomic({
      groupId: group.id,
      uploaderId: winnerId,
      objectKey: `groups/${group.id}/photos/${randomUUID()}.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: 6_000_000,
      maxGroupStorageBytes: 15_000_000,
    }),
    (error) => error.code === 'RULE_VIOLATION',
  );
  const updatedPhoto = await photoRepo.setProcessedMetadata(photo1.id, {
    thumbnailKey: `groups/${group.id}/thumbs/ci.webp`,
    mimeType: 'image/jpeg',
    sizeBytes: 8_000_000,
  });
  assert.equal(updatedPhoto.sizeBytes, 8_000_000);
  assert.equal(await photoRepo.sumActiveBytes(group.id), 8_000_000);
  await photoRepo.softDelete(photo1.id, new Date());
  assert.equal(await photoRepo.sumActiveBytes(group.id), 0);

  // 6. 5-way simultaneous join burst on a second group (maxSize = 3 -> 2 succeed, 3 RULE_VIOLATION).
  const burstGroup = await groupRepo.createGroupWithOwner({
    name: 'CI 5-Way Burst',
    ownerId,
    joinedAt: new Date(),
  });
  createdGroupIds.push(burstGroup.id);
  const burstInvA = await inviteRepo.createInvite({
    groupId: burstGroup.id,
    token: `ci-burst-a-${randomUUID()}`,
    createdBy: ownerId,
    expiresAt: new Date(Date.now() + 3_600_000),
    maxUses: 10,
  });
  const burstInvB = await inviteRepo.createInvite({
    groupId: burstGroup.id,
    token: `ci-burst-b-${randomUUID()}`,
    createdBy: ownerId,
    expiresAt: new Date(Date.now() + 3_600_000),
    maxUses: 10,
  });
  const burstResults = await Promise.allSettled([
    groupRepo.acceptInviteAtomic({ token: burstInvA.token, userId: randomUUID(), maxSize: 3, now }),
    groupRepo.acceptInviteAtomic({ token: burstInvB.token, userId: randomUUID(), maxSize: 3, now }),
    groupRepo.acceptInviteAtomic({ token: burstInvA.token, userId: randomUUID(), maxSize: 3, now }),
    groupRepo.acceptInviteAtomic({ token: burstInvB.token, userId: randomUUID(), maxSize: 3, now }),
    groupRepo.acceptInviteAtomic({ token: burstInvA.token, userId: randomUUID(), maxSize: 3, now }),
  ]);
  assert.equal(burstResults.filter((r) => r.status === 'fulfilled').length, 2);
  assert.equal(
    burstResults.filter((r) => r.status === 'rejected' && r.reason.code === 'RULE_VIOLATION')
      .length,
    3,
  );
  assert.equal((await groupRepo.listAllMembers(burstGroup.id)).length, 3);

  // 7. Disband persists disbandedAt.
  const disbanded = await groupRepo.disbandGroup(group.id, new Date());
  assert.ok(disbanded.disbandedAt);
});

test('Valkey caches group members, JWKS, and invalidates @kokom/rules on rules.updated', async (t) => {
  if (!valkeyUrl) {
    t.skip('VALKEY_TEST_URL / VALKEY_URL is not set');
    return;
  }

  const logger = createLogger('group', 'silent');
  const valkey = createValkeyStore(valkeyUrl, logger);
  await valkey.connect();
  const publisher = new Redis(valkeyUrl);

  const region = `CI-${randomUUID().slice(0, 8)}`;
  const organization = `org-${randomUUID().slice(0, 8)}`;
  const groupId = randomUUID();
  let currentMax = 12;
  let fetches = 0;

  const rules = createRulesClient({
    cacheStore: valkey.rulesCacheStore,
    fetchEffectiveRules: async () => {
      fetches += 1;
      return { 'group.maxSize': String(currentMax) };
    },
  });
  let invalidatedCount = 0;
  const unsubscribe = valkey.onRulesUpdated(async () => {
    invalidatedCount += 1;
    await rules.invalidate();
  });

  t.after(async () => {
    unsubscribe();
    await rules.close();
    await valkey.invalidateGroupMembers(groupId);
    await publisher.del(CACHE_KEYS.effectiveRules(region, organization));
    await publisher.quit();
    await valkey.close();
  });

  // 1. Group members cache round-trip + invalidation.
  await valkey.setGroupMembers(groupId, [{ userId: 'u1', role: 'OWNER' }]);
  assert.deepEqual(await valkey.getGroupMembers(groupId), [{ userId: 'u1', role: 'OWNER' }]);
  await valkey.invalidateGroupMembers(groupId);
  assert.equal(await valkey.getGroupMembers(groupId), null);

  // 2. @kokom/rules caches decoded JSON under M1's exact rules:eff:{region}:{organization} key.
  const user = { id: 'u1', role: 'USER', region, organization };
  assert.equal(await rules.get(user, 'group.maxSize', 'Bearer ci'), 12);
  const storedRaw = await publisher.get(CACHE_KEYS.effectiveRules(region, organization));
  assert.deepEqual(JSON.parse(storedRaw), { 'group.maxSize': 12 });
  assert.equal(await rules.get(user, 'group.maxSize', 'Bearer ci'), 12);
  assert.equal(fetches, 1);

  // 3. Publishing rules.updated (same event shape as M1 identity-service) clears Valkey then L1.
  currentMax = 25;
  await publisher.publish(
    RULES_UPDATED_CHANNEL,
    JSON.stringify({
      key: 'group.maxSize',
      scope: 'REGION',
      scopeValue: region,
      updatedAt: new Date().toISOString(),
    }),
  );

  const deadline = Date.now() + 2000;
  let observed = 12;
  while (Date.now() < deadline) {
    observed = await rules.get(user, 'group.maxSize', 'Bearer ci');
    if (observed === 25) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(invalidatedCount >= 1, 'Expected rules.updated listener to fire');
  assert.equal(observed, 25);
  assert.ok(fetches >= 2);
});

test('financial history and notification event receipts persist atomically under concurrency', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL is not set');
    return;
  }
  const prisma = new PrismaClient();
  const groups = createGroupRepository(prisma);
  const notifications = createNotificationRepository(prisma);
  const alice = randomUUID(),
    bob = randomUUID();
  const group = await groups.createGroupWithOwner({
    name: 'Expense receipt test',
    ownerId: alice,
    joinedAt: new Date(),
  });
  const event = {
    eventId: randomUUID(),
    groupId: group.id,
    actorId: alice,
    body: 'Committed expense',
  };
  try {
    await prisma.membership.create({
      data: { groupId: group.id, userId: bob, role: 'MEMBER', joinedAt: new Date() },
    });
    assert.equal(await groups.wasMember(group.id, bob), true);
    const delivered = await Promise.all(
      Array.from({ length: 5 }, () => notifications.publishExpense(event)),
    );
    assert.ok(delivered.every((result) => result.notified === 1));
    assert.equal(await prisma.notification.count({ where: { groupId: group.id } }), 1);
    await assert.rejects(notifications.publishExpense({ ...event, body: 'different' }), {
      code: 'CONFLICT',
    });
    await groups.removeMember(group.id, bob);
    assert.equal(await groups.findMembership(group.id, bob), null);
    assert.equal(await groups.wasMember(group.id, bob), true);
    // A new repository instance still deduplicates after an acknowledgement is lost.
    await createNotificationRepository(prisma).publishExpense(event);
    assert.equal(await prisma.notification.count({ where: { groupId: group.id } }), 1);
  } finally {
    await prisma.expenseNotificationReceipt.deleteMany({ where: { eventId: event.eventId } });
    await prisma.notification.deleteMany({ where: { groupId: group.id } });
    await prisma.membership.deleteMany({ where: { groupId: group.id } });
    await prisma.group.delete({ where: { id: group.id } });
    await prisma.$disconnect();
  }
});
