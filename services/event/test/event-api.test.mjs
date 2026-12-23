import { AuthVerifyError } from '@kokom/auth-verify';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import supertest from 'supertest';
import { createLogger } from '../src/adapters/common.ts';
import { createApp } from '../src/app.ts';
import { CACHE_KEYS, CACHE_TTL_SECONDS, RULES_UPDATED_CHANNEL } from '../src/cache/valkey.ts';
import { loadConfig } from '../src/config.ts';
import { createEventService } from '../src/services/event.service.ts';
import { processEventReminderJob } from '../src/workers/reminder.worker.ts';

const ALICE = '00000000-0000-4000-8000-000000000001';
const BOB = '00000000-0000-4000-8000-000000000002';
const STRANGER = '00000000-0000-4000-8000-000000000009';
const GROUP_ID = '10000000-0000-4000-8000-000000000001';

function buildHarness(ruleOverrides = {}) {
  const events = new Map();
  const rsvps = new Map();
  const reminders = new Map();
  const notifications = [];
  const scheduled = [];
  const calls = [];
  const actorTokens = new Map();
  const members = new Set([ALICE, BOB]);

  const eventRepo = {
    async createEventWithReminder(input) {
      const now = new Date();
      const event = {
        id: randomUUID(),
        groupId: input.groupId,
        createdBy: input.createdBy,
        title: input.title,
        description: input.description,
        place: input.place,
        startsAt: input.startsAt,
        canceledAt: null,
        createdAt: now,
        updatedAt: now,
      };
      events.set(event.id, event);
      let reminderId = null;
      if (input.remindAt) {
        reminderId = randomUUID();
        reminders.set(reminderId, {
          id: reminderId,
          eventId: event.id,
          remindAt: input.remindAt,
          sentAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      return { event, reminderId };
    },
    async listForGroup(groupId, page) {
      return [...events.values()]
        .filter((e) => e.groupId === groupId)
        .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
        .slice(0, page.limit + 1);
    },
    async findById(id) {
      return events.get(id) ?? null;
    },
    async updateEvent(id, input) {
      const event = events.get(id);
      Object.assign(event, input, { updatedAt: new Date() });
      return event;
    },
    async cancelEvent(id, canceledAt) {
      const event = events.get(id);
      event.canceledAt = canceledAt;
      event.updatedAt = canceledAt;
      return event;
    },
  };

  const rsvpRepo = {
    async upsert(eventId, userId, status) {
      const key = `${eventId}:${userId}`;
      const now = new Date();
      const existing = rsvps.get(key);
      if (existing) {
        existing.status = status;
        existing.updatedAt = now;
        return existing;
      }
      const row = { id: randomUUID(), eventId, userId, status, createdAt: now, updatedAt: now };
      rsvps.set(key, row);
      return row;
    },
    async countByStatus(eventId) {
      const counts = { YES: 0, NO: 0, MAYBE: 0 };
      for (const r of rsvps.values()) {
        if (r.eventId === eventId) counts[r.status] += 1;
      }
      return counts;
    },
    async listForEvent(eventId, page, status) {
      return [...rsvps.values()]
        .filter((r) => r.eventId === eventId && (!status || r.status === status))
        .slice(0, page.limit + 1);
    },
  };

  const reminderRepo = {
    async findById(id) {
      return reminders.get(id) ?? null;
    },
    async listUnsentDue(now) {
      return [...reminders.values()].filter((r) => !r.sentAt && r.remindAt <= now);
    },
    async rescheduleForEvent(eventId, remindAt) {
      for (const r of reminders.values()) {
        if (r.eventId === eventId && !r.sentAt) {
          r.remindAt = remindAt;
          return r;
        }
      }
      const now = new Date();
      const created = {
        id: randomUUID(),
        eventId,
        remindAt,
        sentAt: null,
        createdAt: now,
        updatedAt: now,
      };
      reminders.set(created.id, created);
      return created;
    },
    async markSent(id, sentAt) {
      const row = reminders.get(id);
      if (!row || row.sentAt) return false;
      row.sentAt = sentAt;
      return true;
    },
  };

  const groupClient = {
    async isMember(groupId, userId) {
      return {
        isMember: groupId === GROUP_ID && members.has(userId),
        role: userId === ALICE ? 'OWNER' : 'MEMBER',
      };
    },
    async notifyMembers(input) {
      notifications.push(input);
      return { notified: 1 };
    },
  };

  const callClient = {
    async startGroupCall(input) {
      calls.push(input);
      return { callId: randomUUID(), roomName: `kokom-${input.eventId.slice(0, 8)}` };
    },
  };

  const reminderScheduler = {
    rememberActorToken(userId, authorization) {
      actorTokens.set(userId, authorization);
    },
    async schedule(job, remindAt) {
      scheduled.push({ job, remindAt });
    },
  };

  const rules = {
    async get(_user, key) {
      if (key in ruleOverrides) return ruleOverrides[key];
      return true;
    },
  };

  const users = {
    alice: { id: ALICE, role: 'USER', region: 'IN', organization: 'kokom' },
    bob: { id: BOB, role: 'USER', region: 'IN', organization: 'kokom' },
    stranger: { id: STRANGER, role: 'USER', region: 'IN', organization: 'kokom' },
  };
  const verifyToken = async (authorization) => {
    const user = users[authorization?.replace(/^Bearer /, '') ?? ''];
    if (!user) throw new AuthVerifyError('UNAUTHORIZED', 'Invalid token');
    return user;
  };
  const auth = {
    verifyToken,
    createGrpcTokenVerifier() {
      return async (authorization) => ({ ...(await verifyToken(authorization)), authorization });
    },
    requireAuth() {
      return (request, response, next) => {
        verifyToken(request.get('authorization'))
          .then((user) => {
            request.user = user;
            response.locals.userId = user.id;
            next();
          })
          .catch(next);
      };
    },
    requireRole() {
      return (_req, _res, next) => next();
    },
    async warmup() {},
  };

  const eventService = createEventService({
    eventRepo,
    rsvpRepo,
    reminderRepo,
    groupClient,
    callClient,
    reminders: reminderScheduler,
    rules,
  });

  const app = createApp({
    serviceName: 'event',
    logger: createLogger('event', 'silent'),
    auth,
    eventService,
    disableRateLimit: true,
  });

  return {
    app: supertest(app),
    eventRepo,
    reminderRepo,
    groupClient,
    notifications,
    scheduled,
    calls,
    actorTokens,
  };
}

test('loadConfig validates ports 4004/5004 and cache contract matches section 9', () => {
  const dev = loadConfig({
    DATABASE_URL: 'postgresql://u:p@127.0.0.1:5433/kokom?schema=event',
    AUTH_ALLOW_TEST_KEY: 'true',
  });
  assert.equal(dev.HTTP_PORT, 4004);
  assert.equal(dev.GRPC_PORT, 5004);
  assert.equal(CACHE_KEYS.effectiveRules(null, null), 'rules:eff::');
  assert.equal(CACHE_TTL_SECONDS.effectiveRules, 600);
  assert.equal(CACHE_TTL_SECONDS.jwksPublic, 3600);
  assert.equal(RULES_UPDATED_CHANNEL, 'rules.updated');
});

test('health endpoint returns ok without auth', async () => {
  const { app } = buildHarness();
  const res = await app.get('/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok', service: 'event' });
});

test('full event lifecycle: create, auth guards, RSVP, call group, reminder job, edit, cancel', async () => {
  const {
    app,
    eventRepo,
    reminderRepo,
    groupClient,
    notifications,
    scheduled,
    calls,
    actorTokens,
  } = buildHarness();

  const startsAt = new Date(Date.now() + 4 * 3_600_000).toISOString();

  // Stranger rejected by GroupService.IsMember.
  const denied = await app
    .post(`/api/groups/${GROUP_ID}/events`)
    .set('Authorization', 'Bearer stranger')
    .send({ title: 'Sneak Event', startsAt });
  assert.equal(denied.status, 403);

  // Alice creates event -> schedules reminder & notifies group.
  const created = await app
    .post(`/api/groups/${GROUP_ID}/events`)
    .set('Authorization', 'Bearer alice')
    .send({ title: 'Goa Dinner', place: 'Anjuna', startsAt });
  assert.equal(created.status, 201);
  const eventId = created.body.id;
  assert.equal(scheduled.length, 1);
  assert.equal(notifications.length, 1);
  assert.ok(notifications[0].title.includes('Goa Dinner'));

  // Non-creator (Bob) cannot edit or cancel.
  const bobEdit = await app
    .patch(`/api/events/${eventId}`)
    .set('Authorization', 'Bearer bob')
    .send({ title: 'Hijacked' });
  assert.equal(bobEdit.status, 403);

  // Bob RSVPs MAYBE then updates to YES.
  await app
    .put(`/api/events/${eventId}/rsvp`)
    .set('Authorization', 'Bearer bob')
    .send({ status: 'MAYBE' });
  const rsvpRes = await app
    .put(`/api/events/${eventId}/rsvp`)
    .set('Authorization', 'Bearer bob')
    .send({ status: 'YES' });
  assert.equal(rsvpRes.status, 200);
  assert.equal(rsvpRes.body.status, 'YES');

  const summary = await app
    .get(`/api/events/${eventId}/rsvps?status=YES`)
    .set('Authorization', 'Bearer alice');
  assert.equal(summary.status, 200);
  assert.equal(summary.body.counts.YES, 1);
  assert.equal(summary.body.items.length, 1);

  // Call the group invokes call-service.StartGroupCall.
  const callRes = await app
    .post(`/api/events/${eventId}/call`)
    .set('Authorization', 'Bearer alice')
    .send({ video: true });
  assert.equal(callRes.status, 201);
  assert.ok(callRes.body.callId);
  assert.ok(callRes.body.roomName);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].video, true);

  // Reminder worker delivers once and skips duplicate runs.
  const logger = createLogger('event', 'silent');
  const firstRun = await processEventReminderJob(scheduled[0].job, {
    eventRepo,
    reminderRepo,
    groupClient,
    getActorToken: (uid) => actorTokens.get(uid),
    logger,
  });
  assert.equal(firstRun, 'SENT');
  const secondRun = await processEventReminderJob(scheduled[0].job, {
    eventRepo,
    reminderRepo,
    groupClient,
    getActorToken: (uid) => actorTokens.get(uid),
    logger,
  });
  assert.equal(secondRun, 'SKIPPED_SENT');

  // Alice edits and cancels -> notifies members & blocks future RSVPs/calls.
  const updated = await app
    .patch(`/api/events/${eventId}`)
    .set('Authorization', 'Bearer alice')
    .send({ title: 'Goa Beach Dinner' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.title, 'Goa Beach Dinner');

  const canceled = await app
    .post(`/api/events/${eventId}/cancel`)
    .set('Authorization', 'Bearer alice');
  assert.equal(canceled.status, 200);
  assert.ok(canceled.body.canceledAt);

  const rsvpAfterCancel = await app
    .put(`/api/events/${eventId}/rsvp`)
    .set('Authorization', 'Bearer bob')
    .send({ status: 'NO' });
  assert.equal(rsvpAfterCancel.status, 422);
  assert.equal(rsvpAfterCancel.body.error.code, 'RULE_VIOLATION');
});

test('feature.events=false and feature.calls=false return 403 FEATURE_DISABLED', async () => {
  const noEvents = buildHarness({ 'feature.events': false });
  const res1 = await noEvents.app
    .get(`/api/groups/${GROUP_ID}/events`)
    .set('Authorization', 'Bearer alice');
  assert.equal(res1.status, 403);
  assert.equal(res1.body.error.code, 'FEATURE_DISABLED');

  const noCalls = buildHarness({ 'feature.events': true, 'feature.calls': false });
  const created = await noCalls.app
    .post(`/api/groups/${GROUP_ID}/events`)
    .set('Authorization', 'Bearer alice')
    .send({ title: 'No Call', startsAt: new Date(Date.now() + 3_600_000).toISOString() });
  const res2 = await noCalls.app
    .post(`/api/events/${created.body.id}/call`)
    .set('Authorization', 'Bearer alice')
    .send({ video: false });
  assert.equal(res2.status, 403);
  assert.equal(res2.body.error.code, 'FEATURE_DISABLED');
});
