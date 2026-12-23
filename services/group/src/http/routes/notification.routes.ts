import type { AuthVerifier } from '@kokom/auth-verify';
import { Router } from 'express';
import type { NotificationService } from '../../services/notification.service.ts';
import { createNotificationController } from '../controllers/notification.controller.ts';

export function createNotificationRoutes(
  notificationService: NotificationService,
  auth: AuthVerifier,
) {
  const router = Router();
  const controller = createNotificationController(notificationService);
  const requireAuth = auth.requireAuth();

  router.get('/api/notifications', requireAuth, controller.listNotifications);
  router.post('/api/notifications/:id/read', requireAuth, controller.markRead);

  return router;
}
