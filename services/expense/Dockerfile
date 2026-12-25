FROM node:24-alpine AS build
RUN apk add --no-cache openssl
RUN npm install --global pnpm@9.15.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/testing ./packages/testing
COPY services/expense ./services/expense
COPY proto ./proto
COPY packages/auth-verify ./packages/auth-verify
COPY packages/grpc ./packages/grpc
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @kokom/expense build

FROM node:24-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
WORKDIR /app/services/expense
EXPOSE 4005 5005
CMD ["node", "src/server.ts"]
