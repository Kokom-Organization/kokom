import { Queue, Worker, type Job } from 'bullmq';
import { posix as pathPosix } from 'node:path';
import { AppError, type Logger } from '../adapters/common.ts';
import type { PhotoStorage } from '../clients/storage.ts';
import type { PhotoRepository } from '../repositories/photo.repo.ts';
import { processPhotoBuffer } from '../services/image-processor.ts';

export const PHOTO_THUMBNAIL_QUEUE_NAME = 'photo-thumbnails';

export type PhotoThumbnailJob = {
  photoId: string;
  groupId: string;
  objectKey: string;
  mimeType: string;
};

export type PhotoThumbnailDispatcher = {
  enqueue(job: PhotoThumbnailJob): Promise<void>;
  close(): Promise<void>;
};

export function deriveThumbnailKey(objectKey: string): string {
  const dir = pathPosix.dirname(objectKey).replace(/\/photos$/, '/thumbs');
  const base = pathPosix.basename(objectKey, pathPosix.extname(objectKey));
  return `${dir}/${base}.webp`;
}

function parseRedisConnection(valkeyUrl: string) {
  const parsed = new URL(valkeyUrl);
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 6379,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    db: parsed.pathname && parsed.pathname !== '/' ? Number(parsed.pathname.slice(1)) : 0,
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
    // BullMQ requires maxRetriesPerRequest: null on worker connections.
    maxRetriesPerRequest: null,
  };
}

export async function processPhotoThumbnailJob(
  data: PhotoThumbnailJob,
  deps: { storage: PhotoStorage; photoRepo: PhotoRepository; logger: Logger },
): Promise<{ thumbnailKey: string; sizeBytes: number } | null> {
  let raw: Buffer;
  try {
    raw = await deps.storage.getObjectBuffer(data.objectKey);
  } catch {
    deps.logger.warn(
      { event: 'photo_object_missing', photoId: data.photoId },
      'Uploaded photo missing in storage; skipping thumbnail job',
    );
    return null;
  }

  let processed;
  try {
    processed = await processPhotoBuffer(raw);
  } catch (error) {
    // Reject spoofed/corrupt uploads: remove bad object and soft-delete DB row.
    await deps.storage.deleteObject(data.objectKey);
    await deps.photoRepo.softDelete(data.photoId, new Date());
    deps.logger.warn(
      {
        event: 'photo_rejected_invalid_content',
        photoId: data.photoId,
        reason: error instanceof AppError ? error.message : 'Invalid image content',
      },
      'Rejected invalid uploaded photo',
    );
    return null;
  }

  const thumbnailKey = deriveThumbnailKey(data.objectKey);

  // Overwrite original with EXIF-stripped bytes and upload WebP thumbnail.
  await deps.storage.putObjectBuffer({
    objectKey: data.objectKey,
    body: processed.cleanedBuffer,
    contentType: processed.detectedMimeType,
  });
  await deps.storage.putObjectBuffer({
    objectKey: thumbnailKey,
    body: processed.thumbnailBuffer,
    contentType: 'image/webp',
  });

  await deps.photoRepo.setProcessedMetadata(data.photoId, {
    thumbnailKey,
    mimeType: processed.detectedMimeType,
    sizeBytes: processed.sizeBytes,
  });

  return { thumbnailKey, sizeBytes: processed.sizeBytes };
}

export function createPhotoThumbnailSystem(options: {
  valkeyUrl: string;
  storage: PhotoStorage;
  photoRepo: PhotoRepository;
  logger: Logger;
}): PhotoThumbnailDispatcher {
  const connection = parseRedisConnection(options.valkeyUrl);

  const queue = new Queue<PhotoThumbnailJob>(PHOTO_THUMBNAIL_QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 100,
      removeOnFail: 200,
    },
  });
  queue.on('error', () => {
    options.logger.warn({ event: 'bullmq_queue_error' }, 'Photo thumbnail queue error');
  });

  const worker = new Worker<PhotoThumbnailJob>(
    PHOTO_THUMBNAIL_QUEUE_NAME,
    async (job: Job<PhotoThumbnailJob>) => {
      await processPhotoThumbnailJob(job.data, {
        storage: options.storage,
        photoRepo: options.photoRepo,
        logger: options.logger,
      });
    },
    {
      connection,
      concurrency: 2,
    },
  );
  worker.on('error', () => {
    options.logger.warn({ event: 'bullmq_worker_error' }, 'Photo thumbnail worker error');
  });
  worker.on('failed', (job) => {
    options.logger.warn(
      { event: 'photo_thumbnail_failed', photoId: job?.data?.photoId },
      'Photo thumbnail job failed',
    );
  });

  return {
    async enqueue(job) {
      try {
        await queue.add('generate-thumbnail', job, { jobId: `photo-${job.photoId}` });
      } catch {
        options.logger.warn(
          { event: 'photo_thumbnail_enqueue_failed', photoId: job.photoId },
          'Failed to enqueue thumbnail job',
        );
      }
    },

    async close() {
      await Promise.allSettled([worker.close(), queue.close()]);
    },
  };
}
