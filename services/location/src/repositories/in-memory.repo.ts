import { randomUUID } from 'node:crypto';
import type { LocationShareEntity, PageResult, PinEntity } from '../types.ts';
import type { LocationRepository } from './location.repo.ts';

function paginate<T extends { id: string }>(
  rows: T[],
  limit: number,
  cursor?: string,
): PageResult<T> {
  const start = cursor ? rows.findIndex((row) => row.id === cursor) + 1 : 0;
  const slice = rows.slice(start, start + limit + 1);
  const hasMore = slice.length > limit;
  const items = slice.slice(0, limit);
  return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
}

export function createInMemoryLocationRepository(): LocationRepository {
  const shares = new Map<string, LocationShareEntity>();
  const pins = new Map<string, PinEntity>();

  const shareKey = (groupId: string, userId: string) => `${groupId}::${userId}`;

  return {
    async upsertShareStart(groupId, userId, startedAt, expiresAt) {
      const key = shareKey(groupId, userId);
      const existing = shares.get(key);
      const share: LocationShareEntity = {
        id: existing?.id ?? randomUUID(),
        groupId,
        userId,
        startedAt,
        expiresAt,
        stoppedAt: null,
        lastLat: null,
        lastLng: null,
        lastAt: null,
        createdAt: existing?.createdAt ?? startedAt,
        updatedAt: startedAt,
      };
      shares.set(key, share);
      return { ...share };
    },
    async findActiveShare(groupId, userId, now) {
      const share = shares.get(shareKey(groupId, userId));
      if (!share || share.stoppedAt !== null || share.expiresAt.getTime() <= now.getTime()) {
        return null;
      }
      return { ...share };
    },
    async stopShare(groupId, userId, now) {
      const key = shareKey(groupId, userId);
      const share = shares.get(key);
      if (!share) return null;
      const updated: LocationShareEntity = {
        ...share,
        stoppedAt: now,
        lastLat: null,
        lastLng: null,
        lastAt: null,
        updatedAt: now,
      };
      shares.set(key, updated);
      return { ...updated };
    },
    async updateSharePosition(groupId, userId, lat, lng, now) {
      const key = shareKey(groupId, userId);
      const share = shares.get(key);
      if (!share || share.stoppedAt !== null || share.expiresAt.getTime() <= now.getTime()) {
        return null;
      }
      const updated: LocationShareEntity = {
        ...share,
        lastLat: lat,
        lastLng: lng,
        lastAt: now,
        updatedAt: now,
      };
      shares.set(key, updated);
      return { ...updated };
    },
    async listActivePositions(groupId, now, limit, cursor) {
      const rows = [...shares.values()]
        .filter(
          (share) =>
            share.groupId === groupId &&
            share.stoppedAt === null &&
            share.expiresAt.getTime() > now.getTime() &&
            share.lastLat !== null &&
            share.lastLng !== null &&
            share.lastAt !== null,
        )
        .sort(
          (a, b) =>
            (b.lastAt?.getTime() ?? 0) - (a.lastAt?.getTime() ?? 0) || a.id.localeCompare(b.id),
        );
      return paginate(rows, limit, cursor);
    },
    async createPin(input) {
      const now = new Date();
      const pin: PinEntity = {
        id: randomUUID(),
        groupId: input.groupId,
        createdBy: input.createdBy,
        lat: input.lat,
        lng: input.lng,
        note: input.note,
        expiresAt: input.expiresAt,
        createdAt: now,
        updatedAt: now,
      };
      pins.set(pin.id, pin);
      return { ...pin };
    },
    async findPinById(pinId) {
      const pin = pins.get(pinId);
      return pin ? { ...pin } : null;
    },
    async listActivePins(groupId, now, limit, cursor) {
      const rows = [...pins.values()]
        .filter((pin) => pin.groupId === groupId && pin.expiresAt.getTime() > now.getTime())
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
      return paginate(rows, limit, cursor);
    },
    async deletePin(pinId) {
      pins.delete(pinId);
    },
    async cleanupExpired(now) {
      let clearedShares = 0;
      for (const [key, share] of shares.entries()) {
        const expiredOrStopped =
          share.expiresAt.getTime() <= now.getTime() || share.stoppedAt !== null;
        const hasCoords = share.lastLat !== null || share.lastLng !== null || share.lastAt !== null;
        if (expiredOrStopped && hasCoords) {
          shares.set(key, {
            ...share,
            lastLat: null,
            lastLng: null,
            lastAt: null,
            updatedAt: now,
          });
          clearedShares++;
        }
      }
      let deletedPins = 0;
      for (const [id, pin] of pins.entries()) {
        if (pin.expiresAt.getTime() <= now.getTime()) {
          pins.delete(id);
          deletedPins++;
        }
      }
      return { clearedShares, deletedPins };
    },
  };
}
