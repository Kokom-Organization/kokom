import { createGrpcServer } from '@kokom/grpc';

export function createLocationGrpcServer(tls?: {
  enabled: boolean;
  keyFile?: string;
  certFile?: string;
  caFile?: string;
}) {
  // Location exposes only the standard gRPC health check in v1 (Kokom spec Section 7).
  return createGrpcServer({
    serviceName: 'location',
    tlsEnabled: tls?.enabled,
    keyFile: tls?.keyFile,
    certFile: tls?.certFile,
    caFile: tls?.caFile,
  });
}
