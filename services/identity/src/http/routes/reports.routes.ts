import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { createAdminController } from '../controllers/admin.controller.ts';

export function reportRoutes(
  controller: ReturnType<typeof createAdminController>,
  authenticate: RequestHandler,
) {
  const router = Router();
  router.post('/api/reports', authenticate, controller.createReport);
  return router;
}
