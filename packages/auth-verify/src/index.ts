import type { Request, RequestHandler } from 'express';
import { jwtVerify } from 'jose';
import type { JWTVerifyGetKey } from 'jose';
import { cachedJwks } from './jwks.ts';
import { AuthVerifyError } from './types.ts';
import type { AuthenticatedUser, GrpcVerifiedActor, PublicKeyStore, Role } from './types.ts';

export {
  cachedJwks,
  createValkeyKeyStore,
  JWKS_CACHE_KEY,
  JWKS_CACHE_TTL_SECONDS,
} from './jwks.ts';
export {
  AuthVerifyError,
  type AuthenticatedUser,
  type AuthVerifyErrorCode,
  type GrpcVerifiedActor,
  type PublicKeyStore,
  type Role,
} from './types.ts';

export const DEFAULT_JWT_ISSUER = 'kokom-identity';

export type AuthenticatedRequest = Request & { user?: AuthenticatedUser };

export interface AuthVerifierOptions {
  jwksUrl?: string | URL;
  issuer?: string;
  allowTestKey?: boolean;
  keyStore?: PublicKeyStore;
  // Optional override for tests or local JWKS injection.
  getKey?: JWTVerifyGetKey;
  testKeyPrefixes?: string[];
}

export interface AuthVerifier {
  verifyToken(authorization?: string): Promise<AuthenticatedUser>;
  createGrpcTokenVerifier(): (authorization?: string) => Promise<GrpcVerifiedActor>;
  requireAuth(): RequestHandler;
  requireRole(role: Role): RequestHandler;
  warmup(): Promise<void>;
}

const DEFAULT_TEST_KEY_PREFIXES = ['expense-local-test', 'kokom-test-'];

export function extractBearerToken(authorization?: string): string | null {
  if (!authorization) return null;
  const parts = authorization.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1]) return null;
  return parts[1];
}

export function createAuthVerifier(options: AuthVerifierOptions = {}): AuthVerifier {
  const issuer = options.issuer ?? DEFAULT_JWT_ISSUER;
  const allowTestKey = options.allowTestKey ?? process.env.AUTH_ALLOW_TEST_KEY === 'true';
  const testPrefixes = options.testKeyPrefixes ?? DEFAULT_TEST_KEY_PREFIXES;

  const remoteJwks = options.getKey
    ? null
    : cachedJwks(
        new URL(
          options.jwksUrl ??
            process.env.IDENTITY_JWKS_URL ??
            'http://127.0.0.1:4001/.well-known/jwks.json',
        ),
        options.keyStore,
      );

  const keyResolver: JWTVerifyGetKey = options.getKey ?? remoteJwks!;

  async function verifyToken(authorization?: string): Promise<AuthenticatedUser> {
    const token = extractBearerToken(authorization);
    if (!token) {
      throw new AuthVerifyError('UNAUTHORIZED', 'Bearer token required');
    }
    try {
      const { payload, protectedHeader } = await jwtVerify(token, keyResolver, {
        issuer,
        algorithms: ['RS256'],
        requiredClaims: ['sub', 'exp', 'iat'],
      });
      const kid = protectedHeader.kid ?? '';
      if (!allowTestKey && testPrefixes.some((prefix) => kid.startsWith(prefix))) {
        throw new Error('Test keys disabled');
      }
      const role = String(payload.role);
      if (!payload.sub || (role !== 'USER' && role !== 'ADMIN')) {
        throw new Error('Invalid claims');
      }
      const region = typeof payload.region === 'string' && payload.region ? payload.region : null;
      const org = typeof payload.org === 'string' && payload.org ? payload.org : null;
      return { id: payload.sub, role, region, organization: org };
    } catch {
      throw new AuthVerifyError('UNAUTHORIZED', 'Invalid or expired access token');
    }
  }

  function createGrpcTokenVerifier(): (authorization?: string) => Promise<GrpcVerifiedActor> {
    // Matches @kokom/grpc TokenVerifier & VerifiedActor contract directly.
    return async (authorization?: string) => {
      const user = await verifyToken(authorization);
      return {
        id: user.id,
        role: user.role,
        ...(user.region ? { region: user.region } : {}),
        ...(user.organization ? { organization: user.organization } : {}),
        authorization: authorization!,
      };
    };
  }

  function requireAuth(): RequestHandler {
    return async (request, response, next) => {
      try {
        const user = await verifyToken(request.get('authorization'));
        (request as AuthenticatedRequest).user = user;
        response.locals.userId = user.id;
        next();
      } catch (error) {
        next(error);
      }
    };
  }

  function requireRole(role: Role): RequestHandler {
    return (request, _response, next) => {
      const user = (request as AuthenticatedRequest).user;
      if (!user) {
        next(new AuthVerifyError('UNAUTHORIZED', 'Authentication required'));
        return;
      }
      if (user.role !== role) {
        next(new AuthVerifyError('FORBIDDEN', `Requires ${role} role`));
        return;
      }
      next();
    };
  }

  return {
    verifyToken,
    createGrpcTokenVerifier,
    requireAuth,
    requireRole,
    async warmup() {
      if (remoteJwks) await remoteJwks.warmup();
    },
  };
}

let defaultVerifier: AuthVerifier | null = null;

export function configureAuthVerifier(options: AuthVerifierOptions): AuthVerifier {
  defaultVerifier = createAuthVerifier(options);
  return defaultVerifier;
}

export function requireAuth(options?: AuthVerifierOptions): RequestHandler {
  if (options) return createAuthVerifier(options).requireAuth();
  defaultVerifier ??= createAuthVerifier();
  return defaultVerifier.requireAuth();
}

export function requireRole(role: Role): RequestHandler {
  defaultVerifier ??= createAuthVerifier();
  return defaultVerifier.requireRole(role);
}

export { createExpenseServiceSigner, createExpenseServiceVerifier } from './service.ts';
