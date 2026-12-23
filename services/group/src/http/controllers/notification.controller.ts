import type { RequestHandler } from 'express';
import { z } from 'zod';
import { parsePagination } from '../../adapters/common.ts';
import type { NotificationService } from '../../services/notification.service.ts';

const idParamSchema = z.object({ id: z.string().uuid() });

export function createNotificationController(notificationService: NotificationService) {
  const listNotifications: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const page = parsePagination(request.query as Record<string, unknown>);
        const result = await notificationService.listNotifications(request.user!, page);
        response.json(result);
      } catch (error) {
        next(error);
      }
    })();
  };

  const markRead: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const notification = await notificationService.markRead(request.user!, id);
        response.json(notification);
      } catch (error) {
        next(error);
      }
    })();
  };

  return {
    listNotifications,
    markRead,
  };
}
