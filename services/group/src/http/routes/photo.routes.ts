import type { AuthVerifier } from '@kokom/auth-verify';
import { Router } from 'express';
import type { PhotoService } from '../../services/photo.service.ts';
import { createPhotoController } from '../controllers/photo.controller.ts';

export function createPhotoRoutes(photoService: PhotoService, auth: AuthVerifier) {
  const router = Router();
  const controller = createPhotoController(photoService);
  const requireAuth = auth.requireAuth();

  router.post('/api/groups/:id/photos/upload-url', requireAuth, controller.requestUploadUrl);
  router.post('/api/groups/:id/photos', requireAuth, controller.confirmPhoto);
  router.get('/api/groups/:id/photos', requireAuth, controller.listPhotos);
  router.get('/api/photos/:id/download-url', requireAuth, controller.getDownloadUrl);
  router.delete('/api/photos/:id', requireAuth, controller.deletePhoto);

  return router;
}
