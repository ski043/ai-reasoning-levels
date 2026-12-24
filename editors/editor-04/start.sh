#!/bin/bash
# Starts Kerf. PORT and DATA_DIR can be set. Stops when this script is stopped.
# A relative data folder is meant from where the script is called.
case "${DATA_DIR:-/}" in /*) ;; *) export DATA_DIR="$PWD/$DATA_DIR" ;; esac
cd "$(dirname "$0")" || exit 1
if [ ! -f web/dist/index.html ] || [ ! -f build/pixels.wasm ] || [ ! -d node_modules ]; then
  echo "Kerf is not built yet. Run ./setup.sh first." >&2
  exit 1
fi
exec node --disable-warning=ExperimentalWarning server/index.ts
