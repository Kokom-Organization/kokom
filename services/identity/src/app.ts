import express from 'express';
import type { JSONWebKeySet } from 'jose';
import type { Logger } from 'pino';
import type { AdminService } from './services/admin.service.ts';
import type { AuthService } from './services/auth.service.ts';
import type { RulesService } from './services/rules.service.ts';
import type { SigningKeyManager } from './services/signing-keys.service.ts';
import { createAdminController } from './http/controllers/admin.controller.ts';
import { createAuthController } from './http/controllers/auth.controller.ts';
import { createRulesController } from './http/controllers/rules.controller.ts';
import { AppError, handleError, identifyRequest } from './http/errors.ts';
import { requireAuth, requireRole } from './http/middleware/auth.ts';
import { adminRoutes } from './http/routes/admin.routes.ts';
import { authRoutes } from './http/routes/auth.routes.ts';
import { publicRoutes } from './http/routes/public.routes.ts';
import { reportRoutes } from './http/routes/reports.routes.ts';
import { rulesRoutes } from './http/routes/rules.routes.ts';
import { userRoutes } from './http/routes/user.routes.ts';

export interface AppDependencies {
  auth: AuthService;
  rules: RulesService;
  admin: AdminService;
  keys: SigningKeyManager;
  allowTestKey?: boolean;
  logger?: Logger;
}

// Supports both full Identity wiring and the original JWKS-only bootstrap test signature.
export function createApp(jwksOrDeps: JSONWebKeySet | AppDependencies) {
  const app = express();
  app.disable('x-powered-by');
  const isFullDeps = 'auth' in jwksOrDeps;

  app.use(identifyRequest(isFullDeps ? jwksOrDeps.logger : undefined));
  app.use((_request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  const jwks = isFullDeps ? jwksOrDeps.keys.jwks : jwksOrDeps;
  app.use(publicRoutes(jwks));

  if (isFullDeps) {
    const authenticate = requireAuth(jwksOrDeps.keys, Boolean(jwksOrDeps.allowTestKey));
    const requireAdmin = requireRole('ADMIN');
    const authController = createAuthController(jwksOrDeps.auth);
    const rulesController = createRulesController(jwksOrDeps.rules);
    const adminController = createAdminController(jwksOrDeps.admin);

    app.use(authRoutes(authController, authenticate));
    app.use(userRoutes(authController, authenticate));
    app.use(rulesRoutes(rulesController, authenticate));
    app.use(reportRoutes(adminController, authenticate));
    app.use(adminRoutes(adminController, rulesController, authenticate, requireAdmin));
  }

  app.use((_request, _response, next) => {
    next(new AppError('NOT_FOUND', 'Route not found'));
  });
  app.use(handleError);
  return app;
}
