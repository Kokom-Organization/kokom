import type { PrismaClient } from '@prisma/client';
import type { Access, Actor } from './access.ts';

/**
 * Service-authenticated delivery survives user token expiry and process restarts.
 * Without a service identity, isolated development can use verified user sessions.
 * Bearer tokens stay in memory and are never written to the outbox.
 */
export function notificationWorker(db: PrismaClient, access: Access, intervalMs = 5000) {
  const sessions = new Map<string, Actor>();
  let running: Promise<void> | undefined;
  let stopped = false;
  async function deliver(
    row: { id: string; groupId: string; actorId: string; body: string; attempts: number },
    actor?: Actor,
  ) {
    await db.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM notification_outbox WHERE id = ${row.id}::uuid AND sent_at IS NULL AND next_attempt_at <= now() FOR UPDATE SKIP LOCKED`;
        if (!locked.length) return;
        try {
          if (access.notifyEvent) await access.notifyEvent(row);
          else if (actor) {
            await access.member(row.groupId, actor);
            await access.notify(row.groupId, actor, row.body);
          } else return;
          await tx.notificationOutbox.update({
            where: { id: row.id },
            data: { sentAt: new Date() },
          });
          console.log(
            JSON.stringify({
              level: 'info',
              service: 'expense',
              event: 'notification_delivered',
              eventId: row.id,
            }),
          );
        } catch {
          const delay = Math.min(300000, 5000 * 2 ** Math.min(row.attempts, 6));
          await tx.notificationOutbox.update({
            where: { id: row.id },
            data: { attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + delay) },
          });
          console.warn(
            JSON.stringify({
              level: 'warn',
              service: 'expense',
              event: 'notification_retry',
              eventId: row.id,
              attempts: row.attempts + 1,
            }),
          );
        }
      },
      { timeout: 7000 },
    );
  }
  async function drain() {
    for (const [id, actor] of sessions)
      if (!actor.expiresAt || actor.expiresAt <= Date.now()) sessions.delete(id);
    const actors = access.notifyEvent ? undefined : [...sessions.keys()];
    if (actors && !actors.length) return;
    const pending = await db.notificationOutbox.findMany({
      where: {
        ...(actors ? { actorId: { in: actors } } : {}),
        sentAt: null,
        nextAttemptAt: { lte: new Date() },
      },
      orderBy: { createdAt: 'asc' },
      take: 10,
    });
    for (const row of pending) await deliver(row, sessions.get(row.actorId));
  }
  function tick() {
    if (stopped) return Promise.resolve();
    if (!running)
      running = drain()
        .catch(() => {
          console.error(
            JSON.stringify({
              level: 'error',
              service: 'expense',
              event: 'notification_worker_failed',
            }),
          );
        })
        .finally(() => {
          running = undefined;
        });
    return running;
  }
  const timer = setInterval(() => {
    void tick();
  }, intervalMs).unref();
  return {
    remember(actor: Actor) {
      if (!access.notifyEvent && actor.expiresAt && actor.expiresAt > Date.now())
        sessions.set(actor.id, actor);
    },
    tick,
    async close() {
      stopped = true;
      clearInterval(timer);
      await running;
      sessions.clear();
    },
  };
}
