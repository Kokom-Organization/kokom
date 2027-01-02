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
import type { GroupService } from './services/group.service.ts';
import type { InviteService } from './services/invite.service.ts';
import type { NotificationService } from './services/notification.service.ts';
import type { PhotoService } from './services/photo.service.ts';
import { createAdminGroupRoutes } from './http/routes/admin-group.routes.ts';
import { createGroupRoutes } from './http/routes/group.routes.ts';
import { createInviteRoutes } from './http/routes/invite.routes.ts';
import { createNotificationRoutes } from './http/routes/notification.routes.ts';
import { createPhotoRoutes } from './http/routes/photo.routes.ts';
import { createChatRoutes } from './http/routes/chat.routes.ts';
import type { ChatService } from './services/chat.service.ts';
import { createRateLimitKey } from './adapters/rate-limit-key.ts';
import { createSecureRoutes } from './http/routes/secure.routes.ts';
import type { SecureService } from './services/secure.service.ts';
import type { PushService } from './services/push.service.ts';

export type AppDependencies = {
  serviceName: string;
  logger: Logger;
  auth: AuthVerifier;
  groupService: GroupService;
  inviteService: InviteService;
  notificationService: NotificationService;
  photoService?: PhotoService;
  chatService?: ChatService;
  secureService?: SecureService;
  pushService?: PushService;
  disableRateLimit?: boolean;
};

export function createApp(deps: AppDependencies) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors());
  app.use(createRequestIdMiddleware(deps.logger));

  if (!deps.disableRateLimit) {
    app.use(
      '/api',
      rateLimit({
        windowMs: 60_000,
        limit: 120,
        keyGenerator: createRateLimitKey(deps.auth),
        standardHeaders: true,
        legacyHeaders: false,
        handler: (_request, _response, next) => {
          next(new AppError('RATE_LIMITED', 'Too many requests'));
        },
      }),
    );
  }

  app.use('/api/secure', express.json({ limit: '12mb' }));
  app.use(express.json({ limit: '64kb' }));
  app.use(healthRouter(deps.serviceName));
  app.use(createGroupRoutes(deps.groupService, deps.auth));
  app.use(createInviteRoutes(deps.inviteService, deps.auth));
  app.use(createNotificationRoutes(deps.notificationService, deps.auth));
  if (deps.chatService) app.use(createChatRoutes(deps.chatService, deps.auth));
  if (deps.secureService) app.use(createSecureRoutes(deps.secureService, deps.auth));
  if (deps.pushService) app.use(deps.pushService.routes(deps.auth));
  if (deps.photoService) {
    app.use(createPhotoRoutes(deps.photoService, deps.auth));
  }
  app.use(createAdminGroupRoutes(deps.groupService, deps.auth));

  app.use((_request, _response, next) => {
    next(new AppError('NOT_FOUND', 'Route not found'));
  });
  app.use(createErrorHandler(deps.logger));

  return app;
}
