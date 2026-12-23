# @kokom/grpc (v0)

Shared gRPC helpers owned by **M2**.

## What this package provides

- `createGrpcClient()` — loads a `.proto` contract, applies a 2-second default deadline, forwards `authorization` and `x-request-id` metadata, supports TLS via `GRPC_TLS_ENABLED` / `GRPC_CA_FILE`, and maps gRPC errors to Kokom error codes.
- `createGrpcServer()` — creates a gRPC server with standard `grpc-health-check`, supports TLS, and starts as `NOT_SERVING` until `listen()` succeeds.
- `wrapUnaryHandler()` — extracts `authorization` and `x-request-id`, runs an optional token verifier callback, and converts thrown AppErrors to gRPC status errors.
- `mapGrpcError()` / `toGrpcStatusError()` — enforces the exact error mapping from spec section 7.
- `pnpm --filter @kokom/grpc proto:gen` — scans `proto/` for `.proto` files and runs `protoc` with `ts-proto` options to generate TypeScript types in `src/generated/`.

## Commands

```bash
pnpm --filter @kokom/grpc proto:gen
pnpm --filter @kokom/grpc typecheck
pnpm --filter @kokom/grpc test
```

> Note: `proto/` is a shared folder owned by the whole team. `proto/group/v1/group.proto` should be reviewed by M1 and M3 in a small shared-file PR per spec section 14.
