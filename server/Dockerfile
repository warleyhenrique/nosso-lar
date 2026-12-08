# Contexto de build: a raiz do repositório.
FROM node:24-slim AS base
RUN npm install -g pnpm@12.26.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY contract/package.json contract/
COPY server/package.json server/
COPY web/package.json web/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter "@lar/server..." --filter "@lar/web..."
COPY contract contract
COPY server server
COPY web web
RUN pnpm generate && pnpm --filter @lar/server build && pnpm --filter @lar/web build

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
# O pdftoppm desenha a miniatura dos PDFs.
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils && rm -rf /var/lib/apt/lists/*
RUN pnpm install --frozen-lockfile --prod --filter @lar/server
# A API lê o contrato em ../../contract a partir de server/dist.
COPY contract/openapi.yaml contract/
COPY --from=build /app/server/dist server/dist
# E serve o site de ../../web/dist.
COPY --from=build /app/web/dist web/dist
USER node
WORKDIR /app/server
CMD ["node", "dist/main.js"]
