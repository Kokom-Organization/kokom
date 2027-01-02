import type { AuthVerifier } from '@kokom/auth-verify';
import { Router } from 'express';
import type { GroupService } from '../../services/group.service.ts';
import { createGroupController } from '../controllers/group.controller.ts';

export function createGroupRoutes(groupService: GroupService, auth: AuthVerifier) {
  const router = Router();
  const controller = createGroupController(groupService);
  const requireAuth = auth.requireAuth();

  router.post('/api/groups', requireAuth, controller.createGroup);
  router.get('/api/groups', requireAuth, controller.listMyGroups);
  router.get('/api/groups/:id', requireAuth, controller.getGroup);
  router.patch('/api/groups/:id', requireAuth, controller.renameGroup);
  router.patch('/api/groups/:id/profile', requireAuth, controller.updateProfile);
  router.get('/api/groups/:id/members', requireAuth, controller.listMembers);
  router.delete('/api/groups/:id/members/:userId', requireAuth, controller.removeMember);
  router.post('/api/groups/:id/leave', requireAuth, controller.leaveGroup);
  router.post('/api/groups/:id/transfer-ownership', requireAuth, controller.transferOwnership);

  return router;
}
