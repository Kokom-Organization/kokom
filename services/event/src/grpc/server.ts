import { createGrpcServer } from '@kokom/grpc';

// Per Kokom v0.3 section 7, event-service exposes only the standard gRPC health check in v1.
export function buildEventGrpcServer(options: {
  serviceName: string;
  tlsEnabled?: boolean;
  keyFile?: string;
  certFile?: string;
  caFile?: string;
}) {
  return createGrpcServer({
    serviceName: options.serviceName,
    tlsEnabled: options.tlsEnabled,
    keyFile: options.keyFile,
    certFile: options.certFile,
    caFile: options.caFile,
  });
}
