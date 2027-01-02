import type { AuthenticatedUser } from '@kokom/auth-verify';
import { AppError, buildPage, type PaginationInput } from '../adapters/common.ts';
import type { IdentityClient } from '../clients/identity.client.ts';
import type { Mailer } from '../clients/mailer.ts';
import type { GroupRepository } from '../repositories/group.repo.ts';
import type { NotificationRepository } from '../repositories/notification.repo.ts';

export type NotificationServiceDependencies = {
  notificationRepo: NotificationRepository;
  groupRepo: GroupRepository;
  identityClient: Pick<IdentityClient, 'getUsers'>;
  mailer: Mailer;
  now?: () => Date;
  push?: (users: string[], url: string) => Promise<void>;
  directMembers?: (id: string) => Promise<string[]>;
};

export function createNotificationService(deps: NotificationServiceDependencies) {
  const now = deps.now ?? (() => new Date());

  return {
    // Durable in-app delivery. Service events deliberately do not use user-session email APIs.
    async notifyExpense(event: {
      eventId: string;
      groupId: string;
      actorId: string;
      body: string;
    }) {
      return deps.notificationRepo.publishExpense(event);
    },

    async listNotifications(user: AuthenticatedUser, page: PaginationInput) {
      const rows = await deps.notificationRepo.listForUser(user.id, page);
      return buildPage(rows, page.limit);
    },

    async markRead(user: AuthenticatedUser, notificationId: string) {
      const existing = await deps.notificationRepo.findById(notificationId);
      if (!existing) {
        throw new AppError('NOT_FOUND', 'Notification not found');
      }
      if (existing.userId !== user.id) {
        throw new AppError('FORBIDDEN', 'You can only update your own notifications');
      }
      if (existing.readAt) {
        return existing;
      }
      return deps.notificationRepo.markRead(notificationId, now());
    },

    async notifyMembers(input: {
      groupId: string;
      title: string;
      body: string;
      excludeUserIds?: string[];
      actor: AuthenticatedUser;
      authorization: string;
      requestId?: string;
    }): Promise<{ notified: number }> {
      const group = await deps.groupRepo.findGroupById(input.groupId);
      if (!group) {
        const ids = await deps.directMembers?.(input.groupId);
        if (ids?.includes(input.actor.id) && input.title === 'Incoming call') {
          const recipients = ids.filter(
            (id) => id !== input.actor.id && !input.excludeUserIds?.includes(id),
          );
          const notified = await deps.notificationRepo.createMany(
            recipients.map((userId) => ({
              userId,
              groupId: null,
              title: 'Incoming private call',
              body: JSON.stringify({ roomId: input.groupId }),
            })),
          );
          void deps.push?.(recipients, `/secure/${input.groupId}`).catch(() => {});
          return { notified };
        }
        throw new AppError('NOT_FOUND', 'Group not found');
      }
      const members = await deps.groupRepo.listAllMembers(input.groupId);
      const isCallerMember = members.some((member) => member.userId === input.actor.id);
      if (!isCallerMember && input.actor.role !== 'ADMIN') {
        throw new AppError('FORBIDDEN', 'Group membership required to notify members');
      }

      const excluded = new Set(input.excludeUserIds ?? []);
      const recipients = members
        .map((member) => member.userId)
        .filter((userId) => !excluded.has(userId));

      if (recipients.length === 0) {
        return { notified: 0 };
      }

      const notified = await deps.notificationRepo.createMany(
        recipients.map((userId) => ({
          userId,
          groupId: input.groupId,
          title: input.title,
          body: input.body,
        })),
      );
      void deps.push?.(recipients, '/notifications').catch(() => {});

      // Best-effort email delivery via Identity GetUsers + Mailer (never fails the RPC/request).
      try {
        const profiles = await deps.identityClient.getUsers(recipients, {
          authorization: input.authorization,
          requestId: input.requestId,
        });
        await Promise.allSettled(
          profiles
            .filter((profile) => Boolean(profile.email))
            .map((profile) =>
              deps.mailer.sendNotificationEmail({
                to: profile.email,
                title: input.title,
                body: input.body,
              }),
            ),
        );
      } catch {
        // In-app notifications are already saved; email errors are non-fatal.
      }

      return { notified };
    },
  };
}

export type NotificationService = ReturnType<typeof createNotificationService>;
