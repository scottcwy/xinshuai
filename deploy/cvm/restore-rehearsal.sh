#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR=${STARAIGC_ROOT:-/opt/staraigc}
COMPOSE=${STARAIGC_COMPOSE_COMMAND:-$ROOT_DIR/bin/staraigc-compose}
ENV_FILE=${STARAIGC_ENV_FILE:-$ROOT_DIR/.env.production}

test -x "$COMPOSE" || { echo "missing compose wrapper" >&2; exit 1; }
test -r "$ENV_FILE" || { echo "missing production env file" >&2; exit 1; }

project_name=$(awk -F= '$1 == "COMPOSE_PROJECT_NAME" { sub(/^[^=]*=/, ""); print; exit }' "$ENV_FILE")
test -n "$project_name" || { echo "COMPOSE_PROJECT_NAME is required" >&2; exit 1; }
restore_volume=${STARAIGC_RESTORE_VOLUME:-${project_name}_restore_postgres_data}

cleanup() {
  "$COMPOSE" --profile restore-check rm --force --stop restore-check restore-postgres >/dev/null 2>&1 || true
  docker volume rm "$restore_volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT

"$COMPOSE" --profile restore-check up -d --wait --wait-timeout 300 restore-postgres
"$COMPOSE" --profile restore-check run --rm restore-check
