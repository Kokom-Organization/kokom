export type Role = 'USER' | 'ADMIN';

export interface AuthenticatedUser {
  id: string;
  role: Role;
  region: string | null;
  organization: string | null;
}

export interface GrpcVerifiedActor {
  id: string;
  role: string;
  region?: string;
  organization?: string;
  authorization: string;
}

export interface PublicKeyStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

export type AuthVerifyErrorCode = 'UNAUTHORIZED' | 'FORBIDDEN';

export class AuthVerifyError extends Error {
  readonly code: AuthVerifyErrorCode;
  readonly status: number;

  constructor(code: AuthVerifyErrorCode, message: string) {
    super(message);
    this.name = 'AuthVerifyError';
    this.code = code;
    this.status = code === 'UNAUTHORIZED' ? 401 : 403;
  }
}
