import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { AppError } from '../adapters/common.ts';

export const ALLOWED_PHOTO_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const THUMBNAIL_MAX_PX = 400;

export type ProcessedPhoto = {
  detectedMimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  cleanedBuffer: Buffer;
  thumbnailBuffer: Buffer;
  sizeBytes: number;
};

/**
 * Validates true image magic bytes via file-type, auto-orients and strips all EXIF/GPS/XMP
 * metadata with sharp (never calling .withMetadata()), and generates a 400px WebP thumbnail.
 */
export async function processPhotoBuffer(input: Buffer): Promise<ProcessedPhoto> {
  const detected = await fileTypeFromBuffer(input);
  if (!detected || !ALLOWED_PHOTO_MIME_TYPES.has(detected.mime)) {
    throw new AppError(
      'VALIDATION_FAILED',
      'Uploaded file is not a valid JPEG, PNG, or WebP image',
    );
  }

  const mime = detected.mime as 'image/jpeg' | 'image/png' | 'image/webp';

  // .rotate() applies EXIF orientation first, then sharp strips all metadata by default.
  const base = sharp(input, { failOn: 'error' }).rotate();

  let cleanedBuffer: Buffer;
  if (mime === 'image/png') {
    cleanedBuffer = await base.clone().png().toBuffer();
  } else if (mime === 'image/webp') {
    cleanedBuffer = await base.clone().webp({ quality: 90 }).toBuffer();
  } else {
    cleanedBuffer = await base.clone().jpeg({ quality: 90 }).toBuffer();
  }

  const thumbnailBuffer = await base
    .clone()
    .resize(THUMBNAIL_MAX_PX, THUMBNAIL_MAX_PX, {
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 80 })
    .toBuffer();

  return {
    detectedMimeType: mime,
    cleanedBuffer,
    thumbnailBuffer,
    sizeBytes: cleanedBuffer.byteLength,
  };
}
