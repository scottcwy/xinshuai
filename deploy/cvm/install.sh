#!/usr/bin/env bash
set -Eeuo pipefail

SOURCE_ROOT=${1:?usage: install.sh <checked-out-repository> [install-root]}
INSTALL_ROOT=${2:-/opt/staraigc}
SYSTEMD_DIR=/etc/systemd/system

"$SOURCE_ROOT/deploy/cvm/require-x86_64.sh"
command -v docker >/dev/null || { echo "docker is required" >&2; exit 1; }
docker compose version >/dev/null || { echo "docker compose v2 is required" >&2; exit 1; }
node_path=${NODE_BIN:-$(command -v node || true)}
test -n "$node_path" || {
  echo "Node 22 is required for config pull" >&2
  exit 1
}
case "$node_path" in
  /*) ;;
  *) echo "Node path must be absolute: $node_path" >&2; exit 1 ;;
esac
test -x "$node_path" || {
  echo "Node binary is not executable: $node_path" >&2
  exit 1
}
node_major=$("$node_path" -p "process.versions.node.split('.')[0]")
node_minor=$("$node_path" -p "process.versions.node.split('.')[1]")
if [ "$node_major" != "22" ] || [ "$node_minor" -lt 12 ]; then
  echo "Node >=22.12.0 and <23 is required for config pull, got ${node_major:-unknown}.${node_minor:-unknown}" >&2
  exit 1
fi

install -d -m 0750 "$INSTALL_ROOT/bin" "$INSTALL_ROOT/releases" "$INSTALL_ROOT/deploy"
install -d -m 0750 -o 1001 -g 1001 "$INSTALL_ROOT/tmp/media"
install -d -m 0750 /etc/staraigc
printf '%s\n' "$node_path" > "$INSTALL_ROOT/node.path"
chmod 600 "$INSTALL_ROOT/node.path"
install -m 0644 "$SOURCE_ROOT/compose.prodlike.yml" "$INSTALL_ROOT/compose.yaml"
install -m 0644 "$SOURCE_ROOT/deploy/Caddyfile" "$INSTALL_ROOT/deploy/Caddyfile"
install -m 0644 "$SOURCE_ROOT/scripts/cvm-pull-config.mjs" "$INSTALL_ROOT/bin/cvm-pull-config.mjs"
install -m 0644 "$SOURCE_ROOT/scripts/validate-release-manifest.mjs" "$INSTALL_ROOT/bin/validate-release-manifest.mjs"
install -m 0644 "$SOURCE_ROOT/scripts/validate-production-env.mjs" "$INSTALL_ROOT/bin/validate-production-env.mjs"
for script in "$SOURCE_ROOT"/deploy/cvm/*.sh; do
  name=$(basename "$script")
  [ "$name" = install.sh ] || install -m 0750 "$script" "$INSTALL_ROOT/bin/$name"
done
install -m 0750 "$SOURCE_ROOT/deploy/cvm/compose.sh" "$INSTALL_ROOT/bin/staraigc-compose"

for unit in "$SOURCE_ROOT"/deploy/systemd/*.service "$SOURCE_ROOT"/deploy/systemd/*.timer; do
  install -m 0644 "$unit" "$SYSTEMD_DIR/$(basename "$unit")"
done

systemctl daemon-reload
echo "installed CVM runtime files at $INSTALL_ROOT"
echo "next: create /etc/staraigc/config.env and pull the production env"
