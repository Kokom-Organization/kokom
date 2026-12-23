import type { AuthVerifier } from '@kokom/auth-verify';
import type { RulesClient } from '@kokom/rules';
import express from 'express';
import type { Logger } from 'pino';
import type { LocationService } from './services/location.service.ts';
import { createLocationController } from './http/controllers/location.controller.ts';
import { AppError, handleError, identifyRequest } from './http/errors.ts';
import { locationRoutes } from './http/routes/location.routes.ts';
import { publicRoutes } from './http/routes/public.routes.ts';

export interface AppDependencies {
  location: LocationService;
  auth: AuthVerifier;
  rules: RulesClient;
  logger?: Logger;
}

export function createApp(deps?: AppDependencies) {
  const app = express();
  app.disable('x-powered-by');
  app.use(identifyRequest(deps?.logger));
  app.use((_request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(express.json({ limit: '64kb' }));
  app.use(publicRoutes());

  if (deps) {
    const controller = createLocationController(deps.location);
    app.use(
      locationRoutes(
        controller,
        deps.auth.requireAuth(),
        deps.rules.requireFeature('feature.location'),
      ),
    );
  }

  app.use((_request, _response, next) => {
    next(new AppError('NOT_FOUND', 'Route not found'));
  });
  app.use(handleError);
  return app;
}
