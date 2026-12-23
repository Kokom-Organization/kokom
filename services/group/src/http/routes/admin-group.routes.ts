import type { AuthVerifier } from '@kokom/auth-verify';
import { Router } from 'express';
import type { GroupService } from '../../services/group.service.ts';
import { createAdminGroupController } from '../controllers/admin-group.controller.ts';

export function createAdminGroupRoutes(groupService: GroupService, auth: AuthVerifier) {
  const router = Router();
  const controller = createAdminGroupController(groupService);
  const requireAuth = auth.requireAuth();
  const requireAdmin = auth.requireRole('ADMIN');

  router.get('/api/admin/groups', requireAuth, requireAdmin, controller.listAllGroups);
  router.post('/api/admin/groups/:id/disband', requireAuth, requireAdmin, controller.disbandGroup);

  return router;
}
