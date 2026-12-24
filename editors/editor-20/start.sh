#!/usr/bin/env bash
# Starts the server. `exec` makes it receive the signals sent to this script, so it stops with it.
# PORT (default 3000) and DATA_DIR (default ./data next to this script) can be set.
exec node "$(cd "$(dirname "$0")" && pwd)/server/main.ts"
