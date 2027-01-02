import express from 'express';
import type { AuthVerifier } from '@kokom/auth-verify';
import type { ReturnTypeController } from '../../types.ts';
export function callRoutes(controller: ReturnTypeController, auth: AuthVerifier) {
  const router = express.Router();
  // Exact raw bytes must reach WebhookReceiver before any JSON parser.
  router.post(
    ['/webhooks/livekit', '/api/calls/livekit/webhook'],
    express.text({ type: ['application/webhook+json', 'application/json'], limit: '256kb' }),
    controller.webhook,
  );
  router.use('/api', express.json({ limit: '16kb' }), async (request, response, next) => {
    const authorization = request.get('authorization');
    response.locals.actor = { ...(await auth.verifyToken(authorization)), authorization };
    next();
  });
  router.post('/api/groups/:id/calls', controller.start);
  router.get('/api/groups/:id/calls', controller.history);
  router.get('/api/calls/:id', controller.get);
  router.post('/api/calls/:id/token', controller.token);
  router.post('/api/calls/:id/leave', controller.leave);
  router.post('/api/calls/:id/end', controller.end);
  return router;
}
