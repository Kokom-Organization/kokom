FROM node:24-alpine AS build
RUN apk add --no-cache openssl
RUN npm install --global pnpm@9.15.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY proto ./proto
COPY packages/common ./packages/common
COPY packages/auth-verify ./packages/auth-verify
COPY packages/rules ./packages/rules
COPY packages/grpc ./packages/grpc
COPY packages/testing ./packages/testing
COPY services/call ./services/call
RUN pnpm install --frozen-lockfile --filter @kokom/call...
RUN pnpm --filter @kokom/call build
FROM node:24-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
WORKDIR /app/services/call
EXPOSE 4006 5006
CMD ["node", "src/main.ts"]
