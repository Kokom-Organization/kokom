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
COPY packages/testing ./packages/testing
COPY packages/common ./packages/common
COPY services/group ./services/group
RUN pnpm install --frozen-lockfile --filter @kokom/group...
RUN pnpm --filter @kokom/group build

FROM node:24-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
WORKDIR /app/services/group
EXPOSE 4003 5003
CMD ["node", "src/main.ts"]
