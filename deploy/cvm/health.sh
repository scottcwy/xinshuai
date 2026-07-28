#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR=${STARAIGC_ROOT:-/opt/staraigc}
ENV_FILE=${STARAIGC_ENV_FILE:-$ROOT_DIR/.env.production}

health_url=$(awk -F= '$1 == "CVM_HEALTHCHECK_URL" { sub(/^[^=]*=/, ""); print; exit }' "$ENV_FILE")
health_url=${health_url%/}
test -n "$health_url" || { echo "CVM_HEALTHCHECK_URL is required" >&2; exit 1; }

curl --fail --silent --show-error --max-time "${CVM_HEALTH_TIMEOUT_SECONDS:-20}" "$health_url/health/live" >/dev/null
curl --fail --silent --show-error --max-time "${CVM_HEALTH_TIMEOUT_SECONDS:-20}" "$health_url/health/ready" >/dev/null
echo "production health checks passed"
