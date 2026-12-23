// Exact camelCase DTOs matching services/event/contracts/openapi-event.yaml (Kokom v0.3 section 8).
import { GroupApiError, type ErrorCode, type PageResult } from '../groups/types.ts';

export type RsvpStatus = 'YES' | 'NO' | 'MAYBE';

export interface EventItem {
  id: string;
  groupId: string;
  createdBy: string;
  title: string;
  description: string | null;
  place: string | null;
  startsAt: string;
  canceledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Rsvp {
  id: string;
  eventId: string;
  userId: string;
  status: RsvpStatus;
  createdAt: string;
  updatedAt: string;
}

export interface RsvpSummary {
  counts: Record<RsvpStatus, number>;
  items: Rsvp[];
  nextCursor: string | null;
}

export interface StartCallResponse {
  callId: string;
  roomName: string;
}

export interface EventRules {
  'feature.events': boolean;
  'feature.calls': boolean;
}

export interface CreateEventInput {
  title: string;
  description?: string;
  place?: string;
  startsAt: string;
}

export interface UpdateEventInput {
  title?: string;
  description?: string | null;
  place?: string | null;
  startsAt?: string;
}

export class EventApiError extends GroupApiError {
  constructor(status: number, code: ErrorCode, message: string, requestId: string) {
    super(status, { code, message, requestId });
    this.name = 'EventApiError';
  }
}

export interface EventApi {
  getRules(): EventRules;
  setFeatureEvents(enabled: boolean): void;
  setFeatureCalls(enabled: boolean): void;
  getMyRsvp(eventId: string): RsvpStatus | null;
  getRsvpCounts(eventId: string): Record<RsvpStatus, number>;
  getActiveCall(
    eventId: string,
  ): (StartCallResponse & { video: boolean; startedAt: string }) | null;

  // HTTP routes matching services/event/contracts/openapi-event.yaml (8/8)
  createEvent(groupId: string, input: CreateEventInput): Promise<EventItem>;
  listGroupEvents(groupId: string, cursor?: string, limit?: number): Promise<PageResult<EventItem>>;
  getEvent(eventId: string): Promise<EventItem>;
  updateEvent(eventId: string, input: UpdateEventInput): Promise<EventItem>;
  cancelEvent(eventId: string): Promise<EventItem>;
  putRsvp(eventId: string, status: RsvpStatus): Promise<Rsvp>;
  listRsvps(
    eventId: string,
    options?: { status?: RsvpStatus; cursor?: string; limit?: number },
  ): Promise<RsvpSummary>;
  startEventCall(eventId: string, video?: boolean): Promise<StartCallResponse>;
}
