import { Queue, Worker, type Job } from 'bullmq';
import type { Logger } from '../adapters/common.ts';
import type { GroupClient } from '../clients/group.client.ts';
import type { EventRepository } from '../repositories/event.repo.ts';
import type { ReminderRepository } from '../repositories/reminder.repo.ts';

export const EVENT_REMINDER_QUEUE_NAME = 'event-reminders';

export type EventReminderJob = {
  reminderId: string;
  eventId: string;
  groupId: string;
  creatorId: string;
};

export type EventReminderScheduler = {
  rememberActorToken(userId: string, authorization: string, expiresAtMs?: number): void;
  schedule(job: EventReminderJob, remindAt: Date): Promise<void>;
  close(): Promise<void>;
};

function parseRedisConnection(valkeyUrl: string) {
  const parsed = new URL(valkeyUrl);
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 6379,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    db: parsed.pathname && parsed.pathname !== '/' ? Number(parsed.pathname.slice(1)) : 0,
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}

/**
 * Processes a single event reminder job safely and idempotently.
 * - Skips if reminder was already sent or event was canceled.
 * - Never stores bearer tokens in PostgreSQL or Valkey; uses in-memory session token lookup.
 */
export async function processEventReminderJob(
  data: EventReminderJob,
  deps: {
    eventRepo: EventRepository;
    reminderRepo: ReminderRepository;
    groupClient: Pick<GroupClient, 'notifyMembers'>;
    getActorToken: (userId: string) => string | undefined;
    logger: Logger;
    now?: () => Date;
  },
): Promise<'SENT' | 'SKIPPED_SENT' | 'SKIPPED_CANCELED' | 'SKIPPED_MISSING' | 'DEFERRED_NO_TOKEN'> {
  const now = deps.now ?? (() => new Date());

  const reminder = await deps.reminderRepo.findById(data.reminderId);
  if (!reminder) return 'SKIPPED_MISSING';
  if (reminder.sentAt) return 'SKIPPED_SENT';

  const event = await deps.eventRepo.findById(data.eventId);
  if (!event) return 'SKIPPED_MISSING';
  if (event.canceledAt) {
    // Mark reminder done so canceled events never trigger future retries.
    await deps.reminderRepo.markSent(reminder.id, now());
    return 'SKIPPED_CANCELED';
  }

  const authorization = deps.getActorToken(data.creatorId);
  if (!authorization) {
    deps.logger.debug(
      { event: 'reminder_deferred_no_token', eventId: event.id, reminderId: reminder.id },
      'No active in-memory bearer token for reminder creator; leaving unsent',
    );
    return 'DEFERRED_NO_TOKEN';
  }

  await deps.groupClient.notifyMembers(
    {
      groupId: event.groupId,
      title: `Reminder: ${event.title}`,
      body: event.place
        ? `${event.title} starts at ${event.startsAt.toISOString()} (${event.place}).`
        : `${event.title} starts at ${event.startsAt.toISOString()}.`,
      excludeUserIds: [],
    },
    { authorization },
  );

  await deps.reminderRepo.markSent(reminder.id, now());
  return 'SENT';
}

export function createEventReminderSystem(options: {
  valkeyUrl: string;
  eventRepo: EventRepository;
  reminderRepo: ReminderRepository;
  groupClient: Pick<GroupClient, 'notifyMembers'>;
  logger: Logger;
}): EventReminderScheduler {
  const connection = parseRedisConnection(options.valkeyUrl);
  // Bearer tokens live strictly in memory (matches M3 expense-service pattern).
  const sessions = new Map<string, { authorization: string; expiresAtMs: number }>();

  function getActorToken(userId: string): string | undefined {
    const entry = sessions.get(userId);
    if (!entry) return undefined;
    if (entry.expiresAtMs <= Date.now()) {
      sessions.delete(userId);
      return undefined;
    }
    return entry.authorization;
  }

  const queue = new Queue<EventReminderJob>(EVENT_REMINDER_QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 100,
      removeOnFail: 200,
    },
  });
  queue.on('error', () => {
    options.logger.warn({ event: 'bullmq_queue_error' }, 'Event reminder queue error');
  });

  const worker = new Worker<EventReminderJob>(
    EVENT_REMINDER_QUEUE_NAME,
    async (job: Job<EventReminderJob>) => {
      await processEventReminderJob(job.data, {
        eventRepo: options.eventRepo,
        reminderRepo: options.reminderRepo,
        groupClient: options.groupClient,
        getActorToken,
        logger: options.logger,
      });
    },
    { connection, concurrency: 2 },
  );
  worker.on('error', () => {
    options.logger.warn({ event: 'bullmq_worker_error' }, 'Event reminder worker error');
  });
  worker.on('failed', (job) => {
    options.logger.warn(
      { event: 'event_reminder_failed', reminderId: job?.data?.reminderId },
      'Event reminder job failed',
    );
  });

  return {
    rememberActorToken(userId, authorization, expiresAtMs = Date.now() + 14 * 60_000) {
      if (authorization.startsWith('Bearer ') && expiresAtMs > Date.now()) {
        sessions.set(userId, { authorization, expiresAtMs });
      }
    },

    async schedule(job, remindAt) {
      const delay = Math.max(0, remindAt.getTime() - Date.now());
      const jobId = `reminder-${job.reminderId}`;
      try {
        const existing = await queue.getJob(jobId);
        if (existing) {
          await existing.remove().catch(() => undefined);
        }
        await queue.add('send-reminder', job, { jobId, delay });
      } catch {
        options.logger.warn(
          { event: 'reminder_schedule_failed', reminderId: job.reminderId },
          'Failed to schedule BullMQ reminder job',
        );
      }
    },

    async close() {
      sessions.clear();
      await Promise.allSettled([worker.close(), queue.close()]);
    },
  };
}
