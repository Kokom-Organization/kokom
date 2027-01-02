FROM node:24-alpine AS build
RUN npm install --global pnpm@9.15.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY proto ./proto
COPY packages/testing ./packages/testing
COPY packages/common ./packages/common
COPY packages/auth-verify ./packages/auth-verify
COPY packages/grpc ./packages/grpc
COPY services/identity ./services/identity
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @kokom/identity build

FROM node:24-alpine
WORKDIR /app/services/identity
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 4001 5001
CMD ["node", "src/main.ts"]
