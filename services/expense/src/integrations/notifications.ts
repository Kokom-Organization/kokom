import type { PrismaClient } from '@prisma/client';
import type { Access, Actor } from './access.ts';

/**
 * Retry notifications while an author has a verified, unexpired session.
 * Bearer tokens stay in memory and are never written to the outbox.
 */
export function notificationWorker(db: PrismaClient, access: Access, intervalMs = 5000) {
  const sessions = new Map<string, Actor>();
  let running: Promise<void> | undefined;
  let stopped = false;
  async function drain() {
    for (const [id, actor] of sessions) {
      if (!actor.expiresAt || actor.expiresAt <= Date.now()) {
        sessions.delete(id);
        continue;
      }
      const pending = await db.notificationOutbox.findMany({
        where: { actorId: id, sentAt: null, nextAttemptAt: { lte: new Date() } },
        orderBy: { createdAt: 'asc' },
        take: 10,
      });
      for (const row of pending) {
        await db.$transaction(
          async (tx) => {
            const locked = await tx.$queryRaw<
              { id: string }[]
            >`SELECT id FROM notification_outbox WHERE id = ${row.id}::uuid AND sent_at IS NULL AND next_attempt_at <= now() FOR UPDATE SKIP LOCKED`;
            if (!locked.length) return;
            try {
              await access.member(row.groupId, actor);
              await access.notify(row.groupId, actor, row.body);
              await tx.notificationOutbox.update({
                where: { id: row.id },
                data: { sentAt: new Date() },
              });
            } catch {
              const delay = Math.min(300000, 5000 * 2 ** Math.min(row.attempts, 6));
              await tx.notificationOutbox.update({
                where: { id: row.id },
                data: {
                  attempts: { increment: 1 },
                  nextAttemptAt: new Date(Date.now() + delay),
                },
              });
            }
          },
          { timeout: 7000 },
        );
      }
    }
  }
  function tick() {
    if (stopped) return Promise.resolve();
    if (!running)
      running = drain()
        .catch(() => {})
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
      if (actor.expiresAt && actor.expiresAt > Date.now()) sessions.set(actor.id, actor);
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
