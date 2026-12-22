import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { createAdminController } from '../controllers/admin.controller.ts';
import type { createRulesController } from '../controllers/rules.controller.ts';

export function adminRoutes(
  adminController: ReturnType<typeof createAdminController>,
  rulesController: ReturnType<typeof createRulesController>,
  authenticate: RequestHandler,
  requireAdmin: RequestHandler,
) {
  const router = Router();
  router.use('/api/admin', authenticate, requireAdmin);
  router.get('/api/admin/users', adminController.listUsers);
  router.post('/api/admin/users/:id/suspend', adminController.suspendUser);
  router.delete('/api/admin/users/:id', adminController.deleteUser);
  router.get('/api/admin/rules', rulesController.listRules);
  router.put('/api/admin/rules', rulesController.upsertRule);
  router.get('/api/admin/rules/history', rulesController.listHistory);
  router.get('/api/admin/reports', adminController.listReports);
  router.patch('/api/admin/reports/:id', adminController.updateReport);
  router.get('/api/admin/audit', adminController.listAuditLogs);
  return router;
}
