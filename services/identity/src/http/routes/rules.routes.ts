import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { createRulesController } from '../controllers/rules.controller.ts';

export function rulesRoutes(
  controller: ReturnType<typeof createRulesController>,
  authenticate: RequestHandler,
) {
  const router = Router();
  router.get('/api/rules/effective', authenticate, controller.getEffective);
  return router;
}
