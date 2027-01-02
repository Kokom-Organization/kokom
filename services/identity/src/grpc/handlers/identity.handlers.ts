import type { handleUnaryCall, Metadata } from '@grpc/grpc-js';
import { AppError, mapErrorToGrpcStatus } from '../../http/errors.ts';
import { extractBearerToken } from '../../http/middleware/auth.ts';
import type { AuthService } from '../../services/auth.service.ts';
import type { RulesService } from '../../services/rules.service.ts';
import type { PublicSigningKey, SigningKeyManager } from '../../services/signing-keys.service.ts';
import type { UserEntity } from '../../types.ts';

export interface IdentityGrpcDependencies {
  keys: PublicSigningKey[];
  keyManager?: SigningKeyManager;
  auth?: AuthService;
  rules?: RulesService;
  allowTestKey?: boolean;
}

interface ProtoUser {
  avatarUrl: string;
  bio: string;
  id: string;
  name: string;
  email: string;
  phone: string;
  dateOfBirth: string;
  region: string;
  organization: string;
  role: string;
  status: string;
}

function toProtoUser(user: UserEntity): ProtoUser {
  return {
    avatarUrl: user.avatarUrl ?? '',
    bio: user.bio ?? '',
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone ?? '',
    dateOfBirth: user.dateOfBirth,
    region: user.region ?? '',
    organization: user.organization ?? '',
    role: user.role,
    status: user.status,
  };
}

async function verifyCallMetadata(
  metadata: Metadata,
  keyManager?: SigningKeyManager,
  allowTestKey = false,
): Promise<void> {
  if (!keyManager) return;
  const raw = metadata.get('authorization')[0];
  const token = extractBearerToken(typeof raw === 'string' ? raw : undefined);
  if (!token) throw new AppError('UNAUTHORIZED', 'Bearer token required in metadata');
  await keyManager.verifyAccessToken(token, allowTestKey);
}

export function createIdentityHandlers(deps: IdentityGrpcDependencies) {
  const getPublicKeys: handleUnaryCall<Record<string, never>, { keys: PublicSigningKey[] }> = (
    _call,
    callback,
  ) => {
    // Public bootstrap call: no token required.
    callback(null, { keys: deps.keys });
  };

  const handlers: Record<string, handleUnaryCall<any, any>> = {
    getPublicKeys,
  };

  if (deps.auth) {
    const authService = deps.auth;
    handlers.getUser = (call, callback) => {
      void (async () => {
        try {
          await verifyCallMetadata(call.metadata, deps.keyManager, deps.allowTestKey);
          const userId = call.request?.userId;
          if (!userId || typeof userId !== 'string') {
            throw new AppError('VALIDATION_FAILED', 'user_id is required');
          }
          const user = await authService.getUserEntityById(userId);
          callback(null, toProtoUser(user));
        } catch (error) {
          callback(mapErrorToGrpcStatus(error));
        }
      })();
    };

    handlers.getUsers = (call, callback) => {
      void (async () => {
        try {
          await verifyCallMetadata(call.metadata, deps.keyManager, deps.allowTestKey);
          const userIds = Array.isArray(call.request?.userIds) ? call.request.userIds : [];
          const users = await authService.getUserEntitiesByIds(userIds);
          callback(null, { users: users.map(toProtoUser) });
        } catch (error) {
          callback(mapErrorToGrpcStatus(error));
        }
      })();
    };
  }

  if (deps.rules) {
    const rulesService = deps.rules;
    handlers.getEffectiveRules = (call, callback) => {
      void (async () => {
        try {
          await verifyCallMetadata(call.metadata, deps.keyManager, deps.allowTestKey);
          const userId = call.request?.userId;
          if (!userId || typeof userId !== 'string') {
            throw new AppError('VALIDATION_FAILED', 'user_id is required');
          }
          const values = await rulesService.getEffectiveRulesEncoded(userId);
          callback(null, { values });
        } catch (error) {
          callback(mapErrorToGrpcStatus(error));
        }
      })();
    };
  }

  return handlers;
}
