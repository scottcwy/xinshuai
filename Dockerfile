ARG NODE_IMAGE=node:22.22.0-alpine3.22@sha256:7aa86fa052f6e4b101557ccb56717cb4311be1334381f526fe013418fe157384
FROM ${NODE_IMAGE} AS base

ARG PNPM_VERSION=10.30.0
RUN npm install --global pnpm@${PNPM_VERSION}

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
ARG DATABASE_PROVIDER=postgres
ARG PNPM_REGISTRY=https://registry.npmjs.org
ENV DATABASE_PROVIDER=${DATABASE_PROVIDER}

RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm config set registry "${PNPM_REGISTRY}" && \
    pnpm i --frozen-lockfile

# Rebuild the source code only when needed
FROM deps AS builder

WORKDIR /app

# Build in production mode without copying runtime configuration or secrets.
ENV NODE_ENV=production
ARG VITE_APP_URL=http://localhost:3000
ENV VITE_APP_URL=${VITE_APP_URL}

COPY . .
RUN pnpm build

# Operational image used for one-shot migrations. It deliberately contains the
# migration files and build-time tooling, but no runtime secrets.
FROM deps AS tools
WORKDIR /app

ENV NODE_ENV=production
COPY . .
RUN node scripts/db-setup.mjs

CMD ["pnpm", "db:migrate"]

# Operational image for scheduled backup, restore rehearsal and R2 capacity
# collection. It is separate from the migration image so backup credentials
# and database client binaries never enter the application images.
FROM base AS ops
WORKDIR /app

RUN apk add --no-cache ca-certificates postgresql16-client aws-cli && \
    addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 appuser && \
    mkdir -p /var/lib/staraigc/backups && \
    chown -R appuser:nodejs /var/lib/staraigc

ENV NODE_ENV=production

COPY --from=tools --chown=appuser:nodejs /app/node_modules ./node_modules
COPY --from=tools --chown=appuser:nodejs /app/package.json ./package.json
COPY --from=tools --chown=appuser:nodejs /app/tsconfig.json ./tsconfig.json
COPY --from=tools --chown=appuser:nodejs /app/src ./src
COPY --chown=appuser:nodejs scripts/backup-postgres.mjs scripts/backup-postgres.mjs
COPY --chown=appuser:nodejs scripts/r2-cli.mjs scripts/r2-cli.mjs
COPY --chown=appuser:nodejs scripts/restore-check.mjs scripts/restore-check.mjs
COPY --chown=appuser:nodejs scripts/restore-rehearsal.mjs scripts/restore-rehearsal.mjs

USER appuser

CMD ["pnpm", "ops:help"]

# FFprobe is required by the web upload path and FFmpeg by the media worker.
# Keep the OS layer shared while preserving separate final process images.
FROM base AS media-runtime
WORKDIR /app

RUN apk add --no-cache ffmpeg && \
    addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 appuser && \
    mkdir -p /opt/staraigc/tmp/media && \
    chown -R appuser:nodejs /opt/staraigc/tmp/media

ENV MEDIA_TEMP_DIR=/opt/staraigc/tmp/media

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

# The worker receives the TypeScript runtime and source, but runs a distinct
# entrypoint and cannot accidentally start the web server.
FROM media-runtime AS worker

COPY --from=tools --chown=appuser:nodejs /app/node_modules ./node_modules
COPY --from=tools --chown=appuser:nodejs /app/package.json ./package.json
COPY --from=tools --chown=appuser:nodejs /app/tsconfig.json ./tsconfig.json
COPY --from=tools --chown=appuser:nodejs /app/src ./src

USER appuser

ENV NODE_ENV=production

CMD ["node", "--import", "tsx", "src/workers/media.ts"]
