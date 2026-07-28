#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR=${STARAIGC_ROOT:-/opt/staraigc}
ENV_FILE=${STARAIGC_ENV_FILE:-$ROOT_DIR/.env.production}
RELEASE_FILE=${STARAIGC_RELEASE_ENV:-$ROOT_DIR/release.env}
COMPOSE_FILE=${STARAIGC_COMPOSE_FILE:-$ROOT_DIR/compose.yaml}

test -r "$ENV_FILE" || { echo "missing production env file" >&2; exit 1; }
test -r "$COMPOSE_FILE" || { echo "missing production compose file" >&2; exit 1; }

if [ -r "$RELEASE_FILE" ]; then
  set -a
  . "$RELEASE_FILE"
  set +a
fi

exec docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
