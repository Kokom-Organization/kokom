import type { AuthVerifier } from '@kokom/auth-verify';
import { Router } from 'express';
import type { InviteService } from '../../services/invite.service.ts';
import { createInviteController } from '../controllers/invite.controller.ts';

export function createInviteRoutes(inviteService: InviteService, auth: AuthVerifier) {
  const router = Router();
  const controller = createInviteController(inviteService);
  const requireAuth = auth.requireAuth();

  router.post('/api/groups/:id/invites', requireAuth, controller.createInvite);
  router.get('/api/invites/:token', requireAuth, controller.previewInvite);
  router.post('/api/invites/:token/accept', requireAuth, controller.acceptInvite);
  router.post('/api/invites/:token/decline', requireAuth, controller.declineInvite);

  return router;
}
