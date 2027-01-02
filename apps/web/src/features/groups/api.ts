import { createSeedState, DUMMY_USERS, makeSvgPhoto, type SeedState } from './dummy-data.ts';
import {
  GroupApiError,
  type ConfirmPhotoInput,
  type CreateInviteInput,
  type DummyUser,
  type ErrorCode,
  type Group,
  type GroupApi,
  type Invite,
  type InvitePreview,
  type Membership,
  type Notification,
  type PageResult,
  type Photo,
  type RequestUploadUrlInput,
} from './types.ts';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `00000000-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`;
}

function makeToken(): string {
  const bytes = new Uint8Array(9);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fail(status: number, code: ErrorCode, message: string): never {
  throw new GroupApiError(status, { code, message, requestId: makeId() });
}

function calculateAgeYears(dateOfBirth: string, now: Date): number {
  const [y, m, d] = dateOfBirth.split('-').map(Number);
  let age = now.getUTCFullYear() - y;
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  if (month < m || (month === m && day < d)) age -= 1;
  return age;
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

export interface FakeGroupApiOptions {
  initialUserId?: string;
  seedState?: SeedState;
  latencyMs?: number;
  now?: () => Date;
}

/**
 * Full stateful in-memory implementation of all 19 group-service endpoints for M2-GRP-01.
 * Swap this for an OpenAPI-generated fetch client in M2-INT-01 without changing any page.
 */
export function createFakeGroupApi(options: FakeGroupApiOptions = {}): GroupApi & {
  setCurrentUser(userId: string): void;
  reset(): void;
} {
  const now = options.now ?? (() => new Date());
  const latencyMs = options.latencyMs ?? 0;
  let state: SeedState = options.seedState ?? createSeedState(now());
  let currentUserId = options.initialUserId ?? DUMMY_USERS[0].id;

  async function wait() {
    if (latencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, latencyMs));
    }
  }

  function currentUser(): DummyUser {
    const found = DUMMY_USERS.find((user) => user.id === currentUserId);
    if (!found) fail(401, 'UNAUTHORIZED', 'Unknown user');
    return found;
  }

  function requireGroup(groupId: string): Group {
    const group = state.groups.find((entry) => entry.id === groupId);
    if (!group) fail(404, 'NOT_FOUND', 'Group not found');
    return group;
  }

  function requireMember(groupId: string, userId: string): Membership {
    const membership = state.memberships.find(
      (entry) => entry.groupId === groupId && entry.userId === userId,
    );
    if (!membership) fail(403, 'FORBIDDEN', 'Group membership required');
    return membership;
  }

  function groupMemberCount(groupId: string): number {
    return state.memberships.filter((entry) => entry.groupId === groupId).length;
  }

  function groupStorageBytes(groupId: string): number {
    return state.photos
      .filter((photo) => photo.groupId === groupId && !photo.deletedAt)
      .reduce((sum, photo) => sum + photo.sizeBytes, 0);
  }

  function pushNotification(userId: string, groupId: string, title: string, body: string) {
    state.notifications.unshift({
      id: makeId(),
      userId,
      groupId,
      title,
      body,
      readAt: null,
      createdAt: now().toISOString(),
    });
  }

  function assertPhotoRules(groupId: string, mimeType: string, sizeBytes: number) {
    if (!state.rules['feature.images']) {
      fail(403, 'FEATURE_DISABLED', 'Feature "feature.images" is disabled');
    }
    if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
      fail(400, 'VALIDATION_FAILED', 'Only JPEG, PNG, and WebP images are allowed');
    }
    if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) {
      fail(400, 'VALIDATION_FAILED', 'File size must be a positive number of bytes');
    }
    if (sizeBytes > state.rules['media.maxImageBytes']) {
      fail(
        422,
        'RULE_VIOLATION',
        `Image exceeds max size of ${(state.rules['media.maxImageBytes'] / 1024 / 1024).toFixed(0)} MB`,
      );
    }
    const used = groupStorageBytes(groupId);
    if (used + sizeBytes > state.rules['media.maxGroupStorageBytes']) {
      fail(422, 'RULE_VIOLATION', 'Uploading this image would exceed group storage limit (1 GB)');
    }
  }

  return {
    setCurrentUser(userId: string) {
      currentUserId = userId;
    },
    reset() {
      state = createSeedState(now());
    },
    getCurrentUser() {
      return currentUser();
    },
    getUsers() {
      return [...DUMMY_USERS];
    },
    getUserName(userId: string) {
      return DUMMY_USERS.find((user) => user.id === userId)?.name ?? 'Group member';
    },
    getRules() {
      return { ...state.rules };
    },
    setFeatureImages(enabled: boolean) {
      state.rules['feature.images'] = enabled;
    },
    getGroupMemberCount: groupMemberCount,
    getGroupStorageBytes: groupStorageBytes,
    listInvitesForGroup(groupId: string) {
      return state.invites
        .filter((invite) => invite.groupId === groupId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async createGroup(name: string) {
      await wait();
      const user = currentUser();
      const trimmed = name.trim();
      if (!trimmed) fail(400, 'VALIDATION_FAILED', 'Group name is required');
      if (trimmed.length > 120) {
        fail(400, 'VALIDATION_FAILED', 'Group name must be 120 characters or fewer');
      }
      if (
        state.rules['group.maxSize'] < 1 ||
        state.rules['group.minSize'] > state.rules['group.maxSize']
      ) {
        fail(422, 'RULE_VIOLATION', 'Group creation is blocked by group size rules');
      }
      const ts = now().toISOString();
      const group: Group = {
        id: makeId(),
        name: trimmed,
        ownerId: user.id,
        disbandedAt: null,
        createdAt: ts,
        updatedAt: ts,
      };
      state.groups.unshift(group);
      state.memberships.push({
        id: makeId(),
        groupId: group.id,
        userId: user.id,
        role: 'OWNER',
        joinedAt: ts,
      });
      return { ...group };
    },

    async listMyGroups(cursor?: string, limit = 20) {
      await wait();
      const user = currentUser();
      const myGroupIds = new Set(
        state.memberships.filter((m) => m.userId === user.id).map((m) => m.groupId),
      );
      const rows = state.groups.filter((g) => myGroupIds.has(g.id));
      return paginate(rows, cursor, limit);
    },

    async getGroup(groupId: string) {
      await wait();
      const user = currentUser();
      const group = requireGroup(groupId);
      requireMember(groupId, user.id);
      return { ...group };
    },

    async renameGroup(groupId: string, name: string) {
      await wait();
      const user = currentUser();
      const group = requireGroup(groupId);
      if (group.disbandedAt) fail(422, 'RULE_VIOLATION', 'Cannot rename a disbanded group');
      requireMember(groupId, user.id);
      const trimmed = name.trim();
      if (!trimmed) fail(400, 'VALIDATION_FAILED', 'Group name is required');
      group.name = trimmed;
      group.updatedAt = now().toISOString();
      return { ...group };
    },

    async updateGroupProfile(groupId, avatarUrl) {
      await wait();
      const user = currentUser();
      const group = requireGroup(groupId);
      requireMember(groupId, user.id);
      if (group.ownerId !== user.id)
        fail(403, 'FORBIDDEN', 'Only the group owner can change the group picture');
      if (group.disbandedAt) fail(422, 'RULE_VIOLATION', 'Cannot change a disbanded group');
      group.avatarUrl = avatarUrl;
      group.updatedAt = now().toISOString();
      return { ...group };
    },

    async listMembers(groupId: string, cursor?: string, limit = 20) {
      await wait();
      const user = currentUser();
      requireGroup(groupId);
      requireMember(groupId, user.id);
      const rows = state.memberships.filter((m) => m.groupId === groupId);
      return paginate(rows, cursor, limit);
    },

    async removeMember(groupId: string, targetUserId: string) {
      await wait();
      const user = currentUser();
      const group = requireGroup(groupId);
      if (group.disbandedAt) {
        fail(422, 'RULE_VIOLATION', 'Cannot remove members from a disbanded group');
      }
      const caller = requireMember(groupId, user.id);
      if (caller.role !== 'OWNER') {
        fail(403, 'FORBIDDEN', 'Only the group owner can remove members');
      }
      if (targetUserId === user.id) {
        fail(422, 'RULE_VIOLATION', 'Owner cannot remove themselves; transfer ownership first');
      }
      const idx = state.memberships.findIndex(
        (m) => m.groupId === groupId && m.userId === targetUserId,
      );
      if (idx < 0) fail(404, 'NOT_FOUND', 'Member not found in this group');
      state.memberships.splice(idx, 1);
      pushNotification(
        targetUserId,
        groupId,
        'Removed from group',
        `You were removed from ${group.name}.`,
      );
    },

    async leaveGroup(groupId: string) {
      await wait();
      const user = currentUser();
      requireGroup(groupId);
      const membership = requireMember(groupId, user.id);
      if (membership.role === 'OWNER') {
        fail(
          422,
          'RULE_VIOLATION',
          'Owner cannot leave the group without transferring ownership first',
        );
      }
      state.memberships = state.memberships.filter(
        (m) => !(m.groupId === groupId && m.userId === user.id),
      );
    },

    async transferOwnership(groupId: string, newOwnerId: string) {
      await wait();
      const user = currentUser();
      const group = requireGroup(groupId);
      if (group.disbandedAt) {
        fail(422, 'RULE_VIOLATION', 'Cannot transfer ownership of a disbanded group');
      }
      const caller = requireMember(groupId, user.id);
      if (caller.role !== 'OWNER') {
        fail(403, 'FORBIDDEN', 'Only the group owner can transfer ownership');
      }
      if (newOwnerId === user.id) {
        fail(422, 'RULE_VIOLATION', 'New owner must be a different member');
      }
      const target = state.memberships.find(
        (m) => m.groupId === groupId && m.userId === newOwnerId,
      );
      if (!target) fail(404, 'NOT_FOUND', 'Target user is not a member of this group');
      caller.role = 'MEMBER';
      target.role = 'OWNER';
      group.ownerId = newOwnerId;
      group.updatedAt = now().toISOString();
      pushNotification(
        newOwnerId,
        groupId,
        'You are now the owner',
        `${user.name} transferred ownership of ${group.name} to you.`,
      );
      return { ...group };
    },

    async createInvite(groupId: string, input: CreateInviteInput) {
      await wait();
      const user = currentUser();
      const group = requireGroup(groupId);
      if (group.disbandedAt)
        fail(422, 'RULE_VIOLATION', 'Cannot invite users to a disbanded group');
      const caller = requireMember(groupId, user.id);
      if (caller.role !== 'OWNER') {
        fail(403, 'FORBIDDEN', 'Only the group owner can create invites');
      }
      const expiresDate = new Date(input.expiresAt);
      if (Number.isNaN(expiresDate.getTime()) || expiresDate <= now()) {
        fail(400, 'VALIDATION_FAILED', 'expiresAt must be a valid future date');
      }
      if (!Number.isInteger(input.maxUses) || input.maxUses < 1) {
        fail(400, 'VALIDATION_FAILED', 'maxUses must be a positive integer');
      }
      const invite: Invite = {
        id: makeId(),
        groupId,
        token: makeToken(),
        createdBy: user.id,
        email: input.email?.trim() || null,
        phone: input.phone?.trim() || null,
        expiresAt: expiresDate.toISOString(),
        maxUses: input.maxUses,
        useCount: 0,
        revokedAt: null,
        createdAt: now().toISOString(),
      };
      state.invites.unshift(invite);
      return { ...invite };
    },

    async previewInvite(token: string): Promise<InvitePreview> {
      await wait();
      const invite = state.invites.find((entry) => entry.token === token.trim());
      if (!invite) fail(404, 'NOT_FOUND', 'Invite not found');
      if (invite.revokedAt) fail(422, 'RULE_VIOLATION', 'Invite has been revoked');
      if (new Date(invite.expiresAt) <= now()) fail(422, 'RULE_VIOLATION', 'Invite has expired');
      if (invite.useCount >= invite.maxUses) {
        fail(422, 'RULE_VIOLATION', 'Invite has reached its maximum uses');
      }
      const group = requireGroup(invite.groupId);
      if (group.disbandedAt) fail(422, 'RULE_VIOLATION', 'Group is no longer active');
      return { ...invite, groupName: group.name, memberCount: groupMemberCount(group.id) };
    },

    async acceptInvite(token: string) {
      await wait();
      const user = currentUser();
      const currentTime = now();
      const invite = state.invites.find((entry) => entry.token === token.trim());
      if (!invite) fail(404, 'NOT_FOUND', 'Invite not found');
      if (invite.revokedAt) fail(422, 'RULE_VIOLATION', 'Invite has been revoked');
      if (new Date(invite.expiresAt) <= currentTime)
        fail(422, 'RULE_VIOLATION', 'Invite has expired');
      if (invite.useCount >= invite.maxUses) {
        fail(422, 'RULE_VIOLATION', 'Invite has reached its maximum uses');
      }
      const group = requireGroup(invite.groupId);
      if (group.disbandedAt) fail(422, 'RULE_VIOLATION', 'Group has been disbanded');

      const age = calculateAgeYears(user.dateOfBirth, currentTime);
      const minAge = state.rules['group.join.minAge'];
      const maxAge = state.rules['group.join.maxAge'];
      if (age < minAge || age > maxAge) {
        fail(
          422,
          'RULE_VIOLATION',
          `Age must be between ${minAge} and ${maxAge} to join this group`,
        );
      }
      const already = state.memberships.find((m) => m.groupId === group.id && m.userId === user.id);
      if (already) fail(409, 'CONFLICT', 'You are already a member of this group');
      const count = groupMemberCount(group.id);
      if (count >= state.rules['group.maxSize']) {
        fail(
          422,
          'RULE_VIOLATION',
          `Group has reached maximum size of ${state.rules['group.maxSize']}`,
        );
      }

      const membership: Membership = {
        id: makeId(),
        groupId: group.id,
        userId: user.id,
        role: 'MEMBER',
        joinedAt: currentTime.toISOString(),
      };
      state.memberships.push(membership);
      invite.useCount += 1;

      for (const member of state.memberships) {
        if (member.groupId === group.id && member.userId !== user.id) {
          pushNotification(
            member.userId,
            group.id,
            'New member joined',
            `${user.name} joined ${group.name}.`,
          );
        }
      }
      return { ...membership };
    },

    async declineInvite(token: string) {
      await wait();
      const invite = state.invites.find((entry) => entry.token === token.trim());
      if (!invite) fail(404, 'NOT_FOUND', 'Invite not found');
    },

    async listNotifications(cursor?: string, limit = 20) {
      await wait();
      const user = currentUser();
      const rows = state.notifications
        .filter((n) => n.userId === user.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return paginate(rows, cursor, limit);
    },

    async markNotificationRead(notificationId: string): Promise<Notification> {
      await wait();
      const user = currentUser();
      const notif = state.notifications.find((n) => n.id === notificationId);
      if (!notif) fail(404, 'NOT_FOUND', 'Notification not found');
      if (notif.userId !== user.id) {
        fail(403, 'FORBIDDEN', 'You can only update your own notifications');
      }
      notif.readAt ??= now().toISOString();
      return { ...notif };
    },

    async requestPhotoUploadUrl(groupId: string, input: RequestUploadUrlInput) {
      await wait();
      const user = currentUser();
      const group = requireGroup(groupId);
      if (group.disbandedAt) fail(422, 'RULE_VIOLATION', 'Cannot upload to a disbanded group');
      requireMember(groupId, user.id);
      assertPhotoRules(groupId, input.mimeType, input.sizeBytes);
      const ext =
        input.mimeType === 'image/png' ? 'png' : input.mimeType === 'image/webp' ? 'webp' : 'jpg';
      const objectKey = `groups/${groupId}/photos/${makeId()}.${ext}`;
      return {
        uploadUrl: `http://localhost:9000/kokom-photos/${objectKey}?X-Mock-Presigned=true`,
        objectKey,
      };
    },

    async confirmPhoto(groupId: string, input: ConfirmPhotoInput) {
      await wait();
      const user = currentUser();
      const group = requireGroup(groupId);
      if (group.disbandedAt) fail(422, 'RULE_VIOLATION', 'Cannot upload to a disbanded group');
      requireMember(groupId, user.id);
      assertPhotoRules(groupId, input.mimeType, input.sizeBytes);
      const photo: Photo = {
        id: makeId(),
        groupId,
        uploaderId: user.id,
        objectKey: input.objectKey,
        thumbnailKey: input.objectKey.replace('/photos/', '/thumbs/'),
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        deletedAt: null,
        createdAt: now().toISOString(),
        previewUrl: input.previewUrl ?? makeSvgPhoto('Uploaded Photo', '#2563eb', '#06b6d4'),
      };
      state.photos.unshift(photo);
      for (const member of state.memberships) {
        if (member.groupId === group.id && member.userId !== user.id) {
          pushNotification(
            member.userId,
            group.id,
            'Photo uploaded',
            `${user.name} uploaded a new photo to ${group.name}.`,
          );
        }
      }
      return { ...photo };
    },

    async listPhotos(groupId: string, cursor?: string, limit = 20) {
      await wait();
      const user = currentUser();
      requireGroup(groupId);
      requireMember(groupId, user.id);
      const rows = state.photos
        .filter((photo) => photo.groupId === groupId && !photo.deletedAt)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return paginate(rows, cursor, limit);
    },

    async getPhotoDownloadUrl(photoId: string) {
      await wait();
      const user = currentUser();
      const photo = state.photos.find((entry) => entry.id === photoId && !entry.deletedAt);
      if (!photo) fail(404, 'NOT_FOUND', 'Photo not found');
      requireMember(photo.groupId, user.id);
      return {
        downloadUrl:
          photo.previewUrl ?? `http://localhost:9000/kokom-photos/${photo.objectKey}?download=1`,
      };
    },

    async deletePhoto(photoId: string) {
      await wait();
      const user = currentUser();
      const photo = state.photos.find((entry) => entry.id === photoId && !entry.deletedAt);
      if (!photo) fail(404, 'NOT_FOUND', 'Photo not found');
      const membership = requireMember(photo.groupId, user.id);
      if (photo.uploaderId !== user.id && membership.role !== 'OWNER') {
        fail(403, 'FORBIDDEN', 'Only the uploader or group owner can delete this photo');
      }
      photo.deletedAt = now().toISOString();
    },

    async listAdminGroups(cursor?: string, limit = 20) {
      await wait();
      const user = currentUser();
      if (user.role !== 'ADMIN') fail(403, 'FORBIDDEN', 'Requires ADMIN role');
      return paginate(state.groups, cursor, limit);
    },

    async disbandGroup(groupId: string) {
      await wait();
      const user = currentUser();
      if (user.role !== 'ADMIN') fail(403, 'FORBIDDEN', 'Requires ADMIN role');
      const group = requireGroup(groupId);
      if (!group.disbandedAt) {
        group.disbandedAt = now().toISOString();
        group.updatedAt = group.disbandedAt;
      }
      return { ...group };
    },
  };
}
