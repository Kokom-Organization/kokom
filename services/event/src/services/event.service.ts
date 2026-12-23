import type { AuthenticatedUser } from '@kokom/auth-verify';
import type { RulesClient } from '@kokom/rules';
import { AppError, buildPage, type PaginationInput } from '../adapters/common.ts';
import type { CallClient } from '../clients/call.client.ts';
import type { GroupClient } from '../clients/group.client.ts';
import type { EventRepository } from '../repositories/event.repo.ts';
import type { ReminderRepository } from '../repositories/reminder.repo.ts';
import type { RsvpRepository, RsvpStatus } from '../repositories/rsvp.repo.ts';
import type { EventReminderScheduler } from '../workers/reminder.worker.ts';

const DEFAULT_REMINDER_LEAD_MS = 60 * 60 * 1000; // 1 hour before event start

export type EventServiceDependencies = {
  eventRepo: EventRepository;
  rsvpRepo: RsvpRepository;
  reminderRepo: ReminderRepository;
  groupClient: Pick<GroupClient, 'isMember' | 'notifyMembers'>;
  callClient: Pick<CallClient, 'startGroupCall'>;
  reminders: Pick<EventReminderScheduler, 'rememberActorToken' | 'schedule'>;
  rules: Pick<RulesClient, 'get'>;
  now?: () => Date;
};

export function createEventService(deps: EventServiceDependencies) {
  const now = deps.now ?? (() => new Date());

  async function requireEventsFeature(user: AuthenticatedUser, authorization: string) {
    const enabled = await deps.rules.get(user, 'feature.events', authorization);
    if (!enabled) {
      throw new AppError('FEATURE_DISABLED', 'Feature "feature.events" is disabled');
    }
  }

  async function requireCallsFeature(user: AuthenticatedUser, authorization: string) {
    const enabled = await deps.rules.get(user, 'feature.calls', authorization);
    if (!enabled) {
      throw new AppError('FEATURE_DISABLED', 'Feature "feature.calls" is disabled');
    }
  }

  async function requireGroupMember(
    groupId: string,
    userId: string,
    authorization: string,
    requestId?: string,
  ) {
    const res = await deps.groupClient.isMember(groupId, userId, { authorization, requestId });
    if (!res.isMember) {
      throw new AppError('FORBIDDEN', 'Group membership required');
    }
    return res;
  }

  async function requireEvent(eventId: string) {
    const event = await deps.eventRepo.findById(eventId);
    if (!event) {
      throw new AppError('NOT_FOUND', 'Event not found');
    }
    return event;
  }

  function computeDefaultRemindAt(startsAt: Date, current: Date): Date | null {
    if (startsAt <= current) return null;
    const candidate = new Date(startsAt.getTime() - DEFAULT_REMINDER_LEAD_MS);
    return candidate > current ? candidate : new Date(current.getTime() + 60_000);
  }

  return {
    async createEvent(
      user: AuthenticatedUser,
      groupId: string,
      input: {
        title: string;
        description?: string;
        place?: string;
        startsAt: Date;
        remindAt?: Date;
      },
      authorization: string,
      requestId?: string,
    ) {
      await requireEventsFeature(user, authorization);
      await requireGroupMember(groupId, user.id, authorization, requestId);

      const title = input.title.trim();
      if (!title) {
        throw new AppError('VALIDATION_FAILED', 'Event title is required');
      }
      const current = now();
      if (input.startsAt <= current) {
        throw new AppError('VALIDATION_FAILED', 'startsAt must be in the future');
      }

      const remindAt = input.remindAt ?? computeDefaultRemindAt(input.startsAt, current);
      if (remindAt && remindAt >= input.startsAt) {
        throw new AppError('VALIDATION_FAILED', 'remindAt must be before startsAt');
      }

      deps.reminders.rememberActorToken(user.id, authorization);
      const { event, reminderId } = await deps.eventRepo.createEventWithReminder({
        groupId,
        createdBy: user.id,
        title,
        description: input.description?.trim() || null,
        place: input.place?.trim() || null,
        startsAt: input.startsAt,
        remindAt,
      });

      if (reminderId && remindAt) {
        await deps.reminders.schedule(
          {
            reminderId,
            eventId: event.id,
            groupId: event.groupId,
            creatorId: user.id,
          },
          remindAt,
        );
      }

      // Best-effort announcement to other group members.
      await deps.groupClient
        .notifyMembers(
          {
            groupId,
            title: `New event: ${event.title}`,
            body: event.place
              ? `${event.title} at ${event.place} (${event.startsAt.toISOString()}).`
              : `${event.title} on ${event.startsAt.toISOString()}.`,
            excludeUserIds: [user.id],
          },
          { authorization, requestId },
        )
        .catch(() => undefined);

      return event;
    },

    async listGroupEvents(
      user: AuthenticatedUser,
      groupId: string,
      page: PaginationInput,
      authorization: string,
      requestId?: string,
    ) {
      await requireEventsFeature(user, authorization);
      await requireGroupMember(groupId, user.id, authorization, requestId);
      const rows = await deps.eventRepo.listForGroup(groupId, page);
      return buildPage(rows, page.limit);
    },

    async getEvent(
      user: AuthenticatedUser,
      eventId: string,
      authorization: string,
      requestId?: string,
    ) {
      await requireEventsFeature(user, authorization);
      const event = await requireEvent(eventId);
      await requireGroupMember(event.groupId, user.id, authorization, requestId);
      return event;
    },

    async updateEvent(
      user: AuthenticatedUser,
      eventId: string,
      input: {
        title?: string;
        description?: string | null;
        place?: string | null;
        startsAt?: Date;
      },
      authorization: string,
      requestId?: string,
    ) {
      await requireEventsFeature(user, authorization);
      const event = await requireEvent(eventId);
      await requireGroupMember(event.groupId, user.id, authorization, requestId);

      if (event.createdBy !== user.id) {
        throw new AppError('FORBIDDEN', 'Only the event creator can edit this event');
      }
      if (event.canceledAt) {
        throw new AppError('RULE_VIOLATION', 'Cannot edit a canceled event');
      }
      if (input.title !== undefined && !input.title.trim()) {
        throw new AppError('VALIDATION_FAILED', 'Event title cannot be empty');
      }
      const current = now();
      if (input.startsAt && input.startsAt <= current) {
        throw new AppError('VALIDATION_FAILED', 'startsAt must be in the future');
      }

      const updated = await deps.eventRepo.updateEvent(eventId, {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.description !== undefined
          ? { description: input.description?.trim() || null }
          : {}),
        ...(input.place !== undefined ? { place: input.place?.trim() || null } : {}),
        ...(input.startsAt !== undefined ? { startsAt: input.startsAt } : {}),
      });

      if (input.startsAt) {
        const remindAt = computeDefaultRemindAt(input.startsAt, current);
        if (remindAt) {
          deps.reminders.rememberActorToken(user.id, authorization);
          const reminder = await deps.reminderRepo.rescheduleForEvent(eventId, remindAt);
          await deps.reminders.schedule(
            {
              reminderId: reminder.id,
              eventId: updated.id,
              groupId: updated.groupId,
              creatorId: user.id,
            },
            remindAt,
          );
        }
      }

      return updated;
    },

    async cancelEvent(
      user: AuthenticatedUser,
      eventId: string,
      authorization: string,
      requestId?: string,
    ) {
      await requireEventsFeature(user, authorization);
      const event = await requireEvent(eventId);
      await requireGroupMember(event.groupId, user.id, authorization, requestId);

      if (event.createdBy !== user.id) {
        throw new AppError('FORBIDDEN', 'Only the event creator can cancel this event');
      }
      if (event.canceledAt) {
        return event;
      }

      const canceled = await deps.eventRepo.cancelEvent(eventId, now());

      // Best-effort notification to group members.
      await deps.groupClient
        .notifyMembers(
          {
            groupId: canceled.groupId,
            title: `Event canceled: ${canceled.title}`,
            body: `${canceled.title} scheduled for ${canceled.startsAt.toISOString()} has been canceled.`,
            excludeUserIds: [user.id],
          },
          { authorization, requestId },
        )
        .catch(() => undefined);

      return canceled;
    },

    async putRsvp(
      user: AuthenticatedUser,
      eventId: string,
      status: RsvpStatus,
      authorization: string,
      requestId?: string,
    ) {
      await requireEventsFeature(user, authorization);
      const event = await requireEvent(eventId);
      await requireGroupMember(event.groupId, user.id, authorization, requestId);

      if (event.canceledAt) {
        throw new AppError('RULE_VIOLATION', 'Cannot RSVP to a canceled event');
      }

      deps.reminders.rememberActorToken(user.id, authorization);
      return deps.rsvpRepo.upsert(eventId, user.id, status);
    },

    async listRsvps(
      user: AuthenticatedUser,
      eventId: string,
      page: PaginationInput,
      status: RsvpStatus | undefined,
      authorization: string,
      requestId?: string,
    ) {
      await requireEventsFeature(user, authorization);
      const event = await requireEvent(eventId);
      await requireGroupMember(event.groupId, user.id, authorization, requestId);

      const [counts, rows] = await Promise.all([
        deps.rsvpRepo.countByStatus(eventId),
        deps.rsvpRepo.listForEvent(eventId, page, status),
      ]);
      const paged = buildPage(rows, page.limit);
      return { counts, items: paged.items, nextCursor: paged.nextCursor };
    },

    async callGroupForEvent(
      user: AuthenticatedUser,
      eventId: string,
      video: boolean,
      authorization: string,
      requestId?: string,
    ) {
      await requireEventsFeature(user, authorization);
      await requireCallsFeature(user, authorization);
      const event = await requireEvent(eventId);
      await requireGroupMember(event.groupId, user.id, authorization, requestId);

      if (event.canceledAt) {
        throw new AppError('RULE_VIOLATION', 'Cannot start a call for a canceled event');
      }

      // Follows Kokom v0.3 section 10.3: event-service -> call-service.StartGroupCall.
      return deps.callClient.startGroupCall(
        {
          groupId: event.groupId,
          initiatorId: user.id,
          eventId: event.id,
          video,
        },
        { authorization, requestId },
      );
    },
  };
}

export type EventService = ReturnType<typeof createEventService>;
