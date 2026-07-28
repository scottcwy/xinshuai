#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR=${STARAIGC_ROOT:-/opt/staraigc}
NODE=${NODE_BIN:-}

if [ -z "$NODE" ] && [ -r "$ROOT_DIR/node.path" ]; then
  NODE=$(head -n 1 "$ROOT_DIR/node.path")
fi
NODE=${NODE:-/usr/bin/node}

test -x "$NODE" || {
  echo "Node binary is not executable: $NODE" >&2
  exit 1
}

exec "$NODE" "$@"
