import { locationChannel, locationThrottleKey } from '../cache/valkey.ts';
import type { LocationCache } from '../cache/valkey.ts';
import type { GroupClient } from '../clients/group.client.ts';
import { AppError } from '../http/errors.ts';
import type { LocationRepository } from '../repositories/location.repo.ts';
import { toPinDto } from '../types.ts';
import type {
  LocationUpdateEvent,
  MemberPositionDto,
  PageResult,
  PinDto,
  ShareWindowDto,
} from '../types.ts';

export const MAX_DURATION_MINUTES = 1440;

export type LocationEventListener = (event: LocationUpdateEvent) => void;

export interface LocationService {
  startSharing(input: {
    groupId: string;
    userId: string;
    durationMinutes: number;
    authorization?: string;
    requestId?: string;
  }): Promise<ShareWindowDto>;
  stopSharing(input: {
    groupId: string;
    userId: string;
    authorization?: string;
    requestId?: string;
  }): Promise<void>;
  updatePosition(input: {
    groupId: string;
    userId: string;
    lat: number;
    lng: number;
    authorization?: string;
    requestId?: string;
  }): Promise<void>;
  listPositions(input: {
    groupId: string;
    userId: string;
    limit: number;
    cursor?: string;
    authorization?: string;
    requestId?: string;
  }): Promise<PageResult<MemberPositionDto>>;
  createPin(input: {
    groupId: string;
    userId: string;
    lat: number;
    lng: number;
    note?: string | null;
    expiresAt: string;
    authorization?: string;
    requestId?: string;
  }): Promise<PinDto>;
  listPins(input: {
    groupId: string;
    userId: string;
    limit: number;
    cursor?: string;
    authorization?: string;
    requestId?: string;
  }): Promise<PageResult<PinDto>>;
  deletePin(input: {
    pinId: string;
    userId: string;
    authorization?: string;
    requestId?: string;
  }): Promise<void>;
  cleanupExpired(now?: Date): Promise<{ clearedShares: number; deletedPins: number }>;
  onLocationEvent(listener: LocationEventListener): () => void;
}

function validateCoordinates(lat: number, lng: number) {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new AppError('VALIDATION_FAILED', 'Latitude must be between -90 and 90');
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new AppError('VALIDATION_FAILED', 'Longitude must be between -180 and 180');
  }
}

export function createLocationService(
  repo: LocationRepository,
  cache: LocationCache,
  groupClient: GroupClient,
  options: { throttleMs?: number; nowFn?: () => number } = {},
): LocationService {
  const throttleMs = options.throttleMs ?? 1000;
  const nowMs = options.nowFn ?? (() => Date.now());
  const lastUpdateByUserGroup = new Map<string, number>();
  const listeners = new Set<LocationEventListener>();

  async function requireMember(
    groupId: string,
    userId: string,
    authorization?: string,
    requestId?: string,
  ) {
    const result = await groupClient.isMember(groupId, userId, authorization, requestId);
    if (!result.isMember) {
      throw new AppError('FORBIDDEN', 'Group membership required');
    }
    return result;
  }

  async function emitEvent(event: LocationUpdateEvent) {
    await cache
      .publish(locationChannel(event.groupId), JSON.stringify(event))
      .catch(() => undefined);
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        // Socket listener errors must not break the HTTP write.
      }
    }
  }

  return {
    async startSharing(input) {
      await requireMember(input.groupId, input.userId, input.authorization, input.requestId);
      if (
        !Number.isInteger(input.durationMinutes) ||
        input.durationMinutes < 1 ||
        input.durationMinutes > MAX_DURATION_MINUTES
      ) {
        throw new AppError(
          'VALIDATION_FAILED',
          `durationMinutes must be an integer between 1 and ${MAX_DURATION_MINUTES}`,
        );
      }
      const startedAt = new Date(nowMs());
      const expiresAt = new Date(startedAt.getTime() + input.durationMinutes * 60_000);
      const share = await repo.upsertShareStart(input.groupId, input.userId, startedAt, expiresAt);
      return {
        startedAt: share.startedAt.toISOString(),
        expiresAt: share.expiresAt.toISOString(),
      };
    },
    async stopSharing(input) {
      await requireMember(input.groupId, input.userId, input.authorization, input.requestId);
      const stoppedAt = new Date(nowMs());
      await repo.stopShare(input.groupId, input.userId, stoppedAt);
      await emitEvent({
        type: 'STOPPED',
        groupId: input.groupId,
        userId: input.userId,
        lastUpdated: stoppedAt.toISOString(),
      });
    },
    async updatePosition(input) {
      await requireMember(input.groupId, input.userId, input.authorization, input.requestId);
      validateCoordinates(input.lat, input.lng);

      const currentMs = nowMs();
      const now = new Date(currentMs);
      const activeShare = await repo.findActiveShare(input.groupId, input.userId, now);
      if (!activeShare) {
        throw new AppError(
          'RULE_VIOLATION',
          'Start sharing location before sending position updates',
        );
      }

      const throttleKey = locationThrottleKey(input.groupId, input.userId);
      let usedValkeyThrottle = false;
      if (throttleMs > 0) {
        const acquired = await cache.acquireThrottle(throttleKey, throttleMs).catch(() => null);
        if (acquired === false) {
          throw new AppError('RATE_LIMITED', 'Position updates are limited to once per second');
        }
        if (acquired === true) {
          usedValkeyThrottle = true;
        } else {
          // Fallback only when Valkey is unreachable (e.g., offline dev or unit tests).
          const previous = lastUpdateByUserGroup.get(throttleKey) ?? 0;
          if (currentMs - previous < throttleMs) {
            throw new AppError('RATE_LIMITED', 'Position updates are limited to once per second');
          }
        }
      }

      const updated = await repo.updateSharePosition(
        input.groupId,
        input.userId,
        input.lat,
        input.lng,
        now,
      );
      if (!updated) {
        if (usedValkeyThrottle) await cache.del(throttleKey).catch(() => undefined);
        throw new AppError('RULE_VIOLATION', 'Location sharing session is no longer active');
      }
      if (!usedValkeyThrottle) {
        lastUpdateByUserGroup.set(throttleKey, currentMs);
      }

      await emitEvent({
        type: 'POSITION',
        groupId: input.groupId,
        userId: input.userId,
        lat: input.lat,
        lng: input.lng,
        lastUpdated: now.toISOString(),
      });
    },
    async listPositions(input) {
      await requireMember(input.groupId, input.userId, input.authorization, input.requestId);
      const page = await repo.listActivePositions(
        input.groupId,
        new Date(nowMs()),
        input.limit,
        input.cursor,
      );
      return {
        items: page.items.map((share) => ({
          userId: share.userId,
          lat: share.lastLat!,
          lng: share.lastLng!,
          lastUpdated: share.lastAt!.toISOString(),
          startedAt: share.startedAt.toISOString(),
          expiresAt: share.expiresAt.toISOString(),
        })),
        nextCursor: page.nextCursor,
      };
    },
    async createPin(input) {
      await requireMember(input.groupId, input.userId, input.authorization, input.requestId);
      validateCoordinates(input.lat, input.lng);

      const currentMs = nowMs();
      const expiresAt = new Date(input.expiresAt);
      if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= currentMs) {
        throw new AppError('VALIDATION_FAILED', 'expiresAt must be a future UTC ISO timestamp');
      }
      if (expiresAt.getTime() - currentMs > MAX_DURATION_MINUTES * 60_000) {
        throw new AppError(
          'VALIDATION_FAILED',
          `Pin expiry cannot exceed ${MAX_DURATION_MINUTES} minutes`,
        );
      }

      const pin = await repo.createPin({
        groupId: input.groupId,
        createdBy: input.userId,
        lat: input.lat,
        lng: input.lng,
        note: input.note?.trim() || null,
        expiresAt,
      });
      return toPinDto(pin);
    },
    async listPins(input) {
      await requireMember(input.groupId, input.userId, input.authorization, input.requestId);
      const page = await repo.listActivePins(
        input.groupId,
        new Date(nowMs()),
        input.limit,
        input.cursor,
      );
      return { items: page.items.map(toPinDto), nextCursor: page.nextCursor };
    },
    async deletePin(input) {
      const pin = await repo.findPinById(input.pinId);
      if (!pin) throw new AppError('NOT_FOUND', 'Pin not found');

      if (pin.createdBy !== input.userId) {
        const membership = await groupClient.isMember(
          pin.groupId,
          input.userId,
          input.authorization,
          input.requestId,
        );
        if (!membership.isMember || membership.role !== 'OWNER') {
          throw new AppError(
            'FORBIDDEN',
            'Only the pin creator or group owner can delete this pin',
          );
        }
      }
      await repo.deletePin(pin.id);
    },
    async cleanupExpired(now) {
      return repo.cleanupExpired(now ?? new Date(nowMs()));
    },
    onLocationEvent(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
