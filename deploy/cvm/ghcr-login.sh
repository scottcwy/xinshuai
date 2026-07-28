#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR=${STARAIGC_ROOT:-/opt/staraigc}
TOKEN_FILE=${GHCR_TOKEN_FILE:-$ROOT_DIR/.ghcr-token}
ENV_FILE=${STARAIGC_ENV_FILE:-$ROOT_DIR/.env.production}
USERNAME=${GHCR_USERNAME:-$(awk -F= '$1 == "GHCR_USERNAME" { sub(/^[^=]*=/, ""); print; exit }' "$ENV_FILE")}
test -n "$USERNAME" || { echo "GHCR_USERNAME is required" >&2; exit 1; }

test -r "$TOKEN_FILE" || { echo "missing GHCR token file" >&2; exit 1; }
if [ "$(stat -c '%a' "$TOKEN_FILE")" != "600" ]; then
  echo "GHCR token file must have mode 600" >&2
  exit 1
fi

docker login ghcr.io --username "$USERNAME" --password-stdin < "$TOKEN_FILE" >/dev/null
echo "GHCR login succeeded"
