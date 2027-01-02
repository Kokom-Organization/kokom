// Exact camelCase DTOs matching services/group/contracts/openapi-group.yaml (Kokom v0.3 section 8).

export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RULE_VIOLATION'
  | 'FEATURE_DISABLED'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export interface ApiErrorPayload {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
  requestId: string;
}

export class GroupApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly requestId: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message);
    this.name = 'GroupApiError';
    this.status = status;
    this.code = payload.code;
    this.requestId = payload.requestId;
    this.details = payload.details;
  }
}

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
}

export type Role = 'USER' | 'ADMIN';
export type GroupRole = 'OWNER' | 'MEMBER';

export interface DummyUser {
  id: string;
  name: string;
  email: string;
  dateOfBirth: string;
  role: Role;
  region: string;
  organization: string;
}

export interface Group {
  avatarUrl?: string | null;
  id: string;
  name: string;
  ownerId: string;
  disbandedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Membership {
  avatarUrl?: string | null;
  name?: string | null;
  id: string;
  groupId: string;
  userId: string;
  role: GroupRole;
  joinedAt: string;
}

export interface Invite {
  id: string;
  groupId: string;
  token: string;
  createdBy: string;
  email: string | null;
  phone: string | null;
  expiresAt: string;
  maxUses: number;
  useCount: number;
  revokedAt: string | null;
  createdAt: string;
}

export interface InvitePreview extends Invite {
  groupName: string;
  memberCount: number;
}

export interface Notification {
  id: string;
  userId: string;
  groupId: string | null;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export interface Photo {
  id: string;
  groupId: string;
  uploaderId: string;
  objectKey: string;
  thumbnailKey: string | null;
  mimeType: string;
  sizeBytes: number;
  deletedAt: string | null;
  createdAt: string;
  // Preview-only display fields when using dummy data / presigned URLs.
  previewUrl?: string;
}

export interface GroupRules {
  'group.join.minAge': number;
  'group.join.maxAge': number;
  'group.minSize': number;
  'group.maxSize': number;
  'feature.images': boolean;
  'media.maxImageBytes': number;
  'media.maxGroupStorageBytes': number;
}

export interface CreateInviteInput {
  email?: string;
  phone?: string;
  expiresAt: string;
  maxUses: number;
}

export interface RequestUploadUrlInput {
  mimeType: string;
  sizeBytes: number;
  previewUrl?: string;
}

export interface ConfirmPhotoInput {
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  previewUrl?: string;
}

export interface GroupApi {
  getCurrentUser(): DummyUser;
  getUsers(): DummyUser[];
  getUserName(userId: string): string;
  getRules(): GroupRules;
  setFeatureImages(enabled: boolean): void;
  getGroupMemberCount(groupId: string): number;
  getGroupStorageBytes(groupId: string): number;
  listInvitesForGroup(groupId: string): Invite[];

  // HTTP routes matching services/group/contracts/openapi-group.yaml (19/19)
  createGroup(name: string): Promise<Group>;
  listMyGroups(cursor?: string, limit?: number): Promise<PageResult<Group>>;
  getGroup(groupId: string): Promise<Group>;
  renameGroup(groupId: string, name: string): Promise<Group>;
  updateGroupProfile(groupId: string, avatarUrl: string | null): Promise<Group>;
  listMembers(groupId: string, cursor?: string, limit?: number): Promise<PageResult<Membership>>;
  removeMember(groupId: string, userId: string): Promise<void>;
  leaveGroup(groupId: string): Promise<void>;
  transferOwnership(groupId: string, newOwnerId: string): Promise<Group>;
  createInvite(groupId: string, input: CreateInviteInput): Promise<Invite>;
  previewInvite(token: string): Promise<InvitePreview>;
  acceptInvite(token: string): Promise<Membership>;
  declineInvite(token: string): Promise<void>;
  listNotifications(cursor?: string, limit?: number): Promise<PageResult<Notification>>;
  markNotificationRead(notificationId: string): Promise<Notification>;
  requestPhotoUploadUrl(
    groupId: string,
    input: RequestUploadUrlInput,
  ): Promise<{ uploadUrl: string; objectKey: string }>;
  confirmPhoto(groupId: string, input: ConfirmPhotoInput): Promise<Photo>;
  listPhotos(groupId: string, cursor?: string, limit?: number): Promise<PageResult<Photo>>;
  getPhotoDownloadUrl(photoId: string): Promise<{ downloadUrl: string }>;
  deletePhoto(photoId: string): Promise<void>;
  listAdminGroups(cursor?: string, limit?: number): Promise<PageResult<Group>>;
  disbandGroup(groupId: string): Promise<Group>;
}
