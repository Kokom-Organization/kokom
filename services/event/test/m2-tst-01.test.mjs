import { AuthVerifyError } from '@kokom/auth-verify';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import supertest from 'supertest';
import { createLogger } from '../src/adapters/common.ts';
import { createApp } from '../src/app.ts';
import { createEventService } from '../src/services/event.service.ts';
import { processEventReminderJob } from '../src/workers/reminder.worker.ts';

const ALICE = '00000000-0000-4000-8000-000000000001';
const BOB = '00000000-0000-4000-8000-000000000002';
const CHARLIE = '00000000-0000-4000-8000-000000000003';
const STRANGER = '00000000-0000-4000-8000-000000000009';
const GROUP_ID = '10000000-0000-4000-8000-000000000001';

function buildScenario() {
  const events = new Map();
  const rsvps = new Map();
  const reminders = new Map();
  const scheduled = [];
  const notifications = [];
  const actorTokens = new Map();
  const members = new Set([ALICE, BOB, CHARLIE]);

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
      return [...events.values()].filter((e) => e.groupId === groupId).slice(0, page.limit + 1);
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
      const rows = [...rsvps.values()]
        .filter((r) => r.eventId === eventId && (!status || r.status === status))
        .sort((a, b) => a.id.localeCompare(b.id));
      let start = 0;
      if (page.cursor) {
        const idx = rows.findIndex((r) => r.id === page.cursor);
        start = idx >= 0 ? idx + 1 : rows.length;
      }
      return rows.slice(start, start + page.limit + 1);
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
      const row = {
        id: randomUUID(),
        eventId,
        remindAt,
        sentAt: null,
        createdAt: now,
        updatedAt: now,
      };
      reminders.set(row.id, row);
      return row;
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
      return { isMember: groupId === GROUP_ID && members.has(userId), role: 'MEMBER' };
    },
    async notifyMembers(input) {
      notifications.push(input);
      return { notified: 2 };
    },
  };

  const users = {
    alice: { id: ALICE, role: 'USER', region: 'IN', organization: 'kokom' },
    bob: { id: BOB, role: 'USER', region: 'IN', organization: 'kokom' },
    charlie: { id: CHARLIE, role: 'USER', region: 'IN', organization: 'kokom' },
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
      return (req, res, next) => {
        verifyToken(req.get('authorization'))
          .then((user) => {
            req.user = user;
            res.locals.userId = user.id;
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
    callClient: {
      async startGroupCall() {
        return { callId: randomUUID(), roomName: 'r' };
      },
    },
    reminders: {
      rememberActorToken(userId, authorization) {
        actorTokens.set(userId, authorization);
      },
      async schedule(job, remindAt) {
        scheduled.push({ job, remindAt });
      },
    },
    rules: {
      async get() {
        return true;
      },
    },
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
    reminders,
    scheduled,
    groupClient,
    actorTokens,
    notifications,
  };
}

test('M2-TST-01 RSVP matrix: flips, counts sum, status filter, invalid status, stranger denied, cursor paging', async () => {
  const { app } = buildScenario();
  const created = await app
    .post(`/api/groups/${GROUP_ID}/events`)
    .set('Authorization', 'Bearer alice')
    .send({ title: 'RSVP Matrix', startsAt: new Date(Date.now() + 4 * 3_600_000).toISOString() });
  const eventId = created.body.id;

  // Invalid status & non-member rejected.
  const bad = await app
    .put(`/api/events/${eventId}/rsvp`)
    .set('Authorization', 'Bearer alice')
    .send({ status: 'GOING' });
  assert.equal(bad.status, 400);

  const stranger = await app
    .put(`/api/events/${eventId}/rsvp`)
    .set('Authorization', 'Bearer stranger')
    .send({ status: 'YES' });
  assert.equal(stranger.status, 403);

  // 3 users RSVP; Alice flips YES -> NO -> MAYBE.
  await app
    .put(`/api/events/${eventId}/rsvp`)
    .set('Authorization', 'Bearer alice')
    .send({ status: 'YES' });
  await app
    .put(`/api/events/${eventId}/rsvp`)
    .set('Authorization', 'Bearer alice')
    .send({ status: 'NO' });
  await app
    .put(`/api/events/${eventId}/rsvp`)
    .set('Authorization', 'Bearer alice')
    .send({ status: 'MAYBE' });
  await app
    .put(`/api/events/${eventId}/rsvp`)
    .set('Authorization', 'Bearer bob')
    .send({ status: 'YES' });
  await app
    .put(`/api/events/${eventId}/rsvp`)
    .set('Authorization', 'Bearer charlie')
    .send({ status: 'NO' });

  const page1 = await app
    .get(`/api/events/${eventId}/rsvps?limit=2`)
    .set('Authorization', 'Bearer alice');
  assert.equal(page1.status, 200);
  assert.deepEqual(page1.body.counts, { YES: 1, NO: 1, MAYBE: 1 });
  assert.equal(page1.body.items.length, 2);
  assert.ok(page1.body.nextCursor);

  const page2 = await app
    .get(`/api/events/${eventId}/rsvps?limit=2&cursor=${page1.body.nextCursor}`)
    .set('Authorization', 'Bearer alice');
  assert.equal(page2.status, 200);
  assert.equal(page2.body.items.length, 1);
  assert.equal(page2.body.nextCursor, null);
});

test('M2-TST-01 reminders: reschedule reuses row, DEFERRED_NO_TOKEN, SKIPPED_CANCELED, SKIPPED_MISSING', async () => {
  const { app, eventRepo, reminderRepo, reminders, scheduled, groupClient, actorTokens } =
    buildScenario();
  const logger = createLogger('event', 'silent');

  const start1 = new Date(Date.now() + 5 * 3_600_000);
  const created = await app
    .post(`/api/groups/${GROUP_ID}/events`)
    .set('Authorization', 'Bearer alice')
    .send({ title: 'Reminder Edge Cases', startsAt: start1.toISOString() });
  const eventId = created.body.id;
  assert.equal(reminders.size, 1);
  const firstReminderId = scheduled[0].job.reminderId;

  // Rescheduling startsAt updates existing unsent reminder instead of duplicating rows.
  const start2 = new Date(Date.now() + 10 * 3_600_000);
  await app
    .patch(`/api/events/${eventId}`)
    .set('Authorization', 'Bearer alice')
    .send({ startsAt: start2.toISOString() });
  assert.equal(reminders.size, 1);
  assert.equal(scheduled.length, 2);
  assert.equal(scheduled[1].job.reminderId, firstReminderId);

  // Missing reminder returns SKIPPED_MISSING.
  assert.equal(
    await processEventReminderJob(
      { reminderId: randomUUID(), eventId, groupId: GROUP_ID, creatorId: ALICE },
      { eventRepo, reminderRepo, groupClient, getActorToken: () => 'Bearer alice', logger },
    ),
    'SKIPPED_MISSING',
  );

  // No in-memory token defers reminder without marking it sent.
  assert.equal(
    await processEventReminderJob(scheduled[1].job, {
      eventRepo,
      reminderRepo,
      groupClient,
      getActorToken: () => undefined,
      logger,
    }),
    'DEFERRED_NO_TOKEN',
  );
  assert.equal((await reminderRepo.findById(firstReminderId)).sentAt, null);

  // Canceling event causes worker to mark reminder sent and return SKIPPED_CANCELED.
  await app.post(`/api/events/${eventId}/cancel`).set('Authorization', 'Bearer alice');
  assert.equal(
    await processEventReminderJob(scheduled[1].job, {
      eventRepo,
      reminderRepo,
      groupClient,
      getActorToken: (uid) => actorTokens.get(uid),
      logger,
    }),
    'SKIPPED_CANCELED',
  );
  assert.ok((await reminderRepo.findById(firstReminderId)).sentAt);
});
