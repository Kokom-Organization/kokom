import type { AuthenticatedUser } from '@kokom/auth-verify';
import type { RulesClient } from '@kokom/rules';
import { AppError, buildPage, type PaginationInput } from '../adapters/common.ts';
import type { CachedMember, ValkeyStore } from '../cache/valkey.ts';
import type { GroupRepository } from '../repositories/group.repo.ts';
import type { IdentityClient } from '../clients/identity.client.ts';

export type GroupServiceDependencies = {
  groupRepo: GroupRepository;
  cache?: Pick<ValkeyStore, 'getGroupMembers' | 'setGroupMembers' | 'invalidateGroupMembers'>;
  rules: Pick<RulesClient, 'get'>;
  identityClient?: Pick<IdentityClient, 'getUsers'>;
  now?: () => Date;
  directMembers?: (id: string) => Promise<string[]>;
};

export function createGroupService(deps: GroupServiceDependencies) {
  const now = deps.now ?? (() => new Date());

  async function requireGroup(groupId: string) {
    const group = await deps.groupRepo.findGroupById(groupId);
    if (!group) {
      throw new AppError('NOT_FOUND', 'Group not found');
    }
    return group;
  }

  async function requireMember(groupId: string, userId: string) {
    const membership = await deps.groupRepo.findMembership(groupId, userId);
    if (!membership) {
      throw new AppError('FORBIDDEN', 'Group membership required');
    }
    return membership;
  }

  async function loadCachedMembers(groupId: string): Promise<CachedMember[]> {
    const cached = await deps.cache?.getGroupMembers(groupId);
    if (cached) return cached;

    const members = await deps.groupRepo.listAllMembers(groupId);
    await deps.cache?.setGroupMembers(groupId, members);
    return members;
  }

  return {
    async createGroup(user: AuthenticatedUser, name: string, authorization?: string) {
      const trimmed = name.trim();
      if (!trimmed) {
        throw new AppError('VALIDATION_FAILED', 'Group name is required');
      }
      // Validate group size rule bounds before creation (owner is member #1).
      const [minSize, maxSize] = await Promise.all([
        deps.rules.get(user, 'group.minSize', authorization),
        deps.rules.get(user, 'group.maxSize', authorization),
      ]);
      if (maxSize < 1 || minSize > maxSize) {
        throw new AppError(
          'RULE_VIOLATION',
          'Group creation is blocked by group.minSize / group.maxSize rules',
        );
      }
      const group = await deps.groupRepo.createGroupWithOwner({
        name: trimmed,
        ownerId: user.id,
        joinedAt: now(),
      });
      await deps.cache?.invalidateGroupMembers(group.id);
      return group;
    },

    async listMyGroups(user: AuthenticatedUser, page: PaginationInput) {
      const rows = await deps.groupRepo.listGroupsForUser(user.id, page);
      return buildPage(rows, page.limit);
    },

    async getGroup(user: AuthenticatedUser, groupId: string) {
      const group = await requireGroup(groupId);
      await requireMember(groupId, user.id);
      return group;
    },

    async renameGroup(user: AuthenticatedUser, groupId: string, name: string) {
      const group = await requireGroup(groupId);
      if (group.disbandedAt) {
        throw new AppError('RULE_VIOLATION', 'Cannot rename a disbanded group');
      }
      await requireMember(groupId, user.id);
      const trimmed = name.trim();
      if (!trimmed) {
        throw new AppError('VALIDATION_FAILED', 'Group name is required');
      }
      return deps.groupRepo.renameGroup(groupId, trimmed);
    },

    async updateProfile(user: AuthenticatedUser, groupId: string, avatarUrl: string | null) {
      const group = await requireGroup(groupId);
      await requireMember(groupId, user.id);
      if (group.ownerId !== user.id)
        throw new AppError('FORBIDDEN', 'Only the group owner can change the group picture');
      if (group.disbandedAt)
        throw new AppError('RULE_VIOLATION', 'Cannot change a disbanded group');
      return deps.groupRepo.setGroupAvatar(groupId, avatarUrl);
    },

    async listMembers(
      user: AuthenticatedUser,
      groupId: string,
      page: PaginationInput,
      authorization?: string,
    ) {
      await requireGroup(groupId);
      await requireMember(groupId, user.id);
      const rows = await deps.groupRepo.listMembers(groupId, page);
      const result = buildPage(rows, page.limit);
      if (!deps.identityClient || !authorization || !result.items.length) return result;
      const profiles = await deps.identityClient.getUsers(
        result.items.map((member) => member.userId),
        { authorization },
      );
      const names = new Map(profiles.map((profile) => [profile.id, profile.name]));
      const pictures = new Map(profiles.map((profile) => [profile.id, profile.avatarUrl]));
      return {
        ...result,
        items: result.items.map((member) => ({
          ...member,
          name: names.get(member.userId) ?? null,
          avatarUrl: pictures.get(member.userId) || null,
        })),
      };
    },

    async removeMember(user: AuthenticatedUser, groupId: string, targetUserId: string) {
      const group = await requireGroup(groupId);
      if (group.disbandedAt) {
        throw new AppError('RULE_VIOLATION', 'Cannot remove members from a disbanded group');
      }
      const callerMembership = await requireMember(groupId, user.id);
      if (callerMembership.role !== 'OWNER') {
        throw new AppError('FORBIDDEN', 'Only the group owner can remove members');
      }
      if (targetUserId === user.id) {
        throw new AppError(
          'RULE_VIOLATION',
          'Owner cannot remove themselves; transfer ownership first',
        );
      }
      const target = await deps.groupRepo.findMembership(groupId, targetUserId);
      if (!target) {
        throw new AppError('NOT_FOUND', 'Member not found in this group');
      }
      await deps.groupRepo.removeMember(groupId, targetUserId);
      await deps.cache?.invalidateGroupMembers(groupId);
    },

    async leaveGroup(user: AuthenticatedUser, groupId: string) {
      await requireGroup(groupId);
      const membership = await requireMember(groupId, user.id);
      if (membership.role === 'OWNER') {
        throw new AppError(
          'RULE_VIOLATION',
          'Owner cannot leave the group without transferring ownership first',
        );
      }
      await deps.groupRepo.removeMember(groupId, user.id);
      await deps.cache?.invalidateGroupMembers(groupId);
    },

    async transferOwnership(user: AuthenticatedUser, groupId: string, newOwnerId: string) {
      const group = await requireGroup(groupId);
      if (group.disbandedAt) {
        throw new AppError('RULE_VIOLATION', 'Cannot transfer ownership of a disbanded group');
      }
      const callerMembership = await requireMember(groupId, user.id);
      if (callerMembership.role !== 'OWNER') {
        throw new AppError('FORBIDDEN', 'Only the group owner can transfer ownership');
      }
      if (newOwnerId === user.id) {
        throw new AppError('RULE_VIOLATION', 'New owner must be a different member');
      }
      const targetMembership = await deps.groupRepo.findMembership(groupId, newOwnerId);
      if (!targetMembership) {
        throw new AppError('NOT_FOUND', 'Target user is not a member of this group');
      }
      const updated = await deps.groupRepo.transferOwnership({
        groupId,
        currentOwnerId: user.id,
        newOwnerId,
      });
      await deps.cache?.invalidateGroupMembers(groupId);
      return updated;
    },

    async listAllGroups(page: PaginationInput) {
      const rows = await deps.groupRepo.listAllGroups(page);
      return buildPage(rows, page.limit);
    },

    async disbandGroup(groupId: string) {
      const group = await requireGroup(groupId);
      if (group.disbandedAt) {
        return group;
      }
      const updated = await deps.groupRepo.disbandGroup(groupId, now());
      await deps.cache?.invalidateGroupMembers(groupId);
      return updated;
    },

    async getFinancialAccess(groupId: string, userId: string) {
      const group = await requireGroup(groupId);
      // Read the primary database, bypassing the membership cache for financial authorization.
      const current = Boolean(await deps.groupRepo.findMembership(groupId, userId));
      return {
        canRead: current || (await deps.groupRepo.wasMember(groupId, userId)),
        canWrite: current && !group.disbandedAt,
      };
    },

    // --- Shared methods called by gRPC handlers (Section 7) ---

    async isMember(groupId: string, userId: string): Promise<{ isMember: boolean; role: string }> {
      const group = await deps.groupRepo.findGroupById(groupId);
      if (!group && deps.directMembers) {
        const member = (await deps.directMembers(groupId)).includes(userId);
        return { isMember: member, role: member ? 'MEMBER' : '' };
      }
      if (!group || group.disbandedAt) {
        return { isMember: false, role: '' };
      }
      const members = await loadCachedMembers(groupId);
      const match = members.find((member) => member.userId === userId);
      return match ? { isMember: true, role: match.role } : { isMember: false, role: '' };
    },

    async listGroupMembersForRpc(
      groupId: string,
      callerUserId: string,
    ): Promise<{ members: CachedMember[] }> {
      const group = await deps.groupRepo.findGroupById(groupId);
      if (!group) {
        const ids = await deps.directMembers?.(groupId);
        if (ids?.includes(callerUserId))
          return { members: ids.map((userId) => ({ userId, role: 'MEMBER' })) };
        throw new AppError('NOT_FOUND', 'Group not found');
      }
      const members = await loadCachedMembers(groupId);
      const isCallerMember = members.some((member) => member.userId === callerUserId);
      if (!isCallerMember) {
        throw new AppError('FORBIDDEN', 'Group membership required');
      }
      return { members };
    },
  };
}

export type GroupService = ReturnType<typeof createGroupService>;
