import type { PrismaClient } from '#prisma';
import { AppError, type PaginationInput } from '../adapters/common.ts';

export type GroupRecord = {
  avatarUrl?: string | null;
  id: string;
  name: string;
  ownerId: string;
  disbandedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type MembershipRecord = {
  id: string;
  groupId: string;
  userId: string;
  role: string;
  joinedAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

export type AcceptInviteAtomicInput = {
  token: string;
  userId: string;
  maxSize: number;
  now: Date;
};

export type AcceptInviteAtomicResult = {
  membership: MembershipRecord;
  group: { id: string; name: string };
};

export interface GroupRepository {
  createGroupWithOwner(input: {
    name: string;
    ownerId: string;
    joinedAt: Date;
  }): Promise<GroupRecord>;
  listGroupsForUser(userId: string, page: PaginationInput): Promise<GroupRecord[]>;
  listAllGroups(page: PaginationInput): Promise<GroupRecord[]>;
  findGroupById(id: string): Promise<GroupRecord | null>;
  renameGroup(id: string, name: string): Promise<GroupRecord>;
  setGroupAvatar(id: string, avatarUrl: string | null): Promise<GroupRecord>;
  disbandGroup(id: string, disbandedAt: Date): Promise<GroupRecord>;
  wasMember(groupId: string, userId: string): Promise<boolean>;
  findMembership(groupId: string, userId: string): Promise<MembershipRecord | null>;
  listMembers(groupId: string, page: PaginationInput): Promise<MembershipRecord[]>;
  listAllMembers(groupId: string): Promise<Array<{ userId: string; role: string }>>;
  removeMember(groupId: string, userId: string): Promise<void>;
  transferOwnership(input: {
    groupId: string;
    currentOwnerId: string;
    newOwnerId: string;
  }): Promise<GroupRecord>;
  acceptInviteAtomic(input: AcceptInviteAtomicInput): Promise<AcceptInviteAtomicResult>;
}

type LockedInviteRow = {
  id: string;
  group_id: string;
  expires_at: Date;
  max_uses: number;
  use_count: number;
  revoked_at: Date | null;
};

type LockedGroupRow = {
  id: string;
  name: string;
  disbanded_at: Date | null;
};

export function createGroupRepository(prisma: PrismaClient): GroupRepository {
  return {
    async createGroupWithOwner({ name, ownerId, joinedAt }) {
      return prisma.$transaction(async (tx) => {
        const group = await tx.group.create({
          data: {
            name,
            ownerId,
            memberships: {
              create: {
                userId: ownerId,
                role: 'OWNER',
                joinedAt,
              },
            },
          },
        });
        return group;
      });
    },

    async listGroupsForUser(userId, page) {
      return prisma.group.findMany({
        where: {
          memberships: {
            some: { userId },
          },
        },
        orderBy: { id: 'asc' },
        take: page.limit + 1,
        ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
      });
    },

    async listAllGroups(page) {
      return prisma.group.findMany({
        orderBy: { id: 'asc' },
        take: page.limit + 1,
        ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
      });
    },

    async findGroupById(id) {
      return prisma.group.findUnique({ where: { id } });
    },

    async renameGroup(id, name) {
      return prisma.group.update({
        where: { id },
        data: { name },
      });
    },

    async setGroupAvatar(id, avatarUrl) {
      return prisma.group.update({ where: { id }, data: { avatarUrl } });
    },

    async disbandGroup(id, disbandedAt) {
      return prisma.group.update({
        where: { id },
        data: { disbandedAt },
      });
    },

    async wasMember(groupId, userId) {
      return Boolean(
        await prisma.financialMember.findUnique({ where: { groupId_userId: { groupId, userId } } }),
      );
    },

    async findMembership(groupId, userId) {
      return prisma.membership.findUnique({
        where: { groupId_userId: { groupId, userId } },
      });
    },

    async listMembers(groupId, page) {
      return prisma.membership.findMany({
        where: { groupId },
        orderBy: { id: 'asc' },
        take: page.limit + 1,
        ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
      });
    },

    async listAllMembers(groupId) {
      const rows = await prisma.membership.findMany({
        where: { groupId },
        select: { userId: true, role: true },
        orderBy: { userId: 'asc' },
      });
      return rows;
    },

    async removeMember(groupId, userId) {
      await prisma.membership.delete({
        where: { groupId_userId: { groupId, userId } },
      });
    },

    async transferOwnership({ groupId, currentOwnerId, newOwnerId }) {
      return prisma.$transaction(async (tx) => {
        // Lock the group row to serialize ownership changes.
        await tx.$queryRaw`SELECT "id" FROM "groups" WHERE "id" = ${groupId}::uuid FOR UPDATE`;

        // Downgrade the previous owner FIRST so the partial unique OWNER index is never violated.
        await tx.membership.update({
          where: { groupId_userId: { groupId, userId: currentOwnerId } },
          data: { role: 'MEMBER' },
        });
        await tx.membership.update({
          where: { groupId_userId: { groupId, userId: newOwnerId } },
          data: { role: 'OWNER' },
        });
        return tx.group.update({
          where: { id: groupId },
          data: { ownerId: newOwnerId },
        });
      });
    },

    async acceptInviteAtomic({ token, userId, maxSize, now }) {
      return prisma.$transaction(async (tx) => {
        // 1. Lock the invite row so concurrent accepts serialize cleanly.
        const inviteRows = await tx.$queryRaw<LockedInviteRow[]>`
          SELECT "id", "group_id", "expires_at", "max_uses", "use_count", "revoked_at"
          FROM "invites"
          WHERE "token" = ${token}
          FOR UPDATE
        `;
        const invite = inviteRows[0];
        if (!invite) {
          throw new AppError('NOT_FOUND', 'Invite not found');
        }
        if (invite.revoked_at) {
          throw new AppError('RULE_VIOLATION', 'Invite has been revoked');
        }
        if (invite.expires_at <= now) {
          throw new AppError('RULE_VIOLATION', 'Invite has expired');
        }
        if (invite.use_count >= invite.max_uses) {
          throw new AppError('RULE_VIOLATION', 'Invite has reached its maximum uses');
        }

        // 2. Lock the group row so simultaneous joins via DIFFERENT invites also cannot exceed maxSize.
        const groupRows = await tx.$queryRaw<LockedGroupRow[]>`
          SELECT "id", "name", "disbanded_at"
          FROM "groups"
          WHERE "id" = ${invite.group_id}::uuid
          FOR UPDATE
        `;
        const group = groupRows[0];
        if (!group) {
          throw new AppError('NOT_FOUND', 'Group not found');
        }
        if (group.disbanded_at) {
          throw new AppError('RULE_VIOLATION', 'Group has been disbanded');
        }

        // 3. Reject duplicate membership.
        const existing = await tx.membership.findUnique({
          where: { groupId_userId: { groupId: group.id, userId } },
        });
        if (existing) {
          throw new AppError('CONFLICT', 'User is already a member of this group');
        }

        // 4. Count current members inside the locked PostgreSQL transaction (NEVER from Valkey).
        const memberCount = await tx.membership.count({
          where: { groupId: group.id },
        });
        if (memberCount >= maxSize) {
          throw new AppError('RULE_VIOLATION', `Group has reached maximum size of ${maxSize}`);
        }

        // 5. Insert membership and increment invite usage atomically.
        const membership = await tx.membership.create({
          data: {
            groupId: group.id,
            userId,
            role: 'MEMBER',
            joinedAt: now,
          },
        });
        await tx.invite.update({
          where: { id: invite.id },
          data: { useCount: { increment: 1 } },
        });

        return {
          membership,
          group: { id: group.id, name: group.name },
        };
      });
    },
  };
}
