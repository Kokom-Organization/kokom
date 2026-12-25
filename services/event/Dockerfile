FROM node:24-alpine AS build
RUN apk add --no-cache openssl
RUN npm install --global pnpm@9.15.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY proto/identity/v1/identity.proto ./proto/identity/v1/identity.proto
COPY proto/group/v1/group.proto ./proto/group/v1/group.proto
COPY packages/auth-verify ./packages/auth-verify
COPY packages/rules ./packages/rules
COPY packages/grpc ./packages/grpc
COPY proto/call/v1/call.proto ./proto/call/v1/call.proto
COPY services/event ./services/event
RUN pnpm install --frozen-lockfile --filter @kokom/event...
RUN pnpm --filter @kokom/event build

FROM node:24-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
WORKDIR /app/services/event
EXPOSE 4004 5004
CMD ["node", "src/main.ts"]
