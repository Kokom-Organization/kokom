import type { PrismaClient } from '@prisma/client';
import { AppError, type PaginationInput } from '../adapters/common.ts';

export type PhotoRecord = {
  id: string;
  groupId: string;
  uploaderId: string;
  objectKey: string;
  thumbnailKey: string | null;
  mimeType: string;
  sizeBytes: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export interface PhotoRepository {
  sumActiveBytes(groupId: string): Promise<number>;
  createPhotoAtomic(input: {
    groupId: string;
    uploaderId: string;
    objectKey: string;
    mimeType: string;
    sizeBytes: number;
    maxGroupStorageBytes: number;
  }): Promise<PhotoRecord>;
  listForGroup(groupId: string, page: PaginationInput): Promise<PhotoRecord[]>;
  findById(id: string): Promise<PhotoRecord | null>;
  setProcessedMetadata(
    id: string,
    input: { thumbnailKey: string; mimeType: string; sizeBytes: number },
  ): Promise<PhotoRecord>;
  softDelete(id: string, deletedAt: Date): Promise<PhotoRecord>;
}

function toPhotoRecord(row: {
  id: string;
  groupId: string;
  uploaderId: string;
  objectKey: string;
  thumbnailKey: string | null;
  mimeType: string;
  sizeBytes: bigint;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): PhotoRecord {
  return {
    id: row.id,
    groupId: row.groupId,
    uploaderId: row.uploaderId,
    objectKey: row.objectKey,
    thumbnailKey: row.thumbnailKey,
    mimeType: row.mimeType,
    sizeBytes: Number(row.sizeBytes),
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createPhotoRepository(prisma: PrismaClient): PhotoRepository {
  return {
    async sumActiveBytes(groupId) {
      const agg = await prisma.photo.aggregate({
        where: { groupId, deletedAt: null },
        _sum: { sizeBytes: true },
      });
      return Number(agg._sum.sizeBytes ?? 0n);
    },

    async createPhotoAtomic(input) {
      return prisma.$transaction(async (tx) => {
        // Lock the group row so concurrent uploads cannot exceed media.maxGroupStorageBytes.
        const locked = await tx.$queryRaw<Array<{ id: string; disbanded_at: Date | null }>>`
          SELECT "id", "disbanded_at"
          FROM "groups"
          WHERE "id" = ${input.groupId}::uuid
          FOR UPDATE
        `;
        const group = locked[0];
        if (!group) {
          throw new AppError('NOT_FOUND', 'Group not found');
        }
        if (group.disbanded_at) {
          throw new AppError('RULE_VIOLATION', 'Cannot upload photos to a disbanded group');
        }

        const existingKey = await tx.photo.findUnique({
          where: { objectKey: input.objectKey },
        });
        if (existingKey) {
          throw new AppError('CONFLICT', 'This photo object key has already been confirmed');
        }

        const agg = await tx.photo.aggregate({
          where: { groupId: input.groupId, deletedAt: null },
          _sum: { sizeBytes: true },
        });
        const usedBytes = Number(agg._sum.sizeBytes ?? 0n);
        if (usedBytes + input.sizeBytes > input.maxGroupStorageBytes) {
          throw new AppError(
            'RULE_VIOLATION',
            `Group storage limit of ${input.maxGroupStorageBytes} bytes exceeded`,
          );
        }

        const created = await tx.photo.create({
          data: {
            groupId: input.groupId,
            uploaderId: input.uploaderId,
            objectKey: input.objectKey,
            mimeType: input.mimeType,
            sizeBytes: BigInt(input.sizeBytes),
          },
        });
        return toPhotoRecord(created);
      });
    },

    async listForGroup(groupId, page) {
      const rows = await prisma.photo.findMany({
        where: { groupId, deletedAt: null },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: page.limit + 1,
        ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
      });
      return rows.map(toPhotoRecord);
    },

    async findById(id) {
      const row = await prisma.photo.findUnique({ where: { id } });
      return row ? toPhotoRecord(row) : null;
    },

    async setProcessedMetadata(id, input) {
      const updated = await prisma.photo.update({
        where: { id },
        data: {
          thumbnailKey: input.thumbnailKey,
          mimeType: input.mimeType,
          sizeBytes: BigInt(input.sizeBytes),
        },
      });
      return toPhotoRecord(updated);
    },

    async softDelete(id, deletedAt) {
      const updated = await prisma.photo.update({
        where: { id },
        data: { deletedAt },
      });
      return toPhotoRecord(updated);
    },
  };
}
