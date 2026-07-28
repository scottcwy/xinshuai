#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR=${STARAIGC_ROOT:-/opt/staraigc}
ENV_FILE=${STARAIGC_ENV_FILE:-$ROOT_DIR/.env.production}
PULLER=${STARAIGC_CONFIG_PULLER:-$ROOT_DIR/bin/cvm-pull-config.mjs}
NODE_RUNNER=${STARAIGC_NODE_RUNNER:-$ROOT_DIR/bin/node-run.sh}

before=missing
if [ -r "$ENV_FILE" ]; then before=$(sha256sum "$ENV_FILE" | awk '{print $1}'); fi
test -x "$NODE_RUNNER" || { echo "missing Node runner" >&2; exit 1; }
"$NODE_RUNNER" "$PULLER"
after=$(sha256sum "$ENV_FILE" | awk '{print $1}')
if [ "$before" != "$after" ]; then
  systemctl try-restart staraigc.service >/dev/null
fi
