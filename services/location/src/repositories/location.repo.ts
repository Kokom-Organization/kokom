import type { PrismaClient } from '@prisma/client';
import type { LocationShareEntity, PageResult, PinEntity } from '../types.ts';

export interface LocationRepository {
  upsertShareStart(
    groupId: string,
    userId: string,
    startedAt: Date,
    expiresAt: Date,
  ): Promise<LocationShareEntity>;
  findActiveShare(groupId: string, userId: string, now: Date): Promise<LocationShareEntity | null>;
  stopShare(groupId: string, userId: string, now: Date): Promise<LocationShareEntity | null>;
  updateSharePosition(
    groupId: string,
    userId: string,
    lat: number,
    lng: number,
    now: Date,
  ): Promise<LocationShareEntity | null>;
  listActivePositions(
    groupId: string,
    now: Date,
    limit: number,
    cursor?: string,
  ): Promise<PageResult<LocationShareEntity>>;
  createPin(input: {
    groupId: string;
    createdBy: string;
    lat: number;
    lng: number;
    note: string | null;
    expiresAt: Date;
  }): Promise<PinEntity>;
  findPinById(pinId: string): Promise<PinEntity | null>;
  listActivePins(
    groupId: string,
    now: Date,
    limit: number,
    cursor?: string,
  ): Promise<PageResult<PinEntity>>;
  deletePin(pinId: string): Promise<void>;
  cleanupExpired(now: Date): Promise<{ clearedShares: number; deletedPins: number }>;
}

export function createPrismaLocationRepository(db: PrismaClient): LocationRepository {
  return {
    async upsertShareStart(groupId, userId, startedAt, expiresAt) {
      return db.locationShare.upsert({
        where: { groupId_userId: { groupId, userId } },
        // Restarting a share clears any previous coordinates (product-decisions.md).
        update: {
          startedAt,
          expiresAt,
          stoppedAt: null,
          lastLat: null,
          lastLng: null,
          lastAt: null,
          updatedAt: startedAt,
        },
        create: {
          groupId,
          userId,
          startedAt,
          expiresAt,
          stoppedAt: null,
          lastLat: null,
          lastLng: null,
          lastAt: null,
          updatedAt: startedAt,
        },
      });
    },
    async findActiveShare(groupId, userId, now) {
      return db.locationShare.findFirst({
        where: {
          groupId,
          userId,
          stoppedAt: null,
          expiresAt: { gt: now },
        },
      });
    },
    async stopShare(groupId, userId, now) {
      const existing = await db.locationShare.findUnique({
        where: { groupId_userId: { groupId, userId } },
      });
      if (!existing) return null;
      return db.locationShare.update({
        where: { id: existing.id },
        data: {
          stoppedAt: now,
          lastLat: null,
          lastLng: null,
          lastAt: null,
          updatedAt: now,
        },
      });
    },
    async updateSharePosition(groupId, userId, lat, lng, now) {
      const existing = await db.locationShare.findFirst({
        where: { groupId, userId, stoppedAt: null, expiresAt: { gt: now } },
      });
      if (!existing) return null;
      return db.locationShare.update({
        where: { id: existing.id },
        data: { lastLat: lat, lastLng: lng, lastAt: now, updatedAt: now },
      });
    },
    async listActivePositions(groupId, now, limit, cursor) {
      const rows = await db.locationShare.findMany({
        where: {
          groupId,
          stoppedAt: null,
          expiresAt: { gt: now },
          lastLat: { not: null },
          lastLng: { not: null },
          lastAt: { not: null },
        },
        take: limit + 1,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        orderBy: [{ lastAt: 'desc' }, { id: 'asc' }],
      });
      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit);
      return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
    },
    async createPin(input) {
      return db.pin.create({
        data: {
          groupId: input.groupId,
          createdBy: input.createdBy,
          lat: input.lat,
          lng: input.lng,
          note: input.note,
          expiresAt: input.expiresAt,
          updatedAt: new Date(),
        },
      });
    },
    async findPinById(pinId) {
      return db.pin.findUnique({ where: { id: pinId } });
    },
    async listActivePins(groupId, now, limit, cursor) {
      const rows = await db.pin.findMany({
        where: { groupId, expiresAt: { gt: now } },
        take: limit + 1,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      });
      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit);
      return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
    },
    async deletePin(pinId) {
      await db.pin.delete({ where: { id: pinId } });
    },
    async cleanupExpired(now) {
      const cleared = await db.locationShare.updateMany({
        where: {
          OR: [{ expiresAt: { lte: now } }, { stoppedAt: { not: null } }],
          AND: [
            {
              OR: [
                { lastLat: { not: null } },
                { lastLng: { not: null } },
                { lastAt: { not: null } },
              ],
            },
          ],
        },
        data: { lastLat: null, lastLng: null, lastAt: null, updatedAt: now },
      });
      const deleted = await db.pin.deleteMany({
        where: { expiresAt: { lte: now } },
      });
      return { clearedShares: cleared.count, deletedPins: deleted.count };
    },
  };
}
