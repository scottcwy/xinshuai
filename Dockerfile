# syntax=docker/dockerfile:1
# check=skip=InvalidDefaultArgInFrom
# NODE_IMAGE is intentionally required from Compose/CI; BuildKit cannot infer
# a valid FROM reference when a required external build argument is omitted.
ARG NODE_IMAGE
FROM ${NODE_IMAGE} AS base

ARG PNPM_VERSION
RUN test -n "$PNPM_VERSION" && npm install --global pnpm@${PNPM_VERSION}

# Install dependencies only when needed
FROM base AS deps
RUN apk add --no-cache libc6-compat

WORKDIR /app

# Copy package manifests, build config, and ALL dialect templates so the
# postinstall hook can stamp out a matching schema.ts during install.
COPY package.json pnpm-lock.yaml* vite.config.ts ./
COPY scripts/db-setup.mjs scripts/db-setup.mjs
COPY src/config/db/schema.sqlite.ts src/config/db/schema.sqlite.ts
COPY src/config/db/schema.postgres.ts src/config/db/schema.postgres.ts
COPY src/config/db/schema.mysql.ts src/config/db/schema.mysql.ts

# DATABASE_PROVIDER must be set at build time so prebuild / postinstall pick
# the matching schema template. Production CI passes `DATABASE_PROVIDER=postgres`.
ARG DATABASE_PROVIDER
ARG PNPM_REGISTRY
ENV DATABASE_PROVIDER=${DATABASE_PROVIDER}

RUN test -n "$DATABASE_PROVIDER" && test -n "$PNPM_REGISTRY"

RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm config set registry "${PNPM_REGISTRY}" && \
    pnpm i --frozen-lockfile

# Rebuild the source code only when needed
FROM deps AS builder

WORKDIR /app

# Build in production mode without copying runtime configuration or secrets.
ENV NODE_ENV=production
ARG BUILD_REVISION
ARG VITE_APP_URL
ENV VITE_APP_URL=${VITE_APP_URL}

RUN test -n "$BUILD_REVISION" && test -n "$VITE_APP_URL"

COPY . .
RUN pnpm build
# Bundle the worker entry so the runtime image ships compiled output only.
RUN node scripts/build-worker.mjs

# Operational image used for one-shot migrations. Ships the migration files and
# the backup clients, but no TypeScript sources: the release image must not
# carry a restorable copy of the repository.
FROM deps AS tools
WORKDIR /app

# Backup jobs need the PostgreSQL client and AWS CLI for S3-compatible storage
# such as Tencent COS.
RUN apk add --no-cache postgresql16-client aws-cli

ARG BUILD_REVISION
ENV NODE_ENV=production
RUN test -n "$BUILD_REVISION"

# `deps` copied a few .ts install inputs (schema templates, vite config); drop
# them so this stage carries no sources at all.
RUN rm -rf /app/src /app/vite.config.ts /app/scripts/db-setup.mjs

COPY drizzle ./drizzle
COPY drizzle.config.prod.mjs ./drizzle.config.prod.mjs
COPY scripts/backup-postgres.mjs scripts/restore-check.mjs ./scripts/
COPY scripts/cleanup-rate-limit-events.mjs scripts/integration-smoke.mjs ./scripts/

CMD ["pnpm", "exec", "drizzle-kit", "migrate", "--config=drizzle.config.prod.mjs"]

# FFprobe is required by the web upload path and FFmpeg by the media worker.
# Keep the OS layer shared while preserving separate final process images.
FROM base AS media-runtime
ARG BUILD_REVISION
WORKDIR /app

RUN test -n "$BUILD_REVISION"

RUN apk add --no-cache ffmpeg && \
    addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 appuser && \
    mkdir -p /opt/staraigc/tmp/media && \
    chown -R appuser:nodejs /opt/staraigc/tmp/media

ENV MEDIA_TEMP_DIR=/opt/staraigc/tmp/media
ENV BUILD_REVISION=${BUILD_REVISION}

# Production web image — run the Nitro server output only.
FROM media-runtime AS runner

COPY --from=builder --chown=appuser:nodejs /app/.output ./.output

USER appuser

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health/live >/dev/null || exit 1

CMD ["node", ".output/server/index.mjs"]

# The worker runs a pre-bundled entry: compiled output only, no sources.
FROM media-runtime AS worker

COPY --from=tools --chown=appuser:nodejs /app/node_modules ./node_modules
COPY --from=tools --chown=appuser:nodejs /app/package.json ./package.json
COPY --from=builder --chown=appuser:nodejs /app/dist/worker ./dist/worker

USER appuser

ENV NODE_ENV=production

CMD ["node", "dist/worker/media.mjs"]

# Local/CI verification image: carries the full source tree so the quality gate
# (build + test) can run inside an amd64 container. The release path only ever
# pushes runner/worker/tools, so this stage never reaches a registry.
FROM deps AS quality

WORKDIR /app

RUN apk add --no-cache git postgresql16-client aws-cli
RUN git config --global --add safe.directory /app

ARG BUILD_REVISION
ENV NODE_ENV=production
RUN test -n "$BUILD_REVISION"

COPY . .
RUN node scripts/db-setup.mjs

CMD ["pnpm", "test"]
