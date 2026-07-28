#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR=${STARAIGC_ROOT:-/opt/staraigc}
ENV_FILE=${STARAIGC_ENV_FILE:-$ROOT_DIR/.env.production}
APPLIED_HASH_FILE=${STARAIGC_CONFIG_APPLIED_HASH_FILE:-$ROOT_DIR/.env.production.applied.sha256}
PULLER=${STARAIGC_CONFIG_PULLER:-$ROOT_DIR/bin/cvm-pull-config.mjs}
NODE_RUNNER=${STARAIGC_NODE_RUNNER:-$ROOT_DIR/bin/node-run.sh}

test -x "$NODE_RUNNER" || { echo "missing Node runner" >&2; exit 1; }
"$NODE_RUNNER" "$PULLER"
after=$(sha256sum "$ENV_FILE" | awk '{print $1}')

applied=missing
if [ -r "$APPLIED_HASH_FILE" ]; then
  applied=$(tr -d '[:space:]' < "$APPLIED_HASH_FILE")
fi

if [ "$applied" != "$after" ]; then
  systemctl try-restart staraigc.service >/dev/null
  marker_tmp="${APPLIED_HASH_FILE}.tmp.$$"
  printf '%s\n' "$after" > "$marker_tmp"
  chmod 600 "$marker_tmp"
  mv -f "$marker_tmp" "$APPLIED_HASH_FILE"
fi
