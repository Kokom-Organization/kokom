import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { createLocationController } from '../controllers/location.controller.ts';

export function locationRoutes(
  controller: ReturnType<typeof createLocationController>,
  authenticate: RequestHandler,
  requireLocationFeature: RequestHandler,
) {
  const router = Router();
  router.post(
    '/api/groups/:id/location/share',
    authenticate,
    requireLocationFeature,
    controller.startSharing,
  );
  router.delete('/api/groups/:id/location/share', authenticate, controller.stopSharing);
  router.put(
    '/api/groups/:id/location',
    authenticate,
    requireLocationFeature,
    controller.updatePosition,
  );
  router.get('/api/groups/:id/location', authenticate, controller.listPositions);
  router.post('/api/groups/:id/pins', authenticate, controller.createPin);
  router.get('/api/groups/:id/pins', authenticate, controller.listPins);
  router.delete('/api/pins/:id', authenticate, controller.deletePin);
  return router;
}
