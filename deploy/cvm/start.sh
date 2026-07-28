#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR=${STARAIGC_ROOT:-/opt/staraigc}
COMPOSE=${STARAIGC_COMPOSE_COMMAND:-$ROOT_DIR/bin/staraigc-compose}
ENV_FILE=${STARAIGC_ENV_FILE:-$ROOT_DIR/.env.production}
RELEASE_FILE=${STARAIGC_RELEASE_ENV:-$ROOT_DIR/release.env}
NODE_RUNNER=${STARAIGC_NODE_RUNNER:-$ROOT_DIR/bin/node-run.sh}
test -x "$COMPOSE" || { echo "missing compose wrapper" >&2; exit 1; }
test -x "$NODE_RUNNER" || { echo "missing Node runner" >&2; exit 1; }
test -r "$RELEASE_FILE" || { echo "missing current release" >&2; exit 1; }

"$ROOT_DIR/bin/require-x86_64.sh"
"$NODE_RUNNER" "$ROOT_DIR/bin/validate-production-env.mjs" "$ENV_FILE" "$RELEASE_FILE"
"$COMPOSE" \
  --profile tools \
  --profile backup \
  --profile capacity \
  --profile restore-check \
  config --quiet
"$COMPOSE" up -d --wait --wait-timeout 900 postgres clamav
"$COMPOSE" --profile tools run --rm migrate
"$COMPOSE" up -d --wait --wait-timeout 300 app media-worker caddy
"$ROOT_DIR/bin/health.sh"
