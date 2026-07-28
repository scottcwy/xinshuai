#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR=${STARAIGC_ROOT:-/opt/staraigc}
NODE=${NODE_BIN:-}

if [ -z "$NODE" ] && [ -r "$ROOT_DIR/node.path" ]; then
  NODE=$(head -n 1 "$ROOT_DIR/node.path")
fi

test -n "$NODE" || {
  echo "missing installed Node path: $ROOT_DIR/node.path" >&2
  exit 1
}

test -x "$NODE" || {
  echo "Node binary is not executable: $NODE" >&2
  exit 1
}

node_version=$("$NODE" -p "process.versions.node" 2>/dev/null) || {
  echo "unable to inspect Node version: $NODE" >&2
  exit 1
}
IFS=. read -r node_major node_minor _ <<< "$node_version"
if [ "$node_major" != "22" ] || [ "$node_minor" -lt 12 ]; then
  echo "Node >=22.12.0 and <23 is required, got ${node_version:-unknown}" >&2
  exit 1
fi

exec "$NODE" "$@"
