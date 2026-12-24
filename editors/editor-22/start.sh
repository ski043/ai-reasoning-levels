#!/bin/sh
# Starts the editor on $PORT (default 3000), storing data in $DATA_DIR (default ./data).
APP="$(cd "$(dirname "$0")" && pwd)"
if [ ! -f "$APP/dist/server/main.js" ]; then
  echo "Not built yet. Run ./setup.sh first." >&2
  exit 1
fi
export NODE_ENV=production
# exec: signals sent to this script reach the server directly.
exec node "$APP/dist/server/main.js"
