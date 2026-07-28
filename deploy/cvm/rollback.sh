#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR=${STARAIGC_ROOT:-/opt/staraigc}
RELEASE_DIR=${STARAIGC_RELEASE_DIR:-$ROOT_DIR/releases}
CURRENT_RELEASE=${STARAIGC_CURRENT_RELEASE:-$ROOT_DIR/release.env}
COMPOSE=${STARAIGC_COMPOSE_COMMAND:-$ROOT_DIR/bin/staraigc-compose}
NODE_RUNNER=${STARAIGC_NODE_RUNNER:-$ROOT_DIR/bin/node-run.sh}

usage() {
  echo "usage: rollback.sh <40-character-git-sha>" >&2
  exit 2
}

[ "$#" -eq 1 ] || usage
release_sha=$1
printf '%s\n' "$release_sha" | grep -Eq '^[0-9a-f]{40}$' || usage
"$ROOT_DIR/bin/require-x86_64.sh"

candidate="$RELEASE_DIR/$release_sha.env"
test -r "$candidate" || { echo "release manifest not found: $release_sha" >&2; exit 1; }
test -x "$COMPOSE" || { echo "missing compose wrapper" >&2; exit 1; }
test -x "$NODE_RUNNER" || { echo "missing Node runner" >&2; exit 1; }
recorded_sha=$(awk -F= '$1 == "RELEASE_SHA" { print $2; exit }' "$candidate")
test "$recorded_sha" = "$release_sha" || {
  echo "release record SHA does not match requested rollback" >&2
  exit 1
}

while IFS='=' read -r name value; do
  case "$name" in
    APP_IMAGE|WORKER_IMAGE|TOOLS_IMAGE|OPS_IMAGE)
      case "$value" in
        *@sha256:*) ;;
        *) echo "release is not digest-pinned" >&2; exit 1 ;;
      esac
      docker pull "$value" >/dev/null
      ;;
  esac
done < "$candidate"

export STARAIGC_RELEASE_ENV="$candidate"
"$NODE_RUNNER" "$ROOT_DIR/bin/validate-production-env.mjs" "${STARAIGC_ENV_FILE:-$ROOT_DIR/.env.production}" "$candidate"
"$COMPOSE" \
  --profile tools \
  --profile backup \
  --profile capacity \
  --profile restore-check \
  config --quiet
"$COMPOSE" up -d --wait --wait-timeout 300 app media-worker caddy
"$ROOT_DIR/bin/health.sh"
cp "$candidate" "$CURRENT_RELEASE"
chmod 600 "$CURRENT_RELEASE"
echo "rollback succeeded: $release_sha"
