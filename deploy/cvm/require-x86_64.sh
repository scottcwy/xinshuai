#!/usr/bin/env bash
set -Eeuo pipefail

architecture=$(uname -m)
if [ "$architecture" != "x86_64" ]; then
  echo "unsupported host architecture: $architecture (only x86_64 is supported)" >&2
  exit 1
fi
