import type { RequestHandler } from 'express';
import { z } from 'zod';
import { parsePagination } from '../../adapters/common.ts';
import type { PhotoService } from '../../services/photo.service.ts';

const idParamSchema = z.object({ id: z.string().uuid() });

const uploadUrlBodySchema = z.object({
  mimeType: z.string().min(1).max(100),
  sizeBytes: z.number().int().positive(),
});

const confirmPhotoBodySchema = z.object({
  objectKey: z.string().min(1).max(512),
  mimeType: z.string().min(1).max(100),
  sizeBytes: z.number().int().positive(),
});

export function createPhotoController(photoService: PhotoService) {
  const requestUploadUrl: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const body = uploadUrlBodySchema.parse(request.body);
        const result = await photoService.requestUploadUrl(
          request.user!,
          id,
          body,
          request.get('authorization'),
        );
        response.json(result);
      } catch (error) {
        next(error);
      }
    })();
  };

  const confirmPhoto: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const body = confirmPhotoBodySchema.parse(request.body);
        const photo = await photoService.confirmPhoto(
          request.user!,
          id,
          body,
          request.get('authorization'),
        );
        response.status(201).json(photo);
      } catch (error) {
        next(error);
      }
    })();
  };

  const listPhotos: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const page = parsePagination(request.query as Record<string, unknown>);
        const result = await photoService.listPhotos(request.user!, id, page);
        response.json(result);
      } catch (error) {
        next(error);
      }
    })();
  };

  const getDownloadUrl: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const thumbnail = request.query.thumbnail === 'true';
        const result = await photoService.getDownloadUrl(request.user!, id, thumbnail);
        response.json(result);
      } catch (error) {
        next(error);
      }
    })();
  };

  const deletePhoto: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        await photoService.deletePhoto(request.user!, id);
        response.status(204).end();
      } catch (error) {
        next(error);
      }
    })();
  };

  return {
    requestUploadUrl,
    confirmPhoto,
    listPhotos,
    getDownloadUrl,
    deletePhoto,
  };
}
