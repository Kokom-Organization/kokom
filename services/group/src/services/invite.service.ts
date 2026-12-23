import type { AuthenticatedUser } from '@kokom/auth-verify';
import type { RulesClient } from '@kokom/rules';
import { randomBytes } from 'node:crypto';
import { AppError } from '../adapters/common.ts';
import type { ValkeyStore } from '../cache/valkey.ts';
import type { IdentityClient } from '../clients/identity.client.ts';
import type { Mailer } from '../clients/mailer.ts';
import type { GroupRepository } from '../repositories/group.repo.ts';
import type { InviteRepository } from '../repositories/invite.repo.ts';
import type { NotificationService } from './notification.service.ts';

/**
 * Calculates exact age in full years on `referenceDate` using UTC calendar dates.
 */
export function calculateAgeYears(dateOfBirth: string, referenceDate: Date = new Date()): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateOfBirth.trim());
  if (!match) {
    throw new AppError('VALIDATION_FAILED', 'User date of birth is invalid');
  }
  const birthYear = Number(match[1]);
  const birthMonth = Number(match[2]);
  const birthDay = Number(match[3]);

  const birthCheck = new Date(Date.UTC(birthYear, birthMonth - 1, birthDay));
  if (
    birthCheck.getUTCFullYear() !== birthYear ||
    birthCheck.getUTCMonth() !== birthMonth - 1 ||
    birthCheck.getUTCDate() !== birthDay
  ) {
    throw new AppError('VALIDATION_FAILED', 'User date of birth is invalid');
  }

  let age = referenceDate.getUTCFullYear() - birthYear;
  const currentMonth = referenceDate.getUTCMonth() + 1;
  const currentDay = referenceDate.getUTCDate();
  if (currentMonth < birthMonth || (currentMonth === birthMonth && currentDay < birthDay)) {
    age -= 1;
  }
  return age;
}

export type InviteServiceDependencies = {
  groupRepo: GroupRepository;
  inviteRepo: InviteRepository;
  identityClient: Pick<IdentityClient, 'getUser'>;
  rules: Pick<RulesClient, 'get'>;
  mailer: Mailer;
  notifications: Pick<NotificationService, 'notifyMembers'>;
  cache?: Pick<ValkeyStore, 'invalidateGroupMembers'>;
  now?: () => Date;
};

export function createInviteService(deps: InviteServiceDependencies) {
  const now = deps.now ?? (() => new Date());

  return {
    async createInvite(
      user: AuthenticatedUser,
      groupId: string,
      input: { email?: string; phone?: string; expiresAt: Date; maxUses: number },
    ) {
      const group = await deps.groupRepo.findGroupById(groupId);
      if (!group) {
        throw new AppError('NOT_FOUND', 'Group not found');
      }
      if (group.disbandedAt) {
        throw new AppError('RULE_VIOLATION', 'Cannot invite users to a disbanded group');
      }
      const membership = await deps.groupRepo.findMembership(groupId, user.id);
      if (!membership || membership.role !== 'OWNER') {
        throw new AppError('FORBIDDEN', 'Only the group owner can create invites');
      }
      if (input.expiresAt <= now()) {
        throw new AppError('VALIDATION_FAILED', 'expiresAt must be in the future');
      }
      if (!Number.isInteger(input.maxUses) || input.maxUses < 1) {
        throw new AppError('VALIDATION_FAILED', 'maxUses must be a positive integer');
      }

      const token = randomBytes(24).toString('base64url');
      const invite = await deps.inviteRepo.createInvite({
        groupId,
        token,
        createdBy: user.id,
        email: input.email ?? null,
        phone: input.phone ?? null,
        expiresAt: input.expiresAt,
        maxUses: input.maxUses,
      });

      if (invite.email) {
        await deps.mailer.sendInviteEmail({
          to: invite.email,
          groupName: group.name,
          token: invite.token,
          expiresAt: invite.expiresAt,
        });
      }

      return invite;
    },

    async previewInvite(token: string) {
      const invite = await deps.inviteRepo.findInviteByToken(token);
      if (!invite) {
        throw new AppError('NOT_FOUND', 'Invite not found');
      }
      if (invite.revokedAt) {
        throw new AppError('RULE_VIOLATION', 'Invite has been revoked');
      }
      if (invite.expiresAt <= now()) {
        throw new AppError('RULE_VIOLATION', 'Invite has expired');
      }
      if (invite.useCount >= invite.maxUses) {
        throw new AppError('RULE_VIOLATION', 'Invite has reached its maximum uses');
      }
      const group = await deps.groupRepo.findGroupById(invite.groupId);
      if (!group || group.disbandedAt) {
        throw new AppError('RULE_VIOLATION', 'Group is no longer active');
      }
      return invite;
    },

    async acceptInvite(
      user: AuthenticatedUser,
      token: string,
      authorization: string,
      requestId?: string,
    ) {
      const currentTime = now();

      // Step 1: Fetch caller's date of birth and status from identity-service (cached in memory).
      const profile = await deps.identityClient.getUser(user.id, {
        authorization,
        requestId,
      });
      if (profile.status && profile.status !== 'ACTIVE') {
        throw new AppError('FORBIDDEN', 'Account is not active');
      }

      // Step 2: Fetch effective join rules via @kokom/rules (L1 + Valkey, invalidated on rules.updated).
      const [minAge, maxAge, maxSize] = await Promise.all([
        deps.rules.get(user, 'group.join.minAge', authorization),
        deps.rules.get(user, 'group.join.maxAge', authorization),
        deps.rules.get(user, 'group.maxSize', authorization),
      ]);

      const age = calculateAgeYears(profile.dateOfBirth, currentTime);
      if (age < minAge || age > maxAge) {
        throw new AppError(
          'RULE_VIOLATION',
          `Age must be between ${minAge} and ${maxAge} to join this group`,
        );
      }

      // Step 3: Lock invite + group rows in PostgreSQL, recount members, insert membership & bump useCount.
      const { membership, group } = await deps.groupRepo.acceptInviteAtomic({
        token,
        userId: user.id,
        maxSize,
        now: currentTime,
      });

      // Step 4: Invalidate group membership cache after commit.
      await deps.cache?.invalidateGroupMembers(group.id);

      // Step 5: Notify existing group members (best-effort; join already committed).
      await deps.notifications
        .notifyMembers({
          groupId: group.id,
          title: 'New member joined',
          body: `A new member joined ${group.name}.`,
          excludeUserIds: [user.id],
          actor: user,
          authorization,
          requestId,
        })
        .catch(() => undefined);

      return membership;
    },

    async declineInvite(token: string) {
      const invite = await deps.inviteRepo.findInviteByToken(token);
      if (!invite) {
        throw new AppError('NOT_FOUND', 'Invite not found');
      }
      // Baseline schema has no separate invite_declines table; declining is acknowledged cleanly.
    },
  };
}

export type InviteService = ReturnType<typeof createInviteService>;
