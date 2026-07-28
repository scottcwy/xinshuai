#!/usr/bin/env bash
set -Eeuo pipefail

unit=${1:-unknown}
if [ -z "${OPS_ALERT_WEBHOOK_URL:-}" ]; then
  echo "OPS_ALERT_WEBHOOK_URL is not configured; alert recorded locally for $unit" >&2
  exit 0
fi

payload=$(printf '{"event":"staraigc_unit_failure","unit":"%s","host":"%s","detectedAt":"%s"}\n' "$unit" "$(hostname -s)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)")
curl --fail --silent --show-error --max-time 15 -H 'content-type: application/json' --data-binary "$payload" "$OPS_ALERT_WEBHOOK_URL" >/dev/null
