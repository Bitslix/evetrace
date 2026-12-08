# syntax=docker/dockerfile:1
# One image definition, two targets:
#   docker build --target web    -t evetrace-web .
#   docker build --target worker -t evetrace-worker .
# Usually built via docker-compose.yml.

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1
RUN corepack enable
WORKDIR /app

# --- dependencies (native build tools only live in this stage) -------------------------------
FROM base AS deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/analysis/package.json packages/analysis/
COPY packages/db/package.json packages/db/
COPY packages/esi/package.json packages/esi/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

# --- web build (Next.js standalone output) ----------------------------------------------------
FROM deps AS web-build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_STANDALONE=1 DATABASE_URL=file:/tmp/build/evetrace.db
# next build prerenders pages that read the database: give it an empty, migrated one. The real
# database is mounted at runtime; cached pages refresh from it within minutes.
RUN pnpm --filter @evetrace/db migrate && pnpm --filter @evetrace/web build

FROM base AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 \
    DATABASE_URL=file:/data/evetrace.db
COPY --from=web-build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# --- worker (runs TypeScript via tsx; applies pending migrations itself on start) -------------
FROM deps AS worker
COPY . .
ENV NODE_ENV=production DATABASE_URL=file:/data/evetrace.db
RUN mkdir -p /data && chown -R node:node /data /app
USER node
WORKDIR /app/apps/worker
# tsx directly (not via pnpm) so SIGTERM reaches the worker's graceful shutdown.
CMD ["node_modules/.bin/tsx", "src/index.ts"]
