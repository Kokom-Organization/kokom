# @kokom/grpc (v0)

Shared gRPC helpers owned by **M2**.

## What this package provides

- `createGrpcClient()` — loads a `.proto` contract, applies a 2-second default deadline, forwards `authorization` and `x-request-id` metadata, supports TLS via `GRPC_TLS_ENABLED` / `GRPC_CA_FILE`, and maps gRPC errors to Kokom error codes.
- `createGrpcServer()` — creates a gRPC server with standard `grpc-health-check`, supports TLS, and starts as `NOT_SERVING` until `listen()` succeeds.
- `wrapUnaryHandler()` — extracts `authorization` and `x-request-id`, runs an optional token verifier callback, and converts thrown AppErrors to gRPC status errors.
- `mapGrpcError()` / `toGrpcStatusError()` — enforces the exact error mapping from spec section 7.
- `npm run proto:gen` — scans `proto/` for `.proto` files and runs `protoc` with `ts-proto` options to generate TypeScript types in `src/generated/`.

## Commands

```bash
npm run proto:gen --workspace=@kokom/grpc
npm run typecheck --workspace=@kokom/grpc
npm test --workspace=@kokom/grpc
```

> Note: `proto/` is a shared folder owned by the whole team. Open a separate shared-file PR to copy `services/group/contracts/group.proto` into `proto/group/v1/group.proto` once M1 and M3 review it.
