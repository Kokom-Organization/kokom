import type { handleUnaryCall } from '@grpc/grpc-js';
import type { PublicSigningKey } from '../../services/signing-keys.service.ts';

export function getPublicKeys(
  keys: PublicSigningKey[],
): handleUnaryCall<Record<string, never>, { keys: PublicSigningKey[] }> {
  // Other services fetch these public keys before they can verify access tokens.
  return (_call, callback) => callback(null, { keys });
}
