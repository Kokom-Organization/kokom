import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import { createClient } from 'redis';
import { CACHE_KEYS, CHANNELS, createValkeyCache } from '../../src/cache/valkey.ts';
import { createPrismaIdentityRepository } from '../../src/repositories/identity.repo.ts';
import { createAuthService } from '../../src/services/auth.service.ts';
import { createRulesService } from '../../src/services/rules.service.ts';
import { createSigningKeyManager } from '../../src/services/signing-keys.service.ts';

test(
  'Prisma persists identity users, signing keys, rules history and Valkey publishes rules.updated',
  { skip: !process.env.DATABASE_URL || !process.env.VALKEY_TEST_URL },
  async (t) => {
    const keyDir = await mkdtemp(join(tmpdir(), 'kokom-id-int-'));
    t.after(() => rm(keyDir, { recursive: true, force: true }));

    const db = new PrismaClient();
    await db.$connect();
    t.after(() => db.$disconnect());

    const valkeyUrl = process.env.VALKEY_TEST_URL;
    const cache = createValkeyCache(valkeyUrl);
    t.after(() => cache.close());

    const subscriber = createClient({ url: valkeyUrl });
    await subscriber.connect();
    t.after(async () => {
      await subscriber.unsubscribe(CHANNELS.rulesUpdated).catch(() => undefined);
      subscriber.destroy();
    });

    const receivedEvents = [];
    await subscriber.subscribe(CHANNELS.rulesUpdated, (message) => {
      receivedEvents.push(JSON.parse(message));
    });

    const repo = createPrismaIdentityRepository(db);
    const keyManager = await createSigningKeyManager(keyDir, { accessTokenTtl: '15m' });
    await repo.upsertSigningKey(keyManager.kid, keyManager.publicPem);

    const rules = createRulesService(repo, cache);
    const auth = createAuthService(repo, cache, keyManager, rules);

    const runId = randomUUID().slice(0, 8);
    const org = `ci-org-${runId}`;
    const email = `ci-${runId}@kokom.test`;

    const created = await auth.signup({
      name: 'CI User',
      email,
      password: 'password123',
      dateOfBirth: '1995-04-12',
      region: 'IN',
      organization: org,
    });
    assert.equal(created.email, email);
    // A fresh connection must see the same account; duplicate signup must not recreate it.
    const reopened = new PrismaClient();
    try {
      const persisted = await createPrismaIdentityRepository(reopened).findUserByEmail(email);
      assert.equal(persisted.id, created.id);
      await assert.rejects(
        auth.signup({
          name: 'Duplicate',
          email,
          password: 'password123',
          dateOfBirth: '1995-04-12',
          region: 'IN',
          organization: org,
        }),
        (error) => error.code === 'CONFLICT',
      );
    } finally {
      await reopened.$disconnect();
    }

    // Ensure user profile is cached under identity:user:{id}.
    const cachedUserRaw = await cache.get(CACHE_KEYS.user(created.id));
    assert.ok(cachedUserRaw);

    // Login, refresh, and logout persist hashed tokens in PostgreSQL.
    const login = await auth.login({ email, password: 'password123' });
    const refreshed = await auth.refresh(login.refreshToken);
    assert.ok(refreshed.accessToken);
    await auth.logout(refreshed.refreshToken);
    await assert.rejects(auth.refresh(refreshed.refreshToken));

    // Upsert an organization-scoped rule -> writes history + audit log + publishes rules.updated.
    const savedRule = await rules.upsertRule({
      key: 'group.maxSize',
      value: 42,
      scope: 'ORGANIZATION',
      scopeValue: org,
      changedBy: created.id,
    });
    assert.equal(savedRule.value, 42);

    const effective = await rules.getEffectiveRulesEncoded(created.id);
    assert.equal(effective['group.maxSize'], '42');
    assert.ok(await cache.get(CACHE_KEYS.effectiveRules('IN', org)));

    // Wait briefly for Valkey pub/sub delivery.
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.ok(
      receivedEvents.some((event) => event.key === 'group.maxSize' && event.scopeValue === org),
    );

    const history = await rules.listRuleHistory(10, undefined, savedRule.id);
    assert.equal(history.items.length, 1);

    // Cleanup records created by this test run.
    await db.auditLog.deleteMany({ where: { actorId: created.id } });
    await db.ruleHistory.deleteMany({ where: { ruleId: savedRule.id } });
    await db.rule.delete({ where: { id: savedRule.id } });
    await db.refreshToken.deleteMany({ where: { userId: created.id } });
    await db.user.delete({ where: { id: created.id } });
    await db.signingKey.deleteMany({ where: { kid: keyManager.kid } });
    await cache.del(CACHE_KEYS.user(created.id));
    await cache.del(CACHE_KEYS.effectiveRules('IN', org));
  },
);
