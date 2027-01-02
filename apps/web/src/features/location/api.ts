import { DUMMY_USER_IDS } from '../groups/dummy-data.ts';
import type { DummyUser } from '../groups/types.ts';
import { createInitialPins, createInitialShares } from './dummy-data.ts';
import type { SeededShare } from './dummy-data.ts';
import { LocationApiError } from './types.ts';
import type { LocationApi, MemberPosition, Pin, ShareWindow } from './types.ts';

const MAX_MINUTES = 1440;
const THROTTLE_MS = 1000;

function makeId(): string {
  return `pin-${Math.random().toString(16).slice(2, 10)}-${Date.now().toString(16)}`;
}

function validateCoords(lat: number, lng: number) {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new LocationApiError('VALIDATION_FAILED', 400, 'Latitude must be between -90 and 90');
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new LocationApiError('VALIDATION_FAILED', 400, 'Longitude must be between -180 and 180');
  }
}

export interface FakeLocationApiOptions {
  getCurrentUser: () => DummyUser | undefined;
  groupOwnerId?: string;
  throttleMs?: number;
}

export function createFakeLocationApi(options: FakeLocationApiOptions): LocationApi {
  const shares: SeededShare[] = createInitialShares();
  const pins: Pin[] = createInitialPins();
  const lastWriteMs = new Map<string, number>();
  const throttleMs = options.throttleMs ?? THROTTLE_MS;
  let featureLocation = true;

  function requireUser(): DummyUser {
    const user = options.getCurrentUser();
    if (!user) throw new LocationApiError('UNAUTHORIZED', 401, 'Authentication required');
    return user;
  }

  function requireFeature() {
    if (!featureLocation) {
      throw new LocationApiError('FEATURE_DISABLED', 403, 'Live location sharing is disabled');
    }
  }

  function isActiveShare(share: SeededShare, now: number): boolean {
    return share.stoppedAt === null && new Date(share.expiresAt).getTime() > now;
  }

  return {
    getFeatureLocation() {
      return featureLocation;
    },
    setFeatureLocation(enabled) {
      featureLocation = enabled;
    },
    async getMyShare(groupId) {
      const user = requireUser();
      const now = Date.now();
      const share = shares.find(
        (entry) =>
          entry.groupId === groupId && entry.userId === user.id && isActiveShare(entry, now),
      );
      return share ? { startedAt: share.startedAt, expiresAt: share.expiresAt } : null;
    },
    async startSharing(groupId, durationMinutes) {
      const user = requireUser();
      requireFeature();
      if (
        !Number.isInteger(durationMinutes) ||
        durationMinutes < 1 ||
        durationMinutes > MAX_MINUTES
      ) {
        throw new LocationApiError(
          'VALIDATION_FAILED',
          400,
          `durationMinutes must be an integer between 1 and ${MAX_MINUTES}`,
        );
      }
      const now = Date.now();
      const startedAt = new Date(now).toISOString();
      const expiresAt = new Date(now + durationMinutes * 60_000).toISOString();
      const existing = shares.find(
        (entry) => entry.groupId === groupId && entry.userId === user.id,
      );
      if (existing) {
        // Reusing a share row clears previous coordinates per product-decisions.md.
        existing.startedAt = startedAt;
        existing.expiresAt = expiresAt;
        existing.stoppedAt = null;
        existing.lastLat = null;
        existing.lastLng = null;
        existing.lastAt = null;
      } else {
        shares.push({
          groupId,
          userId: user.id,
          startedAt,
          expiresAt,
          stoppedAt: null,
          lastLat: null,
          lastLng: null,
          lastAt: null,
        });
      }
      return { startedAt, expiresAt } satisfies ShareWindow;
    },
    async stopSharing(groupId) {
      const user = requireUser();
      const existing = shares.find(
        (entry) => entry.groupId === groupId && entry.userId === user.id,
      );
      if (existing) {
        existing.stoppedAt = new Date().toISOString();
        // Immediately clear stored coordinates on stop (product-decisions.md).
        existing.lastLat = null;
        existing.lastLng = null;
        existing.lastAt = null;
      }
    },
    async updatePosition(groupId, coords) {
      const user = requireUser();
      requireFeature();
      validateCoords(coords.lat, coords.lng);
      const now = Date.now();
      const share = shares.find(
        (entry) =>
          entry.groupId === groupId && entry.userId === user.id && isActiveShare(entry, now),
      );
      if (!share) {
        throw new LocationApiError(
          'RULE_VIOLATION',
          422,
          'Start sharing location before sending position updates',
        );
      }
      const throttleKey = `${groupId}:${user.id}`;
      const previous = lastWriteMs.get(throttleKey) ?? 0;
      if (throttleMs > 0 && now - previous < throttleMs) {
        throw new LocationApiError(
          'RATE_LIMITED',
          429,
          'Position updates are limited to once per second',
        );
      }
      lastWriteMs.set(throttleKey, now);
      share.lastLat = coords.lat;
      share.lastLng = coords.lng;
      share.lastAt = new Date(now).toISOString();
    },
    async listPositions(groupId) {
      requireUser();
      const now = Date.now();
      const items: MemberPosition[] = shares
        .filter(
          (entry) =>
            entry.groupId === groupId &&
            isActiveShare(entry, now) &&
            entry.lastLat !== null &&
            entry.lastLng !== null &&
            entry.lastAt !== null,
        )
        .map((entry) => ({
          userId: entry.userId,
          lat: entry.lastLat!,
          lng: entry.lastLng!,
          lastUpdated: entry.lastAt!,
          startedAt: entry.startedAt,
          expiresAt: entry.expiresAt,
        }));
      return { items, nextCursor: null };
    },
    async createPin(groupId, input) {
      const user = requireUser();
      validateCoords(input.lat, input.lng);
      const now = Date.now();
      const expiresMs = new Date(input.expiresAt).getTime();
      if (!Number.isFinite(expiresMs) || expiresMs <= now) {
        throw new LocationApiError('VALIDATION_FAILED', 400, 'Pin expiry must be in the future');
      }
      if (expiresMs - now > MAX_MINUTES * 60_000) {
        throw new LocationApiError(
          'VALIDATION_FAILED',
          400,
          `Pin expiry cannot exceed ${MAX_MINUTES} minutes`,
        );
      }
      const nowIso = new Date(now).toISOString();
      const pin: Pin = {
        id: makeId(),
        groupId,
        createdBy: user.id,
        lat: input.lat,
        lng: input.lng,
        note: input.note?.trim() || null,
        expiresAt: new Date(expiresMs).toISOString(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      pins.unshift(pin);
      return { ...pin };
    },
    async listPins(groupId) {
      requireUser();
      const now = Date.now();
      const items = pins
        .filter((pin) => pin.groupId === groupId && new Date(pin.expiresAt).getTime() > now)
        .map((pin) => ({ ...pin }));
      return { items, nextCursor: null };
    },
    async deletePin(pinId) {
      const user = requireUser();
      const index = pins.findIndex((pin) => pin.id === pinId);
      if (index === -1) throw new LocationApiError('NOT_FOUND', 404, 'Pin not found');
      const pin = pins[index];
      const ownerId = options.groupOwnerId ?? DUMMY_USER_IDS.alice;
      if (pin.createdBy !== user.id && user.id !== ownerId) {
        throw new LocationApiError(
          'FORBIDDEN',
          403,
          'Only the pin creator or group owner can delete this pin',
        );
      }
      pins.splice(index, 1);
    },
  };
}
