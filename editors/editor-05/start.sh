#!/bin/sh
# Starts the editor. It listens on PORT (3000 if not set) and keeps its data in DATA_DIR (./data if not set).
set -eu
folder="$(cd "$(dirname "$0")" && pwd)"
if [ ! -f "$folder/dist/server/index.mjs" ] || [ ! -d "$folder/node_modules" ]; then
  echo "Please run ./setup.sh first." >&2
  exit 1
fi
# The server takes the place of this script, so stopping the script stops the server.
exec node "$folder/dist/server/index.mjs"
