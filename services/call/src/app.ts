import express from 'express';
import type { AuthVerifier } from '@kokom/auth-verify';
import { createLogger, identifyRequest, errorHandler } from '@kokom/common';
import { callRoutes } from './http/routes/call.routes.ts';
import { createCallController } from './http/controllers/call.controller.ts';
import type { CallService } from './services/call.service.ts';
import type { Media } from './clients/livekit.ts';
export function createApp(deps: {
  service: CallService;
  media: Media;
  auth: AuthVerifier;
  logger?: ReturnType<typeof createLogger>;
  ready?: () => Promise<boolean>;
}) {
  const logger = deps.logger ?? createLogger('call');
  const app = express();
  app.disable('x-powered-by');
  app.use(identifyRequest(logger));
  app.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.get('/health', (_request, response) => response.json({ status: 'ok', service: 'call' }));
  app.get('/ready', async (_request, response) => {
    const ready = (await deps.ready?.().catch(() => false)) ?? false;
    response
      .status(ready ? 200 : 503)
      .json({ status: ready ? 'ready' : 'not_ready', service: 'call' });
  });
  app.use(callRoutes(createCallController(deps.service, deps.media), deps.auth));
  app.use((_request, response) =>
    response.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
        requestId: response.locals.requestId,
      },
    }),
  );
  app.use(errorHandler(logger));
  return app;
}
