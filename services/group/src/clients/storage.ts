import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { AppError } from '../adapters/common.ts';

export type ObjectHead = {
  exists: boolean;
  sizeBytes: number;
  contentType?: string;
};

export type PhotoStorage = {
  readonly configured: boolean;
  readonly bucket: string;
  createPresignedUploadUrl(input: {
    objectKey: string;
    mimeType: string;
    expiresInSeconds?: number;
  }): Promise<string>;
  createPresignedDownloadUrl(input: {
    objectKey: string;
    expiresInSeconds?: number;
  }): Promise<string>;
  headObject(objectKey: string): Promise<ObjectHead>;
  getObjectBuffer(objectKey: string): Promise<Buffer>;
  putObjectBuffer(input: { objectKey: string; body: Buffer; contentType: string }): Promise<void>;
  deleteObject(objectKey: string): Promise<void>;
  close(): void;
};

export type PhotoStorageOptions = {
  endpoint?: string;
  accessKey?: string;
  secretKey?: string;
  bucket?: string;
  region?: string;
};

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = 'name' in error ? String((error as { name?: unknown }).name) : '';
  const status =
    '$metadata' in error
      ? (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
      : undefined;
  return code === 'NotFound' || code === 'NoSuchKey' || status === 404;
}

export function createPhotoStorage(options: PhotoStorageOptions): PhotoStorage {
  const bucket = options.bucket ?? '';
  const configured = Boolean(
    options.endpoint && options.accessKey && options.secretKey && options.bucket,
  );

  const client = configured
    ? new S3Client({
        endpoint: options.endpoint,
        region: options.region ?? 'us-east-1',
        // Path-style URLs are required for MinIO compatibility.
        forcePathStyle: true,
        credentials: {
          accessKeyId: options.accessKey!,
          secretAccessKey: options.secretKey!,
        },
      })
    : undefined;

  function requireClient(): S3Client {
    if (!client) {
      throw new AppError(
        'INTERNAL',
        'Photo storage is not configured (set MINIO_ENDPOINT, MINIO_ACCESS_KEY, MINIO_SECRET_KEY, MINIO_BUCKET)',
      );
    }
    return client;
  }

  return {
    configured,
    bucket,

    async createPresignedUploadUrl({ objectKey, mimeType, expiresInSeconds = 300 }) {
      const s3 = requireClient();
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        ContentType: mimeType,
      });
      return getSignedUrl(s3, command, { expiresIn: expiresInSeconds });
    },

    async createPresignedDownloadUrl({ objectKey, expiresInSeconds = 900 }) {
      const s3 = requireClient();
      const command = new GetObjectCommand({
        Bucket: bucket,
        Key: objectKey,
      });
      return getSignedUrl(s3, command, { expiresIn: expiresInSeconds });
    },

    async headObject(objectKey) {
      const s3 = requireClient();
      try {
        const res = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
        return {
          exists: true,
          sizeBytes: Number(res.ContentLength ?? 0),
          contentType: res.ContentType,
        };
      } catch (error) {
        if (isNotFoundError(error)) {
          return { exists: false, sizeBytes: 0 };
        }
        throw new AppError('INTERNAL', 'Failed to inspect uploaded photo in storage');
      }
    },

    async getObjectBuffer(objectKey) {
      const s3 = requireClient();
      const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey }));
      if (!res.Body) {
        throw new AppError('NOT_FOUND', 'Uploaded photo object body is empty');
      }
      const bytes = await res.Body.transformToByteArray();
      return Buffer.from(bytes);
    },

    async putObjectBuffer({ objectKey, body, contentType }) {
      const s3 = requireClient();
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: objectKey,
          Body: body,
          ContentType: contentType,
        }),
      );
    },

    async deleteObject(objectKey) {
      if (!client) return;
      try {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey }));
      } catch {
        // Object deletion is best-effort after soft-delete.
      }
    },

    close() {
      client?.destroy();
    },
  };
}
