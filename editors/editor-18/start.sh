#!/bin/sh
# Starts the server. PORT (default 3000) and DATA_DIR (default ./data) can be set.
here="$(cd "$(dirname "$0")" && pwd)"
export DATA_DIR="$(node -e 'console.log(require("path").resolve(process.env.DATA_DIR || process.argv[1]))' "$here/data")"
# exec: stopping the script stops the server
exec node "$here/server/index.ts"
