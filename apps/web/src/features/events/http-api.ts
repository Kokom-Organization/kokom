import {
  buildPagingQuery,
  decodeJwtUser,
  requestJson,
  type HttpClientOptions,
} from '../groups/http-client.ts';
import { GroupApiError, type PageResult } from '../groups/types.ts';
import {
  EventApiError,
  type CreateEventInput,
  type EventApi,
  type EventItem,
  type EventRules,
  type Rsvp,
  type RsvpStatus,
  type RsvpSummary,
  type StartCallResponse,
  type UpdateEventInput,
} from './types.ts';

function rethrowAsEventError(error: unknown): never {
  if (error instanceof GroupApiError) {
    throw new EventApiError(error.status, error.code, error.message, error.requestId);
  }
  throw error;
}

/**
 * Real gateway HTTP client implementing all 8 event-service routes from openapi-event.yaml.
 * Drop-in replacement for createFakeEventApi() in M2-INT-01 / production builds.
 */
export function createHttpEventApi(options: HttpClientOptions): EventApi {
  let cachedRules: EventRules = {
    'feature.events': true,
    'feature.calls': true,
  };
  const myKey = (eventId: string) =>
    `${decodeJwtUser(options.getAccessToken())?.id ?? 'anonymous'}:${eventId}`;
  const myRsvps = new Map<string, RsvpStatus>();
  const rsvpCounts = new Map<string, Record<RsvpStatus, number>>();
  const activeCalls = new Map<string, StartCallResponse & { video: boolean; startedAt: string }>();

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    try {
      return await requestJson<T>(options, method, path, body);
    } catch (error) {
      rethrowAsEventError(error);
    }
  }

  return {
    getRules() {
      return { ...cachedRules };
    },
    setFeatureEvents(enabled: boolean) {
      cachedRules = { ...cachedRules, 'feature.events': enabled };
    },
    setFeatureCalls(enabled: boolean) {
      cachedRules = { ...cachedRules, 'feature.calls': enabled };
    },
    getMyRsvp(eventId) {
      return myRsvps.get(myKey(eventId)) ?? null;
    },
    getRsvpCounts(eventId: string) {
      return rsvpCounts.get(eventId) ?? { YES: 0, NO: 0, MAYBE: 0 };
    },
    getActiveCall(eventId: string) {
      return activeCalls.get(eventId) ?? null;
    },

    createEvent(groupId: string, input: CreateEventInput) {
      return call<EventItem>('POST', `/api/groups/${encodeURIComponent(groupId)}/events`, input);
    },

    listGroupEvents(groupId: string, cursor?: string, limit = 20) {
      return call<PageResult<EventItem>>(
        'GET',
        `/api/groups/${encodeURIComponent(groupId)}/events${buildPagingQuery({ limit, cursor })}`,
      );
    },

    getEvent(eventId: string) {
      return call<EventItem>('GET', `/api/events/${encodeURIComponent(eventId)}`);
    },

    updateEvent(eventId: string, input: UpdateEventInput) {
      return call<EventItem>('PATCH', `/api/events/${encodeURIComponent(eventId)}`, input);
    },

    cancelEvent(eventId: string) {
      return call<EventItem>('POST', `/api/events/${encodeURIComponent(eventId)}/cancel`);
    },

    async putRsvp(eventId: string, status: RsvpStatus) {
      const result = await call<Rsvp>('PUT', `/api/events/${encodeURIComponent(eventId)}/rsvp`, {
        status,
      });
      myRsvps.set(myKey(eventId), result.status);
      return result;
    },

    async listRsvps(eventId: string, opts = {}) {
      const summary = await call<RsvpSummary>(
        'GET',
        `/api/events/${encodeURIComponent(eventId)}/rsvps${buildPagingQuery({
          status: opts.status,
          limit: opts.limit ?? 20,
          cursor: opts.cursor,
        })}`,
      );
      rsvpCounts.set(eventId, summary.counts);
      const userId = decodeJwtUser(options.getAccessToken())?.id;
      const mine = summary.items.find((rsvp) => rsvp.userId === userId);
      if (mine) myRsvps.set(myKey(eventId), mine.status);
      return summary;
    },

    async startEventCall(eventId: string, video = false) {
      const result = await call<StartCallResponse>(
        'POST',
        `/api/events/${encodeURIComponent(eventId)}/call`,
        { video },
      );
      activeCalls.set(eventId, { ...result, video, startedAt: new Date().toISOString() });
      return result;
    },
  };
}
