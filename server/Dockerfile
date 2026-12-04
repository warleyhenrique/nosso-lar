# Contexto de build: a raiz do repositório.
FROM node:24-slim AS base
RUN npm install -g pnpm@12.26.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY contract/package.json contract/
COPY server/package.json server/
COPY web/package.json web/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter "@lar/server..."
COPY contract contract
COPY server server
RUN pnpm generate && pnpm --filter @lar/server build

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
RUN pnpm install --frozen-lockfile --prod --filter @lar/server
# A API lê o contrato em ../../contract a partir de server/dist.
COPY contract/openapi.yaml contract/
COPY --from=build /app/server/dist server/dist
USER node
WORKDIR /app/server
CMD ["node", "dist/main.js"]
