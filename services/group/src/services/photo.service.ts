import type { AuthenticatedUser } from '@kokom/auth-verify';
import type { RulesClient } from '@kokom/rules';
import { randomUUID } from 'node:crypto';
import { AppError, buildPage, type PaginationInput } from '../adapters/common.ts';
import type { PhotoStorage } from '../clients/storage.ts';
import type { GroupRepository } from '../repositories/group.repo.ts';
import type { PhotoRepository } from '../repositories/photo.repo.ts';
import type { PhotoThumbnailDispatcher } from '../workers/photo-thumbnail.worker.ts';
import { ALLOWED_PHOTO_MIME_TYPES } from './image-processor.ts';

function extensionForMime(mimeType: string): string {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'jpg';
}

export type PhotoServiceDependencies = {
  groupRepo: GroupRepository;
  photoRepo: PhotoRepository;
  storage: Pick<
    PhotoStorage,
    'createPresignedUploadUrl' | 'createPresignedDownloadUrl' | 'headObject' | 'deleteObject'
  >;
  thumbnails: Pick<PhotoThumbnailDispatcher, 'enqueue'>;
  rules: Pick<RulesClient, 'get'>;
  now?: () => Date;
};

export function createPhotoService(deps: PhotoServiceDependencies) {
  const now = deps.now ?? (() => new Date());

  async function requireActiveGroup(groupId: string) {
    const group = await deps.groupRepo.findGroupById(groupId);
    if (!group) {
      throw new AppError('NOT_FOUND', 'Group not found');
    }
    if (group.disbandedAt) {
      throw new AppError('RULE_VIOLATION', 'Group has been disbanded');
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

  async function checkImageRules(
    user: AuthenticatedUser,
    authorization: string | undefined,
    mimeType: string,
    sizeBytes: number,
  ) {
    if (!ALLOWED_PHOTO_MIME_TYPES.has(mimeType)) {
      throw new AppError('VALIDATION_FAILED', 'Only JPEG, PNG, and WebP images are allowed');
    }
    if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) {
      throw new AppError('VALIDATION_FAILED', 'sizeBytes must be a positive integer');
    }

    const [imagesEnabled, maxImageBytes, maxGroupStorageBytes] = await Promise.all([
      deps.rules.get(user, 'feature.images', authorization),
      deps.rules.get(user, 'media.maxImageBytes', authorization),
      deps.rules.get(user, 'media.maxGroupStorageBytes', authorization),
    ]);

    if (!imagesEnabled) {
      throw new AppError('FEATURE_DISABLED', 'Feature "feature.images" is disabled');
    }
    if (sizeBytes > maxImageBytes) {
      throw new AppError(
        'RULE_VIOLATION',
        `Image exceeds maximum allowed size of ${maxImageBytes} bytes`,
      );
    }
    return { maxImageBytes, maxGroupStorageBytes };
  }

  return {
    async requestUploadUrl(
      user: AuthenticatedUser,
      groupId: string,
      input: { mimeType: string; sizeBytes: number },
      authorization?: string,
    ) {
      await requireActiveGroup(groupId);
      await requireMember(groupId, user.id);

      const { maxGroupStorageBytes } = await checkImageRules(
        user,
        authorization,
        input.mimeType,
        input.sizeBytes,
      );

      const usedBytes = await deps.photoRepo.sumActiveBytes(groupId);
      if (usedBytes + input.sizeBytes > maxGroupStorageBytes) {
        throw new AppError(
          'RULE_VIOLATION',
          `Group storage limit of ${maxGroupStorageBytes} bytes exceeded`,
        );
      }

      const objectKey = `groups/${groupId}/photos/${randomUUID()}.${extensionForMime(input.mimeType)}`;
      const uploadUrl = await deps.storage.createPresignedUploadUrl({
        objectKey,
        mimeType: input.mimeType,
      });
      return { uploadUrl, objectKey };
    },

    async confirmPhoto(
      user: AuthenticatedUser,
      groupId: string,
      input: { objectKey: string; mimeType: string; sizeBytes: number },
      authorization?: string,
    ) {
      await requireActiveGroup(groupId);
      await requireMember(groupId, user.id);

      // Prevent cross-group or path-traversal objectKey hijacking.
      const expectedPrefix = `groups/${groupId}/photos/`;
      if (
        !input.objectKey.startsWith(expectedPrefix) ||
        input.objectKey.includes('..') ||
        input.objectKey.slice(expectedPrefix.length).includes('/')
      ) {
        throw new AppError('VALIDATION_FAILED', 'Invalid objectKey for this group');
      }

      const { maxImageBytes, maxGroupStorageBytes } = await checkImageRules(
        user,
        authorization,
        input.mimeType,
        input.sizeBytes,
      );

      // Verify the file actually exists in S3 storage (Floci locally / AWS S3 in prod).
      const head = await deps.storage.headObject(input.objectKey);
      if (!head.exists) {
        throw new AppError('NOT_FOUND', 'Uploaded photo object was not found in storage');
      }
      if (head.sizeBytes <= 0 || head.sizeBytes > maxImageBytes) {
        await deps.storage.deleteObject(input.objectKey);
        throw new AppError(
          'RULE_VIOLATION',
          `Uploaded object size exceeds maximum allowed size of ${maxImageBytes} bytes`,
        );
      }

      const photo = await deps.photoRepo.createPhotoAtomic({
        groupId,
        uploaderId: user.id,
        objectKey: input.objectKey,
        mimeType: input.mimeType,
        sizeBytes: head.sizeBytes,
        maxGroupStorageBytes,
      });

      // Enqueue BullMQ job: validate magic bytes, strip EXIF metadata, create WebP thumbnail.
      await deps.thumbnails.enqueue({
        photoId: photo.id,
        groupId,
        objectKey: photo.objectKey,
        mimeType: photo.mimeType,
      });

      return photo;
    },

    async listPhotos(user: AuthenticatedUser, groupId: string, page: PaginationInput) {
      const group = await deps.groupRepo.findGroupById(groupId);
      if (!group) {
        throw new AppError('NOT_FOUND', 'Group not found');
      }
      await requireMember(groupId, user.id);
      const rows = await deps.photoRepo.listForGroup(groupId, page);
      return buildPage(rows, page.limit);
    },

    async getDownloadUrl(user: AuthenticatedUser, photoId: string, thumbnail = false) {
      const photo = await deps.photoRepo.findById(photoId);
      if (!photo || photo.deletedAt) {
        throw new AppError('NOT_FOUND', 'Photo not found');
      }
      await requireMember(photo.groupId, user.id);
      const key = thumbnail && photo.thumbnailKey ? photo.thumbnailKey : photo.objectKey;
      const downloadUrl = await deps.storage.createPresignedDownloadUrl({ objectKey: key });
      return { downloadUrl };
    },

    async deletePhoto(user: AuthenticatedUser, photoId: string) {
      const photo = await deps.photoRepo.findById(photoId);
      if (!photo || photo.deletedAt) {
        throw new AppError('NOT_FOUND', 'Photo not found');
      }
      const membership = await requireMember(photo.groupId, user.id);
      if (photo.uploaderId !== user.id && membership.role !== 'OWNER') {
        throw new AppError('FORBIDDEN', 'Only the uploader or group owner can delete this photo');
      }
      await deps.photoRepo.softDelete(photoId, now());
      await deps.storage.deleteObject(photo.objectKey);
      if (photo.thumbnailKey) {
        await deps.storage.deleteObject(photo.thumbnailKey);
      }
    },
  };
}

export type PhotoService = ReturnType<typeof createPhotoService>;
