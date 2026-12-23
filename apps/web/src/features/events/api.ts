import type { DummyUser, ErrorCode, PageResult } from '../groups/types.ts';
import { createEventSeedState, type EventSeedState } from './dummy-data.ts';
import {
  EventApiError,
  type CreateEventInput,
  type EventApi,
  type EventItem,
  type Rsvp,
  type RsvpStatus,
  type StartCallResponse,
  type UpdateEventInput,
} from './types.ts';

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `00000000-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`;
}

function fail(status: number, code: ErrorCode, message: string): never {
  throw new EventApiError(status, code, message, makeId());
}

function paginate<T extends { id: string }>(rows: T[], cursor?: string, limit = 20): PageResult<T> {
  const safeLimit = Math.max(1, Math.min(100, limit));
  let start = 0;
  if (cursor) {
    const idx = rows.findIndex((row) => row.id === cursor);
    start = idx >= 0 ? idx + 1 : rows.length;
  }
  const slice = rows.slice(start, start + safeLimit + 1);
  const items = slice.slice(0, safeLimit);
  const nextCursor = slice.length > safeLimit ? items[items.length - 1].id : null;
  return { items, nextCursor };
}

export interface FakeEventApiOptions {
  getCurrentUser: () => DummyUser;
  seedState?: EventSeedState;
  latencyMs?: number;
  now?: () => Date;
}

/**
 * Full stateful in-memory implementation of all 8 event-service endpoints for M2-EVT-01.
 * Swap for an OpenAPI fetch client targeting the gateway in M2-INT-01 without editing pages.
 */
export function createFakeEventApi(options: FakeEventApiOptions): EventApi {
  const now = options.now ?? (() => new Date());
  const latencyMs = options.latencyMs ?? 0;
  const state = options.seedState ?? createEventSeedState(now());
  const activeCalls = new Map<string, StartCallResponse & { video: boolean; startedAt: string }>();

  async function wait() {
    if (latencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, latencyMs));
    }
  }

  function requireEventsEnabled() {
    if (!state.rules['feature.events']) {
      fail(403, 'FEATURE_DISABLED', 'Feature "feature.events" is disabled');
    }
  }

  function requireEvent(eventId: string): EventItem {
    const event = state.events.find((entry) => entry.id === eventId);
    if (!event) fail(404, 'NOT_FOUND', 'Event not found');
    return event;
  }

  function computeCounts(eventId: string): Record<RsvpStatus, number> {
    const counts: Record<RsvpStatus, number> = { YES: 0, NO: 0, MAYBE: 0 };
    for (const rsvp of state.rsvps) {
      if (rsvp.eventId === eventId) {
        counts[rsvp.status] += 1;
      }
    }
    return counts;
  }

  return {
    getRules() {
      return { ...state.rules };
    },
    setFeatureEvents(enabled: boolean) {
      state.rules['feature.events'] = enabled;
    },
    setFeatureCalls(enabled: boolean) {
      state.rules['feature.calls'] = enabled;
    },
    getMyRsvp(eventId: string) {
      const user = options.getCurrentUser();
      const existing = state.rsvps.find(
        (entry) => entry.eventId === eventId && entry.userId === user.id,
      );
      return existing?.status ?? null;
    },
    getRsvpCounts: computeCounts,
    getActiveCall(eventId: string) {
      return activeCalls.get(eventId) ?? null;
    },

    async createEvent(groupId: string, input: CreateEventInput) {
      await wait();
      requireEventsEnabled();
      const user = options.getCurrentUser();
      const title = input.title.trim();
      if (!title) fail(400, 'VALIDATION_FAILED', 'Event title is required');
      if (title.length > 160) {
        fail(400, 'VALIDATION_FAILED', 'Event title must be 160 characters or fewer');
      }
      const startsDate = new Date(input.startsAt);
      if (Number.isNaN(startsDate.getTime())) {
        fail(400, 'VALIDATION_FAILED', 'startsAt must be a valid date-time');
      }
      const ts = now().toISOString();
      const event: EventItem = {
        id: makeId(),
        groupId,
        createdBy: user.id,
        title,
        description: input.description?.trim() || null,
        place: input.place?.trim() || null,
        startsAt: startsDate.toISOString(),
        canceledAt: null,
        createdAt: ts,
        updatedAt: ts,
      };
      state.events.unshift(event);
      // Creator defaults to YES for quick feedback in dummy mode.
      state.rsvps.push({
        id: makeId(),
        eventId: event.id,
        userId: user.id,
        status: 'YES',
        createdAt: ts,
        updatedAt: ts,
      });
      return { ...event };
    },

    async listGroupEvents(groupId: string, cursor?: string, limit = 20) {
      await wait();
      requireEventsEnabled();
      const rows = state.events
        .filter((entry) => entry.groupId === groupId)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      return paginate(rows, cursor, limit);
    },

    async getEvent(eventId: string) {
      await wait();
      requireEventsEnabled();
      return { ...requireEvent(eventId) };
    },

    async updateEvent(eventId: string, input: UpdateEventInput) {
      await wait();
      requireEventsEnabled();
      const user = options.getCurrentUser();
      const event = requireEvent(eventId);
      if (event.createdBy !== user.id) {
        fail(403, 'FORBIDDEN', 'Only the event creator can edit this event');
      }
      if (event.canceledAt) {
        fail(422, 'RULE_VIOLATION', 'Cannot edit a canceled event');
      }
      if (input.title !== undefined) {
        const trimmed = input.title.trim();
        if (!trimmed) fail(400, 'VALIDATION_FAILED', 'Event title cannot be empty');
        event.title = trimmed;
      }
      if (input.description !== undefined) {
        event.description = input.description?.trim() || null;
      }
      if (input.place !== undefined) {
        event.place = input.place?.trim() || null;
      }
      if (input.startsAt !== undefined) {
        const parsed = new Date(input.startsAt);
        if (Number.isNaN(parsed.getTime())) {
          fail(400, 'VALIDATION_FAILED', 'startsAt must be a valid date-time');
        }
        event.startsAt = parsed.toISOString();
      }
      event.updatedAt = now().toISOString();
      return { ...event };
    },

    async cancelEvent(eventId: string) {
      await wait();
      requireEventsEnabled();
      const user = options.getCurrentUser();
      const event = requireEvent(eventId);
      if (event.createdBy !== user.id) {
        fail(403, 'FORBIDDEN', 'Only the event creator can cancel this event');
      }
      if (!event.canceledAt) {
        event.canceledAt = now().toISOString();
        event.updatedAt = event.canceledAt;
      }
      return { ...event };
    },

    async putRsvp(eventId: string, status: RsvpStatus): Promise<Rsvp> {
      await wait();
      requireEventsEnabled();
      const user = options.getCurrentUser();
      const event = requireEvent(eventId);
      if (event.canceledAt) {
        fail(422, 'RULE_VIOLATION', 'Cannot RSVP to a canceled event');
      }
      const ts = now().toISOString();
      const existing = state.rsvps.find(
        (entry) => entry.eventId === eventId && entry.userId === user.id,
      );
      if (existing) {
        existing.status = status;
        existing.updatedAt = ts;
        return { ...existing };
      }
      const created: Rsvp = {
        id: makeId(),
        eventId,
        userId: user.id,
        status,
        createdAt: ts,
        updatedAt: ts,
      };
      state.rsvps.push(created);
      return { ...created };
    },

    async listRsvps(eventId: string, opts = {}) {
      await wait();
      requireEventsEnabled();
      requireEvent(eventId);
      const filtered = state.rsvps
        .filter(
          (entry) => entry.eventId === eventId && (!opts.status || entry.status === opts.status),
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const page = paginate(filtered, opts.cursor, opts.limit);
      return {
        counts: computeCounts(eventId),
        items: page.items,
        nextCursor: page.nextCursor,
      };
    },

    async startEventCall(eventId: string, video = false) {
      await wait();
      requireEventsEnabled();
      if (!state.rules['feature.calls']) {
        fail(403, 'FEATURE_DISABLED', 'Feature "feature.calls" is disabled');
      }
      const event = requireEvent(eventId);
      if (event.canceledAt) {
        fail(422, 'RULE_VIOLATION', 'Cannot start a call for a canceled event');
      }
      const callId = makeId();
      const roomName = `kokom-event-${event.id.slice(0, 8)}-${callId.slice(0, 6)}`;
      const result: StartCallResponse = { callId, roomName };
      activeCalls.set(eventId, { ...result, video, startedAt: now().toISOString() });
      return result;
    },
  };
}
