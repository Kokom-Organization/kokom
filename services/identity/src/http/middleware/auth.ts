import type { Request, RequestHandler } from 'express';
import { AppError } from '../errors.ts';
import type { SigningKeyManager } from '../../services/signing-keys.service.ts';
import type { AuthenticatedUser, Role } from '../../types.ts';

export type AuthenticatedRequest = Request & { user?: AuthenticatedUser };

export function extractBearerToken(authorization?: string): string | null {
  if (!authorization) return null;
  const parts = authorization.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1]) return null;
  return parts[1];
}

export function requireAuth(
  keys: SigningKeyManager,
  allowTestKey = false,
): RequestHandler {
  return async (request, response, next) => {
    try {
      const token = extractBearerToken(request.get('authorization'));
      if (!token) throw new AppError('UNAUTHORIZED', 'Bearer token required');
      const user = await keys.verifyAccessToken(token, allowTestKey);
      (request as AuthenticatedRequest).user = user;
      response.locals.userId = user.id;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(role: Role): RequestHandler {
  return (request, _response, next) => {
    const user = (request as AuthenticatedRequest).user;
    if (!user) {
      next(new AppError('UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (user.role !== role) {
      next(new AppError('FORBIDDEN', `Requires ${role} role`));
      return;
    }
    next();
  };
}
