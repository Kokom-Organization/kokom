FROM node:24-alpine AS build
RUN npm install --global pnpm@9.15.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY proto/identity/v1/identity.proto ./proto/identity/v1/identity.proto
COPY proto/group/v1/group.proto ./proto/group/v1/group.proto
COPY packages/auth-verify ./packages/auth-verify
COPY packages/grpc ./packages/grpc
COPY packages/rules ./packages/rules
COPY services/location ./services/location
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @kokom/location build

FROM node:24-alpine
WORKDIR /app/services/location
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 4002 5002
CMD ["node", "src/main.ts"]
