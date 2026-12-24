#!/usr/bin/env bash
# Starts the app on $PORT (3000 if not set) with its data in $DATA_DIR (./data if not set).
set -euo pipefail
# A relative DATA_DIR means relative to where the script was called from.
if [ -n "${DATA_DIR:-}" ]; then
  case "$DATA_DIR" in /*) ;; *) DATA_DIR="$PWD/$DATA_DIR" ;; esac
  export DATA_DIR
fi
cd "$(dirname "$0")"
[ -f dist/server/index.js ] || { echo "Run ./setup.sh first." >&2; exit 1; }
# exec: stopping this script stops the server itself.
exec node --disable-warning=ExperimentalWarning dist/server/index.js
