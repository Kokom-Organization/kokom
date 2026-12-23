import type { AuthVerifier } from '@kokom/auth-verify';
import { Router } from 'express';
import type { EventService } from '../../services/event.service.ts';
import { createEventController } from '../controllers/event.controller.ts';

export function createEventRoutes(eventService: EventService, auth: AuthVerifier) {
  const router = Router();
  const controller = createEventController(eventService);
  const requireAuth = auth.requireAuth();

  router.post('/api/groups/:id/events', requireAuth, controller.createEvent);
  router.get('/api/groups/:id/events', requireAuth, controller.listGroupEvents);
  router.get('/api/events/:id', requireAuth, controller.getEvent);
  router.patch('/api/events/:id', requireAuth, controller.updateEvent);
  router.post('/api/events/:id/cancel', requireAuth, controller.cancelEvent);
  router.put('/api/events/:id/rsvp', requireAuth, controller.putRsvp);
  router.get('/api/events/:id/rsvps', requireAuth, controller.listRsvps);
  router.post('/api/events/:id/call', requireAuth, controller.callGroupForEvent);

  return router;
}
