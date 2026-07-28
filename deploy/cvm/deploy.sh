#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR=${STARAIGC_ROOT:-/opt/staraigc}
RELEASE_DIR=${STARAIGC_RELEASE_DIR:-$ROOT_DIR/releases}
CURRENT_RELEASE=${STARAIGC_CURRENT_RELEASE:-$ROOT_DIR/release.env}
COMPOSE=${STARAIGC_COMPOSE_COMMAND:-$ROOT_DIR/bin/staraigc-compose}
MANIFEST_VALIDATOR=${STARAIGC_MANIFEST_VALIDATOR:-$ROOT_DIR/bin/validate-release-manifest.mjs}
NODE_RUNNER=${STARAIGC_NODE_RUNNER:-$ROOT_DIR/bin/node-run.sh}
REQUIRED_SHA_PATTERN='^[0-9a-f]{40}$'

usage() {
  echo "usage: deploy.sh <40-character-git-sha>" >&2
  exit 2
}

[ "$#" -eq 1 ] || usage
release_sha=$1
printf '%s\n' "$release_sha" | grep -Eq "$REQUIRED_SHA_PATTERN" || usage
"$ROOT_DIR/bin/require-x86_64.sh"

env_file=${STARAIGC_ENV_FILE:-$ROOT_DIR/.env.production}
test -r "$env_file" || { echo "missing production env file" >&2; exit 1; }
test -x "$COMPOSE" || { echo "missing compose wrapper" >&2; exit 1; }
test -x "$NODE_RUNNER" || { echo "missing Node runner" >&2; exit 1; }
test -r "$MANIFEST_VALIDATOR" || {
  echo "missing release manifest validator" >&2
  exit 1
}

image_prefix=$(awk -F= '$1 == "GHCR_IMAGE_PREFIX" { sub(/^[^=]*=/, ""); print; exit }' "$env_file")
case "$image_prefix" in
  ghcr.io/*) ;;
  *) echo "GHCR_IMAGE_PREFIX must point to ghcr.io" >&2; exit 1 ;;
esac

mkdir -p "$RELEASE_DIR"
umask 077

candidate="$RELEASE_DIR/$release_sha.env"
temporary="$candidate.tmp-$$"
manifest_file=${STARAIGC_RELEASE_MANIFEST_FILE:-$RELEASE_DIR/$release_sha.json}
test -r "$manifest_file" || {
  echo "missing release manifest: $manifest_file" >&2
  exit 1
}

"$NODE_RUNNER" "$MANIFEST_VALIDATOR" \
  --manifest "$manifest_file" \
  --sha "$release_sha" \
  --image-prefix "$image_prefix" \
  --output "$temporary"
chmod 600 "$temporary"
mv -f "$temporary" "$candidate"

while IFS='=' read -r name value; do
  case "$name" in
    APP_IMAGE|WORKER_IMAGE|TOOLS_IMAGE|OPS_IMAGE)
      docker pull "$value" >/dev/null
      ;;
  esac
done < "$candidate"

# Keep the previous current release available while the candidate is tested.
export STARAIGC_RELEASE_ENV="$candidate"
"$NODE_RUNNER" "$ROOT_DIR/bin/validate-production-env.mjs" "$env_file" "$candidate"
"$COMPOSE" \
  --profile tools \
  --profile backup \
  --profile capacity \
  --profile restore-check \
  config --quiet
"$COMPOSE" up -d --wait --wait-timeout 900 postgres clamav
"$COMPOSE" --profile backup run --rm backup
"$COMPOSE" --profile tools run --rm migrate
"$COMPOSE" up -d --wait --wait-timeout 300 app media-worker caddy
"$ROOT_DIR/bin/health.sh"

cp "$candidate" "$CURRENT_RELEASE"
chmod 600 "$CURRENT_RELEASE"
echo "deployment succeeded: $release_sha"
