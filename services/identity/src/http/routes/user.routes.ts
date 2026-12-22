import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { createAuthController } from '../controllers/auth.controller.ts';

export function userRoutes(
  controller: ReturnType<typeof createAuthController>,
  authenticate: RequestHandler,
) {
  const router = Router();
  router.patch('/api/users/me', authenticate, controller.updateMe);
  return router;
}
