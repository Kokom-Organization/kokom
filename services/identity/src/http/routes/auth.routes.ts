import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { createAuthController } from '../controllers/auth.controller.ts';

export function authRoutes(
  controller: ReturnType<typeof createAuthController>,
  authenticate: RequestHandler,
) {
  const router = Router();
  router.post('/api/auth/signup', controller.signup);
  router.post('/api/auth/login', controller.login);
  router.post('/api/auth/refresh', controller.refresh);
  router.post('/api/auth/logout', authenticate, controller.logout);
  router.get('/api/auth/me', authenticate, controller.me);
  return router;
}
