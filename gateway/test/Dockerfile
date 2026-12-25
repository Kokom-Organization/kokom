FROM node:24-alpine
RUN npm install --global pnpm@9.15.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY gateway/package.json ./gateway/package.json
RUN pnpm install --frozen-lockfile --filter @kokom/gateway
COPY gateway/test/upstreams.mjs ./gateway/test/upstreams.mjs
WORKDIR /app/gateway
CMD ["node", "test/upstreams.mjs"]
