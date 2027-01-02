import { randomUUID } from 'node:crypto';
import { AppError, type PaginationInput } from '../../src/adapters/common.ts';
import type {
  GroupRecord,
  GroupRepository,
  MembershipRecord,
} from '../../src/repositories/group.repo.ts';
import type { InviteRecord, InviteRepository } from '../../src/repositories/invite.repo.ts';
import type {
  NotificationRecord,
  NotificationRepository,
} from '../../src/repositories/notification.repo.ts';

function createAsyncMutex() {
  let tail = Promise.resolve();
  return async function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = tail;
    tail = tail.then(() => gate);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  };
}

function paginate<T extends { id: string }>(rows: T[], page: PaginationInput): T[] {
  let start = 0;
  if (page.cursor) {
    const idx = rows.findIndex((row) => row.id === page.cursor);
    if (idx === -1) return [];
    start = idx + 1;
  }
  return rows.slice(start, start + page.limit + 1);
}

/**
 * In-memory repositories used ONLY by tests.
 * `acceptInviteAtomic` uses an async mutex + artificial yield to faithfully simulate
 * PostgreSQL row-level FOR UPDATE serialization under concurrent requests.
 */
export function createTestStores() {
  const groups = new Map<string, GroupRecord>();
  const financialMembers = new Set<string>();
  const memberships = new Map<string, MembershipRecord>();
  const invites = new Map<string, InviteRecord>();
  const notifications = new Map<string, NotificationRecord>();
  const lockGroup = createAsyncMutex();

  const findMembershipRow = (groupId: string, userId: string) =>
    [...memberships.values()].find((m) => m.groupId === groupId && m.userId === userId) ?? null;

  const groupRepo: GroupRepository = {
    async createGroupWithOwner({ name, ownerId, joinedAt }) {
      const group: GroupRecord = {
        id: randomUUID(),
        name,
        ownerId,
        disbandedAt: null,
        createdAt: joinedAt,
        updatedAt: joinedAt,
      };
      groups.set(group.id, group);
      const membership: MembershipRecord = {
        id: randomUUID(),
        groupId: group.id,
        userId: ownerId,
        role: 'OWNER',
        joinedAt,
        createdAt: joinedAt,
        updatedAt: joinedAt,
      };
      memberships.set(membership.id, membership);
      financialMembers.add(`${membership.groupId}:${membership.userId}`);
      return { ...group };
    },

    async listGroupsForUser(userId, page) {
      const memberGroupIds = new Set(
        [...memberships.values()].filter((m) => m.userId === userId).map((m) => m.groupId),
      );
      const rows = [...groups.values()]
        .filter((g) => memberGroupIds.has(g.id))
        .sort((a, b) => a.id.localeCompare(b.id));
      return paginate(rows, page).map((g) => ({ ...g }));
    },

    async listAllGroups(page) {
      const rows = [...groups.values()].sort((a, b) => a.id.localeCompare(b.id));
      return paginate(rows, page).map((g) => ({ ...g }));
    },

    async findGroupById(id) {
      const group = groups.get(id);
      return group ? { ...group } : null;
    },

    async renameGroup(id, name) {
      const group = groups.get(id);
      if (!group) throw new AppError('NOT_FOUND', 'Group not found');
      group.name = name;
      group.updatedAt = new Date();
      return { ...group };
    },

    async setGroupAvatar(id, avatarUrl) {
      const group = groups.get(id);
      if (!group) throw new AppError('NOT_FOUND', 'Group not found');
      group.avatarUrl = avatarUrl;
      group.updatedAt = new Date();
      return { ...group };
    },

    async disbandGroup(id, disbandedAt) {
      const group = groups.get(id);
      if (!group) throw new AppError('NOT_FOUND', 'Group not found');
      group.disbandedAt = disbandedAt;
      group.updatedAt = disbandedAt;
      return { ...group };
    },

    async wasMember(groupId, userId) {
      return financialMembers.has(`${groupId}:${userId}`);
    },

    async findMembership(groupId, userId) {
      const row = findMembershipRow(groupId, userId);
      return row ? { ...row } : null;
    },

    async listMembers(groupId, page) {
      const rows = [...memberships.values()]
        .filter((m) => m.groupId === groupId)
        .sort((a, b) => a.id.localeCompare(b.id));
      return paginate(rows, page).map((m) => ({ ...m }));
    },

    async listAllMembers(groupId) {
      return [...memberships.values()]
        .filter((m) => m.groupId === groupId)
        .sort((a, b) => a.userId.localeCompare(b.userId))
        .map((m) => ({ userId: m.userId, role: m.role }));
    },

    async removeMember(groupId, userId) {
      const row = findMembershipRow(groupId, userId);
      if (row) memberships.delete(row.id);
    },

    async transferOwnership({ groupId, currentOwnerId, newOwnerId }) {
      return lockGroup(async () => {
        const group = groups.get(groupId);
        if (!group) throw new AppError('NOT_FOUND', 'Group not found');
        const oldOwner = findMembershipRow(groupId, currentOwnerId);
        const newOwner = findMembershipRow(groupId, newOwnerId);
        if (!oldOwner || !newOwner) throw new AppError('NOT_FOUND', 'Membership not found');
        oldOwner.role = 'MEMBER';
        newOwner.role = 'OWNER';
        group.ownerId = newOwnerId;
        group.updatedAt = new Date();
        return { ...group };
      });
    },

    async acceptInviteAtomic({ token, userId, maxSize, now }) {
      return lockGroup(async () => {
        const invite = [...invites.values()].find((i) => i.token === token);
        if (!invite) throw new AppError('NOT_FOUND', 'Invite not found');
        if (invite.revokedAt) throw new AppError('RULE_VIOLATION', 'Invite has been revoked');
        if (invite.expiresAt <= now) throw new AppError('RULE_VIOLATION', 'Invite has expired');
        if (invite.useCount >= invite.maxUses) {
          throw new AppError('RULE_VIOLATION', 'Invite has reached its maximum uses');
        }

        const group = groups.get(invite.groupId);
        if (!group) throw new AppError('NOT_FOUND', 'Group not found');
        if (group.disbandedAt) throw new AppError('RULE_VIOLATION', 'Group has been disbanded');

        if (findMembershipRow(group.id, userId)) {
          throw new AppError('CONFLICT', 'User is already a member of this group');
        }

        // Yield across an event-loop turn to prove concurrent joins are serialized by the lock.
        await new Promise((resolve) => setTimeout(resolve, 15));

        const count = [...memberships.values()].filter((m) => m.groupId === group.id).length;
        if (count >= maxSize) {
          throw new AppError('RULE_VIOLATION', `Group has reached maximum size of ${maxSize}`);
        }

        const membership: MembershipRecord = {
          id: randomUUID(),
          groupId: group.id,
          userId,
          role: 'MEMBER',
          joinedAt: now,
          createdAt: now,
          updatedAt: now,
        };
        memberships.set(membership.id, membership);
        financialMembers.add(`${membership.groupId}:${membership.userId}`);
        invite.useCount += 1;
        invite.updatedAt = now;

        return {
          membership: { ...membership },
          group: { id: group.id, name: group.name },
        };
      });
    },
  };

  const inviteRepo: InviteRepository = {
    async createInvite(input) {
      const now = new Date();
      const row: InviteRecord = {
        id: randomUUID(),
        groupId: input.groupId,
        token: input.token,
        createdBy: input.createdBy,
        email: input.email ?? null,
        phone: input.phone ?? null,
        expiresAt: input.expiresAt,
        maxUses: input.maxUses,
        useCount: 0,
        revokedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      invites.set(row.id, row);
      return { ...row };
    },

    async findInviteByToken(token) {
      const row = [...invites.values()].find((i) => i.token === token);
      return row ? { ...row } : null;
    },
  };

  const receipts = new Map<string, { content: string; notified: number }>();
  const notificationRepo: NotificationRepository = {
    async publishExpense(event) {
      return lockGroup(async () => {
        const content = JSON.stringify([event.groupId, event.actorId, event.body]);
        const prior = receipts.get(event.eventId);
        if (prior) {
          if (prior.content !== content)
            throw new AppError('CONFLICT', 'Event ID reused with different content');
          return { notified: prior.notified };
        }
        if (!groups.has(event.groupId)) throw new AppError('NOT_FOUND', 'Group not found');
        const rows = [...memberships.values()]
          .filter((m) => m.groupId === event.groupId && m.userId !== event.actorId)
          .map((m) => ({
            userId: m.userId,
            groupId: event.groupId,
            title: 'Expense update',
            body: event.body,
          }));
        const notified = await notificationRepo.createMany(rows);
        receipts.set(event.eventId, { content, notified });
        return { notified };
      });
    },
    async createMany(rows) {
      const now = new Date();
      for (const item of rows) {
        const row: NotificationRecord = {
          id: randomUUID(),
          userId: item.userId,
          groupId: item.groupId,
          title: item.title,
          body: item.body,
          readAt: null,
          createdAt: now,
          updatedAt: now,
        };
        notifications.set(row.id, row);
      }
      return rows.length;
    },

    async listForUser(userId, page) {
      const rows = [...notifications.values()]
        .filter((n) => n.userId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
      return paginate(rows, page).map((n) => ({ ...n }));
    },

    async findById(id) {
      const row = notifications.get(id);
      return row ? { ...row } : null;
    },

    async markRead(id, readAt) {
      const row = notifications.get(id);
      if (!row) throw new AppError('NOT_FOUND', 'Notification not found');
      row.readAt = readAt;
      row.updatedAt = readAt;
      return { ...row };
    },
  };

  return {
    groups,
    memberships,
    invites,
    notifications,
    groupRepo,
    inviteRepo,
    notificationRepo,
  };
}

export function createTestCache() {
  const membersMap = new Map<string, Array<{ userId: string; role: string }>>();
  const invalidated: string[] = [];
  return {
    invalidated,
    async getGroupMembers(groupId: string) {
      return membersMap.get(groupId) ?? null;
    },
    async setGroupMembers(groupId: string, members: Array<{ userId: string; role: string }>) {
      membersMap.set(groupId, members);
    },
    async invalidateGroupMembers(groupId: string) {
      membersMap.delete(groupId);
      invalidated.push(groupId);
    },
  };
}

export function createTestMailer() {
  const sent: Array<{ type: 'invite' | 'notification'; to: string; subject: string }> = [];
  return {
    sent,
    async sendInviteEmail(input: { to: string; groupName: string }) {
      sent.push({ type: 'invite', to: input.to, subject: input.groupName });
    },
    async sendNotificationEmail(input: { to: string; title: string }) {
      sent.push({ type: 'notification', to: input.to, subject: input.title });
    },
  };
}
