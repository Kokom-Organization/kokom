import { INITIAL_RULES } from './dummy-data.ts';
import {
  buildPagingQuery,
  decodeJwtUser,
  requestJson,
  type HttpClientOptions,
} from './http-client.ts';
import type {
  ConfirmPhotoInput,
  CreateInviteInput,
  DummyUser,
  Group,
  GroupApi,
  GroupRules,
  Invite,
  InvitePreview,
  Membership,
  Notification,
  PageResult,
  Photo,
  RequestUploadUrlInput,
} from './types.ts';

export type HttpGroupApiOptions = HttpClientOptions & {
  getCurrentUserOverride?: () => DummyUser;
  getCurrentUserName?: () => string | null;
};

// The Docker web server forwards local emulator objects through the app origin.
// This also lets phones use photos without connecting to their own localhost.
export function photoStorageUrl(url: string, localProxy = Boolean(import.meta.env?.PROD)): string {
  const parsed = new URL(url);
  if (
    localProxy &&
    parsed.origin === 'http://s3.localhost.floci.io:4566' &&
    parsed.pathname.startsWith('/kokom-photos/')
  ) {
    return `/_storage${parsed.pathname}${parsed.search}`;
  }
  return url;
}

/**
 * Real gateway HTTP client implementing all 19 group-service routes from openapi-group.yaml.
 * Drop-in replacement for createFakeGroupApi() in M2-INT-01 / production builds.
 */
export function createHttpGroupApi(options: HttpGroupApiOptions): GroupApi {
  let cachedRules: GroupRules = { ...INITIAL_RULES };
  const memberCounts = new Map<string, number>();
  const storageBytes = new Map<string, number>();
  const createdInvites = new Map<string, Invite[]>();
  const knownUsers = new Map<string, string>();

  function currentUser(): DummyUser {
    if (options.getCurrentUserOverride) {
      return options.getCurrentUserOverride();
    }
    const decoded = decodeJwtUser(options.getAccessToken());
    if (decoded) {
      return {
        id: decoded.id,
        name: options.getCurrentUserName?.() || knownUsers.get(decoded.id) || 'Your profile',
        email: '',
        dateOfBirth: '',
        role: decoded.role,
        region: decoded.region,
        organization: decoded.organization,
      };
    }
    return {
      id: 'anonymous',
      name: 'Signed out',
      email: '',
      dateOfBirth: '',
      role: 'USER',
      region: 'GLOBAL',
      organization: '',
    };
  }

  return {
    getCurrentUser: currentUser,
    getUsers() {
      return [currentUser()];
    },
    getUserName(userId: string) {
      const self = currentUser();
      if (userId === self.id) {
        const name = options.getCurrentUserName?.();
        if (name) return name;
      }
      return (
        knownUsers.get(userId) ??
        (userId === self.id && options.getCurrentUserOverride ? self.name : 'Group member')
      );
    },
    getRules() {
      return { ...cachedRules };
    },
    setFeatureImages(enabled: boolean) {
      cachedRules = { ...cachedRules, 'feature.images': enabled };
    },
    getGroupMemberCount(groupId: string) {
      return memberCounts.get(groupId) ?? 0;
    },
    getGroupStorageBytes(groupId: string) {
      return storageBytes.get(groupId) ?? 0;
    },
    listInvitesForGroup(groupId: string) {
      return createdInvites.get(groupId) ?? [];
    },

    createGroup(name: string) {
      return requestJson<Group>(options, 'POST', '/api/groups', { name });
    },

    listMyGroups(cursor?: string, limit = 20) {
      return requestJson<PageResult<Group>>(
        options,
        'GET',
        `/api/groups${buildPagingQuery({ limit, cursor })}`,
      );
    },

    getGroup(groupId: string) {
      return requestJson<Group>(options, 'GET', `/api/groups/${encodeURIComponent(groupId)}`);
    },

    renameGroup(groupId: string, name: string) {
      return requestJson<Group>(options, 'PATCH', `/api/groups/${encodeURIComponent(groupId)}`, {
        name,
      });
    },

    updateGroupProfile(groupId, avatarUrl) {
      return requestJson<Group>(
        options,
        'PATCH',
        `/api/groups/${encodeURIComponent(groupId)}/profile`,
        { avatarUrl },
      );
    },

    async listMembers(groupId: string, cursor?: string, limit = 20) {
      const page = await requestJson<PageResult<Membership>>(
        options,
        'GET',
        `/api/groups/${encodeURIComponent(groupId)}/members${buildPagingQuery({ limit, cursor })}`,
      );
      if (!cursor) {
        memberCounts.set(groupId, page.items.length);
      }
      for (const member of page.items)
        if (member.name?.trim()) knownUsers.set(member.userId, member.name.trim());
      return page;
    },

    removeMember(groupId: string, userId: string) {
      return requestJson<void>(
        options,
        'DELETE',
        `/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
      );
    },

    leaveGroup(groupId: string) {
      return requestJson<void>(options, 'POST', `/api/groups/${encodeURIComponent(groupId)}/leave`);
    },

    transferOwnership(groupId: string, newOwnerId: string) {
      return requestJson<Group>(
        options,
        'POST',
        `/api/groups/${encodeURIComponent(groupId)}/transfer-ownership`,
        { newOwnerId },
      );
    },

    async createInvite(groupId: string, input: CreateInviteInput) {
      const invite = await requestJson<Invite>(
        options,
        'POST',
        `/api/groups/${encodeURIComponent(groupId)}/invites`,
        input,
      );
      const existing = createdInvites.get(groupId) ?? [];
      createdInvites.set(groupId, [invite, ...existing]);
      return invite;
    },

    async previewInvite(token: string): Promise<InvitePreview> {
      const invite = await requestJson<Invite>(
        options,
        'GET',
        `/api/invites/${encodeURIComponent(token)}`,
      );
      return {
        ...invite,
        groupName: `Group ${invite.groupId.slice(0, 8)}`,
        memberCount: memberCounts.get(invite.groupId) ?? 0,
      };
    },

    acceptInvite(token: string) {
      return requestJson<Membership>(
        options,
        'POST',
        `/api/invites/${encodeURIComponent(token)}/accept`,
      );
    },

    declineInvite(token: string) {
      return requestJson<void>(
        options,
        'POST',
        `/api/invites/${encodeURIComponent(token)}/decline`,
      );
    },

    listNotifications(cursor?: string, limit = 20) {
      return requestJson<PageResult<Notification>>(
        options,
        'GET',
        `/api/notifications${buildPagingQuery({ limit, cursor })}`,
      );
    },

    markNotificationRead(notificationId: string) {
      return requestJson<Notification>(
        options,
        'POST',
        `/api/notifications/${encodeURIComponent(notificationId)}/read`,
      );
    },

    async requestPhotoUploadUrl(groupId: string, input: RequestUploadUrlInput) {
      const result = await requestJson<{ uploadUrl: string; objectKey: string }>(
        options,
        'POST',
        `/api/groups/${encodeURIComponent(groupId)}/photos/upload-url`,
        { mimeType: input.mimeType, sizeBytes: input.sizeBytes },
      );
      return { ...result, uploadUrl: photoStorageUrl(result.uploadUrl) };
    },

    confirmPhoto(groupId: string, input: ConfirmPhotoInput) {
      return requestJson<Photo>(
        options,
        'POST',
        `/api/groups/${encodeURIComponent(groupId)}/photos`,
        {
          objectKey: input.objectKey,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
        },
      );
    },

    async listPhotos(groupId: string, cursor?: string, limit = 20) {
      const page = await requestJson<PageResult<Photo>>(
        options,
        'GET',
        `/api/groups/${encodeURIComponent(groupId)}/photos${buildPagingQuery({ limit, cursor })}`,
      );
      if (!cursor) {
        storageBytes.set(
          groupId,
          page.items.reduce((sum, photo) => sum + photo.sizeBytes, 0),
        );
      }
      return page;
    },

    async getPhotoDownloadUrl(photoId: string) {
      const result = await requestJson<{ downloadUrl: string }>(
        options,
        'GET',
        `/api/photos/${encodeURIComponent(photoId)}/download-url`,
      );
      return { ...result, downloadUrl: photoStorageUrl(result.downloadUrl) };
    },

    deletePhoto(photoId: string) {
      return requestJson<void>(options, 'DELETE', `/api/photos/${encodeURIComponent(photoId)}`);
    },

    listAdminGroups(cursor?: string, limit = 20) {
      return requestJson<PageResult<Group>>(
        options,
        'GET',
        `/api/admin/groups${buildPagingQuery({ limit, cursor })}`,
      );
    },

    disbandGroup(groupId: string) {
      return requestJson<Group>(
        options,
        'POST',
        `/api/admin/groups/${encodeURIComponent(groupId)}/disband`,
      );
    },
  };
}

/**
 * Uploads a File/Blob directly to MinIO using the short-lived presigned PUT URL.
 */
export async function uploadPhotoToPresignedUrl(
  uploadUrl: string,
  file: Blob,
  mimeType: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await fetchImpl(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body: file,
  });
  if (!response.ok) {
    throw new Error(`Photo upload failed (${response.status}). Please try again.`);
  }
}
