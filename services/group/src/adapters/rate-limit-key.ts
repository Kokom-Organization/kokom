import type { AuthVerifier } from '@kokom/auth-verify';
import type { Request } from 'express';

// A reverse proxy shares one source IP across browsers. Only a verified subject
// may select an account bucket; forged or absent tokens retain the IP bucket.
export function createRateLimitKey(auth: Pick<AuthVerifier, 'verifyToken'>) {
  return async (request: Pick<Request, 'get' | 'ip'>) => {
    const authorization = request.get('authorization');
    if (authorization) {
      try {
        const user = await auth.verifyToken(authorization);
        if (user.id) return `user:${user.id}`;
      } catch {
        /* Authentication middleware still rejects this request. */
      }
    }
    return `ip:${request.ip ?? 'unknown'}`;
  };
}
