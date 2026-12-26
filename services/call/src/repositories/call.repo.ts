import type { PrismaClient, Prisma, Call } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AppError } from '@kokom/common';
import type { Pagination } from '@kokom/common';

export type RoomEvent = {
  id: string;
  event: string;
  roomName: string;
  roomSid: string;
  at: Date;
  userId?: string;
  sessionSid?: string;
  joinedAt?: Date;
};

export function createCallRepository(db: PrismaClient) {
  async function locked<T>(
    id: string,
    fn: (tx: Prisma.TransactionClient, call: Call) => Promise<T>,
  ) {
    return db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT id FROM calls WHERE id = ${id}::uuid FOR UPDATE`;
        const call = await tx.call.findUnique({ where: { id } });
        if (!call) throw new AppError('NOT_FOUND', 'Call not found');
        return fn(tx, call);
      },
      { maxWait: 3000, timeout: 6000 },
    );
  }
  async function finish(tx: Prisma.TransactionClient, call: Call, at: Date) {
    if (call.status === 'ENDED') return call;
    const end = new Date(
      Math.max(at.getTime(), call.startedAt?.getTime() ?? call.createdAt.getTime()),
    );
    await tx.$executeRaw`UPDATE call_participants SET left_at = GREATEST(joined_at, ${end}), updated_at = now() WHERE call_id = ${call.id}::uuid AND left_at IS NULL`;
    await tx.callAdmission.deleteMany({ where: { callId: call.id } });
    return tx.call.update({ where: { id: call.id }, data: { status: 'ENDED', endedAt: end } });
  }
  return {
    async create(
      input: {
        groupId: string;
        initiatorId: string;
        eventId?: string;
        videoEnabled: boolean;
        maxParticipants: number;
        durationMinutes: number;
      },
      at: Date,
    ) {
      return db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.groupId}, 0))`;
        const current = await tx.call.findFirst({
          where: { groupId: input.groupId, status: { not: 'ENDED' } },
        });
        if (current && current.expiresAt > at) return current;
        if (current) await finish(tx, current, current.expiresAt);
        const id = randomUUID();
        return tx.call.create({
          data: {
            id,
            groupId: input.groupId,
            initiatorId: input.initiatorId,
            eventId: input.eventId,
            videoEnabled: input.videoEnabled,
            maxParticipants: input.maxParticipants,
            roomName: `kokom-${id}`,
            expiresAt: new Date(at.getTime() + input.durationMinutes * 60000),
          },
        });
      });
    },
    find: (id: string) => db.call.findUnique({ where: { id } }),
    async provision(id: string, create: (call: Call) => Promise<string>, now: Date) {
      return locked(id, async (tx, call) => {
        if (call.status === 'ENDED' || call.expiresAt <= now)
          throw new AppError('RULE_VIOLATION', 'Call has ended');
        if (call.roomSid) return call;
        const roomSid = await create(call);
        return tx.call.update({ where: { id }, data: { roomSid } });
      });
    },
    async ring(id: string, send: () => Promise<void>) {
      await locked(id, async (tx, call) => {
        if (call.ringNotifiedAt || call.status === 'ENDED') return;
        await send();
        await tx.call.update({ where: { id }, data: { ringNotifiedAt: new Date() } });
      });
    },
    async admit(
      id: string,
      userId: string,
      max: number,
      now: Date,
      issue: (call: Call, seconds: number) => Promise<string>,
    ) {
      return locked(id, async (tx, call) => {
        if (call.status === 'ENDED' || call.expiresAt <= now || !call.roomSid)
          throw new AppError('RULE_VIOLATION', 'Call is unavailable');
        const [members, admissions] = await Promise.all([
          tx.callParticipant.findMany({
            where: { callId: id, leftAt: null },
            select: { userId: true },
          }),
          tx.callAdmission.findMany({
            where: { callId: id, expiresAt: { gt: now } },
            select: { userId: true },
          }),
        ]);
        const occupied = new Set([...members, ...admissions].map((row) => row.userId));
        if (!occupied.has(userId) && occupied.size >= Math.min(max, call.maxParticipants))
          throw new AppError('RULE_VIOLATION', 'Call participant limit reached');
        const seconds = Math.min(60, Math.floor((call.expiresAt.getTime() - now.getTime()) / 1000));
        if (seconds < 1) throw new AppError('RULE_VIOLATION', 'Call has expired');
        const token = await issue(call, seconds);
        const expiresAt = new Date(now.getTime() + seconds * 1000);
        await tx.callAdmission.upsert({
          where: { callId_userId: { callId: id, userId } },
          create: { callId: id, userId, expiresAt },
          update: { expiresAt },
        });
        return { token, expiresAt, call };
      });
    },
    async leave(id: string, userId: string, remove: (room: string) => Promise<unknown>, now: Date) {
      await locked(id, async (tx, call) => {
        if (call.status !== 'ENDED') await remove(call.roomName);
        await tx.$executeRaw`UPDATE call_participants SET left_at = GREATEST(joined_at, ${now}), updated_at = now() WHERE call_id = ${id}::uuid AND user_id = ${userId} AND left_at IS NULL`;
        // Keep the short-lived reservation until the previously issued token expires.
      });
    },
    end: (id: string, at: Date) => locked(id, (tx, call) => finish(tx, call, at)),
    async cleanup(id: string, remove: (room: string) => Promise<unknown>) {
      await locked(id, async (tx, call) => {
        if (call.status !== 'ENDED' || call.roomDeletedAt) return;
        await remove(call.roomName);
        await tx.call.update({ where: { id }, data: { roomDeletedAt: new Date() } });
      });
    },
    list: (groupId: string, page: Pagination) =>
      db.call.findMany({
        where: { groupId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: page.limit + 1,
        ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
        include: { participants: { orderBy: { joinedAt: 'asc' } } },
      }),
    activeParticipants: (callId: string) =>
      db.callParticipant.findMany({ where: { callId, leftAt: null } }),
    pending: () =>
      db.call.findMany({
        where: { OR: [{ status: { not: 'ENDED' } }, { roomDeletedAt: null }] },
        orderBy: { createdAt: 'asc' },
        take: 1000,
      }),
    async webhook(event: RoomEvent) {
      const call = await db.call.findUnique({ where: { roomName: event.roomName } });
      if (!call) return;
      await locked(call.id, async (tx, current) => {
        if (current.roomSid && current.roomSid !== event.roomSid) return;
        if (await tx.webhookReceipt.findUnique({ where: { id: event.id } })) return;
        await tx.webhookReceipt.create({ data: { id: event.id } });
        if (event.event === 'room_finished') {
          await finish(tx, current, event.at);
          await tx.call.update({ where: { id: call.id }, data: { roomDeletedAt: event.at } });
          return;
        }
        if (
          !event.userId ||
          !event.sessionSid ||
          !['participant_joined', 'participant_left'].includes(event.event)
        )
          return;
        const prior = await tx.callParticipant.findUnique({
          where: { sessionSid: event.sessionSid },
        });
        if (prior && prior.callId !== call.id)
          throw new AppError('CONFLICT', 'Participant session belongs to another call');
        if (event.event === 'participant_left') {
          const joinedAt = prior?.joinedAt ?? event.joinedAt ?? event.at;
          const leftAt = new Date(Math.max(joinedAt.getTime(), event.at.getTime()));
          await tx.callParticipant.upsert({
            where: { sessionSid: event.sessionSid },
            create: {
              callId: call.id,
              userId: event.userId,
              sessionSid: event.sessionSid,
              joinedAt,
              leftAt,
            },
            update: { leftAt },
          });
          return;
        }
        if (prior || current.status === 'ENDED') return;
        const joinedAt = event.joinedAt ?? event.at;
        const newer = await tx.callParticipant.findFirst({
          where: { callId: call.id, userId: event.userId, joinedAt: { gte: joinedAt } },
        });
        if (!newer)
          await tx.callParticipant.updateMany({
            where: { callId: call.id, userId: event.userId, leftAt: null },
            data: { leftAt: joinedAt },
          });
        await tx.callParticipant.create({
          data: {
            callId: call.id,
            userId: event.userId,
            sessionSid: event.sessionSid,
            joinedAt,
            ...(newer ? { leftAt: joinedAt } : {}),
          },
        });
        if (!current.startedAt)
          await tx.call.update({
            where: { id: call.id },
            data: { status: 'ACTIVE', startedAt: joinedAt },
          });
      });
    },
    async ready() {
      await db.$transaction(
        async (tx) => {
          await tx.$executeRawUnsafe('SET LOCAL statement_timeout = 1500');
          await tx.$queryRaw`SELECT 1`;
        },
        { maxWait: 1500, timeout: 1800 },
      );
    },
  };
}
export type CallRepository = ReturnType<typeof createCallRepository>;
