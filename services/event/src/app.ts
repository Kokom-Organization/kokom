import type { AuthVerifier } from '@kokom/auth-verify';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import {
  AppError,
  createErrorHandler,
  createRequestIdMiddleware,
  healthRouter,
  type Logger,
} from './adapters/common.ts';
import type { EventService } from './services/event.service.ts';
import { createEventRoutes } from './http/routes/event.routes.ts';

export type AppDependencies = {
  serviceName: string;
  logger: Logger;
  auth: AuthVerifier;
  eventService: EventService;
  disableRateLimit?: boolean;
};

export function createApp(deps: AppDependencies) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors());
  app.use(createRequestIdMiddleware(deps.logger));
  app.use(express.json({ limit: '64kb' }));

  if (!deps.disableRateLimit) {
    app.use(
      '/api',
      rateLimit({
        windowMs: 60_000,
        limit: 120,
        standardHeaders: true,
        legacyHeaders: false,
        handler: (_request, _response, next) => {
          next(new AppError('RATE_LIMITED', 'Too many requests'));
        },
      }),
    );
  }

  app.use(healthRouter(deps.serviceName));
  app.use(createEventRoutes(deps.eventService, deps.auth));

  app.use((_request, _response, next) => {
    next(new AppError('NOT_FOUND', 'Route not found'));
  });
  app.use(createErrorHandler(deps.logger));

  return app;
}
